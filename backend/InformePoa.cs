using NpgsqlTypes;

namespace Sisplan.Api;

// RF-047/RF-058: informe del POA por área e institución con la versión oficial vigente. Agrupa solo metas homogéneas
// (misma unidad y regla): las acumulativas suman aportes comparables; las de valor final usan la medición del corte y
// no se suman entre sí. El cumplimiento oficial es el verificado (RF-045), sin tope, y el semáforo es el de RF-048.
// No hay promedio global ni ponderación. RLS limita las filas al ámbito de quien consulta.
internal static class InformePoa
{
    private sealed record Row(Guid PoaId, Guid AreaId, string Area, string Producto, Guid ActividadId, string Actividad,
        string Unidad, string Regla, DateOnly Periodo, decimal? Programado, decimal? Declarado, decimal Verificado,
        Guid ProductoId, string Responsable, Guid? EjeId, string? Eje);

    private sealed record Result(Row First, string Producto, decimal? Programado, decimal? Declarado, decimal? Verificado,
        decimal? Cumplimiento, string Semaforo);

    public static void MapInformePoa(this RouteGroupBuilder api) => api.MapGet("/poas/informe", ReportAsync);

    private static async Task<IResult> ReportAsync(int? anio, int? trimestre, Guid? dependenciaId, Guid? productoId,
        string? responsable, Guid? ejeId, string? semaforo, SesionInstitucional source, CancellationToken ct)
    {
        if (anio is not (>= 1 and <= 9999))
            return Results.ValidationProblem(new Dictionary<string, string[]> { ["anio"] = ["Indica el año del POA."] }, statusCode: 422);
        if (trimestre is not (null or (>= 1 and <= 4)))
            return Results.ValidationProblem(new Dictionary<string, string[]> { ["trimestre"] = ["Indica un trimestre de 1 a 4."] }, statusCode: 422);
        if (semaforo is not (null or "verde" or "amarillo" or "rojo" or "no_aplica"))
            return Results.ValidationProblem(new Dictionary<string, string[]> { ["semaforo"] = ["Elige un nivel de cumplimiento válido."] }, statusCode: 422);
        if (responsable is { Length: > 255 } || responsable?.Contains('\0') == true)
            return Results.ValidationProblem(new Dictionary<string, string[]> { ["responsable"] = ["El responsable no es válido."] }, statusCode: 422);
        var desde = new DateOnly(anio.Value, trimestre is int t ? (t - 1) * 3 + 1 : 1, 1);
        var hasta = trimestre is null ? new DateOnly(anio.Value, 12, 1) : desde.AddMonths(2);

        await using var command = source.CreateCommand("""
            WITH vigente AS (
                SELECT DISTINCT ON (ov.poa_id) ov.poa_id, ov.composiciones
                FROM sisplan.poa_version_oficial ov JOIN sisplan.poa p ON p.id = ov.poa_id
                WHERE p.anio = @anio ORDER BY ov.poa_id, ov.numero DESC
            ), actividades AS (
                SELECT v.poa_id, ca.dependencia_id, d.nombre area, pv.id version_id, pv.contenido->>'nombre' producto,
                       (a->>'id')::uuid actividad_id, a->>'nombre' actividad, a->>'unidad' unidad, a->>'regla' regla,
                       a->'meses' meses, pv.producto_id, a->>'responsable_sujeto' responsable,
                       al.eje_id, ev.nombre eje
                FROM vigente v CROSS JOIN LATERAL unnest(v.composiciones) co(id)
                JOIN sisplan.poa_composicion_area ca ON ca.id = co.id
                JOIN sisplan.dependencia d ON d.id = ca.dependencia_id
                JOIN sisplan.poa_composicion_producto cp ON cp.composicion_id = co.id
                JOIN sisplan.poa_producto_version pv ON pv.id = cp.version_id
                CROSS JOIN LATERAL jsonb_array_elements(pv.contenido->'actividades') a
                LEFT JOIN LATERAL sisplan.alineacion_poa(v.poa_id) al ON @mostrarPei AND al.producto_id=pv.producto_id
                LEFT JOIN LATERAL (SELECT nombre FROM sisplan.eje_version WHERE eje_id=al.eje_id ORDER BY revision DESC LIMIT 1) ev ON true
            )
            SELECT a.poa_id, a.dependencia_id, a.area, a.producto, a.actividad_id, a.actividad, a.unidad, a.regla,
                   make_date(@anio, mes.numero, 1), (a.meses->>(mes.numero-1))::numeric, e.valor, coalesce(s.reconocido,0),
                   a.producto_id, a.responsable, a.eje_id, a.eje
            FROM actividades a
            CROSS JOIN generate_series(1,12) mes(numero)
            LEFT JOIN sisplan.poa_saldo_mes s ON s.poa_id = a.poa_id AND s.producto_version_id = a.version_id
                AND s.actividad_id = a.actividad_id AND s.periodo=make_date(@anio,mes.numero,1)
            LEFT JOIN sisplan.poa_ejecucion e ON e.poa_id = a.poa_id AND e.actividad_id = a.actividad_id AND e.periodo=make_date(@anio,mes.numero,1)
            WHERE make_date(@anio,mes.numero,1) BETWEEN @desde AND @hasta
                AND (@area IS NULL OR a.dependencia_id=@area) AND (@producto IS NULL OR a.producto_id=@producto)
                AND (@responsable IS NULL OR a.responsable=@responsable) AND (@eje IS NULL OR a.eje_id=@eje)
            ORDER BY a.area, a.producto, a.actividad, a.actividad_id, mes.numero
            """);
        command.Parameters.AddWithValue("anio", anio.Value);
        command.Parameters.AddWithValue("desde", desde); command.Parameters.AddWithValue("hasta", hasta);
        command.Parameters.AddWithValue("area", NpgsqlDbType.Uuid, (object?)dependenciaId ?? DBNull.Value);
        command.Parameters.AddWithValue("producto", NpgsqlDbType.Uuid, (object?)productoId ?? DBNull.Value);
        command.Parameters.AddWithValue("eje", NpgsqlDbType.Uuid, (object?)ejeId ?? DBNull.Value);
        command.Parameters.AddWithValue("responsable", NpgsqlDbType.Text, (object?)responsable ?? DBNull.Value);
        command.Parameters.AddWithValue("mostrarPei", source.Activa!.Modulos.Pei);
        var rows = new List<Row>();
        await using (var reader = await command.ExecuteReaderAsync(ct))
            while (await reader.ReadAsync(ct))
                rows.Add(new Row(reader.GetGuid(0), reader.GetGuid(1), reader.GetString(2), reader.GetString(3), reader.GetGuid(4),
                    reader.GetString(5), reader.GetString(6), reader.GetString(7), reader.GetFieldValue<DateOnly>(8), reader.IsDBNull(9) ? null : reader.GetDecimal(9),
                    reader.IsDBNull(10) ? null : reader.GetDecimal(10), reader.GetDecimal(11), reader.GetGuid(12), reader.GetString(13),
                    reader.IsDBNull(14) ? null : reader.GetGuid(14), reader.IsDBNull(15) ? null : reader.GetString(15)));

        var results = rows.GroupBy(r => (r.PoaId, r.ActividadId)).Select(g => Evaluate(g.ToList()))
            .Where(r => semaforo is null || r.Semaforo == semaforo).ToList();
        return Results.Ok(new
        {
            anio, trimestre, desde, hasta = new DateOnly(anio.Value, hasta.Month, DateTime.DaysInMonth(anio.Value, hasta.Month)),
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
            var corte = months.LastOrDefault(m => m.Programado is not null);
            programado = corte?.Programado;
            declarado = corte?.Declarado;
            verificado = corte?.Declarado is null ? null : corte.Verificado;
        }
        else
        {
            programado = months.Any(m => m.Programado is not null) ? months.Sum(m => m.Programado ?? 0) : null;
            declarado = months.Any(m => m.Declarado is not null) ? months.Sum(m => m.Declarado ?? 0) : null;
            verificado = months.Any(m => m.Declarado is not null) ? months.Sum(m => m.Verificado) : null;
        }
        if (programado is > 0) verificado ??= 0;
        decimal? cumplimiento = programado is > 0 ? Math.Round(verificado!.Value * 100 / programado.Value, 2) : null;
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
                    productoId = r.First.ProductoId, responsable = r.First.Responsable, ejeId = r.First.EjeId, eje = r.First.Eje,
                    r.Programado, r.Declarado, r.Verificado, r.Cumplimiento, semaforo = r.Semaforo,
                    sinProgramacion = r.Programado is null, metaCero = r.Programado == 0, sinDeclaracion = r.Declarado is null,
                }).ToList() : null,
            };
        }).ToList();
}
