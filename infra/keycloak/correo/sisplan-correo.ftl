<#import "template.ftl" as layout>
<@layout.registrationLayout; section>
  <#if section == "header">Verifica tu correo
  <#elseif section == "form">
    <form action="${url.loginAction}" method="post">
      <label for="correo">Código de seis dígitos del correo de SISPLAN</label>
      <input id="correo" name="correo" class="${properties.kcInputClass!}" autofocus required
             inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" />
      <button type="submit" class="${properties.kcButtonClass!} ${properties.kcButtonPrimaryClass!}">Verificar código</button>
      <a href="${url.loginRestartFlowUrl}">Reiniciar acceso</a>
    </form>
  </#if>
</@layout.registrationLayout>
