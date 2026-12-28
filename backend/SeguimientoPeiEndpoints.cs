using System.Globalization;
using System.Text.Json;
using Npgsql;
using NpgsqlTypes;

namespace Sisplan.Api;

internal static class SeguimientoPeiEndpoints
{
    private sealed record MedicionInput(Guid IndicadorId, DateOnly? Periodo, JsonElement? Valor,
        JsonElement? Denominador, string? Unidad, string? EvidenciaUrl);
    private sealed record RevisionInput(string? Estado, string? Motivo);
    private sealed record IndicadorPublicado(string Unidad, string Frecuencia, decimal Meta, decimal? Base,
        string Sentido, string Metodo, bool Medible, DateOnly Inicio, DateOnly Fin, long Revision);
    private sealed record Resultado(decimal? Valor, decimal? Porcentaje, bool? Cumple, string? Motivo);

    public static void MapSeguimientoPei(this RouteGroupBuilder api)
    {
        var group = api.MapGroup("/pei-versiones/{versionId:guid}/seguimiento");
        group.MapGet("", ListAsync);
        group.MapGet("/aportes", (Guid versionId, Guid indicadorId, DateOnly periodo, SesionInstitucional s, CancellationToken ct) =>
            Aportes(versionId, indicadorId, periodo, null, s, ct)).RequireAuthorization("EditarPei");
        group.MapPut("/aportes", (Guid versionId, Guid indicadorId, DateOnly periodo, Aporte[] seleccion, SesionInstitucional s, CancellationToken ct) =>
            Aportes(versionId, indicadorId, periodo, seleccion, s, ct)).RequireAuthorization("EditarPei");
        group.MapPost("/mediciones", CreateAsync).RequireAuthorization("EditarPei");
        group.MapPost("/mediciones/{id:guid}/revision", ReviewAsync).RequireAuthorization("ValidarMedicionPei");
    }

    private static async Task<IResult> ListAsync(Guid versionId, SesionInstitucional source, CancellationToken ct)
    {
        await using var transaction = await source.Conexion.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead, ct);
        if (!await PublishedAsync(source.Conexion, transaction, versionId, ct))
            return MissingVersion();

