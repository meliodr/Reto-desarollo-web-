using Npgsql;
using NpgsqlTypes;

namespace Sisplan.Api;

internal static partial class PoaProgramacionEndpoints
{
    private static async Task<IResult?> ApplyCompositionAsync(Plan plan, string action, Guid[]? versions, string? reason, NpgsqlTransaction tx, CancellationToken ct, Guid? selectedArea, bool areaDecision = false)
    {
        await using var cmd = new NpgsqlCommand { Connection = tx.Connection, Transaction = tx };
        cmd.Parameters.AddWithValue("id",plan.Id);
        cmd.Parameters.AddWithValue("selectedArea", NpgsqlDbType.Uuid, (object?)selectedArea ?? DBNull.Value);
        if (action == "enviar") {
            if (plan.DependenciaId is not Guid area || versions is not {Length: > 0 and <= 1000} || versions.Distinct().Count() != versions.Length)
                return FieldError("versiones","Selecciona versiones técnicas distintas de la dependencia.");
            cmd.Parameters.AddWithValue("versions",versions);
            cmd.Parameters.AddWithValue("composition",Guid.NewGuid()); cmd.Parameters.AddWithValue("area",area);
            cmd.CommandText=$"""
                INSERT INTO sisplan.poa_composicion_area(id,poa_id,dependencia_id,estado)
                SELECT @composition,@id,@area,'pendiente'
                WHERE @area IN ({AreasDelExpediente})
                  AND NOT EXISTS (SELECT FROM sisplan.poa_composicion_area
                    WHERE poa_id=@id AND dependencia_id=@area AND estado IN ('pendiente','aprobada'))
                """;
            if (await cmd.ExecuteNonQueryAsync(ct) != 1)
                return Conflict("Selecciona un área inscrita sin composición pendiente ni aprobada.");
            cmd.CommandText="""
                INSERT INTO sisplan.poa_composicion_producto(institucion_id,composicion_id,producto_id,version_id)
                SELECT v.institucion_id,@composition,v.producto_id,v.id FROM sisplan.poa_producto_version v JOIN sisplan.poa_producto_flujo f
                    ON f.producto_id=v.producto_id AND f.poa_id=v.poa_id AND f.estado='aprobado_tecnico'
                JOIN sisplan.poa_producto p ON (p.institucion_id,p.poa_id,p.id)=(v.institucion_id,v.poa_id,v.producto_id)
                WHERE v.poa_id=@id AND p.dependencia_id=@area AND v.id=ANY(@versions)
                  AND NOT EXISTS (SELECT FROM sisplan.poa_producto_version n WHERE n.producto_id=v.producto_id AND n.numero>v.numero)
                """;
            return await cmd.ExecuteNonQueryAsync(ct)==versions.Length ? null : Conflict("La selección incluye una versión que no está disponible para la dependencia de esta composición.");
        }
        if (action is "aprobar_area" or "consolidar" or "aprobar" or "publicar") {
            cmd.Parameters.AddWithValue("estadoRequerido", action == "aprobar_area" || areaDecision ? "pendiente" : "aprobada");
            cmd.CommandText = """
                SELECT EXISTS(SELECT FROM sisplan.poa_composicion_area WHERE poa_id=@id AND estado='aprobada')
                       AND NOT EXISTS (SELECT FROM sisplan.poa_composicion_area WHERE poa_id=@id AND estado='pendiente'),
                       EXISTS (
                         SELECT FROM sisplan.poa_composicion_area c
                         JOIN sisplan.poa_composicion_producto cp ON cp.composicion_id=c.id
                         JOIN sisplan.poa_producto_version v ON v.id=cp.version_id
                         LEFT JOIN sisplan.poa_producto_flujo f ON f.producto_id=v.producto_id AND f.poa_id=v.poa_id
                         WHERE c.poa_id=@id AND c.estado=@estadoRequerido AND (@selectedArea IS NULL OR c.dependencia_id=@selectedArea)
                           AND (f.estado IS DISTINCT FROM 'aprobado_tecnico' OR EXISTS (
                             SELECT FROM sisplan.poa_producto_version nueva
                             WHERE nueva.producto_id=v.producto_id AND nueva.numero > v.numero
                           ))
                       )
                """;
            await using var reader = await cmd.ExecuteReaderAsync(ct);
            await reader.ReadAsync(ct);
            if (action != "aprobar_area" && !reader.GetBoolean(0)) return Conflict("Se requiere al menos un área aprobada y ninguna decisión pendiente.");
            if (reader.GetBoolean(1)) return Conflict("Cambió una versión seleccionada. Presenta la composición revisada a la Máxima Autoridad.");
        }
        if (action=="aprobar_area" || action is "devolver" or "rechazar") {
            cmd.CommandText="UPDATE sisplan.poa_composicion_area SET estado=@estado, decision=@reason, revision=revision+1 WHERE poa_id=@id AND estado=@previo AND (@selectedArea IS NULL OR dependencia_id=@selectedArea)";
            cmd.Parameters.AddWithValue("estado",action switch {"aprobar_area"=>"aprobada","rechazar"=>"rechazada",_=>"observada"});
            cmd.Parameters.AddWithValue("previo", action == "aprobar_area" || areaDecision ? "pendiente":"aprobada");
            cmd.Parameters.AddWithValue("reason",NpgsqlDbType.Text,(object?)reason ?? DBNull.Value);
            return await cmd.ExecuteNonQueryAsync(ct)>0 ? null : Conflict("No hay una composición vigente para esta decisión.");
        }
        if(action=="publicar") {
            cmd.CommandText="""
                INSERT INTO sisplan.poa_version_oficial(id,poa_id,numero,composiciones)
                SELECT @version,@id,1,array_agg(c.id ORDER BY c.id) FROM sisplan.poa_composicion_area c
                WHERE c.poa_id=@id AND c.estado='aprobada' HAVING count(*)>0
                """;
            cmd.Parameters.AddWithValue("version",Guid.NewGuid());
            if(await cmd.ExecuteNonQueryAsync(ct)!=1) return Conflict("No se puede publicar sin versiones de producto autorizadas.");
            cmd.CommandText="UPDATE sisplan.poa_composicion_area SET estado='publicada',revision=revision+1 WHERE poa_id=@id AND estado='aprobada'";
            await cmd.ExecuteNonQueryAsync(ct);
        }
        return null;
    }
}
