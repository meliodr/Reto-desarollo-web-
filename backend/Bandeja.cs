using Npgsql;

namespace Sisplan.Api;

internal static class Bandeja
{
    // La sesión y las políticas de filas delimitan la institución y el área; el cliente no elige destinatario.
    public static async Task<IResult> Listar(SesionInstitucional sesion, HttpResponse response, CancellationToken ct)
    {
        response.Headers.CacheControl = "private, no-store";
        var activa = sesion.Activa!;
        var consultas = new List<string>();
        if (activa.Rol == "SuperAdministrador")
            consultas.Add("""
                SELECT id,creada_en::date fecha,'Decidir acceso' accion,
                       initcap(operacion)||' · '||objetivo_sujeto detalle,'/accesos' ruta
                FROM sisplan.solicitud_acceso
                WHERE estado='pendiente' AND institucion_id=sisplan.institucion_actual()
                """);
        if (activa.Modulos.Poa)
        {
            consultas.Add(Solicitudes);
            consultas.Add(Evidencias);
            consultas.Add(Programacion);
            consultas.Add(PlanesPoa);
            consultas.Add(Productos);
            consultas.Add(Calendario);
            consultas.Add(CambiosParticipacion);
            consultas.Add(ConformidadesParticipacion);
            consultas.Add(Modificaciones);
            consultas.Add(Descartes);
            if (!activa.SoloLectura) consultas.Add(Continuidades);
            if (activa.Modulos.Pei) consultas.Add(Alineaciones);
            if (activa.Modulos.Pei) consultas.Add(Vinculos);
        }
        if (activa.Modulos.Pei)
        {
            consultas.Add(Mediciones);
            consultas.Add(PlanesPei);
        }
        if (activa.Rol is "DirectorPlanificacion" or "SuperAdministrador")
            consultas.Add("""
                SELECT id,creada_en::date fecha,
                    CASE WHEN @rol='DirectorPlanificacion' THEN 'Emitir opinión de catálogo' ELSE 'Decidir propuesta de catálogo' END accion,
                    tipo||' · '||nombre detalle,'/gestion-institucional' ruta
                FROM sisplan.solicitud_catalogo
                WHERE (@rol='DirectorPlanificacion' AND estado='pendiente') OR (@rol='SuperAdministrador' AND estado='consultada')
                """);
        var items = new List<object>();
        if (consultas.Count == 0) return Results.Ok(items);
        var sql = "SELECT * FROM (" + string.Join(" UNION ALL ", consultas) + ") t WHERE accion IS NOT NULL ORDER BY fecha DESC, id";
        await using var tx = await sesion.Conexion.BeginTransactionAsync(ct);
        await using var cmd = new NpgsqlCommand("SET LOCAL jit=off", sesion.Conexion, tx);
        await cmd.ExecuteNonQueryAsync(ct);
        cmd.CommandText = sql;
        cmd.Parameters.AddWithValue("rol", activa.Rol);
        await using var rows = await cmd.ExecuteReaderAsync(ct);
        while (await rows.ReadAsync(ct)) items.Add(new {
            id = rows.GetGuid(0), fecha = rows.GetFieldValue<DateOnly>(1), accion = rows.GetString(2),
            detalle = rows.GetString(3), ruta = rows.GetString(4)
        });
        return Results.Ok(items);
    }

    private const string Solicitudes = """
        SELECT r.id, r.fecha::date fecha, CASE
          WHEN r.estado='solicitada' AND @rol IN ('AnalistaPlanificacion','Planificador','DirectorPlanificacion') THEN 'Remitir solicitud'
          WHEN r.estado='remitida' AND @rol='MaximaAutoridad' THEN 'Decidir solicitud'
          WHEN r.estado='aprobada' AND @rol='DirectorPlanificacion' THEN 'Aplicar reprogramación'
          WHEN @rol='ResponsableArea' AND r.emisor=current_setting('sisplan.emisor') AND r.sujeto=current_setting('sisplan.sujeto')
            THEN CASE r.estado WHEN 'rechazada' THEN 'Consultar rechazo' WHEN 'aprobada' THEN 'Consultar aprobación'
              WHEN 'aplicada' THEN 'Consultar reprogramación aplicada' END
          END accion, p.anio||' · '||r.motivo detalle, '/poas/'||p.id||'/ejecucion' ruta
        FROM sisplan.poa_reprogramacion r JOIN sisplan.poa p ON p.id=r.poa_id
        """;

