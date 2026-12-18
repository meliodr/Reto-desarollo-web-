using System.Text.Json;
using System.Text.Json.Nodes;
using Npgsql;

namespace Sisplan.Api;

// RF-041: historial de un producto. La ejecución se consulta por período con la programación aplicable (la versión del
// producto vigente al declarar el resultado; sin resultado, la última versión que entró en un POA oficial, que un descarte
// conserva), los resultados declarados y verificados, explicaciones, evidencias y evaluaciones trimestrales. La
// planificación se muestra aparte: versiones, diferencias entre versiones consecutivas y decisiones de los expedientes,
// con fechas y autores.
internal static partial class PoaProgramacionEndpoints
{
    private static readonly string[] ComparedFields = ["nombre", "meta", "unidad", "regla", "fecha_inicio", "fecha_fin", "responsable_sujeto"];

    internal static void MapHistorialProducto(RouteGroupBuilder plans) =>
        plans.MapGet("/productos/{producto:guid}/historial", ProductHistoryAsync);

    private static async Task<IResult> ProductHistoryAsync(Guid id, Guid producto, SesionInstitucional source, CancellationToken ct)
    {
        string? nombre;
        await using (var exists = source.CreateCommand("SELECT nombre FROM sisplan.poa_producto WHERE id=@producto AND poa_id=@id"))
        {
            exists.Parameters.AddWithValue("id", id); exists.Parameters.AddWithValue("producto", producto);
            nombre = await exists.ExecuteScalarAsync(ct) as string;
        }
        if (nombre is null) return Results.Problem(statusCode: 404, title: "El producto no está disponible en este ámbito.");

        await using var command = source.CreateCommand(string.Join(";\n", ExecutionHistorySql, PlanningHistorySql,
            DecisionsSql, EvaluationsSql, ReviewsSql));
        command.Parameters.AddWithValue("id", id); command.Parameters.AddWithValue("producto", producto);
        await using var reader = await command.ExecuteReaderAsync(ct);
        var periodos = await ReadJsonRowsAsync(reader, ct);
        await reader.NextResultAsync(ct);
        var versiones = await ReadJsonRowsAsync(reader, ct);
        await reader.NextResultAsync(ct);
        var decisiones = await ReadJsonRowsAsync(reader, ct);
        await reader.NextResultAsync(ct);
        var evaluaciones = await ReadJsonRowsAsync(reader, ct);
        await reader.NextResultAsync(ct);
        var revisiones = await ReadJsonRowsAsync(reader, ct);

        return Results.Ok(new
        {
            productoId = producto, producto = nombre,
            ejecucion = new { periodos, evaluaciones },
            planificacion = new { versiones, diferencias = VersionDifferences(versiones), decisiones, revisiones },
        });
    }

    private static async Task<List<JsonNode>> ReadJsonRowsAsync(NpgsqlDataReader reader, CancellationToken ct)
    {
        var rows = new List<JsonNode>();
        while (await reader.ReadAsync(ct)) rows.Add(JsonNode.Parse(reader.GetString(0))!);
        return rows;
    }

