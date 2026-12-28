using System.Text.Json;
using Npgsql;
using NpgsqlTypes;

namespace Sisplan.Api;

internal static class PoaIncorporaciones
{
    private sealed record Ficha(string? Nombre, string? Descripcion, string? Actividad, string? Unidad,
        string? MedioVerificacion, string? Justificacion, string? Meta, string?[]? Meses,
        Guid? EjeId, string? Comentario);
    private sealed record Decision(string? Accion, string? Motivo, string? Campo, string? Valor);

    // Conectar desde Program.cs en el grupo poa: poa.MapPoaIncorporaciones();
    internal static void MapPoaIncorporaciones(this RouteGroupBuilder poa)
    {
        var group = poa.MapGroup("/poas/{id:guid}/incorporaciones");
        group.MapGet("", Listar);
        group.MapPost("", Crear).RequireAuthorization("FormularPoa");
        group.MapPost("/{expediente:guid}/decision", Decidir).RequireAuthorization("TransitarPoa");
    }

    private static async Task<IResult> Listar(Guid id, SesionInstitucional s, CancellationToken ct)
    {
        await using var cmd=s.CreateCommand("""
            SELECT i.id,i.producto_id,p.nombre,i.justificacion,i.estado,i.emisor,i.sujeto,
                   i.presentada_en,i.correcciones::text,i.decisiones::text,
                   i.emisor=current_setting('sisplan.emisor') AND i.sujeto=current_setting('sisplan.sujeto'),
                   i.version_producto,i.version_poa
            FROM sisplan.poa_incorporacion i JOIN sisplan.poa_producto p ON p.id=i.producto_id AND p.poa_id=i.poa_id
            WHERE i.poa_id=@id ORDER BY i.presentada_en DESC NULLS LAST,i.id
            """);
        cmd.Parameters.AddWithValue("id",id);
        var rows=new List<object>();
        await using var r=await cmd.ExecuteReaderAsync(ct);
        while(await r.ReadAsync(ct)) rows.Add(new {id=r.GetGuid(0),productoId=r.GetGuid(1),producto=r.GetString(2),
            justificacion=r.GetString(3),estado=r.GetString(4),solicitante=new{emisor=r.GetString(5),sujeto=r.GetString(6)},
            presentadaEn=r.IsDBNull(7)?(DateTime?)null:r.GetDateTime(7),
            correcciones=JsonDocument.Parse(r.GetString(8)).RootElement.Clone(),decisiones=JsonDocument.Parse(r.GetString(9)).RootElement.Clone(),
            propia=r.GetBoolean(10),versionProducto=r.IsDBNull(11)?(Guid?)null:r.GetGuid(11),versionPoa=r.IsDBNull(12)?(Guid?)null:r.GetGuid(12)});
        return Results.Ok(rows);
    }

