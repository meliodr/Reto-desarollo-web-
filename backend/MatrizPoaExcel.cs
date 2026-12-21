using System.IO.Compression;
using System.Xml;
using System.Xml.Linq;
using System.Text.RegularExpressions;

namespace Sisplan.Api;

internal static class MatrizPoaExcel
{
    private static readonly XNamespace S="http://schemas.openxmlformats.org/spreadsheetml/2006/main";
    internal sealed record Fila(int FilaExcel,string Codigo,string Producto,string Actividad,string Unidad,string Meta,string?[] Meses,string Responsable,string Involucrados,string Eje,string Medio)
    {
        // Se conservan los nombres con comas y el texto literal de la celda.
        public string[] ReferenciasInvolucrados => Involucrados.Split([';', '\r', '\n'],
            StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries);
    }
    internal sealed record Incidencia(int Fila,string Campo,string Causa);
    internal sealed record Revision(string Institucion,string Area,string Periodo,List<Fila> Filas,List<Incidencia> Incidencias);
    internal static (SortedDictionary<int,Dictionary<string,string>> Filas,string[] Combinaciones) LeerHoja(Stream stream,string nombreHoja)
    {
        using var zip=new ZipArchive(stream,ZipArchiveMode.Read,true);
        if(zip.Entries.Count>300 || zip.Entries.Sum(e=>e.Length)>24_000_000) throw new InvalidDataException("La matriz supera el tamaño permitido.");
        XDocument LeerXml(string nombre){var entry=zip.GetEntry(nombre) ?? throw new InvalidDataException("Falta una parte de la matriz Excel."); using var raw=entry.Open(); using var reader=XmlReader.Create(raw,new XmlReaderSettings{DtdProcessing=DtdProcessing.Prohibit,XmlResolver=null,MaxCharactersInDocument=8_000_000});return XDocument.Load(reader);}
        var sheet=LeerXml("xl/workbook.xml").Descendants(S+"sheet").SingleOrDefault(x=>string.Equals((string?)x.Attribute("name"),nombreHoja,StringComparison.OrdinalIgnoreCase)) ?? throw new InvalidDataException($"Se requiere la hoja {nombreHoja}.");
        var rel=(string?)sheet.Attribute(XName.Get("id","http://schemas.openxmlformats.org/officeDocument/2006/relationships"));
        var file=(string?)LeerXml("xl/_rels/workbook.xml.rels").Root?.Elements().SingleOrDefault(x=>(string?)x.Attribute("Id")==rel)?.Attribute("Target");
        if(file is null || !Regex.IsMatch(file,@"^(/xl/)?worksheets/[a-zA-Z0-9_-]+\.xml$"))throw new InvalidDataException("La hoja no es una matriz local válida.");
        var shared=zip.GetEntry("xl/sharedStrings.xml") is null?Array.Empty<string>():LeerXml("xl/sharedStrings.xml").Descendants(S+"si").Select(x=>string.Concat(x.Descendants(S+"t").Select(t=>t.Value))).ToArray();
        var rows=new SortedDictionary<int,Dictionary<string,string>>();
        var hoja=LeerXml(file.StartsWith('/')?file[1..]:"xl/"+file);
        foreach(var row in hoja.Descendants(S+"row")){
            if(!int.TryParse((string?)row.Attribute("r"),out var n)||n<1||n>10000)throw new InvalidDataException("Fila fuera de rango.");
            var cells=new Dictionary<string,string>();foreach(var cell in row.Elements(S+"c")){
                var col=Regex.Match((string?)cell.Attribute("r")??"",@"^[A-Z]+").Value;
                var v=(string?)cell.Element(S+"v")??"";var type=(string?)cell.Attribute("t");
                if(type=="s"){if(!int.TryParse(v,out var i)||i<0||i>=shared.Length)throw new InvalidDataException("Texto de celda inválido.");v=shared[i];}
                if(type=="inlineStr")v=string.Concat(cell.Descendants(S+"t").Select(t=>t.Value));
                if(cell.Element(S+"f") is not null)v="[fórmula: revisar en origen]";
                if(v.Trim().Length>0) cells.Add(col,v.Trim());
            } if(cells.Count>0)rows.Add(n,cells);
        }
        return (rows,hoja.Descendants(S+"mergeCell").Select(c=>(string?)c.Attribute("ref")??"").ToArray());
    }
    // Solo se hereda el valor de la primera celda del propio bloque vertical.
    internal static Dictionary<int, string> EjesCombinados(string[] rangos, string columna,
        int primeraFila, Func<int, string, string> valor)
    {
        var ejes = new Dictionary<int, string>();
        var patron = new Regex($@"^{columna}([0-9]+):{columna}([0-9]+)$");
        foreach (var rango in rangos)
        {
            var m = patron.Match(rango);
            if (!m.Success) continue;
            if (!int.TryParse(m.Groups[1].Value, out var inicio) || !int.TryParse(m.Groups[2].Value, out var fin)
                || fin > 10000 || inicio < 1 || inicio > fin)
                throw new InvalidDataException("Eje combinado inválido.");
            if (inicio < primeraFila) continue;
            var eje = valor(inicio, columna);
            for (var n = inicio; n <= fin; n++)
                if ((n != inicio && valor(n, columna).Length != 0) || !ejes.TryAdd(n, eje))
                    throw new InvalidDataException("Los bloques de eje se solapan.");
        }
        return ejes;
    }

