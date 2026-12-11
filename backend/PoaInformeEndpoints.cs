using System.Globalization;
using System.IO.Compression;
using System.Xml;
using System.Xml.Linq;

namespace Sisplan.Api;

internal static partial class PoaProgramacionEndpoints
{
    private static async Task<IResult> DescargarInformePoaAsync(Guid id, SesionInstitucional source, CancellationToken ct)
    {
        await using var tx = await source.Conexion.BeginTransactionAsync(System.Data.IsolationLevel.RepeatableRead, ct);
        var plan = await ReadPlanAsync(source.Conexion, tx, id, false, ct);
        if (plan is null) return MissingPlan();
        if (plan.Estado is not ("publicado" or "en_ejecucion" or "cerrado"))
            return Conflict("El informe está disponible después de publicar el POA.");

        var filas = await LeerSeguimientoPoaAsync(id, source.Conexion, tx, ct);
        await tx.CommitAsync(ct);
        if (filas is not { Count: > 0 })
            return Conflict("No hay actividades programadas para este POA.");

        var bytes = CrearInformeExcel(plan, source.Activa!.Nombre, filas);
        return Results.File(bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
            $"POA-{plan.Anio}-seguimiento.xlsx");
    }

    private static byte[] CrearInformeExcel(Plan plan, string institucion, List<FilaInformePoa> filas)
    {
        XNamespace x = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
        XNamespace relaciones = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
        XNamespace paquete = "http://schemas.openxmlformats.org/package/2006/relationships";
        XNamespace tipos = "http://schemas.openxmlformats.org/package/2006/content-types";

        XElement Texto(string valor) => new(x + "c", new XAttribute("t", "inlineStr"), new XElement(x + "is",
            new XElement(x + "t", string.Concat(valor.Where(c => XmlConvert.IsXmlChar(c) || char.IsSurrogate(c))))));
        XElement Cifra(string? valor)
        {
            if (valor is null) return new(x + "c");
            // Excel conserva hasta 15 dígitos significativos en una celda numérica.
            if (valor.Replace(".", "").Trim('0').Length > 15) return Texto(valor);
            return new(x + "c", new XElement(x + "v", valor));
        }
        XElement Fila(params XElement[] celdas) => new(x + "row", celdas);

        var periodo = string.Create(CultureInfo.InvariantCulture, $"{plan.Inicio:dd/MM/yyyy} al {plan.Fin:dd/MM/yyyy}");
        var datos = new XElement(x + "sheetData",
            Fila(Texto($"Informe de seguimiento del POA {plan.Anio}")),
            Fila(Texto("Institución"), Texto(institucion)),
            Fila(Texto("Período"), Texto(periodo)),
            Fila(Texto("Revisión"), Cifra(plan.Revision.ToString(CultureInfo.InvariantCulture))),
            Fila(Texto("Producto"), Texto("Actividad"), Texto("Unidad"), Texto("Meta"),
                Texto("Ejecución validada"), Texto("Cumplimiento (%)"), Texto("Estado del cálculo")),
            filas.Select(fila => Fila(Texto(fila.Producto), Texto(fila.Actividad), Texto(fila.Unidad),
                Cifra(fila.Meta), Cifra(fila.Resultado.Ejecutado), Cifra(fila.Resultado.Cumplimiento),
                Texto(fila.Resultado.Estado switch
                {
                    "calculado" => "Calculado",
                    "sin_base" => "Sin base de cálculo (meta 0)",
                    "metodo_pendiente" => "Método de cálculo pendiente",
                    _ => "Pendiente de avances validados",
                }))));

        using var memoria = new MemoryStream();
        using (var zip = new ZipArchive(memoria, ZipArchiveMode.Create, leaveOpen: true))
        {
            void Guardar(string ruta, XElement contenido)
            {
                using var archivo = zip.CreateEntry(ruta).Open();
                contenido.Save(archivo);
            }

            Guardar("[Content_Types].xml", new XElement(tipos + "Types",
                new XElement(tipos + "Default", new XAttribute("Extension", "rels"),
                    new XAttribute("ContentType", "application/vnd.openxmlformats-package.relationships+xml")),
                new XElement(tipos + "Default", new XAttribute("Extension", "xml"),
                    new XAttribute("ContentType", "application/xml")),
                new XElement(tipos + "Override", new XAttribute("PartName", "/xl/workbook.xml"),
                    new XAttribute("ContentType", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml")),
                new XElement(tipos + "Override", new XAttribute("PartName", "/xl/worksheets/seguimiento.xml"),
                    new XAttribute("ContentType", "application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"))));
            Guardar("_rels/.rels", new XElement(paquete + "Relationships",
                new XElement(paquete + "Relationship", new XAttribute("Id", "rId1"),
                    new XAttribute("Type", relaciones.NamespaceName + "/officeDocument"), new XAttribute("Target", "xl/workbook.xml"))));
            Guardar("xl/workbook.xml", new XElement(x + "workbook", new XAttribute(XNamespace.Xmlns + "r", relaciones),
                new XElement(x + "sheets", new XElement(x + "sheet", new XAttribute("name", "Seguimiento"),
                    new XAttribute("sheetId", "1"), new XAttribute(relaciones + "id", "rId1")))));
            Guardar("xl/_rels/workbook.xml.rels", new XElement(paquete + "Relationships",
                new XElement(paquete + "Relationship", new XAttribute("Id", "rId1"),
                    new XAttribute("Type", relaciones.NamespaceName + "/worksheet"), new XAttribute("Target", "worksheets/seguimiento.xml"))));
            var columnas = new[] { 29, 36, 14, 15, 22, 22, 34 };
            Guardar("xl/worksheets/seguimiento.xml", new XElement(x + "worksheet",
                new XElement(x + "cols", columnas.Select((ancho, i) => new XElement(x + "col",
                    new XAttribute("min", i + 1), new XAttribute("max", i + 1), new XAttribute("width", ancho),
                    new XAttribute("customWidth", "1")))), datos));
        }
        return memoria.ToArray();
    }
}