    private const string Evidencias = """
        SELECT v.id, e.periodo fecha, CASE
          WHEN h.paso=1 AND @rol='DirectorArea' THEN 'Revisar solicitud de corrección'
          WHEN h.paso=2 AND @rol IN ('AnalistaPlanificacion','Planificador','DirectorPlanificacion') THEN 'Decidir corrección'
          WHEN h.paso=3 AND @rol='ResponsableArea' AND propia THEN 'Corregir evidencia'
          WHEN h.paso=4 AND @rol IN ('DirectorArea','DirectorPlanificacion') THEN 'Validar corrección'
          WHEN h.paso IS NOT NULL THEN NULL
          WHEN c.id IS NOT NULL THEN CASE WHEN @rol='DirectorPlanificacion' AND current_date>=c.periodo+interval '3 months'
            AND EXISTS(SELECT FROM jsonb_array_elements(c.resultado->'actividades') act
            CROSS JOIN LATERAL jsonb_array_elements(act->'detallePendiente') d
            WHERE d->>'ejecucionId'=e.id::text AND d->'evidencias' ? v.id::text) THEN 'Regularizar evidencia' END
          WHEN coalesce(rev.estado,v.estado)='presentada' AND @rol IN ('DirectorArea','DirectorPlanificacion') THEN 'Revisar evidencia'
          WHEN coalesce(rev.estado,v.estado)='observada' AND propia AND @rol='ResponsableArea' THEN 'Consultar observación'
          END accion, a.nombre||' · '||v.referencia detalle, '/poas/'||p.id||'/ejecucion' ruta
        FROM sisplan.poa_evidencia v JOIN sisplan.poa_ejecucion e ON e.id=v.ejecucion_id
        JOIN sisplan.poa p ON p.id=e.poa_id JOIN sisplan.poa_actividad a ON a.id=e.actividad_id AND a.poa_id=p.id
        CROSS JOIN LATERAL (SELECT v.autor_emisor=current_setting('sisplan.emisor') AND v.autor_sujeto=current_setting('sisplan.sujeto')
          AND a.responsable_emisor=v.autor_emisor AND a.responsable_sujeto=v.autor_sujeto propia) autor
        LEFT JOIN sisplan.cierre_por_ambito c ON c.poa_id=p.id AND c.periodo=date_trunc('quarter',e.periodo)::date
        LEFT JOIN LATERAL (SELECT r.estado FROM sisplan.poa_revision_efectiva r WHERE r.evidencia_id=v.id
          ORDER BY r.registrada_en DESC,r.id DESC LIMIT 1) rev ON true
        LEFT JOIN LATERAL (SELECT max(x.paso) paso FROM sisplan.poa_correccion_abierta ab
          JOIN sisplan.poa_correccion_evidencia x ON x.expediente=ab.expediente WHERE ab.evidencia_id=v.id) h ON true
        WHERE NOT EXISTS (SELECT FROM sisplan.poa_regularizacion reg WHERE reg.evidencia_id=v.id)
        """;

    private const string Programacion = """
        SELECT (a->>'id')::uuid id, (a->>'fecha_fin')::date fecha, 'Vence actividad' accion,
               a->>'nombre' detalle, '/poas/'||p.id||'/ejecucion' ruta
        FROM sisplan.poa p
        JOIN sisplan.poa_version_oficial ov ON ov.poa_id=p.id
        JOIN sisplan.poa_composicion_area ca ON ca.id=ANY(ov.composiciones)
        JOIN sisplan.poa_composicion_producto cp ON cp.composicion_id=ca.id
        JOIN sisplan.poa_producto_version pv ON pv.id=cp.version_id
        CROSS JOIN LATERAL jsonb_array_elements(pv.contenido->'actividades') a
        WHERE @rol='ResponsableArea' AND p.estado IN ('publicado','en_ejecucion')
          AND ov.numero=(SELECT max(o.numero) FROM sisplan.poa_version_oficial o WHERE o.poa_id=p.id)
          AND ca.dependencia_id=sisplan.dependencia_actual()
          AND (a->>'fecha_fin')::date BETWEEN current_date AND current_date+30
          AND a->>'responsable_emisor'=current_setting('sisplan.emisor')
          AND a->>'responsable_sujeto'=current_setting('sisplan.sujeto')
        """;

