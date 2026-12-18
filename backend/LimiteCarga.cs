namespace Sisplan.Api;

// Solo los endpoints que reciben ficheros superan los 128 KiB predeterminados.
internal sealed record LimiteCarga(int MaxBytes)
{
    public const int MaxExcel = 3_000_000;
    public const int MaxAdjunto = 5 * 1024 * 1024;
    public static readonly LimiteCarga Excel = new(MaxExcel);
    // El JSON contiene el archivo en base64 y los campos del formulario.
    public static readonly LimiteCarga Adjunto = new(4 * ((MaxAdjunto + 2) / 3) + 128 * 1024);
}