    // Diferencias entre versiones consecutivas del producto, actividad por actividad.
    private static List<object> VersionDifferences(List<JsonNode> versions)
    {
        var result = new List<object>();
        for (var i = 1; i < versions.Count; i++)
        {
            var before = Activities(versions[i - 1]); var after = Activities(versions[i]);
            var changes = new List<object>();
            foreach (var (key, activity) in after.Where(a => !before.ContainsKey(a.Key)))
                changes.Add(new { actividadId = key, actividad = (string?)activity["nombre"], cambio = "agregada" });
            foreach (var (key, activity) in before.Where(a => !after.ContainsKey(a.Key)))
                changes.Add(new { actividadId = key, actividad = (string?)activity["nombre"], cambio = "excluida" });
            foreach (var (key, activity) in after.Where(a => before.ContainsKey(a.Key)))
            {
                var old = before[key];
                var fields = ComparedFields.Where(f => !JsonNode.DeepEquals(old[f], activity[f]))
                    .Select(f => new { campo = f == "responsable_sujeto" ? "responsable" : f, antes = old[f]?.DeepClone(), despues = activity[f]?.DeepClone() })
                    .ToList<object>();
                var oldMonths = old["meses"]?.AsArray(); var newMonths = activity["meses"]?.AsArray();
                for (var m = 0; m < 12; m++)
                    if (!JsonNode.DeepEquals(oldMonths?[m], newMonths?[m]))
                        fields.Add(new { campo = $"mes {m + 1}", antes = oldMonths?[m]?.DeepClone(), despues = newMonths?[m]?.DeepClone() });
                if (fields.Count > 0) changes.Add(new { actividadId = key, actividad = (string?)activity["nombre"], cambio = "modificada", campos = fields });
            }
            if ((string?)versions[i - 1]["nombre"] != (string?)versions[i]["nombre"])
                changes.Add(new { campo = "nombre del producto", antes = (string?)versions[i - 1]["nombre"], despues = (string?)versions[i]["nombre"], cambio = "renombrado" });
            result.Add(new { desde = (int?)versions[i - 1]["numero"], hasta = (int?)versions[i]["numero"], fecha = versions[i]["aprobadaEn"]?.DeepClone(),
                autor = versions[i]["autor"]?.DeepClone(), cambios = changes });
        }
        return result;
    }

    private static Dictionary<string, JsonNode> Activities(JsonNode version) =>
        (version["actividades"]?.AsArray() ?? []).Where(a => a is not null)
            .ToDictionary(a => (string)a!["id"]!, a => a!);

