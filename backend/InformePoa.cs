namespace Sisplan.Api;

// RF-047/RF-058: informe del POA por área e institución con la versión oficial vigente. Agrupa solo metas homogéneas
// (misma unidad y regla): las acumulativas suman aportes comparables; las de valor final usan la medición del corte y
// no se suman entre sí. El cumplimiento oficial es el verificado (RF-045), sin tope, y el semáforo es el de RF-048.
// No hay promedio global ni ponderación. RLS limita las filas al ámbito de quien consulta.
internal static class InformePoa
{
    private sealed record Row(Guid PoaId, Guid AreaId, string Area, string Producto, Guid ActividadId, string Actividad,
        string Unidad, string Regla, DateOnly Periodo, decimal Programado, decimal? Declarado, decimal Verificado);

    private sealed record Result(Row First, string Producto, decimal? Programado, decimal? Declarado, decimal? Verificado,
        decimal? Cumplimiento, string Semaforo);

    public static void MapInformePoa(this RouteGroupBuilder api) => api.MapGet("/poas/informe", ReportAsync);

    private static async Task<IResult> ReportAsync(int? anio, int? trimestre, SesionInstitucional source, CancellationToken ct)
    {
        if (anio is not (>= 1 and <= 9999))
            return Results.ValidationProblem(new Dictionary<string, string[]> { ["anio"] = ["Indica el año del POA."] }, statusCode: 422);
        if (trimestre is not (null or (>= 1 and <= 4)))
            return Results.ValidationProblem(new Dictionary<string, string[]> { ["trimestre"] = ["Indica un trimestre de 1 a 4."] }, statusCode: 422);
        var desde = new DateOnly(anio.Value, trimestre is int t ? (t - 1) * 3 + 1 : 1, 1);
        var hasta = trimestre is null ? new DateOnly(anio.Value, 12, 1) : desde.AddMonths(2);

        await using var command = source.CreateCommand("""
            WITH vigente AS (
                SELECT DISTINCT ON (ov.poa_id) ov.poa_id, ov.composiciones
                FROM sisplan.poa_version_oficial ov JOIN sisplan.poa p ON p.id = ov.poa_id
                WHERE p.anio = @anio ORDER BY ov.poa_id, ov.numero DESC
            ), actividades AS (
                SELECT v.poa_id, ca.dependencia_id, d.nombre area, pv.id version_id, pv.contenido->>'nombre' producto,
                       (a->>'id')::uuid actividad_id, a->>'nombre' actividad, a->>'unidad' unidad, a->>'regla' regla
                FROM vigente v CROSS JOIN LATERAL unnest(v.composiciones) co(id)
                JOIN sisplan.poa_composicion_area ca ON ca.id = co.id
                JOIN sisplan.dependencia d ON d.id = ca.dependencia_id
                JOIN sisplan.poa_composicion_producto cp ON cp.composicion_id = co.id
                JOIN sisplan.poa_producto_version pv ON pv.id = cp.version_id
                CROSS JOIN LATERAL jsonb_array_elements(pv.contenido->'actividades') a
            )
            SELECT a.poa_id, a.dependencia_id, a.area, a.producto, a.actividad_id, a.actividad, a.unidad, a.regla,
                   s.periodo, s.programado, e.valor, s.reconocido
            FROM actividades a
            JOIN sisplan.poa_saldo_mes s ON s.poa_id = a.poa_id AND s.producto_version_id = a.version_id AND s.actividad_id = a.actividad_id
            LEFT JOIN sisplan.poa_ejecucion e ON e.poa_id = a.poa_id AND e.actividad_id = a.actividad_id AND e.periodo = s.periodo
            WHERE s.periodo BETWEEN @desde AND @hasta
            ORDER BY a.area, a.producto, a.actividad, a.actividad_id, s.periodo
            """);
        command.Parameters.AddWithValue("anio", anio.Value);
        command.Parameters.AddWithValue("desde", desde); command.Parameters.AddWithValue("hasta", hasta);
        var rows = new List<Row>();
        await using (var reader = await command.ExecuteReaderAsync(ct))
            while (await reader.ReadAsync(ct))
                rows.Add(new Row(reader.GetGuid(0), reader.GetGuid(1), reader.GetString(2), reader.GetString(3), reader.GetGuid(4),
                    reader.GetString(5), reader.GetString(6), reader.GetString(7), reader.GetFieldValue<DateOnly>(8), reader.GetDecimal(9),
                    reader.IsDBNull(10) ? null : reader.GetDecimal(10), reader.GetDecimal(11)));

        var results = rows.GroupBy(r => (r.PoaId, r.ActividadId)).Select(g => Evaluate(g.ToList())).ToList();
        return Results.Ok(new
        {
            anio, trimestre, desde, hasta = hasta.AddMonths(1).AddDays(-1),
            areas = results.GroupBy(r => (r.First.AreaId, r.First.Area)).OrderBy(g => g.Key.Area).Select(area => new
            {
                dependenciaId = area.Key.AreaId, area = area.Key.Area,
                grupos = Groups(area, individual: true),
            }),
            institucion = new { grupos = Groups(results, individual: false) },
        });
    }