    private static async Task<IResult> Crear(Guid id, Ficha input, SesionInstitucional s, CancellationToken ct)
    {
        var name=input.Nombre?.Trim(); var desc=input.Descripcion?.Trim(); var activity=input.Actividad?.Trim();
        var why=input.Justificacion?.Trim(); var unit=input.Unidad?.Trim(); var medium=input.MedioVerificacion?.Trim();
        if(name is not {Length:>0 and <=250} || name.Contains('\0')) return Error("nombre","Indica el nombre del producto (hasta 250 caracteres).");
        if(desc is not {Length:>0 and <=2000} || desc.Contains('\0') || activity is not {Length:>0 and <=250} || activity.Contains('\0') || medium is not {Length:>0 and <=500} || medium.Contains('\0'))
            return Error("ficha","Completa descripción, actividad y medio de verificación.");
        if(why is not {Length:>0 and <=1000} || why.Contains('\0')) return Error("justificacion","Justifica la incorporación (hasta 1000 caracteres).");
        if(unit is not {Length:>0 and <=100} || unit.Contains('\0')) return Error("unidad","Indica una unidad válida.");
        if(input.Meses is not {Length:12} months || months.All(string.IsNullOrWhiteSpace)) return Error("meses","Indica doce meses y programa al menos uno.");
        const System.Globalization.NumberStyles style=System.Globalization.NumberStyles.AllowDecimalPoint;
        const string quantityPattern=@"\A[0-9]{1,12}(\.[0-9]{1,4})?\z";
        if(input.Meta is not {Length:>0 and <=17} || !System.Text.RegularExpressions.Regex.IsMatch(input.Meta,quantityPattern) ||
            !decimal.TryParse(input.Meta,style,System.Globalization.CultureInfo.InvariantCulture,out var meta) || meta<=0)
            return Error("meta","Indica una meta positiva válida.");
        var total=0m;
        foreach(var month in months.Where(x=>x is not null)){
            if(month is not {Length:>0 and <=17} || !System.Text.RegularExpressions.Regex.IsMatch(month,quantityPattern) ||
                !decimal.TryParse(month,style,System.Globalization.CultureInfo.InvariantCulture,out var quantity) || quantity<0)
                return Error("meses","Usa cantidades no negativas y válidas en la programación mensual.");
            total+=quantity;
        }
        if(total!=meta) return Error("meses","La suma mensual debe coincidir con la meta anual.");
        await using var tx=await s.Conexion.BeginTransactionAsync(System.Data.IsolationLevel.Serializable,ct);
        await using var cmd=new NpgsqlCommand("""
            SELECT p.anio,p.estado,p.fecha_inicio,p.fecha_fin,coalesce(sisplan.dependencia_actual(),p.dependencia_id),
              sisplan.ventana_abierta(make_date(p.anio,1,1),true),
              (SELECT composiciones FROM sisplan.poa_version_oficial WHERE poa_id=p.id ORDER BY numero DESC LIMIT 1),
              EXISTS(SELECT FROM sisplan.unidad_medida WHERE institucion_id=sisplan.institucion_actual() AND codigo=@unidad AND activa),
              EXISTS(SELECT FROM sisplan.responsables_poa(coalesce(sisplan.dependencia_actual(),p.dependencia_id)) r
                WHERE r.emisor=current_setting('sisplan.emisor') AND r.sujeto=current_setting('sisplan.sujeto')),
              p.pei_version_id
            FROM sisplan.poa p WHERE p.id=@id FOR UPDATE
            """,s.Conexion,tx);
        cmd.Parameters.AddWithValue("id",id); cmd.Parameters.AddWithValue("unidad",unit);
        int year; string state; DateOnly start,end; Guid? area,peiVersion; Guid[] comps;
        await using(var r=await cmd.ExecuteReaderAsync(ct)){
            if(!await r.ReadAsync(ct)) return Results.NotFound();
            year=r.GetInt32(0);state=r.GetString(1);start=r.GetFieldValue<DateOnly>(2);end=r.GetFieldValue<DateOnly>(3);
            area=r.IsDBNull(4)?null:r.GetGuid(4);
            if(state is not ("publicado" or "en_ejecucion")) return Results.Conflict("Solo se incorporan productos a un POA publicado.");
            if(r.IsDBNull(6)) return Results.Conflict("El POA no tiene una versión oficial publicada.");
            comps=(Guid[])r.GetValue(6);
            if(!r.GetBoolean(7)) return Error("unidad","Selecciona una unidad activa de la institución.");
            if(!r.GetBoolean(8)) return Results.Forbid();
            peiVersion=r.IsDBNull(9)?null:r.GetGuid(9);
        }
        string? ejeNombre=null;
        if(input.EjeId is Guid eje){
            if(peiVersion is null) return Error("ejeId","Este POA no está vinculado a un PEI oficial.");
            await using var axis=new NpgsqlCommand("""
                SELECT v.nombre FROM sisplan.eje e
                CROSS JOIN LATERAL (SELECT ev.nombre,ev.activo FROM sisplan.eje_version ev WHERE ev.eje_id=e.id ORDER BY ev.revision DESC LIMIT 1) v
                WHERE e.id=@eje AND e.pei_version_id=@pei AND v.activo
                """,s.Conexion,tx);
            axis.Parameters.AddWithValue("eje",eje);axis.Parameters.AddWithValue("pei",peiVersion.Value);
            ejeNombre=await axis.ExecuteScalarAsync(ct) as string;
            if(ejeNombre is null) return Error("ejeId","Selecciona un eje activo del PEI vinculado.");
        }
        var producto=Guid.NewGuid();var actividadId=Guid.NewGuid();var exp=Guid.NewGuid();
        await using var insert=new NpgsqlCommand("""
            INSERT INTO sisplan.poa_producto(id,poa_id,nombre,descripcion,dependencia_id,eje_declarado,
              responsable_principal_emisor,responsable_principal_sujeto)
            VALUES(@producto,@id,@nombre,@descripcion,@area,@ejeDeclarado,current_setting('sisplan.emisor'),current_setting('sisplan.sujeto'));
            INSERT INTO sisplan.poa_actividad(id,poa_id,producto_id,nombre,meta,unidad,responsable_emisor,responsable_sujeto,
              fecha_inicio,fecha_fin,meses,regla,medio_verificacion)
            VALUES(@actividad,@id,@producto,@actividad_nombre,@meta,@unidad,current_setting('sisplan.emisor'),current_setting('sisplan.sujeto'),
              make_date(@year,1,1),make_date(@year,12,31),@meses::jsonb,'acumulativa',@medio);
            INSERT INTO sisplan.poa_incorporacion(id,poa_id,producto_id,justificacion)
            VALUES(@exp,@id,@producto,@why)
            """,s.Conexion,tx);
        insert.Parameters.AddWithValue("id",id);insert.Parameters.AddWithValue("producto",producto);insert.Parameters.AddWithValue("actividad",actividadId);
        insert.Parameters.AddWithValue("exp",exp);insert.Parameters.AddWithValue("nombre",name);insert.Parameters.AddWithValue("descripcion",desc);
        insert.Parameters.AddWithValue("area",NpgsqlDbType.Uuid,(object?)area??DBNull.Value);insert.Parameters.AddWithValue("ejeDeclarado",NpgsqlDbType.Text,(object?)ejeNombre??DBNull.Value);insert.Parameters.AddWithValue("actividad_nombre",activity);
        insert.Parameters.AddWithValue("meta",meta);insert.Parameters.AddWithValue("unidad",unit);insert.Parameters.AddWithValue("year",year);
        insert.Parameters.AddWithValue("meses",JsonSerializer.Serialize(months));insert.Parameters.AddWithValue("medio",medium);insert.Parameters.AddWithValue("why",why);
        try { await insert.ExecuteNonQueryAsync(ct); }
        catch(PostgresException e) when(e.SqlState==PostgresErrorCodes.UniqueViolation){return Results.Conflict("Ya existe una incorporación activa para este producto.");}
        if(input.EjeId is Guid linkedAxis && peiVersion is Guid linkedPei){
            await using var link=new NpgsqlCommand("""
                INSERT INTO sisplan.poa_alineacion(poa_id,producto_id,pei_version_id,tipo,eje_id,eje_declarado)
                VALUES(@id,@producto,@pei,'vinculo',@eje,@declarado)
                """,s.Conexion,tx);
            link.Parameters.AddWithValue("id",id);link.Parameters.AddWithValue("producto",producto);link.Parameters.AddWithValue("pei",linkedPei);
            link.Parameters.AddWithValue("eje",linkedAxis);link.Parameters.AddWithValue("declarado",ejeNombre!);await link.ExecuteNonQueryAsync(ct);
        }
        await tx.CommitAsync(ct);
        return Results.Created($"/api/v1/poas/{id}/incorporaciones/{exp}",new{id=exp,productoId=producto,estado="borrador"});
    }