    private const string ExecutionHistorySql = """
        WITH plan AS (SELECT id, anio FROM sisplan.poa WHERE id=@id),
        versiones AS (
            SELECT pv.id, pv.numero, pv.contenido, (SELECT min(ov.numero) FROM sisplan.poa_version_oficial ov
                JOIN sisplan.poa_composicion_producto cp ON cp.composicion_id=ANY(ov.composiciones) AND cp.version_id=pv.id
                WHERE ov.poa_id=@id) poa_numero
            FROM sisplan.poa_producto_version pv WHERE pv.poa_id=@id AND pv.producto_id=@producto
        ), ultima AS (
            SELECT * FROM versiones WHERE poa_numero IS NOT NULL ORDER BY numero DESC LIMIT 1
        ), programadas AS (
            SELECT make_date(plan.anio, n, 1) periodo, u.poa_numero, u.numero producto_numero, (a->>'id')::uuid actividad_id,
                   a->>'nombre' actividad, a->>'unidad' unidad, a->>'regla' regla, (a->'meses'->>(n-1))::numeric programado
            FROM plan CROSS JOIN ultima u CROSS JOIN LATERAL jsonb_array_elements(u.contenido->'actividades') a
            CROSS JOIN generate_series(1, 12) n
        ), ejecutadas AS (
            SELECT e.* FROM sisplan.poa_ejecucion e JOIN sisplan.poa_actividad a ON a.id=e.actividad_id AND a.producto_id=@producto
            WHERE e.poa_id=@id
        ), filas AS (
            SELECT coalesce(p.periodo, e.periodo) periodo, coalesce(p.actividad_id, e.actividad_id) actividad_id,
                   CASE WHEN d.version_id IS NULL THEN p.poa_numero ELSE (SELECT ov.numero FROM sisplan.poa_version_oficial ov WHERE ov.id=e.poa_version_id) END poa_numero,
                   CASE WHEN d.version_id IS NULL THEN p.producto_numero ELSE d.numero END producto_numero,
                   coalesce(d.actividad->>'nombre', p.actividad) actividad, coalesce(d.actividad->>'unidad', p.unidad) unidad,
                   coalesce(d.actividad->>'regla', p.regla) regla,
                   CASE WHEN d.version_id IS NULL THEN p.programado
                        ELSE (d.actividad->'meses'->>(extract(month FROM e.periodo)::int-1))::numeric END programado,
                   e.id ejecucion_id, e.valor, e.resultado, e.desviacion, e.consecuencia, e.accion_correctiva, e.emisor, e.sujeto, e.registrada_en
            FROM programadas p FULL JOIN ejecutadas e ON e.actividad_id=p.actividad_id AND e.periodo=p.periodo
            -- Con resultado declarado rige la versión del producto vigente al declararlo.
            LEFT JOIN LATERAL (SELECT v.id version_id, v.numero, x actividad FROM versiones v
                CROSS JOIN LATERAL jsonb_array_elements(v.contenido->'actividades') x
                WHERE v.id=e.producto_version_id AND x->>'id'=e.actividad_id::text) d ON true
            WHERE e.id IS NOT NULL OR p.programado IS NOT NULL
        )
        SELECT jsonb_build_object(
            'periodo', f.periodo, 'actividadId', f.actividad_id, 'actividad', coalesce(f.actividad, w.nombre),
            'unidad', coalesce(f.unidad, w.unidad), 'regla', coalesce(f.regla, w.regla),
            'versionPoa', f.poa_numero, 'versionProducto', f.producto_numero, 'programado', f.programado,
            'declarado', f.valor, 'verificado', CASE WHEN f.ejecucion_id IS NULL THEN NULL WHEN r.validado THEN f.valor ELSE 0 END,
            'situacion', CASE
                WHEN f.ejecucion_id IS NULL AND coalesce(f.programado, 0) = 0 THEN 'sin_programacion'
                WHEN f.ejecucion_id IS NULL AND f.periodo + interval '1 month' > current_date THEN 'por_ejecutar'
                WHEN f.ejecucion_id IS NULL THEN 'programada_sin_ejecucion'
                WHEN coalesce(f.programado, 0) = 0 THEN 'ejecucion_sin_programacion'
                WHEN f.valor >= f.programado THEN 'completada' ELSE 'parcial' END,
            'verificacion', CASE WHEN f.ejecucion_id IS NULL THEN NULL WHEN r.evidencias = 0 THEN 'sin_evidencia' WHEN r.validado THEN 'verificada'
                WHEN r.rechazado THEN 'rechazada' ELSE 'pendiente' END,
            'explicacion', CASE WHEN f.ejecucion_id IS NOT NULL THEN jsonb_build_object('resultado', f.resultado,
                'desviacion', f.desviacion, 'consecuencia', f.consecuencia, 'accionCorrectiva', f.accion_correctiva) END,
            'evidencias', coalesce((SELECT jsonb_agg(jsonb_build_object('id', v.id, 'version', v.version, 'tipo', v.tipo,
                    'referencia', v.referencia, 'estado', coalesce((SELECT h.estado FROM sisplan.poa_revision_efectiva h
                    WHERE h.evidencia_id=v.id ORDER BY h.registrada_en DESC, h.id DESC LIMIT 1), v.estado),
                    'autor', v.autor_sujeto, 'fecha', v.registrada_en) ORDER BY v.version)
                FROM sisplan.poa_evidencia v WHERE v.ejecucion_id=f.ejecucion_id), '[]'::jsonb),
            'autor', CASE WHEN f.ejecucion_id IS NOT NULL THEN jsonb_build_object('emisor', f.emisor, 'sujeto', f.sujeto) END,
            'registradaEn', f.registrada_en)::text
        FROM filas f
        LEFT JOIN sisplan.poa_actividad w ON w.id=f.actividad_id
        LEFT JOIN sisplan.cierre_por_ambito c ON c.poa_id=@id AND c.periodo=date_trunc('quarter', f.periodo)::date
        CROSS JOIN LATERAL (
            SELECT coalesce(bool_and(CASE WHEN c.id IS NULL THEN coalesce(h.estado, v.estado)='validada' ELSE
                       g.decision IS NOT DISTINCT FROM 'validada' OR NOT EXISTS (SELECT FROM jsonb_array_elements(c.resultado->'actividades') x
                       CROSS JOIN LATERAL jsonb_array_elements(x->'detallePendiente') d
                       WHERE d->>'ejecucionId'=f.ejecucion_id::text AND (d->'evidencias') ? v.id::text) END), false) validado,
                   coalesce(bool_or(g.decision='rechazada'), false) rechazado, count(v.id) evidencias
            FROM sisplan.poa_evidencia v LEFT JOIN sisplan.poa_regularizacion g ON g.evidencia_id=v.id
            LEFT JOIN LATERAL (SELECT estado FROM sisplan.poa_revision_efectiva WHERE evidencia_id=v.id ORDER BY registrada_en DESC, id DESC LIMIT 1) h ON true
            WHERE v.ejecucion_id=f.ejecucion_id) r
        ORDER BY f.periodo, coalesce(f.actividad, w.nombre), f.actividad_id
        """;

