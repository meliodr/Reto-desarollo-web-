using System.Security.Cryptography;
using System.Text.Json;
using Npgsql;

namespace Sisplan.Api;

internal static partial class PoaProgramacionEndpoints
{
    static readonly JsonSerializerOptions ExcelJson = new(JsonSerializerDefaults.Web);
    private static async Task<IResult> PrepararExcel(Guid id,HttpRequest request,SesionInstitucional source,CancellationToken ct){
        const int max=3_000_000;
        if(request.ContentLength>max)return Results.StatusCode(413);
        if(request.ContentType!="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")return Results.StatusCode(415);
        await using var tx=await source.Conexion.BeginTransactionAsync(ct);
        var (plan,error)=await LockedPlanAsync(id,request,source.Conexion,tx,ct);if(error is not null)return error;
        if(!Editable(plan!.Estado))return Conflict("Solo se admite revisión de Excel en formulación.");
        if(plan.MultiArea)return Conflict("En este POA cada área registra sus fichas desde Programación.");
        using var buffer=new MemoryStream();var block=new byte[32768];int count;
        while((count=await request.Body.ReadAsync(block,ct))>0){if(buffer.Length+count>max)return Results.StatusCode(413);buffer.Write(block,0,count);}buffer.Position=0;
        MatrizPoaExcel.Revision revision;
        try {revision=MatrizPoaExcel.Leer(buffer);} catch(Exception e) when(e is InvalidDataException or System.Xml.XmlException or InvalidOperationException or ArgumentException){return FieldError("archivo","Libro inválido o no compatible. Se requiere la hoja Matriz POA con sus encabezados institucionales.");}
        var hash=Convert.ToHexString(SHA256.HashData(buffer.ToArray()));
        if(!revision.Periodo.Contains(plan.Anio.ToString()))revision.Incidencias.Add(new(5,"período","El año de la matriz no corresponde al expediente."));
        foreach(var fila in revision.Filas)revision.Incidencias.Add(new(fila.FilaExcel,"responsable","Vincula el cargo del Excel a una cuenta activa del área antes de confirmar."));
        var json=JsonSerializer.Serialize(revision,ExcelJson);
        await using var cmd=new NpgsqlCommand("INSERT INTO sisplan.poa_importacion(id,poa_id,huella,revision_excel) VALUES (@import,@id,@hash,@json::jsonb) ON CONFLICT(poa_id,huella) DO NOTHING",source.Conexion,tx);
        cmd.Parameters.AddWithValue("import",Guid.NewGuid());cmd.Parameters.AddWithValue("id",id);cmd.Parameters.AddWithValue("hash",hash);cmd.Parameters.AddWithValue("json",json);await cmd.ExecuteNonQueryAsync(ct);
        cmd.CommandText="SELECT id FROM sisplan.poa_importacion WHERE poa_id=@id AND huella=@hash";var import=await cmd.ExecuteScalarAsync(ct);await tx.CommitAsync(ct);
        return Results.Ok(new {id=import,revision,confirmada=await ExcelConfirmada(id,(Guid)import!,source,ct),estrategia=await EstrategiaExcelAsync(id,source,ct)});
    }
    private static async Task<bool> ExcelConfirmada(Guid id,Guid carga,SesionInstitucional source,CancellationToken ct){await using var cmd=new NpgsqlCommand("SELECT confirmada_en IS NOT NULL FROM sisplan.poa_importacion WHERE poa_id=@id AND id=@carga",source.Conexion);cmd.Parameters.AddWithValue("id",id);cmd.Parameters.AddWithValue("carga",carga);return await cmd.ExecuteScalarAsync(ct) is true;}
    private static async Task<IResult> RevisionesExcel(Guid id,SesionInstitucional source,CancellationToken ct){
        await using var cmd=new NpgsqlCommand("SELECT id,revision_excel::text,confirmada_en IS NOT NULL AS confirmada FROM sisplan.poa_importacion WHERE poa_id=@id ORDER BY creada_en DESC LIMIT 1",source.Conexion);cmd.Parameters.AddWithValue("id",id);
        Guid carga; bool confirmada; MatrizPoaExcel.Revision? revision;
        await using(var reader=await cmd.ExecuteReaderAsync(ct)){
            if(!await reader.ReadAsync(ct))return Results.NoContent();
            carga=reader.GetGuid(0);confirmada=reader.GetBoolean(2);revision=JsonSerializer.Deserialize<MatrizPoaExcel.Revision>(reader.GetString(1),ExcelJson);
        }
        return Results.Ok(new{id=carga,confirmada,revision,estrategia=await EstrategiaExcelAsync(id,source,ct)});
    }
}
