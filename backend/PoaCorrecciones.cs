using Npgsql;

namespace Sisplan.Api;

internal static class PoaCorrecciones
{
    private sealed record Cambio(string? Accion, string? Detalle, Guid? Expediente);
    internal static void MapPoaCorrecciones(this RouteGroupBuilder api)
    {
        var ruta=api.MapGroup("/poas/{id:guid}/ejecucion/evidencias/{evidencia:guid}/correcciones");
        ruta.MapGet("", async (Guid id,Guid evidencia,SesionInstitucional s,CancellationToken ct)=>{
            await using var cmd=s.CreateCommand("SELECT h.expediente,h.paso,h.accion,h.detalle,h.emisor,h.sujeto,h.fecha FROM sisplan.poa_correccion_evidencia h JOIN sisplan.poa_evidencia v ON v.id=h.evidencia_id JOIN sisplan.poa_ejecucion e ON e.id=v.ejecucion_id WHERE e.poa_id=@id AND v.id=@ev ORDER BY h.fecha,h.paso");
            cmd.Parameters.AddWithValue("id",id); cmd.Parameters.AddWithValue("ev",evidencia);
            await using var r=await cmd.ExecuteReaderAsync(ct); var historial=new List<object>();
            while(await r.ReadAsync(ct)) historial.Add(new {expediente=r.GetGuid(0),paso=r.GetInt32(1),accion=r.GetString(2),detalle=r.GetString(3),emisor=r.GetString(4),sujeto=r.GetString(5),fecha=r.GetDateTime(6)});
            return Results.Ok(historial);
        });
        ruta.MapPost("", Registrar);
    }
    private static async Task<IResult> Registrar(Guid id,Guid evidencia,Cambio cambio,SesionInstitucional s,CancellationToken ct)
    {
        var rol=s.Activa!.Rol;
        var paso=cambio.Accion switch {"solicitar"=>1,"remitir"=>2,"autorizar"=>3,"denegar" when rol=="DirectorArea"=>2,"denegar"=>3,"corregir"=>4,"validar" or "observar"=>5,_=>0};
        if(paso==0 || (paso==1)!=(cambio.Expediente is null) || string.IsNullOrWhiteSpace(cambio.Detalle) || cambio.Detalle.Length>2048 || cambio.Detalle.Contains('\0')) return Results.UnprocessableEntity();
        if(!(paso switch {1 or 4=>rol=="ResponsableArea",2=>rol=="DirectorArea",3=>rol is "AnalistaPlanificacion" or "DirectorPlanificacion" or "Planificador",_=>rol is "DirectorArea" or "DirectorPlanificacion"})) return Results.Forbid();
        var evento=Guid.NewGuid(); var expediente=cambio.Expediente??evento;
        await using var cmd=s.CreateCommand("""
            INSERT INTO sisplan.poa_correccion_evidencia(id,evidencia_id,expediente,paso,accion,detalle)
            SELECT @evento,v.id,@exp,@paso,@accion,@detalle FROM sisplan.poa_evidencia v
            JOIN sisplan.poa_ejecucion e ON e.id=v.ejecucion_id JOIN sisplan.poa_actividad a ON a.id=e.actividad_id
            WHERE e.poa_id=@id AND v.id=@ev
            AND (@paso NOT IN (1,4) OR (v.autor_emisor=current_setting('sisplan.emisor') AND v.autor_sujeto=current_setting('sisplan.sujeto') AND a.responsable_emisor=v.autor_emisor AND a.responsable_sujeto=v.autor_sujeto))
            AND (@paso<>1 OR (NOT EXISTS(SELECT FROM sisplan.poa_correccion_abierta h WHERE h.evidencia_id=v.id) AND sisplan.ventana_abierta(e.periodo,true) AND NOT EXISTS(SELECT FROM sisplan.poa_cierre c WHERE c.poa_id=e.poa_id AND c.periodo=date_trunc('quarter',e.periodo)::date)))
            AND (@paso=1 OR EXISTS(SELECT FROM sisplan.poa_correccion_evidencia h WHERE h.evidencia_id=v.id AND h.expediente=@exp AND h.paso=@paso-1 AND h.accion=CASE @paso WHEN 2 THEN 'solicitar' WHEN 3 THEN 'remitir' WHEN 4 THEN 'autorizar' WHEN 5 THEN 'corregir' END))
            AND NOT EXISTS(SELECT FROM sisplan.poa_regularizacion r WHERE r.evidencia_id=v.id)
            ON CONFLICT(expediente,paso) DO NOTHING RETURNING fecha
            """);
        cmd.Parameters.AddWithValue("evento",evento);cmd.Parameters.AddWithValue("exp",expediente);cmd.Parameters.AddWithValue("id",id);cmd.Parameters.AddWithValue("ev",evidencia);cmd.Parameters.AddWithValue("paso",paso);cmd.Parameters.AddWithValue("accion",cambio.Accion!);cmd.Parameters.AddWithValue("detalle",cambio.Detalle.Trim());
        return await cmd.ExecuteScalarAsync(ct) is DateTime fecha ? Results.Created($"/api/v1/poas/{id}/ejecucion/evidencias/{evidencia}/correcciones",new {expediente,paso,fecha}) : Results.Problem(statusCode:409,title:"La ventana, el responsable o el estado del expediente no permiten esta operación.");
    }
}
