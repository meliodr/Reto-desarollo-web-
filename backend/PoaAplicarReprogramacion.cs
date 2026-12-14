using Npgsql;

namespace Sisplan.Api;

internal static partial class PoaReprogramaciones
{
    private static async Task<IResult> Aplicar(Guid id, Guid solicitud, string motivo, SesionInstitucional s, CancellationToken ct)
    {
        if (s.Activa!.Rol != "DirectorPlanificacion") return Results.Forbid();
        await using var tx=await s.Conexion.BeginTransactionAsync(System.Data.IsolationLevel.Serializable,ct);
        await using var cmd=new NpgsqlCommand("""
            WITH base AS MATERIALIZED (
              SELECT r.*, v.contenido,v.numero, a.n::int-1 AS indice, m.nuevos,
                     o.composiciones, o.numero AS numero_poa, c.id AS composicion, c.dependencia_id
              FROM sisplan.poa_reprogramacion r JOIN sisplan.poa_saldo_mes b ON b.poa_id=r.poa_id AND b.actividad_id=r.actividad_id AND b.periodo=r.origen AND b.producto_version_id=r.version_base
              JOIN sisplan.poa_version_oficial o ON o.id=b.poa_version_id JOIN sisplan.poa_producto_version v ON v.id=r.version_base
              JOIN sisplan.poa_composicion_producto cp ON cp.version_id=v.id AND cp.composicion_id=ANY(o.composiciones)
              JOIN sisplan.poa_composicion_area c ON c.id=cp.composicion_id
              CROSS JOIN LATERAL jsonb_array_elements(v.contenido->'actividades') WITH ORDINALITY a(obj,n)
              CROSS JOIN LATERAL (SELECT sisplan.meses_trasladados(a.obj->'meses',a.obj->>'regla',r.origen,r.destino,r.cantidad,b.disponible) nuevos) m
              WHERE r.id=@solicitud AND r.poa_id=@id AND r.estado='aprobada' AND b.disponible>=r.cantidad
                AND a.obj->>'id'=r.actividad_id::text AND m.nuevos IS NOT NULL
                AND r.destino BETWEEN date_trunc('month',(a.obj->>'fecha_inicio')::date)::date AND (a.obj->>'fecha_fin')::date
                AND NOT EXISTS(SELECT FROM sisplan.poa_cierre z WHERE z.poa_id=r.poa_id AND z.periodo=date_trunc('quarter',r.destino)::date)
            ), producto AS (
              INSERT INTO sisplan.poa_producto_version(id,poa_id,producto_id,numero,contenido)
              SELECT @producto,poa_id,producto_id,numero+1,jsonb_set(contenido,ARRAY['actividades',indice::text,'meses'],nuevos) FROM base RETURNING id
            ), comp AS (
              INSERT INTO sisplan.poa_composicion_area(id,poa_id,dependencia_id,estado,decision)
              SELECT @composicion,poa_id,dependencia_id,'publicada',@motivo FROM base RETURNING id
            ) SELECT b.composicion FROM base b CROSS JOIN comp CROSS JOIN producto
            """,s.Conexion,tx);
        cmd.Parameters.AddWithValue("id",id);cmd.Parameters.AddWithValue("solicitud",solicitud);cmd.Parameters.AddWithValue("motivo",motivo);
        cmd.Parameters.AddWithValue("producto",Guid.NewGuid());cmd.Parameters.AddWithValue("composicion",Guid.NewGuid());
        try {
            if(await cmd.ExecuteScalarAsync(ct) is not Guid anterior)return Results.Conflict();
            cmd.Parameters.AddWithValue("anterior",anterior);
            // La política de alcance de los miembros debe poder leer la composición recién creada.
            cmd.CommandText="""
                INSERT INTO sisplan.poa_composicion_producto(institucion_id,composicion_id,producto_id,version_id)
                SELECT cp.institucion_id,@composicion,cp.producto_id,CASE WHEN cp.version_id=r.version_base THEN @producto ELSE cp.version_id END
                FROM sisplan.poa_composicion_producto cp JOIN sisplan.poa_reprogramacion r ON r.id=@solicitud WHERE cp.composicion_id=@anterior
                """;
            if(await cmd.ExecuteNonQueryAsync(ct)==0)return Results.Conflict();
            // RF-019/RF-020: los involucrados de la versión reprogramada siguen en la nueva.
            cmd.CommandText="SELECT sisplan.trasladar_participaciones((SELECT version_base FROM sisplan.poa_reprogramacion WHERE id=@solicitud),@producto)";
            await cmd.ExecuteScalarAsync(ct);
            cmd.CommandText="""
                WITH oficial AS (INSERT INTO sisplan.poa_version_oficial(id,poa_id,numero,composiciones)
                  SELECT gen_random_uuid(),poa_id,numero+1,array_replace(composiciones,@anterior,@composicion) FROM sisplan.poa_version_oficial WHERE poa_id=@id ORDER BY numero DESC LIMIT 1 RETURNING id)
                UPDATE sisplan.poa_reprogramacion SET estado='aplicada',decisiones=decisiones || jsonb_build_object('estado','aplicada','motivo',@motivo,'fecha',clock_timestamp(),'emisor',current_setting('sisplan.emisor'),'sujeto',current_setting('sisplan.sujeto'),'versionPoa',o.id,'versionProducto',@producto)
                FROM oficial o WHERE poa_reprogramacion.id=@solicitud AND poa_reprogramacion.estado='aprobada' RETURNING o.id
                """;
            if(await cmd.ExecuteScalarAsync(ct) is not Guid version)return Results.Conflict();
            await tx.CommitAsync(ct);return Results.Ok(new {estado="aplicada",version});
        }
        catch(PostgresException e) when(e.SqlState is PostgresErrorCodes.SerializationFailure or PostgresErrorCodes.UniqueViolation){return Results.Conflict();}
    }
}