    private static async Task<IResult> Decidir(Guid id,Guid expediente,Decision input,SesionInstitucional s,CancellationToken ct)
    {
        var role=s.Activa!.Rol;var action=input.Accion??"";var motive=input.Motivo?.Trim();
        if(motive is {Length:>1000}||motive?.Contains('\0')==true) return Error("motivo","Usa hasta 1000 caracteres.");
        if((action is "observar" or "remitir_correccion" or "autorizar_correccion") && string.IsNullOrWhiteSpace(motive))
            return Error("motivo","Indica el motivo de la observación o corrección.");
        await using var tx=await s.Conexion.BeginTransactionAsync(System.Data.IsolationLevel.Serializable,ct);
        await using var cmd=new NpgsqlCommand("""
            SELECT i.estado,i.producto_id,i.emisor,i.sujeto,p.anio,p.estado,pr.dependencia_id,i.correcciones::text
            FROM sisplan.poa_incorporacion i JOIN sisplan.poa p ON p.id=i.poa_id
            JOIN sisplan.poa_producto pr ON pr.id=i.producto_id AND pr.poa_id=i.poa_id
            WHERE i.id=@exp AND i.poa_id=@id FOR UPDATE OF i
            """,s.Conexion,tx);
        cmd.Parameters.AddWithValue("exp",expediente);cmd.Parameters.AddWithValue("id",id);
        string state,issuer,subject,planState,corrections;Guid product;int year;Guid? area;
        await using(var r=await cmd.ExecuteReaderAsync(ct)){
            if(!await r.ReadAsync(ct)) return Results.NotFound();
            state=r.GetString(0);product=r.GetGuid(1);issuer=r.GetString(2);subject=r.GetString(3);year=r.GetInt32(4);planState=r.GetString(5);
            area=r.IsDBNull(6)?null:r.GetGuid(6);corrections=r.GetString(7);
        }
        if(role=="DirectorArea" && s.Activa!.DependenciaId!=area) return Results.Forbid();
        string next;
        if(action=="presentar" && role=="ResponsableArea" && state=="borrador"){
            if(state=="borrador"){
                await using var win=new NpgsqlCommand("SELECT sisplan.ventana_abierta(make_date(@year,((extract(month from current_date)::int-1)/3)*3+1,1),true)",s.Conexion,tx);
                win.Parameters.AddWithValue("year",year);
                if(await win.ExecuteScalarAsync(ct) is not true) return Results.Conflict("No hay una ventana trimestral abierta para presentar solicitudes.");
            }
            if(issuer!=s.Emisor||subject!=s.Sujeto) return Results.Forbid();
            next="presentada";
        } else if(action=="observar" && role=="DirectorArea" && state=="presentada") next="observada";
        else if(action=="remitir_correccion" && role=="DirectorArea" && state=="observada" && (input.Campo is "descripcion" or "nombre" or "actividad" or "medioVerificacion")) next="correccion_remitida";
        else if(action=="autorizar_correccion" && role=="DirectorPlanificacion" && state=="correccion_remitida") next="correccion_autorizada";
        else if(action=="corregir" && role=="ResponsableArea" && state=="correccion_autorizada" && issuer==s.Emisor && subject==s.Sujeto) next="presentada";
        else if(action=="autorizar" && role=="DirectorArea" && state=="presentada") next="remitida";
        else if(action=="elevar" && role=="DirectorPlanificacion" && state=="remitida") next="elevada";
        else if(action=="aprobar" && role=="MaximaAutoridad" && state=="elevada") next="aprobada";
        else if(action=="rechazar" && ((role=="DirectorArea" && state=="presentada") || (role=="DirectorPlanificacion" && state=="remitida") || (role=="MaximaAutoridad" && state=="elevada"))) next="rechazada";
        else if(action=="publicar" && role=="DirectorPlanificacion" && state=="aprobada")
            return await Publicar(id,expediente,product,area,corrections,motive,s,tx,ct);
        else return Results.Problem(statusCode:403,title:"El rol o estado no permite esta decisión.");

        string? cambio=null;
        if(action=="remitir_correccion"){
            cambio=JsonSerializer.Serialize(new {campo=input.Campo,propuesto=input.Valor,motivo=motive,fecha=DateTime.UtcNow});
        } else if(action=="corregir"){
            var last=JsonDocument.Parse(corrections).RootElement.EnumerateArray().LastOrDefault();
            var field=last.GetProperty("campo").GetString();var value=input.Valor?.Trim();
            if(string.IsNullOrWhiteSpace(value)||value.Length>2000||value.Contains('\0')) return Error("valor","El valor corregido no es válido.");
            var column=field switch{"descripcion"=>"descripcion","nombre"=>"nombre","actividad"=>"actividad","medioVerificacion"=>"medio_verificacion",_=>null};
            if(column is null) return Results.Conflict("El campo no está autorizado para corrección.");
            // Field is selected from a closed allowlist above.
            await using var update=new NpgsqlCommand($"UPDATE sisplan.{(column is "actividad" or "medio_verificacion" ? "poa_actividad" : "poa_producto")} SET {(column is "actividad" ? "nombre" : column)}=@value WHERE {(column is "actividad" or "medio_verificacion" ? "producto_id" : "id")}=@product",s.Conexion,tx);
            update.Parameters.AddWithValue("value",value);update.Parameters.AddWithValue("product",product);if(await update.ExecuteNonQueryAsync(ct)!=1) return Results.Conflict("No se pudo aplicar la corrección.");
            cambio=JsonSerializer.Serialize(new {valorCorregido=value,corregidoPor=s.Sujeto});
        }
        await using(var update=new NpgsqlCommand("""
            UPDATE sisplan.poa_incorporacion SET estado=@next,
              correcciones=CASE WHEN @action='corregir' THEN jsonb_set(correcciones,'{-1}',(correcciones->-1)||@cambio)
                WHEN @action='remitir_correccion' THEN correcciones||@cambio ELSE correcciones END,
              presentada_en=CASE WHEN @action='presentar' AND presentada_en IS NULL THEN clock_timestamp() ELSE presentada_en END,
              decisiones=decisiones||jsonb_build_array(jsonb_build_object('accion',@action,'estado',@next,'motivo',@motivo,'emisor',current_setting('sisplan.emisor'),'sujeto',current_setting('sisplan.sujeto'),'fecha',clock_timestamp()))
            WHERE id=@exp
            """,s.Conexion,tx)){
            update.Parameters.AddWithValue("cambio",NpgsqlDbType.Jsonb,(object?)cambio??DBNull.Value);
            update.Parameters.AddWithValue("next",next);update.Parameters.AddWithValue("action",action);update.Parameters.AddWithValue("motivo",NpgsqlDbType.Text,(object?)motive??DBNull.Value);update.Parameters.AddWithValue("exp",expediente);await update.ExecuteNonQueryAsync(ct);
        }
        await tx.CommitAsync(ct);return Results.Ok(new{id=expediente,estado=next});
    }