    private const string PlanningHistorySql = """
        SELECT jsonb_build_object('id', pv.id, 'numero', pv.numero, 'nombre', pv.contenido->>'nombre',
            'aprobadaEn', pv.aprobada_en, 'autor', jsonb_build_object('emisor', pv.emisor, 'sujeto', pv.sujeto),
            'versionesPoa', coalesce((SELECT jsonb_agg(ov.numero ORDER BY ov.numero) FROM sisplan.poa_version_oficial ov
                WHERE ov.poa_id=pv.poa_id AND EXISTS (SELECT FROM sisplan.poa_composicion_producto cp
                    WHERE cp.composicion_id=ANY(ov.composiciones) AND cp.version_id=pv.id)), '[]'::jsonb),
            'actividades', coalesce(pv.contenido->'actividades', '[]'::jsonb))::text
        FROM sisplan.poa_producto_version pv WHERE pv.poa_id=@id AND pv.producto_id=@producto ORDER BY pv.numero
        """;

    private const string ReviewsSql = """
        SELECT jsonb_build_object('revision', r.revision, 'anterior', r.anterior, 'estado', r.estado,
            'fecha', r.fecha, 'motivo', r.motivo, 'autor', jsonb_build_object('emisor', r.emisor, 'sujeto', r.sujeto),
            'versionId', v.id, 'version', v.numero)::text
        FROM sisplan.poa_revision_producto r
        LEFT JOIN sisplan.poa_producto_version v ON r.estado='aprobado_tecnico' AND v.numero=1
            AND v.producto_id=r.producto_id AND v.poa_id=r.poa_id AND v.institucion_id=r.institucion_id
        WHERE r.poa_id=@id AND r.producto_id=@producto ORDER BY r.auditoria_id
        """;

    private const string DecisionsSql = """
        SELECT jsonb_build_object('expediente', t.tipo, 'id', t.id, 'estado', t.estado, 'motivo', t.motivo,
            'solicitante', jsonb_build_object('emisor', t.emisor, 'sujeto', t.sujeto), 'presentadaEn', t.fecha,
            'decisiones', t.decisiones)::text
        FROM (
            SELECT 'modificacion' tipo, id, estado, justificacion motivo, emisor, sujeto, presentada_en fecha, decisiones
            FROM sisplan.poa_modificacion WHERE poa_id=@id AND producto_id=@producto
            UNION ALL
            SELECT 'reprogramacion', id, estado, motivo, emisor, sujeto, fecha, decisiones
            FROM sisplan.poa_reprogramacion WHERE poa_id=@id AND producto_id=@producto
            UNION ALL
            SELECT 'descarte', id, estado, motivo, emisor, sujeto, presentada_en, decisiones
            FROM sisplan.poa_descarte WHERE poa_id=@id AND producto_id=@producto
        ) t ORDER BY t.fecha, t.id
        """;

    private const string EvaluationsSql = """
        SELECT jsonb_build_object('trimestre', c.periodo, 'cierreId', c.id, 'registradoEn', c.registrado_en,
            'autor', jsonb_build_object('emisor', c.emisor, 'sujeto', c.sujeto),
            'actividades', coalesce((SELECT jsonb_agg(x ORDER BY x->>'actividadId') FROM jsonb_array_elements(c.resultado->'actividades') x
                WHERE (x->>'actividadId')::uuid IN (SELECT a.id FROM sisplan.poa_actividad a WHERE a.producto_id=@producto)), '[]'::jsonb))::text
        FROM sisplan.cierre_por_ambito c WHERE c.poa_id=@id ORDER BY c.periodo
        """;
}
