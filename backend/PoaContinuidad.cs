using System.Text.Json;
using Npgsql;

namespace Sisplan.Api;

internal static class PoaContinuidad
{
    private sealed record Solicitud(Guid ProductoId, DateOnly Periodo, string? Ejecucion, string? Completadas,
        string? Pendientes, string? Metas, string? Evidencias, string? Motivo, string? Respaldo);
    private sealed record Decision(string Accion, string? Motivo, Guid? ProductoDestino);
    private static bool Invalido(string? valor) => string.IsNullOrWhiteSpace(valor) || valor.Length > 2000 || valor.Contains('\0');

    internal static void MapContinuidad(this RouteGroupBuilder api)
    {
        var grupo=api.MapGroup("/poas/{id:guid}/continuidades");
        grupo.MapGet("", async (Guid id, SesionInstitucional s, CancellationToken ct) => {
            await using var cmd=s.CreateCommand("""
                SELECT coalesce(jsonb_agg((to_jsonb(c)-'institucion_id') || jsonb_build_object('producto',v.contenido->>'nombre') ORDER BY c.fecha,c.id),'[]')::text
                FROM sisplan.poa_continuidad c JOIN sisplan.poa_producto_version v ON v.id=c.version_base
                JOIN sisplan.poa p ON p.id=@id AND p.institucion_id=c.institucion_id
                WHERE c.poa_id=p.id OR (c.anio_destino=p.anio AND c.estado IN ('autorizada','vinculada'))
                """);
            cmd.Parameters.AddWithValue("id",id);
            return Results.Content((string)(await cmd.ExecuteScalarAsync(ct))!,"application/json");
        });
        grupo.MapPost("", Presentar);
        grupo.MapPost("/{expediente:guid}/decision", Decidir);
    }

    private static async Task<IResult> Presentar(Guid id, Solicitud input, SesionInstitucional s,CancellationToken ct)
    {
        if(s.Activa!.Rol!="ResponsableArea") return Results.Forbid();
        if(input.Periodo.Day!=1 || input.Periodo.Month is not (1 or 4 or 7 or 10) ||
           new[]{input.Ejecucion,input.Completadas,input.Pendientes,input.Metas,input.Evidencias,input.Motivo,input.Respaldo}.Any(Invalido)) return Results.UnprocessableEntity();
        await using var cmd=s.CreateCommand("""
            INSERT INTO sisplan.poa_continuidad(poa_id,producto_id,version_base,anio_destino,solicitud)
            SELECT p.id,v.producto_id,v.id,p.anio+1,@datos::jsonb
            FROM sisplan.poa p JOIN sisplan.poa_version_oficial ov ON ov.poa_id=p.id
            JOIN sisplan.poa_composicion_producto cp ON cp.composicion_id=ANY(ov.composiciones)
            JOIN sisplan.poa_producto_version v ON v.id=cp.version_id AND v.poa_id=p.id
            WHERE p.id=@id AND p.anio=@anio AND p.anio<9999 AND v.producto_id=@producto
              AND ov.numero=(SELECT max(numero) FROM sisplan.poa_version_oficial WHERE poa_id=p.id)
              AND sisplan.ventana_abierta(@periodo,true)
              AND NOT EXISTS(SELECT FROM sisplan.poa_cierre WHERE poa_id=@id AND periodo=@periodo)
              AND EXISTS(SELECT FROM jsonb_array_elements(v.contenido->'actividades') a WHERE a->>'responsable_emisor'=current_setting('sisplan.emisor') AND a->>'responsable_sujeto'=current_setting('sisplan.sujeto'))
            ON CONFLICT DO NOTHING RETURNING id
            """);
        cmd.Parameters.AddWithValue("id",id);cmd.Parameters.AddWithValue("anio",input.Periodo.Year);
        cmd.Parameters.AddWithValue("periodo",input.Periodo);cmd.Parameters.AddWithValue("producto",input.ProductoId);
        cmd.Parameters.AddWithValue("datos",JsonSerializer.Serialize(input,JsonSerializerOptions.Web));
        return await cmd.ExecuteScalarAsync(ct) is Guid exp ? Results.Created($"/api/v1/poas/{id}/continuidades",new{id=exp}) : Results.Conflict();
    }

    private static async Task<IResult> Decidir(Guid id, Guid expediente, Decision input, SesionInstitucional s,CancellationToken ct)
    {
        var estado=input.Accion switch {"autorizar"=>"autorizada","rechazar"=>"rechazada","retirar"=>"retirada","vincular"=>"vinculada",_=>null};
        if(estado is null || Invalido(input.Motivo) || (estado=="vinculada")!=input.ProductoDestino.HasValue) return Results.UnprocessableEntity();
        if(estado is "retirada" or "vinculada" ? s.Activa!.Rol!="ResponsableArea" : s.Activa!.Rol is not ("DirectorPlanificacion" or "AnalistaPlanificacion" or "Planificador")) return Results.Forbid();
        await using var tx=await s.Conexion.BeginTransactionAsync(System.Data.IsolationLevel.Serializable,ct);
        await using var cmd=new NpgsqlCommand("""
            WITH destino AS (
                SELECT p.id,p.anio FROM sisplan.poa p JOIN sisplan.poa_producto pr ON pr.poa_id=p.id
                WHERE pr.id=@producto AND p.estado IN ('borrador','formulacion','observado')
                  AND NOT EXISTS(SELECT FROM sisplan.poa_producto_flujo f WHERE f.producto_id=pr.id AND f.estado<>'borrador')
                  AND EXISTS(SELECT FROM sisplan.poa_actividad a WHERE a.producto_id=pr.id AND a.meta>0 AND a.responsable_emisor=current_setting('sisplan.emisor') AND a.responsable_sujeto=current_setting('sisplan.sujeto'))
                FOR UPDATE OF p
            )
            UPDATE sisplan.poa_continuidad c SET estado=@estado, producto_destino=@producto, poa_destino=(SELECT id FROM destino),
              decisiones=decisiones || jsonb_build_object('estado',@estado,'motivo',@motivo,'fecha',clock_timestamp(),'emisor',current_setting('sisplan.emisor'),'sujeto',current_setting('sisplan.sujeto'))
            WHERE c.id=@exp AND c.poa_id=@id AND CASE WHEN @estado='vinculada' THEN c.estado='autorizada' AND c.anio_destino=(SELECT anio FROM destino) ELSE c.estado='solicitada' END
            """,s.Conexion,tx);
        cmd.Parameters.AddWithValue("exp",expediente);cmd.Parameters.AddWithValue("id",id);cmd.Parameters.AddWithValue("motivo",input.Motivo!.Trim());
        cmd.Parameters.AddWithValue("estado",estado);cmd.Parameters.AddWithValue("producto",NpgsqlTypes.NpgsqlDbType.Uuid,(object?)input.ProductoDestino??DBNull.Value);
        try {if(await cmd.ExecuteNonQueryAsync(ct)!=1)return Results.Conflict();await tx.CommitAsync(ct);return Results.Ok(new{estado});}
        catch(PostgresException e) when(e.SqlState is PostgresErrorCodes.UniqueViolation or PostgresErrorCodes.SerializationFailure){return Results.Conflict();}
    }
}