    // Resultado de una actividad en el período: suma de aportes si es acumulativa; medición del corte si es de valor final.
    private static Result Evaluate(List<Row> months)
    {
        var first = months[0];
        decimal? programado, declarado, verificado;
        if (first.Regla == "valor_final")
        {
            var corte = months[^1];
            (programado, declarado, verificado) = (corte.Programado, corte.Declarado, corte.Declarado is null ? null : corte.Verificado);
        }
        else
        {
            programado = months.Sum(m => m.Programado);
            declarado = months.Any(m => m.Declarado is not null) ? months.Sum(m => m.Declarado ?? 0) : null;
            verificado = months.Any(m => m.Declarado is not null) ? months.Sum(m => m.Verificado) : null;
        }
        decimal? cumplimiento = programado is > 0 ? Math.Round((verificado ?? 0) * 100 / programado.Value, 2) : null;
        var semaforo = cumplimiento switch { null => "no_aplica", >= 90 => "verde", >= 70 => "amarillo", _ => "rojo" };
        return new Result(first, first.Producto, programado, declarado, verificado, cumplimiento, semaforo);
    }

    private static IEnumerable<object> Groups(IEnumerable<Result> results, bool individual) =>
        results.GroupBy(r => (r.First.Unidad, r.First.Regla)).OrderBy(g => g.Key.Unidad).ThenBy(g => g.Key.Regla).Select(g =>
        {
            var acumulativa = g.Key.Regla != "valor_final";
            decimal? programado = acumulativa ? g.Sum(r => r.Programado ?? 0) : null;
            decimal? verificado = acumulativa ? g.Sum(r => r.Verificado ?? 0) : null;
            return new
            {
                unidad = g.Key.Unidad, regla = g.Key.Regla, actividades = g.Count(),
                distribucion = new
                {
                    verde = g.Count(r => r.Semaforo == "verde"), amarillo = g.Count(r => r.Semaforo == "amarillo"),
                    rojo = g.Count(r => r.Semaforo == "rojo"), noAplica = g.Count(r => r.Semaforo == "no_aplica"),
                },
                // Solo los aportes acumulativos de una misma unidad se suman; el valor final no se agrega.
                totales = acumulativa ? new
                {
                    programado, declarado = (decimal?)g.Sum(r => r.Declarado ?? 0), verificado,
                    cumplimiento = programado > 0 ? Math.Round(verificado!.Value * 100 / programado.Value, 2) : (decimal?)null,
                } : null,
                resultados = individual ? g.Select(r => (object)new
                {
                    poaId = r.First.PoaId, producto = r.Producto, actividadId = r.First.ActividadId, actividad = r.First.Actividad,
                    r.Programado, r.Declarado, r.Verificado, r.Cumplimiento, semaforo = r.Semaforo,
                }).ToList() : null,
            };
        }).ToList();
}
