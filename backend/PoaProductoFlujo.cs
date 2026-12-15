using Npgsql;
using NpgsqlTypes;

namespace Sisplan.Api;

internal static partial class PoaProgramacionEndpoints
{
    private static async Task<IResult> ProductTransitionAsync(Guid id, Guid producto, TransitionInput input,
        HttpRequest request, HttpResponse response, SesionInstitucional source, CancellationToken ct)
    {
        var role = source.Activa!.Rol;
        var action = input.Accion;
        var reason = input.Motivo?.Trim();
        if (action is not ("remitir" or "elevar" or "aprobar_tecnico" or "observar" or "rechazar"))
            return FieldError("accion", "Acción de producto no válida.");
        if ((action is "observar" or "rechazar") && string.IsNullOrWhiteSpace(reason) || reason is { Length: > 1000 } || reason?.Contains('\0') == true)
            return FieldError("motivo", "Indica el motivo de la decisión (hasta 1000 caracteres).");
        await using var tx = await source.Conexion.BeginTransactionAsync(ct);
        var (plan,error) = await LockedPlanAsync(id,request,source.Conexion,tx,ct);
        if (error is not null) return error;
        if (!Editable(plan!.Estado)) return Conflict("El POA no está en formulación.");
        await using var cmd = new NpgsqlCommand("""
            SELECT coalesce(f.estado,'borrador') FROM sisplan.poa_producto p LEFT JOIN sisplan.poa_producto_flujo f
            ON f.producto_id=p.id AND f.poa_id=p.poa_id WHERE p.id=@producto AND p.poa_id=@id
            """,source.Conexion,tx);
        cmd.Parameters.AddWithValue("producto",producto); cmd.Parameters.AddWithValue("id",id);
        if (await cmd.ExecuteScalarAsync(ct) is not string state) return Results.NotFound();
        string? next = (state,action,role) switch {
            ("borrador" or "observado","remitir","ResponsableArea" or "AnalistaPlanificacion" or "Planificador") => "en_revision_area",
            ("en_revision_area","elevar","DirectorArea") => "en_revision_tecnica",
            ("en_revision_tecnica","aprobar_tecnico","DirectorPlanificacion") => "aprobado_tecnico",
            ("en_revision_area","observar" or "rechazar","DirectorArea") or ("en_revision_tecnica","observar" or "rechazar","DirectorPlanificacion") => action == "observar" ? "observado" : "rechazado",
            _ => null
        };
        if (next is null) return Results.Problem(statusCode:403,title:"La etapa y el rol no permiten esta decisión.");
        if (action == "remitir") {
            cmd.CommandText = """
                SELECT EXISTS (SELECT FROM sisplan.poa_actividad WHERE poa_id=@id AND producto_id=@producto)
                AND NOT EXISTS (SELECT FROM sisplan.poa_actividad a WHERE a.poa_id=@id AND a.producto_id=@producto
                  AND NOT EXISTS (SELECT FROM sisplan.responsables_poa(@area) r WHERE r.emisor=a.responsable_emisor AND r.sujeto=a.responsable_sujeto))
                """;
            cmd.Parameters.AddWithValue("area",NpgsqlDbType.Uuid,(object?)plan.DependenciaId ?? DBNull.Value);
            if (await cmd.ExecuteScalarAsync(ct) is not true) return Conflict("Programa la actividad y asigna un responsable activo antes de remitir.");
        }
        if (action == "elevar" && await AuthorizeParticipationsAsync(id, producto, tx, ct) is { } participationError)
            return participationError;
        cmd.CommandText = """
            INSERT INTO sisplan.poa_producto_flujo(poa_id,producto_id,estado,motivo) VALUES (@id,@producto,@next,@reason)
            ON CONFLICT (institucion_id,poa_id,producto_id) DO UPDATE SET estado=excluded.estado,motivo=excluded.motivo,revision=poa_producto_flujo.revision+1
            """;
        cmd.Parameters.AddWithValue("next",next); cmd.Parameters.AddWithValue("reason",NpgsqlDbType.Text,(object?)reason ?? DBNull.Value);
        await cmd.ExecuteNonQueryAsync(ct);
        if (next == "aprobado_tecnico") {
            cmd.CommandText = """
                INSERT INTO sisplan.poa_producto_version(id,poa_id,producto_id,numero,contenido)
                SELECT @version,p.poa_id,p.id,1,jsonb_build_object('nombre',p.nombre,'descripcion',p.descripcion,
                    'responsable_principal_emisor',p.responsable_principal_emisor,'responsable_principal_sujeto',p.responsable_principal_sujeto,'actividades',
                    (SELECT jsonb_agg(to_jsonb(a) ORDER BY a.id) FROM sisplan.poa_actividad a WHERE a.producto_id=p.id AND a.poa_id=p.poa_id))
                FROM sisplan.poa_producto p WHERE p.poa_id=@id AND p.id=@producto
                """;
            var version = Guid.NewGuid();
            cmd.Parameters.AddWithValue("version",version); await cmd.ExecuteNonQueryAsync(ct);
            await IncorporateParticipationsAsync(id, producto, version, tx, ct);
        }
        var updated = await AdvanceAsync(plan,plan.Estado,tx,ct);
        await tx.CommitAsync(ct); response.Headers.ETag=updated.ETag;
        return Results.Ok(new { productoId=producto, estado=next });
    }
}
