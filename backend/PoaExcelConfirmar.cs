using System.Globalization;
using System.Text.Json;
using Npgsql;
using NpgsqlTypes;

namespace Sisplan.Api;

internal static partial class PoaProgramacionEndpoints
{
    private sealed record FilaRevisada(int FilaExcel,string? Codigo,string? Producto,string? Actividad,string? Unidad,string? Meta,string?[]? Meses,Responsable? Responsable,DateOnly? Inicio,DateOnly? Fin,string? Regla,Guid? EjeId,Guid? ObjetivoId,string? MotivoAlineacion);
    private sealed record Confirmacion(FilaRevisada[]? Filas);
    private static async Task<IResult> ConfirmarExcel(Guid id,Guid importacion,Confirmacion input,HttpRequest request,HttpResponse response,SesionInstitucional source,CancellationToken ct){
        await using var tx=await source.Conexion.BeginTransactionAsync(ct);
        var (plan,error)=await LockedPlanAsync(id,request,source.Conexion,tx,ct);if(error is not null)return error;
        if(!Editable(plan!.Estado)||plan.DependenciaId is null)return Conflict("El POA debe estar en formulación y tener dependencia.");
        if(plan.MultiArea)return Conflict("En este POA cada área registra sus fichas desde Programación.");
        await using var cmd=new NpgsqlCommand("SELECT revision_excel::text,confirmada_en IS NOT NULL,p.pei_version_id FROM sisplan.poa_importacion i JOIN sisplan.poa p ON p.id=i.poa_id WHERE i.id=@carga AND i.poa_id=@id",source.Conexion,tx);
        cmd.Parameters.AddWithValue("carga",importacion);cmd.Parameters.AddWithValue("id",id);
        MatrizPoaExcel.Revision original; Guid? version;
        await using(var rd=await cmd.ExecuteReaderAsync(ct)){
            if(!await rd.ReadAsync(ct))return Results.NotFound();if(rd.GetBoolean(1))return Conflict("Esta matriz ya fue incorporada.");
            version=rd.IsDBNull(2)?null:rd.GetGuid(2);
            original=JsonSerializer.Deserialize<MatrizPoaExcel.Revision>(rd.GetString(0),ExcelJson)!;
        }
        if(version is not null){
            if(!source.Activa!.Modulos.Pei)return Results.Forbid();
            cmd.Parameters.Clear();cmd.Parameters.AddWithValue("version",version.Value);cmd.Parameters.AddWithValue("inicio",plan.Inicio);cmd.Parameters.AddWithValue("fin",plan.Fin);
            cmd.CommandText="SELECT EXISTS(SELECT FROM sisplan.pei_version v WHERE v.id=@version AND v.estado='publicado' AND v.fecha_inicio<=@inicio AND v.fecha_fin>=@fin AND NOT EXISTS(SELECT FROM sisplan.pei_version n WHERE n.pei_id=v.pei_id AND n.estado='publicado' AND n.numero>v.numero))";
            if(await cmd.ExecuteScalarAsync(ct) is not true)return Conflict("Revisa la vigencia y la versión oficial del PEI antes de incorporar esta matriz integrada.");
        }
        if(!original.Periodo.Contains(plan.Anio.ToString()))return FieldError("periodo","La matriz pertenece a otro año.");
        if(input.Filas is not {Length:>0 and <=1000} filas||filas.Any(f=>f is null)||!filas.Select(f=>f.FilaExcel).Order().SequenceEqual(original.Filas.Select(f=>f.FilaExcel).Order()))return FieldError("filas","Deben revisarse exactamente todas las filas de origen, sin omitirlas ni duplicarlas.");
        var codes=new HashSet<string>(StringComparer.OrdinalIgnoreCase);var nombres=new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var incorporadas=new List<object>();
        foreach(var f in filas){
            IResult Err(string campo,string msg)=>FieldError($"fila {f.FilaExcel}: {campo}",msg);
            if(version is Guid vinculada){
                if(f.EjeId is not Guid ejeId)return Err("ejeId","Selecciona expresamente un eje de la versión vinculada del PEI.");
                if(await ReferenceErrorAsync(vinculada,ejeId,f.ObjetivoId,source,tx,ct,$"fila {f.FilaExcel}: ") is IResult invalid)return invalid;
                if(f.MotivoAlineacion is {Length:>1000}||f.MotivoAlineacion?.Contains('\0')==true)return Err("motivoAlineacion","La constancia admite hasta 1000 caracteres.");
            }else if(f.EjeId is not null||f.ObjetivoId is not null||!string.IsNullOrWhiteSpace(f.MotivoAlineacion))return Err("ejeId","Vincula primero el POA al PEI para incorporar referencias estratégicas.");
            if(Name(f.Producto) is not string nombre||!nombres.Add(nombre))return Err("producto","Nombre vacío, repetido o demasiado largo.");
            if(string.IsNullOrWhiteSpace(f.Codigo)||f.Codigo.Length>40||!codes.Add(f.Codigo.Trim()))return Err("código","Indica una numeración única.");
            if(Name(f.Actividad) is not string act)return Err("actividad","Especifica la actividad, sin inventarla a partir del producto.");
            if(f.Meta is null||f.Meta.Length>17||!Quantity().IsMatch(f.Meta)||f.Meses is not {Length:12} meses||meses.Any(v=>v!=null&&(v.Length>17||!Quantity().IsMatch(v))))return Err("metas","Indica una meta válida y doce meses, usando vacío para ausencia.");
            var meta=decimal.Parse(f.Meta,CultureInfo.InvariantCulture);var montos=meses.Where(v=>v!=null).Select(v=>decimal.Parse(v!,CultureInfo.InvariantCulture)).ToArray();
            if(f.Regla is not ("acumulativa" or "valor_final")||montos.Length==0||(f.Regla=="acumulativa"?montos.Sum():montos[^1])!=meta)return Err("programación","La meta anual debe coincidir con la suma de aportes o con el último valor según la regla revisada.");
            if(f.Inicio is not DateOnly inicio||f.Fin is not DateOnly fin||inicio<plan.Inicio||fin>plan.Fin||fin<inicio)return Err("fechas","Indica un intervalo dentro del año del POA.");
            if(f.Responsable is not {Emisor.Length:>0 and <=2048,Sujeto.Length:>0 and <=255} resp)
                return Err("responsable", "Selecciona una cuenta activa del área del POA.");
            if(string.IsNullOrWhiteSpace(f.Unidad))return Err("unidad", "Selecciona una unidad del catálogo institucional.");
            cmd.Parameters.Clear();cmd.Parameters.AddWithValue("area",plan.DependenciaId.Value);cmd.Parameters.AddWithValue("unidad",f.Unidad);cmd.Parameters.AddWithValue("emisor",resp.Emisor);cmd.Parameters.AddWithValue("sujeto",resp.Sujeto);cmd.Parameters.AddWithValue("id",id);cmd.Parameters.AddWithValue("nombre",nombre);
            cmd.CommandText="""
                SELECT EXISTS(SELECT FROM sisplan.responsables_poa(@area) WHERE emisor=@emisor AND sujeto=@sujeto),
                       EXISTS(SELECT FROM sisplan.unidad_medida WHERE institucion_id=sisplan.institucion_actual() AND codigo=@unidad),
                       EXISTS(SELECT FROM sisplan.poa_producto WHERE poa_id=@id AND lower(nombre)=lower(@nombre))
                """;
            await using (var matches = await cmd.ExecuteReaderAsync(ct)) {
                await matches.ReadAsync(ct);
                if (!matches.GetBoolean(0)) return Err("responsable", "Selecciona una cuenta activa del área del POA.");
                if (!matches.GetBoolean(1)) return Err("unidad", "Selecciona una unidad del catálogo institucional.");
                if (matches.GetBoolean(2)) return Err("producto", "Ya existe un producto con ese nombre en el POA.");
            }
            var prod=Guid.NewGuid();var actividad=Guid.NewGuid();cmd.Parameters.AddWithValue("prod",prod);cmd.Parameters.AddWithValue("act",actividad);cmd.Parameters.AddWithValue("titulo",act);cmd.Parameters.AddWithValue("meta",meta);cmd.Parameters.AddWithValue("ini",inicio);cmd.Parameters.AddWithValue("fin",fin);cmd.Parameters.AddWithValue("meses",JsonSerializer.Serialize(meses));
            cmd.Parameters.AddWithValue("regla", f.Regla);
            // RF-034: el eje que declara la matriz se conserva para alinearlo cuando el POA se vincule a un PEI.
            var eje=original.Filas.First(o=>o.FilaExcel==f.FilaExcel).Eje?.Trim();
            cmd.Parameters.AddWithValue("eje",string.IsNullOrEmpty(eje)?DBNull.Value:eje.Length>250?eje[..250]:eje);
            cmd.CommandText="INSERT INTO sisplan.poa_producto(id,poa_id,nombre,eje_declarado,dependencia_id) VALUES(@prod,@id,@nombre,@eje,@area); INSERT INTO sisplan.poa_actividad(id,poa_id,producto_id,nombre,meta,unidad,responsable_emisor,responsable_sujeto,fecha_inicio,fecha_fin,meses,regla) VALUES(@act,@id,@prod,@titulo,@meta,@unidad,@emisor,@sujeto,@ini,@fin,@meses::jsonb,@regla)";
            await cmd.ExecuteNonQueryAsync(ct);
            if(version is Guid peiVersion&&await AlinearFilaExcelAsync(id,prod,peiVersion,f,source,tx,ct) is IResult alignmentError)return alignmentError;
            incorporadas.Add(new{fila=f,productoId=prod,actividadId=actividad});
        }
        cmd.Parameters.Clear();cmd.Parameters.AddWithValue("carga",importacion);cmd.Parameters.AddWithValue("id",id);cmd.Parameters.AddWithValue("datos",JsonSerializer.Serialize(incorporadas,ExcelJson));cmd.CommandText="UPDATE sisplan.poa_importacion SET confirmacion=@datos::jsonb,confirmada_en=clock_timestamp() WHERE id=@carga AND poa_id=@id AND confirmada_en IS NULL";
        if(await cmd.ExecuteNonQueryAsync(ct)!=1)return Conflict("La revisión dejó de estar disponible.");var updated=await AdvanceAsync(plan,plan.Estado,tx,ct);await tx.CommitAsync(ct);response.Headers.ETag=updated.ETag;return Results.Ok(new{incorporadas=incorporadas.Count});
    }
}