    private const string Mediciones = """
        SELECT m.id,m.periodo_fin fecha,CASE
          WHEN m.estado='pendiente' AND @rol='DirectorPlanificacion' THEN 'Validar medición'
          WHEN m.estado='observada' AND m.emisor=current_setting('sisplan.emisor') AND m.sujeto=current_setting('sisplan.sujeto')
            AND @rol IN ('AnalistaPlanificacion','Planificador')
            AND NOT EXISTS (SELECT FROM sisplan.pei_medicion_oficial nueva WHERE nueva.indicador_id=m.indicador_id
              AND nueva.periodo_inicio=m.periodo_inicio AND nueva.registrada_en>m.registrada_en) THEN 'Consultar medición observada'
          END accion,i.nombre detalle,'/peis/'||v.pei_id||'/versiones/'||v.id||'/seguimiento' ruta
        FROM sisplan.pei_medicion_oficial m JOIN sisplan.pei_version v ON v.id=m.pei_version_id
        JOIN sisplan.indicador i ON i.id=m.indicador_id WHERE v.estado='publicado'
        """;

    private const string PlanesPoa = """
        SELECT p.id,p.fecha_inicio fecha, CASE
          WHEN @rol='DirectorArea' AND EXISTS (
            SELECT FROM sisplan.poa_composicion_area c WHERE c.poa_id=p.id AND c.estado='pendiente'
              AND c.dependencia_id=sisplan.dependencia_actual()) THEN 'Decidir composición'
          WHEN @rol='ResponsableArea' AND EXISTS (
            SELECT FROM sisplan.poa_composicion_area c WHERE c.poa_id=p.id AND c.estado='observada'
              AND c.dependencia_id=sisplan.dependencia_actual()
              AND c.emisor=current_setting('sisplan.emisor') AND c.sujeto=current_setting('sisplan.sujeto')
              AND NOT EXISTS (SELECT FROM sisplan.poa_composicion_area n WHERE n.poa_id=c.poa_id
                AND n.dependencia_id=c.dependencia_id AND (n.creada_en,n.id)>(c.creada_en,c.id))) THEN 'Reenviar composición'
          WHEN @rol='DirectorPlanificacion' AND p.estado IN ('borrador','formulacion','observado')
            AND EXISTS (SELECT FROM sisplan.poa_composicion_area c WHERE c.poa_id=p.id AND c.estado='aprobada')
            AND NOT EXISTS (SELECT FROM sisplan.poa_composicion_area c WHERE c.poa_id=p.id AND c.estado='pendiente') THEN 'Consolidar POA'
          WHEN p.estado='aprobado_area' AND @rol='DirectorPlanificacion' THEN 'Consolidar POA'
          WHEN p.estado='consolidado' AND @rol='MaximaAutoridad' THEN 'Decidir POA'
          WHEN p.estado='aprobado' AND @rol='DirectorPlanificacion' THEN 'Publicar POA'
          WHEN p.estado='observado' AND @rol='DirectorPlanificacion' THEN 'Revisar devolución del POA'
          END accion,'POA '||p.anio detalle,'/poas/'||p.id ruta FROM sisplan.poa p
        """;

    private const string Productos = """
        SELECT x.id,p.fecha_inicio fecha, CASE
          WHEN f.estado='en_revision_area' AND @rol='DirectorArea' THEN 'Revisar producto'
          WHEN f.estado='en_revision_tecnica' AND @rol='DirectorPlanificacion' THEN 'Revisar ficha técnica'
          WHEN f.estado='observado' AND @rol IN ('ResponsableArea','AnalistaPlanificacion','Planificador') THEN 'Corregir producto'
          END accion,x.nombre detalle,'/poas/'||p.id ruta FROM sisplan.poa_producto_flujo f
        JOIN sisplan.poa_producto x ON f.producto_id=x.id JOIN sisplan.poa p ON p.id=x.poa_id
        WHERE p.estado IN ('borrador','observado','formulacion')
        """;

