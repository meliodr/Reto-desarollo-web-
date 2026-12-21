using Npgsql;

namespace Sisplan.Api;

internal static partial class PoaReprogramaciones
{
    internal sealed record Solicitud(Guid ActividadId, DateOnly Origen, DateOnly Destino, decimal Cantidad, string? Motivo);
    internal sealed record Decision(string? Accion, string? Motivo);

    private static async Task<IResult> Decidir(Guid id, Guid solicitud, Decision input, SesionInstitucional s, CancellationToken ct)
    {
        if (string.IsNullOrWhiteSpace(input.Motivo) || input.Motivo.Length > 1000 || input.Motivo.Contains('\0')) return Results.UnprocessableEntity();
        if(input.Accion=="aplicar") return await Aplicar(id,solicitud,input.Motivo.Trim(),s,ct);
        var estado = input.Accion switch { "remitir" => "remitida", "aprobar" => "aprobada", "rechazar" => "rechazada", "retirar" => "retirada", _ => null };
        if (estado is null) return Results.UnprocessableEntity();
        var rol = s.Activa!.Rol;
        if (!(estado switch { "remitida" => rol is "AnalistaPlanificacion" or "DirectorPlanificacion" or "Planificador", "retirada" => rol == "ResponsableArea", _ => rol == "MaximaAutoridad" })) return Results.Forbid();
        await using var cmd = s.CreateCommand("""
            UPDATE sisplan.poa_reprogramacion SET estado=@estado,
                decisiones=decisiones || jsonb_build_object('estado',@estado,'motivo',@motivo,'fecha',clock_timestamp(),
                    'emisor',current_setting('sisplan.emisor'),'sujeto',current_setting('sisplan.sujeto'))
            WHERE poa_id=@id AND id=@solicitud AND CASE @estado
                WHEN 'retirada' THEN estado IN ('solicitada','remitida') AND emisor=current_setting('sisplan.emisor') AND sujeto=current_setting('sisplan.sujeto')
                WHEN 'remitida' THEN estado='solicitada' ELSE estado='remitida' END
            """);
        cmd.Parameters.AddWithValue("id",id); cmd.Parameters.AddWithValue("solicitud",solicitud);
        cmd.Parameters.AddWithValue("estado",estado); cmd.Parameters.AddWithValue("motivo",input.Motivo.Trim());
        return await cmd.ExecuteNonQueryAsync(ct)==1 ? Results.Ok(new {estado}) : Results.Conflict();
    }
    internal static void MapReprogramaciones(this RouteGroupBuilder api)
    {
        var ruta=api.MapGroup("/poas/{id:guid}/reprogramaciones");
        ruta.MapPost("/{solicitud:guid}/decision", Decidir);
        ruta.MapGet("", async (Guid id,SesionInstitucional s,CancellationToken ct)=>{
            await using var cmd=s.CreateCommand("SELECT coalesce(jsonb_agg((to_jsonb(r)-'institucion_id') || jsonb_build_object('propia',emisor=current_setting('sisplan.emisor') AND sujeto=current_setting('sisplan.sujeto')) ORDER BY fecha,id),'[]')::text FROM sisplan.poa_reprogramacion r WHERE poa_id=@id");
            cmd.Parameters.AddWithValue("id",id); return Results.Content((string)(await cmd.ExecuteScalarAsync(ct))!,"application/json");
        });
        ruta.MapPost("", async (Guid id,Solicitud input,SesionInstitucional s,CancellationToken ct)=>{
            if(s.Activa!.Rol!="ResponsableArea")return Results.Forbid();
            if(input.Cantidad<=0 || decimal.Round(input.Cantidad,4)!=input.Cantidad || input.Origen.Day!=1 || input.Destino.Day!=1 || input.Destino<=input.Origen || input.Destino.Year!=input.Origen.Year || string.IsNullOrWhiteSpace(input.Motivo) || input.Motivo.Length>1000 || input.Motivo.Contains('\0')) return Results.UnprocessableEntity();
            await using var tx=await s.Conexion.BeginTransactionAsync(System.Data.IsolationLevel.Serializable,ct);
            await using var cmd=new NpgsqlCommand("""
                INSERT INTO sisplan.poa_reprogramacion(poa_id,producto_id,actividad_id,version_base,origen,destino,cantidad,motivo,original,reconocido,reservado)
                SELECT b.poa_id,b.producto_id,b.actividad_id,b.producto_version_id,@origen,@destino,@cantidad,@motivo,b.programado,b.reconocido,b.reservado
                FROM sisplan.poa_saldo_mes b JOIN sisplan.poa_actividad a ON a.id=b.actividad_id
                JOIN sisplan.poa_producto_version v ON v.id=b.producto_version_id
                CROSS JOIN LATERAL jsonb_array_elements(v.contenido->'actividades') f
                WHERE f->>'id'=b.actividad_id::text AND sisplan.meses_trasladados(f->'meses',f->>'regla',@origen,@destino,@cantidad,b.disponible) IS NOT NULL
                  AND @destino BETWEEN date_trunc('month',(f->>'fecha_inicio')::date)::date AND (f->>'fecha_fin')::date
                  AND b.poa_id=@id AND b.periodo=@origen AND b.actividad_id=@act AND b.disponible>=@cantidad
                  AND a.responsable_emisor=current_setting('sisplan.emisor') AND a.responsable_sujeto=current_setting('sisplan.sujeto')
                  AND sisplan.ventana_abierta(@origen,true)
                  AND NOT EXISTS(SELECT FROM sisplan.poa_cierre WHERE poa_id=@id AND periodo IN
                      (date_trunc('quarter',@origen::date)::date, date_trunc('quarter',@destino::date)::date))
                ON CONFLICT DO NOTHING RETURNING id
                """,s.Conexion,tx);
            cmd.Parameters.AddWithValue("id",id);cmd.Parameters.AddWithValue("act",input.ActividadId);cmd.Parameters.AddWithValue("origen",input.Origen);cmd.Parameters.AddWithValue("destino",input.Destino);cmd.Parameters.AddWithValue("cantidad",decimal.Round(input.Cantidad,4));cmd.Parameters.AddWithValue("motivo",input.Motivo.Trim());
            try { if(await cmd.ExecuteScalarAsync(ct) is not Guid solicitud)return Results.Conflict(); await tx.CommitAsync(ct); return Results.Created($"/api/v1/poas/{id}/reprogramaciones",new {id=solicitud,estado="solicitada"}); }
            catch(PostgresException e) when(e.SqlState==PostgresErrorCodes.SerializationFailure){return Results.Conflict();}
        });
    }
}
