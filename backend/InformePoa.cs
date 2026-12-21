using NpgsqlTypes;

namespace Sisplan.Api;

// RF-047/RF-058: informe del POA por área e institución con la versión oficial vigente o una publicación elegida.
// Agrupa solo metas homogéneas
// (misma unidad y regla): las acumulativas suman aportes comparables; las de valor final usan la medición del corte y
// no se suman entre sí. El cumplimiento oficial es el verificado (RF-045), sin tope, y el semáforo es el de RF-048.
// No hay promedio global ni ponderación. RLS limita las filas al ámbito de quien consulta.
internal static class InformePoa
{
    private sealed record Row(Guid PoaId, Guid AreaId, string Area, string Producto, Guid ActividadId, string Actividad,
        string Unidad, string Regla, DateOnly Periodo, decimal? Programado, decimal? Declarado, decimal Verificado,
        Guid ProductoId, string Responsable, Guid? EjeId, string? Eje, string? Estado);

    private sealed record Result(Row First, string Producto, decimal? Programado, decimal? Declarado, decimal? Verificado,
        decimal? Cumplimiento, string? Semaforo, string Estado, List<object>? DetalleMensual,
        bool SinProgramacion, bool MetaCero, bool SinDeclaracion);

    public static void MapInformePoa(this RouteGroupBuilder api) => api.MapGet("/poas/informe", ReportAsync);