    // RF-020: el Director del producto decide cuando ya no falta conformidad de otra unidad.
    private const string CambiosParticipacion = """
        SELECT c.id,c.presentada_en::date fecha,CASE WHEN @rol='DirectorArea' AND c.estado='presentada'
            AND (c.dependencia_origen IS NULL OR c.dependencia_origen=x.dependencia_id OR c.conformidad='conforme')
          THEN 'Decidir cambio de participantes' END accion,
          'POA '||p.anio||' · '||(c.contexto->>'producto') detalle,'/poas/'||p.id ruta
        FROM sisplan.poa_participacion_cambio c JOIN sisplan.poa p ON p.id=c.poa_id
        JOIN sisplan.poa_producto x ON x.id=c.producto_id AND x.poa_id=p.id
        """;

    // RF-029: revisión de Área, aplicación de Planificación y corrección o consulta del solicitante.
    private const string Modificaciones = """
        SELECT m.id,m.actualizada_en::date fecha,CASE
          WHEN m.estado='presentada' AND @rol='DirectorArea' THEN 'Revisar modificación de producto'
          WHEN m.estado='remitida' AND @rol='DirectorPlanificacion' THEN 'Aplicar modificación de producto'
          WHEN m.emisor=current_setting('sisplan.emisor') AND m.sujeto=current_setting('sisplan.sujeto')
            THEN CASE m.estado WHEN 'observada' THEN 'Corregir modificación observada' WHEN 'rechazada' THEN 'Consultar modificación rechazada'
              WHEN 'aplicada' THEN 'Consultar modificación aplicada' END
          END accion,'POA '||p.anio||' · '||(v.contenido->>'nombre') detalle,'/poas/'||p.id ruta
        FROM sisplan.poa_modificacion m JOIN sisplan.poa p ON p.id=m.poa_id JOIN sisplan.poa_producto_version v ON v.id=m.version_base
        """;

    // RF-033: Planificación resuelve el descarte; el solicitante consulta la resolución.
    private const string Descartes = """
        SELECT d.id,d.actualizada_en::date fecha,CASE
          WHEN d.estado='presentada' AND @rol='DirectorPlanificacion' THEN 'Resolver descarte de producto'
          WHEN d.emisor=current_setting('sisplan.emisor') AND d.sujeto=current_setting('sisplan.sujeto')
            THEN CASE d.estado WHEN 'aplicada' THEN 'Consultar descarte aplicado' WHEN 'rechazada' THEN 'Consultar descarte rechazado' END
          END accion,'POA '||p.anio||' · '||(v.contenido->>'nombre') detalle,'/poas/'||p.id ruta
        FROM sisplan.poa_descarte d JOIN sisplan.poa p ON p.id=d.poa_id JOIN sisplan.poa_producto_version v ON v.id=d.version_base
        """;

    // RF-035/RF-036: Planificación resuelve los hallazgos de alineación PEI–POA que siguen abiertos.
    private const string Alineaciones = """
        SELECT a.producto_id id,p.fecha_inicio fecha,'Resolver alineación PEI–POA' accion,
          'POA '||p.anio||' · '||a.producto||' · '||(a.hallazgos->0->>'detalle') detalle,'/poas/'||p.id ruta
        FROM sisplan.poa p CROSS JOIN LATERAL sisplan.alineacion_poa(p.id) a
        WHERE @rol IN ('AnalistaPlanificacion','Planificador','DirectorPlanificacion') AND p.pei_version_id IS NOT NULL
          AND p.estado<>'cerrado' AND a.pendiente
        """;

    // El Director de la unidad de procedencia no ve el POA; la función solo expone lo necesario para decidir.
    private const string ConformidadesParticipacion = """
        SELECT id,fecha::date fecha,'Dar conformidad de participación' accion,
          'POA '||anio||' · '||area||' · '||producto detalle,'/poas/conformidades' ruta
        FROM sisplan.conformidades_participacion()
        """;

    private const string Vinculos = """
        SELECT v.id,p.fecha_inicio fecha,'Revisar vínculo estratégico' accion,'POA '||p.anio||' · '||v.nombre detalle,'/poas/'||p.id ruta
        FROM sisplan.poa p JOIN sisplan.pei_version v ON p.pei_version_id=v.id
        WHERE @rol IN ('AnalistaPlanificacion','Planificador','DirectorPlanificacion') AND p.estado<>'cerrado'
          AND EXISTS (SELECT FROM sisplan.pei_version n WHERE n.pei_id=v.pei_id AND n.numero>v.numero AND n.estado='publicado')
        """;

