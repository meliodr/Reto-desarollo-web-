namespace Sisplan.Api;

// RF-045/046/048. Las decisiones se toman con el valor sin redondear.
internal static class CumplimientoPoa
{
    public static bool TieneFormulaValidada(string? regla) => regla is "acumulativa" or "valor_final";
    public static bool ReglaValida([System.Diagnostics.CodeAnalysis.NotNullWhen(true)] string? regla) => TieneFormulaValidada(regla) || regla is "reduccion" or "maximo" or "promedio";

    public static decimal? Porcentaje(decimal? verificado, decimal? meta) =>
        meta is > 0 ? (verificado ?? 0m) * 100m / meta.Value : null;

    public static decimal? Porcentaje(decimal? verificado, decimal? meta, string? regla) =>
        TieneFormulaValidada(regla) ? Porcentaje(verificado, meta) : null;

    public static string Semaforo(decimal? porcentaje) => porcentaje switch
    {
        null => "no_aplica",
        >= 90 => "verde",
        >= 70 => "amarillo",
        _ => "rojo"
    };

    public static decimal? Presentar(decimal? porcentaje)
    {
        if (porcentaje is not decimal valor) return null;
        var redondeado = Math.Round(valor, 2);
        return Semaforo(redondeado) == Semaforo(valor) ? redondeado : valor;
    }
}