    private static async Task<IResult> Publicar(Guid id,Guid exp,Guid product,Guid? area,string corrections,string? motive,
        SesionInstitucional s,NpgsqlTransaction tx,CancellationToken ct)
    {
        if(area is null) return Results.Conflict("El producto no tiene área responsable.");
        await using var cmd=new NpgsqlCommand("""
            SELECT ov.id,ov.numero,cp.composicion_id,c.dependencia_id,v.contenido
            FROM sisplan.poa_version_oficial ov
            JOIN sisplan.poa_composicion_producto cp ON cp.composicion_id=ANY(ov.composiciones)
            JOIN sisplan.poa_composicion_area c ON c.id=cp.composicion_id
            JOIN sisplan.poa_producto_version v ON v.id=cp.version_id
            WHERE ov.poa_id=@id AND ov.numero=(SELECT max(numero) FROM sisplan.poa_version_oficial WHERE poa_id=@id)
              AND c.dependencia_id=@area
            ORDER BY cp.composicion_id LIMIT 1
            """,s.Conexion,tx);
        cmd.Parameters.AddWithValue("id",id);cmd.Parameters.AddWithValue("area",area.Value);
        Guid oldOfficial,oldComposition,productVersion;int number;Guid composition=Guid.NewGuid();
        await using(var r=await cmd.ExecuteReaderAsync(ct)){
            if(!await r.ReadAsync(ct)) return Results.Conflict("No existe composición oficial vigente.");
            oldOfficial=r.GetGuid(0);number=r.GetInt32(1);oldComposition=r.GetGuid(2);
        }
        productVersion=Guid.NewGuid();
        await using var write=new NpgsqlCommand("""
            INSERT INTO sisplan.poa_producto_version(id,poa_id,producto_id,numero,contenido)
            SELECT @version,p.poa_id,p.id,1,jsonb_build_object('nombre',p.nombre,'descripcion',p.descripcion,'dependencia_id',p.dependencia_id,
              'responsable_principal_emisor',p.responsable_principal_emisor,'responsable_principal_sujeto',p.responsable_principal_sujeto,
              'actividades',(SELECT jsonb_agg(to_jsonb(a) ORDER BY a.id) FROM sisplan.poa_actividad a WHERE a.producto_id=p.id AND a.poa_id=@id))
            FROM sisplan.poa_producto p WHERE p.id=@product AND p.poa_id=@id;
            INSERT INTO sisplan.poa_composicion_area(id,poa_id,dependencia_id,estado,decision)
            SELECT @composition,@id,dependencia_id,'publicada',@motivo FROM sisplan.poa_composicion_area WHERE id=@old;
            INSERT INTO sisplan.poa_composicion_producto(institucion_id,composicion_id,producto_id,version_id)
            SELECT institucion_id,@composition,producto_id,version_id FROM sisplan.poa_composicion_producto WHERE composicion_id=@old;
            INSERT INTO sisplan.poa_composicion_producto(institucion_id,composicion_id,producto_id,version_id)
            VALUES(sisplan.institucion_actual(),@composition,@product,@version);
            INSERT INTO sisplan.poa_version_oficial(id,poa_id,numero,composiciones)
            SELECT gen_random_uuid(),@id,numero+1,array_replace(composiciones,@old,@composition)
            FROM sisplan.poa_version_oficial WHERE id=@official RETURNING id;
            """,s.Conexion,tx);
        write.Parameters.AddWithValue("id",id);write.Parameters.AddWithValue("product",product);write.Parameters.AddWithValue("version",productVersion);
        write.Parameters.AddWithValue("composition",composition);write.Parameters.AddWithValue("old",oldComposition);write.Parameters.AddWithValue("official",oldOfficial);
        write.Parameters.AddWithValue("motivo",motive??"Incorporación aprobada");
        Guid official;
        try{official=(Guid)(await write.ExecuteScalarAsync(ct))!;}
        catch(PostgresException e) when(e.SqlState==PostgresErrorCodes.InsufficientPrivilege){return Results.Forbid();}
        await using var update=new NpgsqlCommand("UPDATE sisplan.poa_incorporacion SET estado='publicada',version_producto=@version,version_poa=@official,decisiones=decisiones||jsonb_build_array(jsonb_build_object('accion','publicar','estado','publicada','motivo',@motivo,'emisor',current_setting('sisplan.emisor'),'sujeto',current_setting('sisplan.sujeto'),'fecha',clock_timestamp())) WHERE id=@exp",s.Conexion,tx);
        update.Parameters.AddWithValue("version",productVersion);update.Parameters.AddWithValue("official",official);update.Parameters.AddWithValue("motivo",NpgsqlDbType.Text,(object?)motive??DBNull.Value);update.Parameters.AddWithValue("exp",exp);await update.ExecuteNonQueryAsync(ct);
        await tx.CommitAsync(ct);return Results.Ok(new{id=exp,estado="publicada",versionProducto=productVersion,versionPoa=official,numeroPoa=number+1});
    }

    private static IResult Error(string field,string message)=>Results.ValidationProblem(new Dictionary<string,string[]>{{field,[message]}},statusCode:422);
}
