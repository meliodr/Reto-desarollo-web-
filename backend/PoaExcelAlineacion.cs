using System.Text.Json;
using Npgsql;

namespace Sisplan.Api;

internal static partial class PoaProgramacionEndpoints
{
    private sealed record EstrategiaExcel(Guid VersionId, string Nombre, int Numero, JsonElement Ejes);

    private static async Task<EstrategiaExcel?> EstrategiaExcelAsync(Guid id, SesionInstitucional source, CancellationToken ct)
    {
        if (!source.Activa!.Modulos.Pei) return null;
        await using var cmd = source.CreateCommand("""
            SELECT v.id,v.nombre,v.numero,coalesce((SELECT jsonb_agg(jsonb_build_object(
                'id',e.id,'nombre',n.nombre,'activo',n.activo,'objetivos',coalesce((
                    SELECT jsonb_agg(jsonb_build_object('id',o.id,'codigo',o.codigo,'nombre',o.nombre,'activo',o.activo) ORDER BY o.codigo,o.id)
                    FROM sisplan.objetivo o WHERE o.eje_id=e.id),'[]'::jsonb)) ORDER BY e.creado_en,e.id)
                FROM sisplan.eje e CROSS JOIN LATERAL (
                    SELECT ev.nombre,ev.activo FROM sisplan.eje_version ev WHERE ev.eje_id=e.id ORDER BY ev.revision DESC LIMIT 1) n
                WHERE e.pei_version_id=v.id),'[]'::jsonb)::text
            FROM sisplan.poa p JOIN sisplan.pei_version v ON v.id=p.pei_version_id WHERE p.id=@id
            """);
        cmd.Parameters.AddWithValue("id",id);
        await using var r=await cmd.ExecuteReaderAsync(ct);
        if(!await r.ReadAsync(ct))return null;
        using var ejes=JsonDocument.Parse(r.GetString(3));
        return new(r.GetGuid(0),r.GetString(1),r.GetInt32(2),ejes.RootElement.Clone());
    }

    // Incorporación y conciliación son atómicas. Ningún parecido asigna referencias por sí solo.
    private static async Task<IResult?> AlinearFilaExcelAsync(Guid id, Guid producto, Guid version, FilaRevisada fila,
        SesionInstitucional source, NpgsqlTransaction tx, CancellationToken ct)
    {
        await using var cmd = new NpgsqlCommand("""
            INSERT INTO sisplan.poa_alineacion(poa_id,producto_id,pei_version_id,tipo,eje_id,objetivo_id,eje_declarado)
            SELECT @id,@producto,@version,'vinculo',@eje,@objetivo,eje_declarado FROM sisplan.poa_producto WHERE id=@producto
            """,source.Conexion,tx);
        cmd.Parameters.AddWithValue("id",id);cmd.Parameters.AddWithValue("producto",producto);
        cmd.Parameters.AddWithValue("version",version);cmd.Parameters.AddWithValue("eje",fila.EjeId!.Value);
        cmd.Parameters.Add(new NpgsqlParameter("objetivo",NpgsqlTypes.NpgsqlDbType.Uuid){Value=(object?)fila.ObjetivoId??DBNull.Value});
        await cmd.ExecuteNonQueryAsync(ct);
        cmd.CommandText="SELECT hallazgos::text FROM sisplan.alineacion_poa(@id) WHERE producto_id=@producto AND pendiente";
        if(await cmd.ExecuteScalarAsync(ct) is not string hallazgos)return null;
        if(source.Activa!.Rol is not ("AnalistaPlanificacion" or "Planificador" or "DirectorPlanificacion"))
            return FieldError($"fila {fila.FilaExcel}: alineacion","La referencia tiene diferencias con el eje de origen. Planificación debe revisarlas y dejar constancia antes de incorporar la matriz.");
        if(string.IsNullOrWhiteSpace(fila.MotivoAlineacion))
            return FieldError($"fila {fila.FilaExcel}: motivoAlineacion","El eje de origen difiere del seleccionado. Deja constancia de la corrección estratégica antes de incorporar.");
        cmd.Parameters.AddWithValue("hallazgos",hallazgos);cmd.Parameters.AddWithValue("motivo",fila.MotivoAlineacion.Trim());
        cmd.CommandText="""
            INSERT INTO sisplan.poa_alineacion(poa_id,producto_id,pei_version_id,tipo,eje_id,objetivo_id,eje_declarado,resolucion,hallazgos,motivo)
            SELECT @id,@producto,@version,'resolucion',@eje,@objetivo,eje_declarado,'corregido',@hallazgos::jsonb,@motivo
            FROM sisplan.poa_producto WHERE id=@producto
            """;
        await cmd.ExecuteNonQueryAsync(ct);
        return null;
    }
}