        const string sql = """
            SELECT m.id, m.indicador_id, i.nombre, o.codigo, o.nombre, e.id, eje.nombre, m.periodo_inicio, m.periodo_fin,
                m.valor, m.denominador, m.valor_calculado, m.cumplimiento_porcentual, m.cumple, m.motivo_calculo,
                m.unidad, m.frecuencia, m.metodo, m.meta, m.evidencia_url, m.estado, m.motivo_revision,
                m.registrada_en, m.revisada_en, m.revision_ficha
            FROM sisplan.pei_medicion_oficial m JOIN sisplan.indicador i ON i.id=m.indicador_id
            JOIN sisplan.objetivo o ON o.id=i.objetivo_id
            JOIN sisplan.eje e ON e.id=o.eje_id
            JOIN LATERAL (SELECT nombre FROM sisplan.eje_version WHERE eje_id=e.id ORDER BY revision DESC LIMIT 1) eje ON true
            WHERE m.pei_version_id=@version ORDER BY m.periodo_inicio DESC, m.registrada_en DESC, m.id
            """;
        await using var command = new NpgsqlCommand(sql, source.Conexion, transaction);
        command.Parameters.AddWithValue("version", versionId);
        var items = new List<object>();
        await using (var reader = await command.ExecuteReaderAsync(ct))
        {
            while (await reader.ReadAsync(ct))
                items.Add(new
                {
                    Id = reader.GetGuid(0),
                    IndicadorId = reader.GetGuid(1),
                    Indicador = reader.GetString(2),
                    ObjetivoCodigo = reader.GetString(3),
                    Objetivo = reader.GetString(4),
                    EjeId = reader.GetGuid(5),
                    Eje = reader.GetString(6),
                    Inicio = reader.GetFieldValue<DateOnly>(7),
                    Fin = reader.GetFieldValue<DateOnly>(8),
                    Valor = ReadDecimal(reader, 9),
                    Denominador = ReadDecimal(reader, 10),
                    ValorCalculado = ReadDecimal(reader, 11),
                    CumplimientoPorcentual = ReadDecimal(reader, 12),
                    Cumple = reader.IsDBNull(13) ? (bool?)null : reader.GetBoolean(13),
                    MotivoCalculo = reader.IsDBNull(14) ? null : reader.GetString(14),
                    Unidad = reader.GetString(15),
                    Frecuencia = reader.GetString(16),
                    Metodo = reader.GetString(17),
                    Meta = ReadDecimal(reader, 18),
                    EvidenciaUrl = reader.GetString(19),
                    Estado = reader.GetString(20),
                    MotivoRevision = reader.IsDBNull(21) ? null : reader.GetString(21),
                    RegistradaEn = reader.GetDateTime(22),
                    RevisadaEn = reader.IsDBNull(23) ? (DateTime?)null : reader.GetDateTime(23),
                    RevisionFicha = reader.IsDBNull(24) ? (long?)null : reader.GetInt64(24),
                });
        }
        await transaction.CommitAsync(ct);
        return Results.Ok(items);
    }

    private sealed record Aporte(Guid ActividadId, decimal? MetaAporte);
    private sealed record Fuente(Guid ActividadId, string Nombre, string Unidad, decimal Meta, decimal Verificado,
        bool Seleccionada, decimal? MetaAporte);

    private static async Task<IResult> Aportes(Guid version, Guid indicador, DateOnly fecha, Aporte[]? seleccion,
        SesionInstitucional s, CancellationToken ct)
    {
        await using var tx = await s.Conexion.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead, ct);
        await using var permiso = s.CreateCommand("SELECT sisplan.rol_modulo('poa') IS NOT NULL");
        if (await permiso.ExecuteScalarAsync(ct) is not true) return Results.Forbid();
        var ficha = await FindIndicatorAsync(version, indicador, s, ct);
        if (ficha is null) return Results.NotFound();
        if (!ficha.Medible || Months(ficha.Frecuencia)==0 || fecha < ficha.Inicio || fecha > ficha.Fin)
            return FieldError("periodo", "Selecciona un período válido de un indicador medible.");
        var (inicio, fin) = Period(ficha, fecha);
        await using var cmd = s.CreateCommand("""
            WITH saldos AS MATERIALIZED (
              SELECT b.poa_id,b.producto_id,b.producto_version_id,b.actividad_id,
                     sum(b.programado) meta,sum(b.reconocido) verificado
              FROM sisplan.poa_saldo_mes b JOIN sisplan.poa p ON p.id=b.poa_id
              WHERE p.pei_version_id=@version AND b.periodo BETWEEN date_trunc('month',@inicio::timestamp)::date AND @fin
              GROUP BY b.poa_id,b.producto_id,b.producto_version_id,b.actividad_id
            )
            SELECT b.actividad_id,a->>'nombre',a->>'unidad',b.meta,b.verificado,c.id IS NOT NULL,c.meta_aporte
            FROM saldos b JOIN sisplan.poa_producto_version v ON v.id=b.producto_version_id
            CROSS JOIN LATERAL jsonb_array_elements(v.contenido->'actividades') a
            JOIN sisplan.indicador i ON i.id=@indicador
            LEFT JOIN sisplan.pei_poa_aporte c ON c.indicador_id=i.id AND c.inicio=@inicio AND c.actividad_id=(a->>'id')::uuid
            WHERE (a->>'id')::uuid=b.actividad_id AND a->>'regla'='acumulativa' AND b.meta>0
              AND EXISTS (SELECT FROM sisplan.alineacion_poa(b.poa_id) al WHERE al.producto_id=b.producto_id
                AND al.objetivo_id=i.objetivo_id AND NOT al.pendiente AND coalesce(al.resolucion,'') NOT IN ('incompatible','sin_correspondencia','inaplicable'))
            ORDER BY 2,1
            """);
        cmd.Parameters.AddWithValue("version",version); cmd.Parameters.AddWithValue("indicador",indicador);
        cmd.Parameters.AddWithValue("inicio",inicio); cmd.Parameters.AddWithValue("fin",fin);
        var filas = new List<Fuente>();
        await using (var r = await cmd.ExecuteReaderAsync(ct))
            while (await r.ReadAsync(ct)) filas.Add(new(r.GetGuid(0),r.GetString(1),r.GetString(2),r.GetDecimal(3),r.GetDecimal(4),r.GetBoolean(5),r.IsDBNull(6)?null:r.GetDecimal(6)));
        if (seleccion is not null)
        {
            var elegidas = new Dictionary<Guid,decimal?>();
            foreach (var item in seleccion)
            {
                if (item is null || !elegidas.TryAdd(item.ActividadId,item.MetaAporte) ||
                    item.MetaAporte is decimal meta && (meta<=0 || meta>=100000000000000m || decimal.Round(meta,4)!=meta) ||
                    !filas.Any(x=>x.ActividadId==item.ActividadId && (item.MetaAporte!=null || string.Equals(x.Unidad,ficha.Unidad,StringComparison.OrdinalIgnoreCase))))
                    return FieldError("seleccion","Revisa las actividades, las unidades y las metas de aporte. No repitas actividades.");
            }
            await using var guardar=s.CreateCommand("DELETE FROM sisplan.pei_poa_aporte WHERE indicador_id=@i AND inicio=@d");
            guardar.Parameters.AddWithValue("i",indicador); guardar.Parameters.AddWithValue("d",inicio);
            await guardar.ExecuteNonQueryAsync(ct);
            guardar.CommandText="INSERT INTO sisplan.pei_poa_aporte(indicador_id,inicio,actividad_id,meta_aporte) VALUES(@i,@d,@a,@m)";
            var actividad=guardar.Parameters.Add("a",NpgsqlDbType.Uuid);
            var aporte=guardar.Parameters.Add("m",NpgsqlDbType.Numeric);
            foreach (var item in seleccion)
            {
                actividad.Value=item.ActividadId; aporte.Value=(object?)item.MetaAporte??DBNull.Value;
                await guardar.ExecuteNonQueryAsync(ct);
            }
            filas=filas.Select(x=>x with {Seleccionada=elegidas.ContainsKey(x.ActividadId),MetaAporte=elegidas.GetValueOrDefault(x.ActividadId)}).ToList();
        }
        var resultado=filas.Select(x=>new { x.ActividadId,x.Nombre,x.Unidad,x.Meta,x.Verificado,x.Seleccionada,x.MetaAporte,
            aporte=!x.Seleccionada ? 0m : x.MetaAporte is decimal asignada ? decimal.Round(asignada*Math.Min(1m,x.Verificado/x.Meta),4) : x.Verificado }).ToArray();
        await tx.CommitAsync(ct);
        return Results.Ok(new {inicio,fin,actividades=resultado,total=resultado.Sum(x=>x.aporte)});
    }

    private static async Task<IResult> CreateAsync(Guid versionId, MedicionInput input, SesionInstitucional source, CancellationToken ct)
    {
        if (input.Periodo is not { } date)
            return FieldError("periodo", "Indica una fecha dentro del período de medición.");
        var errors = new Dictionary<string, string[]>();
        var value = IndicadorEndpoints.RequiredDecimal(input.Valor, "valor", errors);
        var denominator = input.Denominador is null ? null : IndicadorEndpoints.RequiredDecimal(input.Denominador, "denominador", errors);
        if (denominator < 0 || (denominator.HasValue && (value < 0 || value > denominator)))
            errors["denominador"] = ["La población debe ser mayor o igual al conteo y ambos valores deben ser no negativos."];
        var urlText = input.EvidenciaUrl?.Trim();
        if (urlText is not { Length: > 0 and <= 2048 } || urlText.Any(char.IsControl) ||
            !Uri.TryCreate(urlText, UriKind.Absolute, out var url) || url.Scheme != "https" ||
            string.IsNullOrEmpty(url.Host) || url.UserInfo.Length > 0)
            errors["evidenciaUrl"] = ["Indica una URL HTTPS válida de hasta 2.048 caracteres."];
        if (errors.Count > 0)
            return Results.ValidationProblem(errors, statusCode: 422);

        var indicator = await FindIndicatorAsync(versionId, input.IndicadorId, source, ct);
        if (indicator is null)
            return Results.Problem(statusCode: 404, title: "No se encontró el indicador en esta publicación.");
        if (!indicator.Medible || Months(indicator.Frecuencia) == 0)
            return Results.Problem(statusCode: 409, title: "El indicador publicado requiere una configuración de medición válida.");
        if (date < indicator.Inicio || date > indicator.Fin)
            return FieldError("periodo", "La fecha debe estar dentro de la vigencia del PEI.");
        if (!string.Equals(input.Unidad?.Trim(), indicator.Unidad, StringComparison.OrdinalIgnoreCase))
            return FieldError("unidad", "La unidad debe coincidir con la definida en el indicador publicado.");
        if (denominator.HasValue && (indicator.Metodo != "valor_directo" || !IsPercentage(indicator.Unidad)))
            return FieldError("denominador", "Indica la población únicamente para una proporción con unidad porcentual y método de valor directo.");

        var (start, end) = Period(indicator, date);
        var result = Evaluate(indicator, value!.Value, denominator);
        var id = Guid.NewGuid();
        await using var command = source.CreateCommand("""
            INSERT INTO sisplan.pei_medicion_oficial(id, pei_version_id, indicador_id, periodo_inicio, periodo_fin, valor,
                denominador, valor_calculado, cumplimiento_porcentual, cumple, motivo_calculo, unidad, frecuencia, metodo,
                meta, evidencia_url, revision_ficha)
            VALUES (@id,@version,@indicador,@inicio,@fin,@valor,@denominador,@calculado,@porcentaje,@cumple,@motivo,
                @unidad,@frecuencia,@metodo,@meta,@url,@revision)
            ON CONFLICT (indicador_id, periodo_inicio) WHERE estado <> 'observada' DO NOTHING
            """);
        command.Parameters.AddWithValue("id", id);
        command.Parameters.AddWithValue("version", versionId);
        command.Parameters.AddWithValue("indicador", input.IndicadorId);
        command.Parameters.AddWithValue("inicio", start);
        command.Parameters.AddWithValue("fin", end);
        command.Parameters.AddWithValue("valor", value.Value);
        command.Parameters.AddWithValue("denominador", NpgsqlDbType.Numeric, (object?)denominator ?? DBNull.Value);
        command.Parameters.AddWithValue("calculado", NpgsqlDbType.Numeric, (object?)result.Valor ?? DBNull.Value);
        command.Parameters.AddWithValue("porcentaje", NpgsqlDbType.Numeric, (object?)result.Porcentaje ?? DBNull.Value);
        command.Parameters.AddWithValue("cumple", NpgsqlDbType.Boolean, (object?)result.Cumple ?? DBNull.Value);
        command.Parameters.AddWithValue("motivo", NpgsqlDbType.Text, (object?)result.Motivo ?? DBNull.Value);
        command.Parameters.AddWithValue("unidad", indicator.Unidad);
        command.Parameters.AddWithValue("frecuencia", indicator.Frecuencia);
        command.Parameters.AddWithValue("metodo", indicator.Metodo);
        command.Parameters.AddWithValue("meta", indicator.Meta);
        command.Parameters.AddWithValue("revision", indicator.Revision);
        command.Parameters.AddWithValue("url", urlText!);
        if (await command.ExecuteNonQueryAsync(ct) == 0)
            return Results.Problem(statusCode: 409, title: "El indicador ya tiene una medición pendiente o validada para ese período.");
        return Results.Json(new { Id = id, Inicio = start, Fin = end, Estado = "pendiente" }, statusCode: 201);
    }

    private static async Task<IResult> ReviewAsync(Guid versionId, Guid id, RevisionInput input,
        SesionInstitucional source, CancellationToken ct)
    {
        if (input.Estado is not ("validada" or "observada"))
            return FieldError("estado", "Elige validar u observar la medición.");
        var reason = input.Motivo?.Trim();
        if ((input.Estado == "observada" && string.IsNullOrEmpty(reason)) || reason is { Length: > 1000 } || reason?.Contains('\0') == true)
            return FieldError("motivo", "Indica un motivo de hasta 1.000 caracteres.");
        await using var command = source.CreateCommand("""
            WITH updated AS (
                UPDATE sisplan.pei_medicion_oficial SET estado=@estado, motivo_revision=@motivo, revisada_en=clock_timestamp()
                WHERE id=@id AND pei_version_id=@version AND estado='pendiente'
                  AND (emisor,sujeto) <> (current_setting('sisplan.emisor'), current_setting('sisplan.sujeto'))
                RETURNING 1
            )
            SELECT CASE WHEN EXISTS(SELECT FROM updated) THEN 200
                WHEN NOT EXISTS(SELECT FROM sisplan.pei_medicion_oficial WHERE id=@id AND pei_version_id=@version) THEN 404
                ELSE 409 END
            """);
        command.Parameters.AddWithValue("id", id);
        command.Parameters.AddWithValue("version", versionId);
        command.Parameters.AddWithValue("estado", input.Estado);
        command.Parameters.AddWithValue("motivo", NpgsqlDbType.Text, (object?)reason ?? DBNull.Value);
        return (int)(await command.ExecuteScalarAsync(ct))! switch
        {
            200 => Results.Ok(new { Id = id, input.Estado }),
            404 => Results.Problem(statusCode: 404, title: "La medición no está disponible en esta versión."),
            _ => Results.Problem(statusCode: 409, title: "La medición ya fue revisada o pertenece al usuario activo."),
        };
    }

    private static async Task<IndicadorPublicado?> FindIndicatorAsync(Guid versionId, Guid indicatorId,
        SesionInstitucional source, CancellationToken ct)
    {
        await using var command = source.CreateCommand("""
            SELECT i.unidad, i.frecuencia, i.meta, i.linea_base, i.sentido, i.metodo_calculo,
                i.listo_para_medir AND o.activo AND eje.activo, v.fecha_inicio, v.fecha_fin, i.revision
            FROM sisplan.indicador i JOIN sisplan.objetivo o ON o.id=i.objetivo_id
            JOIN sisplan.eje e ON e.id=o.eje_id JOIN sisplan.pei_version v ON v.id=e.pei_version_id
            JOIN LATERAL (SELECT activo FROM sisplan.eje_version WHERE eje_id=e.id ORDER BY revision DESC LIMIT 1) eje ON true
            WHERE i.id=@indicador AND v.id=@version AND v.estado='publicado'
            """);
        command.Parameters.AddWithValue("indicador", indicatorId);
        command.Parameters.AddWithValue("version", versionId);
        await using var reader = await command.ExecuteReaderAsync(ct);
        if (!await reader.ReadAsync(ct))
            return null;
        return new(reader.IsDBNull(0) ? "" : reader.GetString(0), reader.IsDBNull(1) ? "" : reader.GetString(1),
            reader.IsDBNull(2) ? 0 : reader.GetDecimal(2), reader.IsDBNull(3) ? null : reader.GetDecimal(3),
            reader.IsDBNull(4) ? "" : reader.GetString(4), reader.IsDBNull(5) ? "" : reader.GetString(5),
            reader.GetBoolean(6), reader.GetFieldValue<DateOnly>(7), reader.GetFieldValue<DateOnly>(8), reader.GetInt64(9));
    }

    private static async Task<bool> PublishedAsync(NpgsqlConnection connection, NpgsqlTransaction transaction, Guid id, CancellationToken ct)
    {
        await using var command = new NpgsqlCommand("SELECT EXISTS(SELECT FROM sisplan.pei_version WHERE id=@id AND estado='publicado')",
            connection, transaction);
        command.Parameters.AddWithValue("id", id);
        return await command.ExecuteScalarAsync(ct) is true;
    }

    private static int Months(string frequency) => frequency.Trim().ToLowerInvariant() switch
    {
        "mensual" => 1,
        "trimestral" => 3,
        "semestral" => 6,
        "anual" => 12,
        _ => 0,
    };

    private static (DateOnly Start, DateOnly End) Period(IndicadorPublicado indicator, DateOnly date)
    {
        var span = Months(indicator.Frecuencia);
        var first = ((date.Month - 1) / span * span) + 1;
        var last = first + span - 1;
        var start = new DateOnly(date.Year, first, 1);
        var end = new DateOnly(date.Year, last, DateTime.DaysInMonth(date.Year, last));
        return (start < indicator.Inicio ? indicator.Inicio : start, end > indicator.Fin ? indicator.Fin : end);
    }

    private static Resultado Evaluate(IndicadorPublicado indicator, decimal value, decimal? denominator)
    {
        if (denominator == 0)
            return new(null, null, null, "Población igual a cero.");
        var calculated = indicator.Metodo switch
        {
            "variacion_absoluta" => value - indicator.Base!.Value,
            "variacion_porcentual" => (value - indicator.Base!.Value) / Math.Abs(indicator.Base.Value) * 100,
            _ => denominator.HasValue ? value / denominator.Value * 100 : value,
        };
        var meets = indicator.Sentido == "descendente" ? calculated <= indicator.Meta : calculated >= indicator.Meta;
        // Una razón avance/meta solo es comparable para un valor directo ascendente con meta positiva.
        decimal? ratio = indicator.Metodo == "valor_directo" && indicator.Sentido == "ascendente" && indicator.Meta > 0
            ? decimal.Round(calculated / indicator.Meta * 100, 4)
            : null;
        return new(decimal.Round(calculated, 4), ratio, meets,
            ratio is null && indicator.Meta == 0 ? "Meta igual a cero para el porcentaje de cumplimiento." : null);
    }

    private static bool IsPercentage(string unit) => unit.Equals("%", StringComparison.Ordinal)
        || unit.Equals("porcentaje", StringComparison.OrdinalIgnoreCase);

    private static string? ReadDecimal(NpgsqlDataReader reader, int offset) =>
        reader.IsDBNull(offset) ? null : reader.GetDecimal(offset).ToString("0.####", CultureInfo.InvariantCulture);
    private static IResult MissingVersion() => Results.Problem(statusCode: 404, title: "La versión publicada no está disponible.");
    private static IResult FieldError(string field, string message) =>
        Results.ValidationProblem(new Dictionary<string, string[]> { [field] = [message] }, statusCode: 422);
}