    public static Revision Leer(Stream stream)
    {
        var (rows,combinaciones)=LeerHoja(stream,"Matriz POA");
        string V(int n,string col)=>rows.TryGetValue(n,out var cells)?cells.GetValueOrDefault(col,""):"";
        if(!V(9,"C").Contains("Producto",StringComparison.OrdinalIgnoreCase)||!V(9,"D").Contains("Activ",StringComparison.OrdinalIgnoreCase)||!V(9,"I").Contains("Mensual",StringComparison.OrdinalIgnoreCase))throw new InvalidDataException("Los encabezados no corresponden a la matriz institucional de POA.");
        var filas=new List<Fila>();var incidencias=new List<Incidencia>();
        var ejes = EjesCombinados(combinaciones, "B", 12, V);
        foreach(var n in rows.Keys.Where(n=>n>=12)){
            var producto=V(n,"C");var codigo=Regex.Match(producto,@"^Producto\s+(\d+)\b",RegexOptions.IgnoreCase).Groups[1].Value;
            var meses=Enumerable.Range('I',12).Select(c=>V(n,((char)c).ToString()) is {Length:>0} v?v:null).ToArray();
            filas.Add(new(n,codigo,producto,V(n,"D"),V(n,"E"),V(n,"H"),meses,V(n,"V"),V(n,"G"),ejes.GetValueOrDefault(n,V(n,"B")),V(n,"F")));
            foreach(var (campo,valor) in new[]{("producto",producto),("código",codigo),("actividad",V(n,"D")),("unidad",V(n,"E")),("meta anual",V(n,"H"))})if(valor.Length==0)incidencias.Add(new(n,campo,"Falta un dato obligatorio; no se incorporará automáticamente."));
        }
        foreach(var grupo in filas.Where(f=>f.Codigo.Length>0).GroupBy(f=>f.Codigo).Where(g=>g.Count()>1)) foreach(var fila in grupo) incidencias.Add(new(fila.FilaExcel,"código","Numeración repetida en filas "+string.Join(", ",grupo.Select(f=>f.FilaExcel))));
        if(filas.Count>1000)throw new InvalidDataException("La matriz contiene más de 1000 filas.");
        if(filas.Count==0)throw new InvalidDataException("La matriz no tiene filas de producto.");
        return new(V(3,"C"),V(7,"B"),V(5,"C"),filas,incidencias);
    }
}