    private static async Task<IResult> ReportAsync(int? anio, int? trimestre, Guid? dependenciaId, Guid? productoId,
        string? responsable, Guid? ejeId, string? semaforo, int? version, string? estado, string? agruparPor,
        SesionInstitucional source, CancellationToken ct)
    {
        if (anio is not (>= 1 and <= 9999))
            return Results.ValidationProblem(new Dictionary<string, string[]> { ["anio"] = ["Indica el año del POA."] }, statusCode: 422);
        if (trimestre is not (null or (>= 1 and <= 4)))
            return Results.ValidationProblem(new Dictionary<string, string[]> { ["trimestre"] = ["Indica un trimestre de 1 a 4."] }, statusCode: 422);
        if (semaforo is not (null or "verde" or "amarillo" or "rojo" or "no_aplica"))
            return Results.ValidationProblem(new Dictionary<string, string[]> { ["semaforo"] = ["Elige un nivel de cumplimiento válido."] }, statusCode: 422);
        if (version is <= 0)
            return Results.ValidationProblem(new Dictionary<string, string[]> { ["version"] = ["Indica una versión oficial positiva."] }, statusCode: 422);
        if (estado is not (null or "sin_programacion" or "sin_declaracion" or "sin_evidencia" or "pendiente" or "verificada" or "rechazada"))
            return Results.ValidationProblem(new Dictionary<string, string[]> { ["estado"] = ["Elige un estado de verificación válido."] }, statusCode: 422);
        if (agruparPor is not (null or "eje" or "producto" or "responsable" or "estado" or "semaforo"))
            return Results.ValidationProblem(new Dictionary<string, string[]> { ["agruparPor"] = ["Elige una agrupación válida."] }, statusCode: 422);
        if (responsable is { Length: > 255 } || responsable?.Contains('\0') == true)
            return Results.ValidationProblem(new Dictionary<string, string[]> { ["responsable"] = ["El responsable no es válido."] }, statusCode: 422);
        var desde = new DateOnly(anio.Value, trimestre is int t ? (t - 1) * 3 + 1 : 1, 1);
        var hasta = trimestre is null ? new DateOnly(anio.Value, 12, 1) : desde.AddMonths(2);

        // El expediente anual es único por institución. La última publicación no se sustituye
        // por una anterior si el área dejó de estar presente en la composición vigente.
        var versiones = new List<int>();
        int? elegida = null;
        await using (var opciones = source.CreateCommand("""
            SELECT ov.numero, sisplan.dependencia_actual() IS NULL OR EXISTS (
                SELECT FROM sisplan.poa_composicion_area ca WHERE ca.id=ANY(ov.composiciones)
                    AND ca.dependencia_id=sisplan.dependencia_actual())
            FROM sisplan.poa_version_oficial ov JOIN sisplan.poa p ON p.id=ov.poa_id
            WHERE p.anio=@anio ORDER BY ov.numero DESC
            """))
        {
            opciones.Parameters.AddWithValue("anio", anio.Value);
            await using var reader = await opciones.ExecuteReaderAsync(ct);
            var vigente = true;
            while (await reader.ReadAsync(ct))
            {
                var numero = reader.GetInt32(0);
                if (reader.GetBoolean(1))
                {
                    versiones.Add(numero);
                    if (version == numero || (version is null && vigente)) elegida = numero;
                }
                vigente = false;
            }
        }

        // La consulta vigente acumula el avance del año como siempre. Para una versión
        // explícita se exigen las dos referencias al declarar, incluso si el producto se
        // reutilizó. El saldo vigente no representa las versiones anteriores. Aplicamos
        // las mismas reglas de evidencia, cierre y regularización al avance correspondiente.
        await using var command = source.CreateCommand("""
            WITH elegida AS (
                SELECT ov.id, ov.poa_id, ov.composiciones, ov.publicada_en
                FROM sisplan.poa_version_oficial ov JOIN sisplan.poa p ON p.id = ov.poa_id
                WHERE p.anio = @anio AND ov.numero = @version
            ), actividades AS (
                SELECT v.poa_id, v.id poa_version_id, ca.dependencia_id, d.nombre area, pv.id version_id, pv.contenido->>'nombre' producto,
                       (a->>'id')::uuid actividad_id, a->>'nombre' actividad, a->>'unidad' unidad, a->>'regla' regla,
                       a->'meses' meses, pv.producto_id, a->>'responsable_sujeto' responsable,
                       al.eje_id, ev.nombre eje
                FROM elegida v CROSS JOIN LATERAL unnest(v.composiciones) co(id)
                JOIN sisplan.poa_composicion_area ca ON ca.id = co.id
                JOIN sisplan.dependencia d ON d.id = ca.dependencia_id
                JOIN sisplan.poa_composicion_producto cp ON cp.composicion_id = co.id
                JOIN sisplan.poa_producto_version pv ON pv.id = cp.version_id
                CROSS JOIN LATERAL jsonb_array_elements(pv.contenido->'actividades') a
                LEFT JOIN LATERAL (
                    SELECT x.eje_id FROM sisplan.alineacion_poa(v.poa_id) x
                    WHERE @mostrarPei AND NOT @historica AND x.producto_id=pv.producto_id
                    UNION ALL
                    (SELECT x.eje_id FROM sisplan.poa_alineacion x
                     WHERE @mostrarPei AND @historica AND x.poa_id=v.poa_id AND x.producto_id=pv.producto_id
                        AND (x.tipo='vinculo' OR x.resolucion='corregido') AND x.registrada_en<=v.publicada_en
                     ORDER BY x.registrada_en DESC,x.id DESC LIMIT 1)
                ) al ON true
                LEFT JOIN LATERAL (SELECT nombre FROM sisplan.eje_version WHERE eje_id=al.eje_id
                    AND (NOT @historica OR actualizado_en<=v.publicada_en) ORDER BY revision DESC LIMIT 1) ev ON true
                WHERE sisplan.dependencia_actual() IS NULL OR ca.dependencia_id=sisplan.dependencia_actual()
            )
            SELECT a.poa_id, a.dependencia_id, a.area, a.producto, a.actividad_id, a.actividad, a.unidad, a.regla,
                   make_date(@anio, mes.numero, 1), (a.meses->>(mes.numero-1))::numeric, e.valor,
                   CASE WHEN r.validado AND a.meses->>(mes.numero-1) IS NOT NULL THEN e.valor ELSE 0 END,
                   a.producto_id, a.responsable, a.eje_id, a.eje,
                   CASE WHEN e.id IS NULL THEN NULL WHEN r.evidencias=0 THEN 'sin_evidencia'
                        WHEN r.validado THEN 'verificada' WHEN r.rechazado THEN 'rechazada' ELSE 'pendiente' END
            FROM actividades a
            CROSS JOIN generate_series(1,12) mes(numero)
            LEFT JOIN sisplan.poa_ejecucion e ON e.poa_id = a.poa_id AND e.actividad_id = a.actividad_id AND e.periodo=make_date(@anio,mes.numero,1)
                AND (NOT @historica OR (e.poa_version_id=a.poa_version_id AND e.producto_version_id=a.version_id))
            LEFT JOIN sisplan.cierre_por_ambito c ON c.poa_id=e.poa_id AND c.periodo=date_trunc('quarter',e.periodo)::date
            LEFT JOIN LATERAL (
                SELECT bool_and(CASE WHEN c.id IS NULL THEN coalesce(h.estado,v.estado)='validada' ELSE
                    g.decision IS NOT DISTINCT FROM 'validada' OR NOT EXISTS (
                        SELECT FROM jsonb_array_elements(c.resultado->'actividades') x
                        CROSS JOIN LATERAL jsonb_array_elements(x->'detallePendiente') d
                        WHERE d->>'ejecucionId'=e.id::text AND (d->'evidencias') ? v.id::text) END) validado,
                    bool_or(g.decision='rechazada') rechazado, count(v.id) evidencias
                FROM sisplan.poa_evidencia v LEFT JOIN sisplan.poa_regularizacion g ON g.evidencia_id=v.id
                LEFT JOIN LATERAL (SELECT estado FROM sisplan.poa_revision_efectiva WHERE evidencia_id=v.id
                    ORDER BY registrada_en DESC,id DESC LIMIT 1) h ON true
                WHERE v.ejecucion_id=e.id
            ) r ON e.id IS NOT NULL
            WHERE make_date(@anio,mes.numero,1) BETWEEN @desde AND @hasta
                AND (@area IS NULL OR a.dependencia_id=@area) AND (@producto IS NULL OR a.producto_id=@producto)
                AND (@responsable IS NULL OR a.responsable=@responsable) AND (@eje IS NULL OR a.eje_id=@eje)
            ORDER BY a.area, a.producto, a.actividad, a.actividad_id, mes.numero
            """);
        command.Parameters.AddWithValue("anio", anio.Value);
        command.Parameters.AddWithValue("version", NpgsqlDbType.Integer, (object?)elegida ?? DBNull.Value);
        command.Parameters.AddWithValue("historica", version.HasValue);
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
                    reader.IsDBNull(14) ? null : reader.GetGuid(14), reader.IsDBNull(15) ? null : reader.GetString(15),
                    reader.IsDBNull(16) ? null : reader.GetString(16)));

        var results = rows.GroupBy(r => (r.PoaId, r.ActividadId)).Select(g => Evaluate(g.ToList()))
            .Where(r => (semaforo is null || r.Semaforo == semaforo) && (estado is null || r.Estado == estado)).ToList();
        return Results.Ok(new
        {
            anio, trimestre, version = elegida, versiones, desde, hasta = new DateOnly(anio.Value, hasta.Month, DateTime.DaysInMonth(anio.Value, hasta.Month)),
            areas = results.GroupBy(r => (r.First.AreaId, r.First.Area)).OrderBy(g => g.Key.Area).Select(area => new
            {
                dependenciaId = area.Key.AreaId, area = area.Key.Area,
                grupos = Groups(area, agruparPor, individual: true),
            }),
            institucion = new { grupos = Groups(results, agruparPor, individual: false) },
        });
    }

    // Resultado de una actividad en el período: suma de aportes si es acumulativa; medición del corte si es de valor final.
    private static Result Evaluate(List<Row> months)
    {
        var first = months[0];
        decimal? programado, declarado, verificado;
        string? estado;
        if (first.Regla == "valor_final")
        {
            var corte = months.LastOrDefault(m => m.Programado is not null);
            programado = corte?.Programado;
            declarado = corte?.Declarado;
            verificado = corte?.Declarado is null ? null : corte.Verificado;
            estado = corte?.Estado;
        }
        else if (first.Regla == "acumulativa")
        {
            programado = months.Any(m => m.Programado is not null) ? months.Sum(m => m.Programado ?? 0) : null;
            declarado = months.Any(m => m.Declarado is not null) ? months.Sum(m => m.Declarado ?? 0) : null;
            verificado = months.Any(m => m.Declarado is not null) ? months.Sum(m => m.Verificado) : null;
            estado = months.Any(m => m.Estado == "rechazada") ? "rechazada"
                : months.Any(m => m.Estado == "sin_evidencia") ? "sin_evidencia"
                : months.Any(m => m.Estado == "pendiente") ? "pendiente"
                : declarado.HasValue ? "verificada" : null;
        }
        else
        {
            var detalle = months.Select(m => (object)new
            {
                periodo = m.Periodo, programado = m.Programado, declarado = m.Declarado,
                verificado = m.Verificado, estado = m.Estado ?? "sin_declaracion",
            }).ToList();
            var unsupportedState = months.Any(m => m.Estado == "rechazada") ? "rechazada"
                : months.Any(m => m.Estado == "sin_evidencia") ? "sin_evidencia"
                : months.Any(m => m.Estado == "pendiente") ? "pendiente"
                : months.Any(m => m.Declarado.HasValue) ? "verificada" : null;
            var tieneProgramacion = months.Any(m => m.Programado.HasValue);
            return new Result(first, first.Producto, null, null, null, null, null,
                unsupportedState ?? (tieneProgramacion ? "sin_declaracion" : "sin_programacion"), detalle,
                !tieneProgramacion, months.Any(m => m.Programado == 0), !months.Any(m => m.Declarado.HasValue));
        }
        if (programado is > 0) verificado ??= 0;
        var cumplimiento = CumplimientoPoa.Porcentaje(verificado, programado, first.Regla);
        return new Result(first, first.Producto, programado, declarado, verificado,
            CumplimientoPoa.Presentar(cumplimiento), CumplimientoPoa.Semaforo(cumplimiento),
            estado ?? (programado.HasValue ? "sin_declaracion" : "sin_programacion"), null,
            programado is null, programado == 0, declarado is null);
    }

    private sealed record Dimension(string? Clave, string Nombre);

    private static Dimension? DimensionFor(Result result, string? agruparPor) => agruparPor switch
    {
        "eje" => new(result.First.EjeId?.ToString(), result.First.Eje ?? "Sin eje estratégico"),
        "producto" => new(result.First.ProductoId.ToString(), result.Producto),
        "responsable" => new(result.First.Responsable, result.First.Responsable),
        "estado" => new(result.Estado, result.Estado),
        "semaforo" => new(result.Semaforo, result.Semaforo ?? "Sin regla validada"),
        _ => null,
    };

    private static IEnumerable<object> Groups(IEnumerable<Result> results, string? agruparPor, bool individual) =>
        results.GroupBy(r => (Dimension: DimensionFor(r, agruparPor), r.First.Unidad, r.First.Regla))
            .OrderBy(g => g.Key.Dimension?.Nombre).ThenBy(g => g.Key.Dimension?.Clave)
            .ThenBy(g => g.Key.Unidad).ThenBy(g => g.Key.Regla).Select(g =>
        {
            var acumulativa = g.Key.Regla == "acumulativa";
            decimal? Total(Func<Result,decimal?> valor) =>
                acumulativa && g.Any(r => valor(r).HasValue) ? g.Sum(valor) : null;
            var programado = Total(r => r.Programado);
            var verificado = Total(r => r.Verificado);
            return new
            {
                dimension = g.Key.Dimension, unidad = g.Key.Unidad, regla = g.Key.Regla, actividades = g.Count(),
                distribucion = new
                {
                    verde = g.Count(r => r.Semaforo == "verde"), amarillo = g.Count(r => r.Semaforo == "amarillo"),
                    rojo = g.Count(r => r.Semaforo == "rojo"), noAplica = g.Count(r => r.Semaforo == "no_aplica"),
                    sinReglaValidada = g.Count(r => !CumplimientoPoa.TieneFormulaValidada(r.First.Regla)),
                },
                // Solo los aportes acumulativos de una misma unidad se suman; el valor final no se agrega.
                totales = acumulativa ? new
                {
                    programado, declarado = Total(r => r.Declarado), verificado,
                    cumplimiento = CumplimientoPoa.Presentar(CumplimientoPoa.Porcentaje(verificado, programado)),
                } : null,
                resultados = individual ? g.Select(r => (object)new
                {
                    poaId = r.First.PoaId, producto = r.Producto, actividadId = r.First.ActividadId, actividad = r.First.Actividad,
                    productoId = r.First.ProductoId, responsable = r.First.Responsable, ejeId = r.First.EjeId, eje = r.First.Eje,
                    regla = r.First.Regla, r.Programado, r.Declarado, r.Verificado, r.Cumplimiento, semaforo = r.Semaforo, estado = r.Estado,
                    sinProgramacion = r.SinProgramacion, metaCero = r.MetaCero, sinDeclaracion = r.SinDeclaracion,
                    sinReglaValidada = !CumplimientoPoa.TieneFormulaValidada(r.First.Regla), detalleMensual = r.DetalleMensual,
                }).ToList() : null,
            };
        }).ToList();
}
