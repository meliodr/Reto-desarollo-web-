using System.Text.Json;
using Npgsql;

namespace Sisplan.Api;

internal static class PeiEvaluacionFinal
{
    private sealed record ResultadoObjetivo(Guid Id, string? Estado, string? Balance);
    private sealed record Entrada(string? ResultadosFinales, string? Riesgos, string? LeccionesAprendidas, ResultadoObjetivo?[]? Objetivos);
    private sealed record Plan(Guid PeiId, Guid VersionId, string Nombre, int Numero, DateOnly Fin, bool Concluido, bool UltimaPublicada);
    private sealed record Objetivo(Guid Id, string Codigo, string Nombre, JsonElement Indicadores, JsonElement Riesgos);
    private sealed record Evaluacion(Guid Id, Guid VersionId, DateTime Fecha, string Emisor, string Sujeto, JsonElement Datos);

    public static void MapEvaluacionFinalPei(this RouteGroupBuilder api)
    {
        var group = api.MapGroup("/pei-versiones/{versionId:guid}/evaluacion-final");
        group.MapGet("", ReadAsync);
        group.MapPost("", CreateAsync).RequireAuthorization("EvaluarPei");
    }

    private static async Task<IResult> ReadAsync(Guid versionId, SesionInstitucional source, CancellationToken ct)
    {
        await using var tx = await source.Conexion.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead, ct);
        var plan = await ReadPlanAsync(versionId, tx, ct);
        if (plan is null) return Missing();
        var objetivos = await ObjectivesAsync(versionId, tx, ct);
        var evaluacion = await EvaluationAsync(plan.PeiId, tx, ct);
        var puedeRegistrar = source.Activa!.Rol is "AnalistaPlanificacion" or "Planificador" or "DirectorPlanificacion"
            && plan.Concluido && plan.UltimaPublicada && evaluacion is null;
        return Results.Ok(new { plan, objetivos, evaluacion, puedeRegistrar });
    }

    private static async Task<IResult> CreateAsync(Guid versionId, Entrada input, SesionInstitucional source, CancellationToken ct)
    {
        var errors = new Dictionary<string, string[]>();
        string Text(string? value, string field, string label, int max)
        {
            var normalized = value?.Trim() ?? "";
            if (normalized.Length == 0 || normalized.Length > max || normalized.Contains('\0'))
                errors[field] = [$"Completa {label} con entre 1 y {max} caracteres."];
            return normalized;
        }
        var resultados = Text(input.ResultadosFinales, "resultadosFinales", "los resultados finales", 4000);
        var riesgos = Text(input.Riesgos, "riesgos", "el balance de riesgos", 4000);
        var lecciones = Text(input.LeccionesAprendidas, "leccionesAprendidas", "las lecciones aprendidas", 4000);
        var balances = new List<object>();
        if (input.Objetivos is not { Length: > 0 and <= 1000 })
            errors["objetivos"] = ["Evalúa cada objetivo de esta versión del PEI."];
        else
            for (var i = 0; i < input.Objetivos.Length; i++)
            {
                var item = input.Objetivos[i];
                if (item is null) { errors[$"objetivos.{i}"] = ["Indica el objetivo y su balance."]; continue; }
                if (item.Estado is not ("logrado" or "pendiente" or "no_evaluable"))
                    errors[$"objetivos.{i}.estado"] = ["Distingue logrado, pendiente o no evaluable."];
                balances.Add(new { item.Id, item.Estado, balance = Text(item.Balance, $"objetivos.{i}.balance", "el balance del objetivo", 2000) });
            }
        if (errors.Count > 0) return Results.ValidationProblem(errors, statusCode: 422);

        await using var tx = await source.Conexion.BeginTransactionAsync(ct);
        if (!await PeiRepository.LockParentAsync(versionId, source.Conexion, tx, ct)) return Missing();
        var plan = await ReadPlanAsync(versionId, tx, ct);
        if (plan is null) return Missing();
        if (!plan.Concluido || !plan.UltimaPublicada)
            return Results.Problem(statusCode: 409, title: "La evaluación final requiere la última versión publicada de un PEI cuya vigencia haya concluido.");
        var objetivos = await ObjectivesAsync(versionId, tx, ct);
        var ids = input.Objetivos!.Select(o => o!.Id).ToArray();
        if (ids.Distinct().Count() != ids.Length || !ids.Order().SequenceEqual(objetivos.Select(o => o.Id).Order()))
            return Results.ValidationProblem(new Dictionary<string, string[]> {
                ["objetivos"] = ["Evalúa exactamente los objetivos de esta versión, sin omitirlos, duplicarlos ni usar los de otro plan."] }, statusCode: 422);

        var datos = JsonSerializer.Serialize(new { resultadosFinales = resultados, riesgos, leccionesAprendidas = lecciones,
            objetivos = balances, contexto = objetivos }, new JsonSerializerOptions(JsonSerializerDefaults.Web));
        await using var cmd = new NpgsqlCommand("""
            INSERT INTO sisplan.pei_evaluacion_final(pei_id,version_id,datos) VALUES (@pei,@version,@datos::jsonb)
            ON CONFLICT (pei_id) DO NOTHING RETURNING id
            """, source.Conexion, tx);
        cmd.Parameters.AddWithValue("pei", plan.PeiId); cmd.Parameters.AddWithValue("version", versionId); cmd.Parameters.AddWithValue("datos", datos);
        if (await cmd.ExecuteScalarAsync(ct) is not Guid)
            return Results.Problem(statusCode: 409, title: "El PEI ya tiene una evaluación final registrada. Consulta el resultado conservado.");
        var evaluacion = await EvaluationAsync(plan.PeiId, tx, ct);
        await tx.CommitAsync(ct);
        return Results.Created($"/api/v1/pei-versiones/{versionId}/evaluacion-final", evaluacion);
    }

    private static async Task<Plan?> ReadPlanAsync(Guid versionId, NpgsqlTransaction tx, CancellationToken ct)
    {
        await using var cmd = new NpgsqlCommand("""
            SELECT v.pei_id,v.id,v.nombre,v.numero,v.fecha_fin,v.fecha_fin<CURRENT_DATE,
                NOT EXISTS(SELECT FROM sisplan.pei_version n WHERE n.pei_id=v.pei_id AND n.estado='publicado' AND n.numero>v.numero)
            FROM sisplan.pei_version v WHERE v.id=@version AND v.estado='publicado'
            """, tx.Connection, tx);
        cmd.Parameters.AddWithValue("version", versionId);
        await using var r = await cmd.ExecuteReaderAsync(ct);
        return await r.ReadAsync(ct) ? new(r.GetGuid(0), r.GetGuid(1), r.GetString(2), r.GetInt32(3), r.GetFieldValue<DateOnly>(4), r.GetBoolean(5), r.GetBoolean(6)) : null;
    }

    private static async Task<List<Objetivo>> ObjectivesAsync(Guid versionId, NpgsqlTransaction tx, CancellationToken ct)
    {
        await using var cmd = new NpgsqlCommand("""
            SELECT o.id,o.codigo,o.nombre,
              coalesce((SELECT jsonb_agg(jsonb_build_object('id',i.id,'nombre',i.nombre,'unidad',i.unidad,'meta',i.meta,
                'medicion',(SELECT jsonb_build_object('id',m.id,'inicio',m.periodo_inicio,'fin',m.periodo_fin,
                    'valor',m.valor_calculado,'cumple',m.cumple,'evidenciaUrl',m.evidencia_url,'revisionFicha',m.revision_ficha)
                  FROM sisplan.pei_medicion_oficial m WHERE m.pei_version_id=@version AND m.indicador_id=i.id AND m.estado='validada'
                  ORDER BY m.periodo_fin DESC,m.registrada_en DESC,m.id DESC LIMIT 1)) ORDER BY i.nombre,i.id)
                FROM sisplan.indicador i WHERE i.objetivo_id=o.id),'[]')::text,
              coalesce((SELECT jsonb_agg(jsonb_build_object('id',r.id,'nombre',r.nombre,'descripcion',r.descripcion,
                'probabilidad',r.probabilidad,'impacto',r.impacto,'cerrado',r.cerrado,'mitigacion',r.accion_mitigacion)
                ORDER BY r.nombre,r.id) FROM sisplan.riesgo_estrategico r WHERE r.objetivo_id=o.id),'[]')::text
            FROM sisplan.objetivo o JOIN sisplan.eje e ON e.id=o.eje_id
            WHERE e.pei_version_id=@version AND o.activo AND (
                SELECT ev.activo FROM sisplan.eje_version ev WHERE ev.eje_id=e.id ORDER BY revision DESC LIMIT 1)
            ORDER BY o.codigo,o.id
            """, tx.Connection, tx);
        cmd.Parameters.AddWithValue("version", versionId);
        var objetivos = new List<Objetivo>();
        await using var r = await cmd.ExecuteReaderAsync(ct);
        while (await r.ReadAsync(ct)) objetivos.Add(new(r.GetGuid(0), r.GetString(1), r.GetString(2),
            JsonDocument.Parse(r.GetString(3)).RootElement.Clone(), JsonDocument.Parse(r.GetString(4)).RootElement.Clone()));
        return objetivos;
    }

    private static async Task<Evaluacion?> EvaluationAsync(Guid peiId, NpgsqlTransaction tx, CancellationToken ct)
    {
        await using var cmd = new NpgsqlCommand("SELECT id,version_id,registrada_en,emisor,sujeto,datos::text FROM sisplan.pei_evaluacion_final WHERE pei_id=@pei", tx.Connection, tx);
        cmd.Parameters.AddWithValue("pei", peiId);
        await using var r = await cmd.ExecuteReaderAsync(ct);
        return await r.ReadAsync(ct) ? new(r.GetGuid(0), r.GetGuid(1), r.GetDateTime(2), r.GetString(3), r.GetString(4), JsonDocument.Parse(r.GetString(5)).RootElement.Clone()) : null;
    }

    private static IResult Missing() => Results.Problem(statusCode: 404, title: "La versión publicada del PEI no está disponible en este ámbito.");
}
