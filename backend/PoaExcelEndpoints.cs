using System.Security.Cryptography;
using System.Text.Json;
using System.Text.RegularExpressions;
using Npgsql;
using NpgsqlTypes;

namespace Sisplan.Api;

internal static partial class PoaProgramacionEndpoints
{
    static readonly JsonSerializerOptions ExcelJson = new(JsonSerializerDefaults.Web);
    private sealed record CuentaExcel(string Emisor, string Sujeto, string Nombre, Guid? DependenciaId, bool Responsable);

    private static bool PeriodoExcel(string periodo, int anio) =>
        Regex.IsMatch(periodo, $@"(?<!\d){anio}(?!\d)", RegexOptions.CultureInvariant);

    private static bool DestinoDistinto(MatrizPoaExcel.Revision revision, string institucion, string area) =>
        !string.Equals(revision.Institucion.Trim(), institucion.Trim(), StringComparison.OrdinalIgnoreCase)
        || !string.Equals(revision.Area.Trim(), area.Trim(), StringComparison.OrdinalIgnoreCase);

    private static async Task<IResult> PrepararExcel(Guid id, Guid? dependenciaId, HttpRequest request,
        SesionInstitucional source, CancellationToken ct)
    {
        const int max = LimiteCarga.MaxExcel;
        if (request.ContentLength > max) return Results.StatusCode(413);
        if (request.ContentType != "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
            return Results.StatusCode(415);
        using var buffer = new MemoryStream();
        var block = new byte[32768];
        int count;
        while ((count = await request.Body.ReadAsync(block, ct)) > 0)
        {
            if (buffer.Length + count > max) return Results.StatusCode(413);
            buffer.Write(block, 0, count);
        }
        buffer.Position = 0;
        await using var tx = await source.Conexion.BeginTransactionAsync(ct);
        var (plan, error) = await LockedPlanAsync(id, request, source.Conexion, tx, ct);
        if (error is not null) return error;
        if (!Editable(plan!.Estado)) return Conflict("Solo se admite revisión de Excel en formulación.");
        if (!await VentanasFormulacion.AutorizadaAsync(source.Conexion, "poa", plan.Anio, plan.Anio, ct, tx))
            return Conflict("No hay una ventana de formulación POA autorizada para este año.");
        var destino = dependenciaId ?? (plan.MultiArea ? source.Activa!.DependenciaId : plan.DependenciaId);
        if (destino is not Guid area || !await CanUseAreaAsync(id, area, tx, ct))
            return FieldError("dependenciaId", "Selecciona un área activa del expediente en tu ámbito.");
        MatrizPoaExcel.Revision revision;
        try { revision = MatrizPoaExcel.Leer(buffer); }
        catch (Exception e) when (e is InvalidDataException or System.Xml.XmlException or InvalidOperationException or ArgumentException)
        {
            return FieldError("archivo", "Libro inválido o no compatible. Revisa la hoja Matriz POA, los encabezados y el límite de 1000 filas.");
        }
        if (!PeriodoExcel(revision.Periodo, plan.Anio))
            revision.Incidencias.Add(new(5, "período", "El año de la matriz no corresponde al expediente."));
        if (revision.Filas.Any(f => f.ReferenciasInvolucrados.Length > 200))
            return FieldError("involucrados", "Cada fila admite hasta 200 referencias.");
        var hash = Convert.ToHexString(SHA256.HashData(buffer.ToArray()));
        await using var cmd = new NpgsqlCommand("""
            INSERT INTO sisplan.poa_importacion(id,poa_id,dependencia_id,huella,revision_excel)
            VALUES (@import,@id,@area,@hash,@json)
            ON CONFLICT(poa_id,dependencia_id,huella) DO NOTHING;
            SELECT id FROM sisplan.poa_importacion WHERE poa_id=@id AND dependencia_id=@area AND huella=@hash
            """, source.Conexion, tx);
        cmd.Parameters.AddWithValue("import", Guid.NewGuid());
        cmd.Parameters.AddWithValue("id", id);
        cmd.Parameters.AddWithValue("area", area);
        cmd.Parameters.AddWithValue("hash", hash);
        cmd.Parameters.AddWithValue("json", NpgsqlDbType.Jsonb, JsonSerializer.Serialize(revision, ExcelJson));
        var carga = (Guid)(await cmd.ExecuteScalarAsync(ct))!;
        await tx.CommitAsync(ct);
        return await LeerRevisionExcel(id, area, carga, source, ct);
    }

    private static Task<IResult> RevisionesExcel(Guid id, Guid? dependenciaId, SesionInstitucional source, CancellationToken ct) =>
        LeerRevisionExcel(id, dependenciaId, null, source, ct);

    private static async Task<IResult> LeerRevisionExcel(Guid id, Guid? dependenciaId, Guid? importacion,
        SesionInstitucional source, CancellationToken ct)
    {
        await using var cmd = source.CreateCommand("""
            SELECT i.id,i.revision_excel::text,i.confirmada_en IS NOT NULL,i.dependencia_id,d.nombre
            FROM sisplan.poa_importacion i JOIN sisplan.dependencia d ON d.id=i.dependencia_id
            JOIN sisplan.poa p ON p.id=i.poa_id
            WHERE i.poa_id=@id AND (@carga IS NULL OR i.id=@carga) AND d.activa
              AND i.dependencia_id=coalesce(@area,sisplan.dependencia_actual(),p.dependencia_id)
              AND (i.dependencia_id=p.dependencia_id OR EXISTS(SELECT FROM sisplan.poa_area_formulacion a
                  WHERE a.poa_id=i.poa_id AND a.dependencia_id=i.dependencia_id))
            ORDER BY i.creada_en DESC,i.id LIMIT 1
            """);
        cmd.Parameters.AddWithValue("id", id);
        cmd.Parameters.AddWithValue("area", NpgsqlDbType.Uuid, (object?)dependenciaId ?? DBNull.Value);
        cmd.Parameters.AddWithValue("carga", NpgsqlDbType.Uuid, (object?)importacion ?? DBNull.Value);
        Guid carga, area;
        bool confirmada;
        string nombre;
        MatrizPoaExcel.Revision revision;
        await using (var reader = await cmd.ExecuteReaderAsync(ct))
        {
            if (!await reader.ReadAsync(ct)) return Results.NoContent();
            carga = reader.GetGuid(0);
            revision = JsonSerializer.Deserialize<MatrizPoaExcel.Revision>(reader.GetString(1), ExcelJson)!;
            confirmada = reader.GetBoolean(2);
            area = reader.GetGuid(3);
            nombre = reader.GetString(4);
        }
        // Se recalculan las correspondencias al reabrir. Ninguna coincidencia asigna permisos.
        cmd.Parameters.Clear();
        cmd.Parameters.AddWithValue("area", area);
        cmd.CommandText = """
            SELECT e.emisor,e.sujeto,e.nombre,e.dependencia_id,r.sujeto IS NOT NULL
            FROM sisplan.empleados_poa() e
            LEFT JOIN sisplan.responsables_poa(@area) r USING(emisor,sujeto)
            LEFT JOIN sisplan.involucrados_poa() i USING(emisor,sujeto)
            WHERE r.sujeto IS NOT NULL OR i.sujeto IS NOT NULL ORDER BY e.nombre,e.emisor,e.sujeto;
            SELECT codigo,nombre FROM sisplan.unidad_medida WHERE institucion_id=sisplan.institucion_actual() AND activa;
            """;
        var cuentas = new List<CuentaExcel>();
        var unidades = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        await using (var r = await cmd.ExecuteReaderAsync(ct))
        {
            while (await r.ReadAsync(ct))
                cuentas.Add(new(r.GetString(0), r.GetString(1), r.GetString(2), r.IsDBNull(3) ? null : r.GetGuid(3), r.GetBoolean(4)));
            await r.NextResultAsync(ct);
            while (await r.ReadAsync(ct)) { unidades.Add(r.GetString(0)); unidades.Add(r.GetString(1)); }
        }
        var requiereMotivoDestino = DestinoDistinto(revision, source.Activa!.Nombre, nombre);
        if (requiereMotivoDestino)
            revision.Incidencias.Add(new(7, "destino", "El encabezado difiere del destino. Revisa la institución y el área antes de confirmar."));
        var coincidencias = cuentas.GroupBy(c => (c.Responsable, c.Nombre.Trim().ToUpperInvariant()))
            .ToDictionary(g => g.Key, g => g.Count());
        void RevisarCuenta(int fila, string original, bool responsable)
        {
            var cantidad = coincidencias.GetValueOrDefault((responsable, original.Trim().ToUpperInvariant()));
            var causa = cantidad switch
            {
                0 => "Sin coincidencia exacta. Verifica el texto y selecciona una cuenta vigente.",
                1 => "Verifica la coincidencia y selecciona expresamente la cuenta.",
                _ => "Hay varias cuentas con ese nombre. Comprueba el identificador y la unidad."
            };
            revision.Incidencias.Add(new(fila, responsable ? "responsable" : "involucrados", $"{original} · {causa}"));
        }
        foreach (var fila in revision.Filas)
        {
            RevisarCuenta(fila.FilaExcel, fila.Responsable, true);
            foreach (var persona in fila.ReferenciasInvolucrados) RevisarCuenta(fila.FilaExcel, persona, false);
            if (!unidades.Contains(fila.Unidad))
                revision.Incidencias.Add(new(fila.FilaExcel, "unidad", "Busca la unidad correspondiente en el catálogo activo."));
        }
        return Results.Ok(new { id = carga, confirmada, dependenciaId = area, institucionDestino = source.Activa.Nombre,
            areaDestino = nombre, requiereMotivoDestino, cuentas, revision, estrategia = await EstrategiaExcelAsync(id, source, ct) });
    }
}
