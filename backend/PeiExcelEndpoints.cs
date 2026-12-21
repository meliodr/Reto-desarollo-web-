using System.Security.Cryptography;
using System.Text.Json;
using Npgsql;

namespace Sisplan.Api;

internal static class PeiExcelEndpoints
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private sealed record Objetivo(int Fila, string Eje, string Codigo, string Nombre, string Resultado, string Indicador, string Linea);
    private sealed record Incidencia(int Fila, string Campo, string Causa);
    private sealed record Revision(List<Objetivo> Objetivos, List<Incidencia> Incidencias);
    private sealed record Confirmacion(List<Objetivo>? Objetivos);

    public static void MapPeiExcel(this RouteGroupBuilder api)
    {
        api.MapPost("/peis/{id:guid}/excel", Importar).WithMetadata(LimiteCarga.Excel).RequireAuthorization("EditarPei");
        api.MapGet("/peis/{id:guid}/excel", Consultar);
        api.MapPost("/peis/{id:guid}/excel/{importacion:guid}/confirmar", Confirmar).WithMetadata(LimiteCarga.Excel).RequireAuthorization("EditarPei");
    }

    private static async Task<IResult> Importar(Guid id, HttpRequest request, SesionInstitucional source, CancellationToken ct)
    {
        if (!await VentanasFormulacion.AutorizadaPeiAsync(source.Conexion, id, ct))
            return Results.Conflict("No hay una ventana de formulación PEI autorizada que cubra esta vigencia.");
        const int max = LimiteCarga.MaxExcel;
        if (request.ContentLength > max) return Results.StatusCode(413);
        if (request.ContentType != "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") return Results.StatusCode(415);
        using var file = new MemoryStream(); var block = new byte[32768]; int count;
        while ((count = await request.Body.ReadAsync(block, ct)) > 0) { if (file.Length + count > max) return Results.StatusCode(413); file.Write(block, 0, count); }
        file.Position = 0;
        Revision revision;
        try { revision = Leer(file); }
        catch (Exception e) when (e is InvalidDataException or System.Xml.XmlException or InvalidOperationException or ArgumentException)
        { return Results.ValidationProblem(new Dictionary<string, string[]> { ["archivo"] = ["Libro inválido. Se requieren los encabezados Eje, Objetivos, Resultados esperados, Indicadores y Línea de Acción."] }); }
        var hash = Convert.ToHexString(SHA256.HashData(file.ToArray()));
        await using var tx = await source.Conexion.BeginTransactionAsync(ct);
        var parent = await EjeRepository.LockCurrentPeiVersionAsync(id, source.Conexion, tx, ct);
        if (parent is null) return Results.NotFound();
        if (!await VentanasFormulacion.AutorizadaPeiAsync(source.Conexion, id, ct, tx))
            return Results.Conflict("No hay una ventana de formulación PEI autorizada que cubra esta vigencia.");
        if (!PeiEstados.Editable(parent.Value.State)) return Results.Conflict("El PEI no está en formulación.");
        var json = JsonSerializer.Serialize(revision, Json);
        await using var cmd = new NpgsqlCommand("INSERT INTO sisplan.pei_importacion(id,pei_id,huella,revision_excel) VALUES(@c,@p,@h,@j::jsonb) ON CONFLICT(pei_id,huella) DO NOTHING; SELECT id, revision_excel::text, confirmada_en IS NOT NULL FROM sisplan.pei_importacion WHERE pei_id=@p AND huella=@h", source.Conexion, tx);
        cmd.Parameters.AddWithValue("c", Guid.NewGuid()); cmd.Parameters.AddWithValue("p", id); cmd.Parameters.AddWithValue("h", hash); cmd.Parameters.AddWithValue("j", json);
        await using var r = await cmd.ExecuteReaderAsync(ct); await r.ReadAsync(ct);
        var result = new { id = r.GetGuid(0), revision = JsonSerializer.Deserialize<Revision>(r.GetString(1), Json), confirmada = r.GetBoolean(2) };
        await r.DisposeAsync(); await tx.CommitAsync(ct); return Results.Ok(result);
    }

    private static Revision Leer(Stream stream)
    {
        var (rows, merges) = MatrizPoaExcel.LeerHoja(stream, "Hoja1");
        string V(int n, string col) => rows.TryGetValue(n, out var cells) ? cells.GetValueOrDefault(col, "") : "";
        var headers = new[] { V(3,"A"), V(3,"B"), V(3,"C"), V(3,"D"), V(3,"E") };
        if (!headers[0].Contains("Eje", StringComparison.OrdinalIgnoreCase) || !headers[1].Contains("Objetiv", StringComparison.OrdinalIgnoreCase) || !headers[2].Contains("Resultado", StringComparison.OrdinalIgnoreCase) || !headers[3].Contains("Indicador", StringComparison.OrdinalIgnoreCase) || !headers[4].Contains("Acción", StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException("Encabezados incompatibles.");
        var merged = merges.Where(m => System.Text.RegularExpressions.Regex.IsMatch(m, @"^A\d+:A\d+$"))
            .Select(m => { var p=m[1..].Split(":A"); return (Start:int.Parse(p[0]), End:int.Parse(p[1])); }).ToArray();
        var items = new List<Objetivo>(); var errors = new List<Incidencia>(); var eje = "";
        foreach (var n in rows.Keys.Where(n => n >= 4)) {
            if (V(n,"A").Length > 0) eje = V(n,"A");
            else if (!merged.Any(m => n >= m.Start && n <= m.End)) eje = "";
            var o = new Objetivo(n,eje,V(n,"B").Split('.',2)[0].Trim(),V(n,"B"),V(n,"C"),V(n,"D"),V(n,"E"));
            items.Add(o);
            if (o.Eje.Length == 0) errors.Add(new(n,"eje","No se pudo identificar el eje de esta fila."));
            if (new[]{o.Nombre,o.Resultado,o.Indicador,o.Linea}.Any(string.IsNullOrWhiteSpace)) errors.Add(new(n,"contenido","Objetivo, resultado, indicador y línea de acción son obligatorios."));
        }
        if (items.Count == 0) throw new InvalidDataException("No hay objetivos para revisar.");
        foreach (var group in items.Where(x=>x.Codigo.Length>0).GroupBy(x=>x.Eje+"/"+x.Codigo).Where(x=>x.Count()>1)) foreach(var o in group) errors.Add(new(o.Fila,"código","Numeración duplicada en las filas "+string.Join(", ",group.Select(x=>x.Fila))));
        return new(items,errors);
    }

    private static async Task<IResult> Consultar(Guid id, SesionInstitucional source, CancellationToken ct)
    {
        await using var cmd = source.CreateCommand("SELECT id,revision_excel::text,confirmada_en IS NOT NULL FROM sisplan.pei_importacion WHERE pei_id=@p ORDER BY creada_en DESC LIMIT 1"); cmd.Parameters.AddWithValue("p",id);
        await using var r=await cmd.ExecuteReaderAsync(ct); if(!await r.ReadAsync(ct)) return Results.NoContent();
        return Results.Ok(new { id=r.GetGuid(0), revision=JsonSerializer.Deserialize<Revision>(r.GetString(1),Json), confirmada=r.GetBoolean(2) });
    }

    private static async Task<IResult> Confirmar(Guid id, Guid importacion, Confirmacion input, SesionInstitucional source, CancellationToken ct)
    {
        await using var tx=await source.Conexion.BeginTransactionAsync(ct);
        var parent=await EjeRepository.LockCurrentPeiVersionAsync(id,source.Conexion,tx,ct);
        if (parent is null) return Results.NotFound(); if (!PeiEstados.Editable(parent.Value.State)) return Results.Conflict("El PEI no está en formulación.");
        if (!await VentanasFormulacion.AutorizadaPeiAsync(source.Conexion, id, ct, tx))
            return Results.Conflict("No hay una ventana de formulación PEI autorizada que cubra esta vigencia.");
        await using var cmd=new NpgsqlCommand("SELECT revision_excel::text,confirmada_en IS NOT NULL FROM sisplan.pei_importacion WHERE id=@c AND pei_id=@p",source.Conexion,tx);
        cmd.Parameters.AddWithValue("c",importacion);cmd.Parameters.AddWithValue("p",id);
        Revision original; await using(var r=await cmd.ExecuteReaderAsync(ct)){if(!await r.ReadAsync(ct))return Results.NotFound();if(r.GetBoolean(1))return Results.Conflict("Esta matriz ya fue incorporada.");original=JsonSerializer.Deserialize<Revision>(r.GetString(0),Json)!;}
        if(input.Objetivos is not {Count:>0 and <=1000} items || !items.Select(x=>x.Fila).Order().SequenceEqual(original.Objetivos.Select(x=>x.Fila).Order()))return Results.ValidationProblem(new Dictionary<string,string[]>{{"objetivos",["Deben revisarse todas las filas de origen, sin omitir ni duplicar."]}});
        var codes=new HashSet<(string,string)>(); var axes=new Dictionary<string,Guid>(StringComparer.OrdinalIgnoreCase); var clean=new List<Objetivo>();
        foreach(var o in items){

            if(string.IsNullOrWhiteSpace(o.Eje)||o.Eje.Length>200||string.IsNullOrWhiteSpace(o.Nombre)||o.Nombre.Trim().Length<3||o.Nombre.Length>4000||string.IsNullOrWhiteSpace(o.Resultado)||o.Resultado.Length>4000||string.IsNullOrWhiteSpace(o.Indicador)||o.Indicador.Trim().Length<3||o.Indicador.Length>200||string.IsNullOrWhiteSpace(o.Linea)||o.Linea.Length>4000||string.IsNullOrWhiteSpace(o.Codigo)||o.Codigo.Length>50)return Results.ValidationProblem(new Dictionary<string,string[]>{[$"fila {o.Fila}"]=["Completa eje, objetivo, código, resultado, indicador y línea de acción dentro de los límites."]});
            var item=o with{Eje=o.Eje.Trim(),Codigo=o.Codigo.Trim(),Nombre=o.Nombre.Trim(),Resultado=o.Resultado.Trim(),Indicador=o.Indicador.Trim(),Linea=o.Linea.Trim()};if(!codes.Add((item.Eje.ToUpperInvariant(),item.Codigo.ToUpperInvariant())))return Results.ValidationProblem(new Dictionary<string,string[]>{[$"fila {item.Fila}: código"]=["Código duplicado en el mismo eje."]});clean.Add(item);
            if(!axes.ContainsKey(item.Eje)){var eid=Guid.NewGuid();axes.Add(item.Eje,eid);cmd.Parameters.Clear();cmd.Parameters.AddWithValue("e",eid);cmd.Parameters.AddWithValue("v",parent.Value.Id);cmd.Parameters.AddWithValue("n",item.Eje);cmd.CommandText="INSERT INTO sisplan.eje(id,pei_version_id) VALUES(@e,@v); INSERT INTO sisplan.eje_version(eje_id,revision,nombre,activo) VALUES(@e,1,@n,true)";await cmd.ExecuteNonQueryAsync(ct);}
            var oid=Guid.NewGuid();cmd.Parameters.Clear();cmd.Parameters.AddWithValue("o",oid);cmd.Parameters.AddWithValue("e",axes[item.Eje]);cmd.Parameters.AddWithValue("c",item.Codigo);cmd.Parameters.AddWithValue("n",item.Nombre.Length<=200?item.Nombre:item.Nombre[..199]+"…");cmd.Parameters.AddWithValue("d",item.Nombre);cmd.Parameters.AddWithValue("r",item.Resultado);cmd.Parameters.AddWithValue("l",item.Linea);cmd.Parameters.AddWithValue("i",Guid.NewGuid());cmd.Parameters.AddWithValue("iv",item.Indicador);
            cmd.CommandText="INSERT INTO sisplan.objetivo(id,eje_id,eje_revision,codigo,nombre,descripcion,resultado_esperado,linea_accion) VALUES(@o,@e,1,@c,@n,@d,@r,@l); INSERT INTO sisplan.indicador(id,objetivo_id,nombre,origen_digemaps) VALUES(@i,@o,@iv,true)"; await cmd.ExecuteNonQueryAsync(ct);
        }
        cmd.Parameters.Clear();cmd.Parameters.AddWithValue("c",importacion);cmd.Parameters.AddWithValue("p",id);cmd.Parameters.AddWithValue("j",JsonSerializer.Serialize(clean,Json));cmd.CommandText="UPDATE sisplan.pei_importacion SET confirmacion=@j::jsonb,confirmada_en=clock_timestamp() WHERE id=@c AND pei_id=@p AND confirmada_en IS NULL";if(await cmd.ExecuteNonQueryAsync(ct)!=1)return Results.Conflict("La revisión ya no está disponible.");
        await tx.CommitAsync(ct);return Results.Ok(new{ejes=axes.Count,objetivos=clean.Count,indicadores=clean.Count});
    }
}
