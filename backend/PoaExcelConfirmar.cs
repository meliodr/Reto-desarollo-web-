using System.Globalization;
using System.Text.Json;
using Npgsql;
using NpgsqlTypes;

namespace Sisplan.Api;

internal static partial class PoaProgramacionEndpoints
{
    private sealed record FilaRevisada(int FilaExcel,string? Codigo,string? Producto,string? Actividad,string? Unidad,string? Meta,string?[]? Meses,Responsable? Responsable,DateOnly? Inicio,DateOnly? Fin,string? Regla,Guid? EjeId,Guid? ObjetivoId,string? MotivoAlineacion, VinculoExcel[]? Participantes);
    private sealed record Confirmacion(FilaRevisada[]? Filas, string? MotivoDestino);
    private sealed record VinculoExcel(string? Origen, Responsable? Persona, Guid? UnidadOrigenId,
        string? Responsabilidad, bool Avanzar, bool Evidenciar, string? MotivoExclusion);
    private static async Task<IResult> ConfirmarExcel(Guid id,Guid importacion,Confirmacion input,HttpRequest request,HttpResponse response,SesionInstitucional source,CancellationToken ct){
        await using var tx=await source.Conexion.BeginTransactionAsync(ct);
        var (plan,error)=await LockedPlanAsync(id,request,source.Conexion,tx,ct);if(error is not null)return error;
        if(!Editable(plan!.Estado)||plan.DependenciaId is null)return Conflict("El POA debe estar en formulación y tener dependencia.");
        if (!await VentanasFormulacion.AutorizadaAsync(source.Conexion, "poa", plan.Anio, plan.Anio, ct, tx))
            return Conflict("No hay una ventana de formulación POA autorizada para este año.");
        await using var cmd=new NpgsqlCommand("SELECT revision_excel::text,confirmada_en IS NOT NULL,p.pei_version_id,i.dependencia_id,d.nombre FROM sisplan.poa_importacion i JOIN sisplan.poa p ON p.id=i.poa_id JOIN sisplan.dependencia d ON d.id=i.dependencia_id WHERE i.id=@carga AND i.poa_id=@id",source.Conexion,tx);
        cmd.Parameters.AddWithValue("carga",importacion);cmd.Parameters.AddWithValue("id",id);
        MatrizPoaExcel.Revision original; Guid? version; Guid area; string nombreArea;
        await using(var rd=await cmd.ExecuteReaderAsync(ct)){
            if(!await rd.ReadAsync(ct))return Results.NotFound();if(rd.GetBoolean(1))return Conflict("Esta matriz ya fue incorporada.");
            version=rd.IsDBNull(2)?null:rd.GetGuid(2);
            area=rd.GetGuid(3); nombreArea=rd.GetString(4);
            original=JsonSerializer.Deserialize<MatrizPoaExcel.Revision>(rd.GetString(0),ExcelJson)!;
        }
        if (!await CanUseAreaAsync(id, area, tx, ct))
            return Conflict("La dependencia de la revisión ya no está disponible en este expediente.");
        if (input.MotivoDestino is { Length: > 1000 } || input.MotivoDestino?.Contains('\0') == true
            || (DestinoDistinto(original, source.Activa!.Nombre, nombreArea) && string.IsNullOrWhiteSpace(input.MotivoDestino)))
            return FieldError("motivoDestino", "Justifica en hasta 1000 caracteres la correspondencia entre el encabezado y el destino.");
        if(version is not null){
            if(!source.Activa!.Modulos.Pei)return Results.Forbid();
            cmd.Parameters.Clear();cmd.Parameters.AddWithValue("version",version.Value);cmd.Parameters.AddWithValue("inicio",plan.Inicio);cmd.Parameters.AddWithValue("fin",plan.Fin);
            cmd.CommandText="SELECT EXISTS(SELECT FROM sisplan.pei_version v WHERE v.id=@version AND v.estado='publicado' AND v.fecha_inicio<=@inicio AND v.fecha_fin>=@fin AND NOT EXISTS(SELECT FROM sisplan.pei_version n WHERE n.pei_id=v.pei_id AND n.estado='publicado' AND n.numero>v.numero))";
            if(await cmd.ExecuteScalarAsync(ct) is not true)return Conflict("Revisa la vigencia y la versión oficial del PEI antes de incorporar esta matriz integrada.");
        }
        if(!PeriodoExcel(original.Periodo, plan.Anio))return FieldError("periodo","La matriz pertenece a otro año.");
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
            if(string.IsNullOrWhiteSpace(f.Codigo)||f.Codigo.Contains('\0')||f.Codigo.Length>40||!codes.Add(f.Codigo.Trim()))return Err("código","Indica una numeración única.");
            if(Name(f.Actividad) is not string act)return Err("actividad","Especifica la actividad, sin inventarla a partir del producto.");
            if(f.Meta is null||f.Meta.Length>17||!Quantity().IsMatch(f.Meta)||f.Meses is not {Length:12} meses||meses.Any(v=>v!=null&&(v.Length>17||!Quantity().IsMatch(v))))return Err("metas","Indica una meta válida y doce meses, usando vacío para ausencia.");
            var meta=decimal.Parse(f.Meta,CultureInfo.InvariantCulture);var montos=meses.Where(v=>v!=null).Select(v=>decimal.Parse(v!,CultureInfo.InvariantCulture)).ToArray();
            if(!CumplimientoPoa.ReglaValida(f.Regla)||montos.Length==0 ||
                (CumplimientoPoa.TieneFormulaValidada(f.Regla) &&
                 (f.Regla=="acumulativa"?montos.Sum():montos[^1])!=meta))
                return Err("programación","La meta debe coincidir con la suma o el valor final solo cuando la regla tiene fórmula validada.");
            if(f.Inicio is not DateOnly inicio||f.Fin is not DateOnly fin||inicio<plan.Inicio||fin>plan.Fin||fin<inicio)return Err("fechas","Indica un intervalo dentro del año del POA.");
            if (meses.Where((valor, i) => valor is not null && (i + 1 < inicio.Month || i + 1 > fin.Month)).Any())
                return Err("meses", "Deja en blanco los meses fuera del intervalo de la actividad.");
            if(f.Responsable is not {} resp || !ValidPerson(resp))
                return Err("responsable", "Selecciona una cuenta activa del área del POA.");
            if(string.IsNullOrWhiteSpace(f.Unidad)||f.Unidad.Length>100||f.Unidad.Contains('\0'))return Err("unidad", "Selecciona una unidad del catálogo institucional.");
            cmd.Parameters.Clear();cmd.Parameters.AddWithValue("area",area);cmd.Parameters.AddWithValue("unidad",f.Unidad);cmd.Parameters.AddWithValue("emisor",resp.Emisor);cmd.Parameters.AddWithValue("sujeto",resp.Sujeto);cmd.Parameters.AddWithValue("id",id);cmd.Parameters.AddWithValue("nombre",nombre);
            cmd.CommandText="""
                SELECT EXISTS(SELECT FROM sisplan.responsables_poa(@area) WHERE emisor=@emisor AND sujeto=@sujeto),
                       EXISTS(SELECT FROM sisplan.unidad_medida WHERE institucion_id=sisplan.institucion_actual() AND activa AND codigo=@unidad),
                       EXISTS(SELECT FROM sisplan.poa_producto WHERE poa_id=@id AND dependencia_id=@area AND lower(nombre)=lower(@nombre))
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
            var origen = original.Filas.First(o=>o.FilaExcel==f.FilaExcel);
            var eje=origen.Eje?.Trim();
            cmd.Parameters.AddWithValue("eje",string.IsNullOrEmpty(eje)?DBNull.Value:eje.Length>250?eje[..250]:eje);
            cmd.CommandText="INSERT INTO sisplan.poa_producto(id,poa_id,nombre,eje_declarado,dependencia_id) VALUES(@prod,@id,@nombre,@eje,@area); INSERT INTO sisplan.poa_actividad(id,poa_id,producto_id,nombre,meta,unidad,responsable_emisor,responsable_sujeto,fecha_inicio,fecha_fin,meses,regla) VALUES(@act,@id,@prod,@titulo,@meta,@unidad,@emisor,@sujeto,@ini,@fin,@meses::jsonb,@regla)";
            await cmd.ExecuteNonQueryAsync(ct);
            if (await VincularExcelAsync(id, actividad, origen, f.Participantes, tx, ct) is IResult participanteInvalido)
                return participanteInvalido;
            if(version is Guid peiVersion&&await AlinearFilaExcelAsync(id,prod,peiVersion,f,source,tx,ct) is IResult alignmentError)return alignmentError;
            incorporadas.Add(new{fila=f,productoId=prod,actividadId=actividad,dependenciaId=area,input.MotivoDestino});
        }
        cmd.Parameters.Clear();cmd.Parameters.AddWithValue("carga",importacion);cmd.Parameters.AddWithValue("id",id);cmd.Parameters.AddWithValue("datos",JsonSerializer.Serialize(incorporadas,ExcelJson));cmd.CommandText="UPDATE sisplan.poa_importacion SET confirmacion=@datos::jsonb,confirmada_en=clock_timestamp() WHERE id=@carga AND poa_id=@id AND confirmada_en IS NULL";
        if(await cmd.ExecuteNonQueryAsync(ct)!=1)return Conflict("La revisión dejó de estar disponible.");var updated=await AdvanceAsync(plan,plan.Estado,tx,ct);await tx.CommitAsync(ct);response.Headers.ETag=updated.ETag;return Results.Ok(new{incorporadas=incorporadas.Count});
    }

    private static async Task<IResult?> VincularExcelAsync(Guid poa, Guid actividad, MatrizPoaExcel.Fila fila,
        VinculoExcel[]? participantes, NpgsqlTransaction tx, CancellationToken ct)
    {
        IResult Error(string mensaje) => FieldError($"fila {fila.FilaExcel}: involucrados", mensaje);
        var origen = fila.ReferenciasInvolucrados;
        var vinculos = participantes ?? [];
        if (vinculos.Length > 200 || vinculos.Any(v => v is null) || !origen.SequenceEqual(vinculos.Select(v => v.Origen)))
            return Error("Revisa cada referencia de la matriz en su orden, sin omitir ni añadir personas.");
        var personas = new HashSet<Responsable>();
        foreach (var v in vinculos)
        {
            if (v.Persona is null)
            {
                if (v.MotivoExclusion?.Trim() is not { Length: > 0 } || v.MotivoExclusion.Length > 1000
                    || v.MotivoExclusion.Contains('\0') || v.UnidadOrigenId is not null || v.Responsabilidad is not null
                    || v.Avanzar || v.Evidenciar)
                    return Error("Si una referencia no corresponde a una persona, justifica su exclusión sin asignarle permisos.");
                continue;
            }
            if (!ValidPerson(v.Persona) || !personas.Add(v.Persona) || v.MotivoExclusion is not null
                || v.UnidadOrigenId is not Guid unidad || v.Responsabilidad?.Trim() is not { Length: > 0 and <= 500 } tarea
                || tarea.Contains('\0'))
                return Error("Elige una cuenta distinta para cada involucrado, su unidad y una responsabilidad válida.");
            // RF-019. Una revisión solo propone. La autorización y la conformidad siguen el flujo habitual.
            await using var cmd = new NpgsqlCommand("""
                INSERT INTO sisplan.poa_participacion_propuesta
                    (id,poa_id,actividad_id,emisor,sujeto,responsabilidad,avanzar,evidenciar,dependencia_origen)
                SELECT @id,@poa,@actividad,i.emisor,i.sujeto,@tarea,@avanzar,@evidenciar,@unidad
                FROM sisplan.involucrados_poa() i JOIN sisplan.empleados_poa() e USING(emisor,sujeto)
                WHERE i.emisor=@emisor AND i.sujeto=@sujeto AND (e.dependencia_id IS NULL OR e.dependencia_id=@unidad)
                  AND EXISTS(SELECT FROM sisplan.unidades_activas() u WHERE u.id=@unidad)
                """, tx.Connection, tx);
            cmd.Parameters.AddWithValue("id", Guid.NewGuid());
            cmd.Parameters.AddWithValue("poa", poa);
            cmd.Parameters.AddWithValue("actividad", actividad);
            cmd.Parameters.AddWithValue("emisor", v.Persona.Emisor);
            cmd.Parameters.AddWithValue("sujeto", v.Persona.Sujeto);
            cmd.Parameters.AddWithValue("unidad", unidad);
            cmd.Parameters.AddWithValue("tarea", tarea);
            cmd.Parameters.AddWithValue("avanzar", v.Avanzar);
            cmd.Parameters.AddWithValue("evidenciar", v.Evidenciar);
            if (await cmd.ExecuteNonQueryAsync(ct) != 1)
                return Error("Comprueba la cuenta activa de Involucrado y su unidad de procedencia.");
        }
        return null;
    }
}