    private const string Continuidades = """
        SELECT c.id, c.fecha::date fecha, CASE
          WHEN c.estado='solicitada' AND @rol IN ('AnalistaPlanificacion','Planificador','DirectorPlanificacion')
            THEN 'Decidir continuidad'
          WHEN @rol='ResponsableArea' AND c.emisor=current_setting('sisplan.emisor') AND c.sujeto=current_setting('sisplan.sujeto')
            THEN CASE c.estado
              WHEN 'autorizada' THEN CASE WHEN destino.id IS NULL THEN 'Consultar continuidad autorizada'
                ELSE 'Vincular continuidad' END
              WHEN 'rechazada' THEN 'Consultar continuidad rechazada'
              WHEN 'vinculada' THEN 'Consultar continuidad vinculada' END
          END accion, (v.contenido->>'nombre')||' · POA '||p.anio||' a '||c.anio_destino detalle,
          '/poas/'||coalesce(destino.id,p.id)||'/continuidad' ruta
        FROM sisplan.poa_continuidad c JOIN sisplan.poa p ON p.id=c.poa_id
        JOIN sisplan.poa_producto_version v ON v.id=c.version_base
        LEFT JOIN sisplan.poa destino ON c.estado='autorizada' AND destino.anio=c.anio_destino
          AND destino.institucion_id=c.institucion_id AND destino.estado IN ('borrador','formulacion','observado')
        """;

    private const string Calendario = """
        SELECT c.id,(aviso.limite AT TIME ZONE c.zona)::date fecha,aviso.accion,
          'T'||extract(quarter FROM c.periodo)::int||' de '||extract(year FROM c.periodo)::int||' · '||
          aviso.tipo||' · '||to_char(aviso.limite AT TIME ZONE c.zona,'HH24:MI')||' '||c.zona detalle,'/calendario' ruta
        FROM sisplan.calendario_aprobado ap JOIN sisplan.calendario_trimestral c ON c.id=ap.calendario_id
        CROSS JOIN LATERAL (VALUES
          (c.limite_entrega,'Evaluación próxima','Entrega trimestral',true),
          (c.limite_solicitudes,'Vence el plazo de solicitudes','Solicitudes trimestrales',@rol<>'DirectorArea')
        ) aviso(limite,accion,tipo,visible)
        WHERE @rol IN ('ResponsableArea','DirectorArea','DirectorPlanificacion','AnalistaPlanificacion','Planificador')
          AND aviso.limite BETWEEN statement_timestamp() AND statement_timestamp()+interval '30 days'
          AND aviso.visible
        """;

    private const string PlanesPei = """
        SELECT v.id,v.actualizado_en::date fecha,CASE
          WHEN v.estado='observado' AND @rol IN ('AnalistaPlanificacion','Planificador') THEN 'Corregir PEI'
          WHEN v.estado='corregido' AND @rol IN ('AnalistaPlanificacion','Planificador') THEN 'Reenviar PEI'
          WHEN v.estado='aprobado' AND @rol='DirectorPlanificacion' THEN 'Publicar PEI'
          WHEN v.estado='en_revision' AND NOT EXISTS (
            SELECT FROM sisplan.pei_transicion t WHERE t.pei_version_id=v.id AND t.revision>=etapa.envio
            AND t.accion IN ('enviar','revisar','validar_comite') AND t.emisor=current_setting('sisplan.emisor') AND t.sujeto=current_setting('sisplan.sujeto'))
          THEN CASE WHEN etapa.ultima='enviar' AND @rol='DirectorPlanificacion' THEN 'Revisar PEI'
                    WHEN etapa.ultima IN ('revisar','validar_comite') AND @rol='MaximaAutoridad' THEN 'Decidir PEI' END
          END accion,v.nombre detalle,'/peis/'||v.pei_id ruta
        FROM sisplan.pei_version v CROSS JOIN LATERAL (
          SELECT max(revision) FILTER (WHERE accion='enviar') envio,(array_agg(accion ORDER BY revision DESC))[1] ultima
          FROM sisplan.pei_transicion WHERE pei_version_id=v.id AND accion IN ('enviar','revisar','validar_comite')
        ) etapa WHERE v.estado<>'rechazado' AND NOT EXISTS(SELECT FROM sisplan.pei_version n WHERE n.pei_id=v.pei_id AND n.numero>v.numero AND n.estado<>'rechazado')
        """;
}
