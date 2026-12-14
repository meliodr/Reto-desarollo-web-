using System.Text.Json;
using Npgsql;
using NpgsqlTypes;

namespace Sisplan.Api;

internal static class PeiSucesion
{
    internal sealed record Seleccion(Guid VersionOrigenId, Guid Elemento, string Tipo, string Accion, string? Nombre, decimal? MetaNueva);
    private sealed record Elemento(Guid Id, Guid? Padre, string Tipo, string Nombre, string Estado, decimal? MetaHistorica, decimal? ResultadoHistorico, string? Decision, Guid? Nuevo);
    private sealed record Propuesta(Guid OrigenId, Guid VersionOrigenId, Guid VersionDestinoId, List<Elemento> Elementos);

    public static void MapSucesion(this RouteGroupBuilder api)
    {
        var ruta = api.MapGroup("/peis/{id:guid}/propuesta-sucesion").RequireAuthorization("EditarPei");
        ruta.MapGet("", async (Guid id, SesionInstitucional s, CancellationToken ct) =>
            await Leer(id,s,ct) is {} p ? Results.Ok(p) : Results.NoContent());
        ruta.MapPost("", Decidir);
    }

    private static async Task<Propuesta?> Leer(Guid id, SesionInstitucional s, CancellationToken ct)
    {
        const string sql = """
            WITH destino AS (SELECT * FROM sisplan.pei_version WHERE pei_id=@id AND estado<>'rechazado' ORDER BY numero DESC LIMIT 1),
            origen AS (SELECT h.* FROM destino d LEFT JOIN sisplan.pei_sucesion vinc ON vinc.destino=d.pei_id
                JOIN sisplan.pei_version h ON h.pei_id<>d.pei_id AND h.estado='publicado' AND
                ((vinc.id IS NOT NULL AND h.id=vinc.version_origen) OR (vinc.id IS NULL AND h.fecha_fin<LEAST(d.fecha_inicio,CURRENT_DATE)))
                ORDER BY h.fecha_fin DESC,h.numero DESC LIMIT 1),
            ejes AS (SELECT e.id,v.nombre FROM origen h JOIN sisplan.eje e ON e.pei_version_id=h.id
                JOIN LATERAL (SELECT * FROM sisplan.eje_version WHERE eje_id=e.id ORDER BY revision DESC LIMIT 1) v ON v.activo),
            objetivos AS (SELECT o.* FROM ejes e JOIN sisplan.objetivo o ON o.eje_id=e.id AND o.activo),
            ind AS (SELECT i.id,i.nombre,i.objetivo_id,i.meta,m.valor_calculado,
                CASE WHEN m.cumple IS NULL THEN 'sin_verificacion' WHEN m.cumple THEN 'alcanzado' ELSE 'pendiente' END estado
                FROM objetivos o JOIN sisplan.indicador i ON i.objetivo_id=o.id CROSS JOIN origen h
                LEFT JOIN LATERAL (SELECT cumple,valor_calculado FROM sisplan.pei_medicion_oficial
                    WHERE indicador_id=i.id AND pei_version_id=h.id AND estado='validada' AND periodo_fin>=h.fecha_fin
                    ORDER BY periodo_fin DESC LIMIT 1) m ON true),
            obj AS (SELECT o.id,o.nombre,o.eje_id,CASE WHEN bool_or(i.estado='pendiente') THEN 'pendiente'
                WHEN bool_and(i.estado='alcanzado') THEN 'alcanzado' ELSE 'sin_verificacion' END estado
                FROM objetivos o LEFT JOIN ind i ON i.objetivo_id=o.id GROUP BY o.id,o.nombre,o.eje_id),
            nodos AS (SELECT e.id,NULL::uuid padre,'eje' tipo,e.nombre,CASE WHEN bool_or(o.estado='pendiente') THEN 'pendiente'
                WHEN bool_and(o.estado='alcanzado') THEN 'alcanzado' ELSE 'sin_verificacion' END estado,NULL::numeric meta,NULL::numeric resultado
                FROM ejes e LEFT JOIN obj o ON o.eje_id=e.id GROUP BY e.id,e.nombre
                UNION ALL SELECT id,eje_id,'objetivo',nombre,estado,NULL,NULL FROM obj
                UNION ALL SELECT id,objetivo_id,'indicador',nombre,estado,meta,valor_calculado FROM ind)
            SELECT h.pei_id,h.id,d.id,n.id,n.padre,n.tipo,n.nombre,COALESCE(dec.historico->>'Estado',n.estado),
                CASE WHEN dec.id IS NULL THEN n.meta ELSE (dec.historico->>'MetaHistorica')::numeric END,
                CASE WHEN dec.id IS NULL THEN n.resultado ELSE (dec.historico->>'ResultadoHistorico')::numeric END,dec.accion,dec.nuevo
            FROM origen h CROSS JOIN destino d LEFT JOIN nodos n ON true LEFT JOIN sisplan.pei_sucesion v ON v.destino=d.pei_id
            LEFT JOIN sisplan.pei_sucesion_decision dec ON dec.sucesion=v.id AND dec.tipo=n.tipo AND dec.elemento=n.id
            ORDER BY CASE n.tipo WHEN 'eje' THEN 1 WHEN 'objetivo' THEN 2 ELSE 3 END,n.nombre,n.id
            """;
        await using var c=s.CreateCommand(sql); c.Parameters.AddWithValue("id",id);
        await using var r=await c.ExecuteReaderAsync(ct); Propuesta? p=null;
        while(await r.ReadAsync(ct)) {
            p??=new(r.GetGuid(0),r.GetGuid(1),r.GetGuid(2),[]);
            if(!r.IsDBNull(3)) p.Elementos.Add(new(r.GetGuid(3),r.IsDBNull(4)?null:r.GetGuid(4),r.GetString(5),r.GetString(6),r.GetString(7),r.IsDBNull(8)?null:r.GetDecimal(8),r.IsDBNull(9)?null:r.GetDecimal(9),r.IsDBNull(10)?null:r.GetString(10),r.IsDBNull(11)?null:r.GetGuid(11)));
        }
        return p;
    }

    private static async Task<IResult> Decidir(Guid id, Seleccion x, SesionInstitucional s, CancellationToken ct)
    {
        if(x.Accion is not ("conservar" or "incorporar" or "ajustar" or "descartar") ||
           (x.Accion=="ajustar" && x.Nombre?.Trim() is not {Length:>=3 and <=200}) ||
           (x.MetaNueva!=null && (x.Tipo!="indicador" || x.Accion=="descartar" || decimal.Abs(x.MetaNueva.Value)>=1_000_000_000_000m || decimal.Round(x.MetaNueva.Value,4)!=x.MetaNueva.Value)))
            return Results.UnprocessableEntity("Revisa la decisión, el nombre y la nueva meta.");
        await using var tx=await s.Conexion.BeginTransactionAsync(ct);
        var actual=await EjeRepository.LockCurrentPeiVersionAsync(id,s.Conexion,tx,ct);
        if(actual is null) return Results.NotFound();
        if(!PeiEstados.Editable(actual.Value.State)) return Results.Conflict("El destino debe estar en formulación.");
        await using(var edicion=s.CreateCommand("SELECT numero FROM sisplan.pei_version WHERE id=@v")){
            edicion.Parameters.AddWithValue("v",actual.Value.Id);
            if(!Equals(await edicion.ExecuteScalarAsync(ct),1)) return Results.Conflict("Una revisión del mismo PEI no es un nuevo expediente sucesor.");
        }
        var p=await Leer(id,s,ct);
        if(p is null || p.VersionOrigenId!=x.VersionOrigenId) return Results.Conflict("La propuesta de origen no está vigente.");
        var e=p.Elementos.Find(e=>e.Id==x.Elemento && e.Tipo==x.Tipo);
        if(e is null) return Results.NotFound();
        if(e.Decision!=null) return Results.Conflict("El elemento ya tiene decisión.");
        var padre=p.Elementos.Find(n=>n.Id==e.Padre)?.Nuevo;
        if(e.Padre!=null && padre==null && x.Accion!="descartar") return Results.Conflict("Selecciona primero el elemento superior.");
        await using var c=s.CreateCommand("""
            INSERT INTO sisplan.pei_sucesion(origen,destino,version_origen,version_destino) VALUES(@o,@d,@vo,@vd) ON CONFLICT DO NOTHING;
            SELECT id FROM sisplan.pei_sucesion WHERE origen=@o AND destino=@d AND version_origen=@vo AND version_destino=@vd
            """);
        c.Parameters.AddWithValue("o",p.OrigenId); c.Parameters.AddWithValue("d",id); c.Parameters.AddWithValue("vo",p.VersionOrigenId); c.Parameters.AddWithValue("vd",p.VersionDestinoId);
        if(await c.ExecuteScalarAsync(ct) is not Guid vinc) return Results.Conflict("El origen ya tiene otro sucesor o ha cambiado la versión de destino.");
        Guid? nuevo=x.Accion=="descartar"?null:Guid.NewGuid();
        c.Parameters.AddWithValue("n",NpgsqlDbType.Uuid,(object?)nuevo??DBNull.Value); c.Parameters.AddWithValue("e",e.Id);
        c.Parameters.AddWithValue("p",NpgsqlDbType.Uuid,(object?)padre??DBNull.Value); c.Parameters.AddWithValue("nombre",x.Accion=="ajustar"?x.Nombre!.Trim():e.Nombre);
        c.Parameters.AddWithValue("meta",NpgsqlDbType.Numeric,(object?)x.MetaNueva??DBNull.Value);
        if(nuevo!=null){
            c.CommandText=e.Tipo switch {
                "eje"=>"INSERT INTO sisplan.eje(id,pei_version_id) VALUES(@n,@vd); INSERT INTO sisplan.eje_version(eje_id,revision,nombre,descripcion,activo) SELECT @n,1,@nombre,descripcion,true FROM sisplan.eje_version WHERE eje_id=@e ORDER BY revision DESC LIMIT 1",
                "objetivo"=>"INSERT INTO sisplan.objetivo(id,eje_id,eje_revision,codigo,nombre,descripcion,resultado_esperado,linea_accion) SELECT @n,@p,(SELECT max(revision) FROM sisplan.eje_version WHERE eje_id=@p),codigo,@nombre,descripcion,resultado_esperado,linea_accion FROM sisplan.objetivo WHERE id=@e",
                _=>"INSERT INTO sisplan.indicador(id,objetivo_id,nombre,formula,unidad,frecuencia,sentido,metodo_calculo,meta) SELECT @n,@p,@nombre,formula,unidad,frecuencia,sentido,metodo_calculo,@meta FROM sisplan.indicador WHERE id=@e"};
            try{await c.ExecuteNonQueryAsync(ct);} catch(PostgresException ex) when(ex.SqlState=="23505"){return Results.Conflict("Ya existe un elemento con ese código.");}
        }
        c.CommandText="INSERT INTO sisplan.pei_sucesion_decision(sucesion,elemento,tipo,accion,nuevo,historico) VALUES(@v,@e,@tipo,@a,@n,@h::jsonb)";
        c.Parameters.AddWithValue("v",vinc); c.Parameters.AddWithValue("tipo",e.Tipo); c.Parameters.AddWithValue("a",x.Accion); c.Parameters.AddWithValue("h",JsonSerializer.Serialize(e));
        await c.ExecuteNonQueryAsync(ct); await tx.CommitAsync(ct); return Results.Ok(new{nuevo});
    }
}
