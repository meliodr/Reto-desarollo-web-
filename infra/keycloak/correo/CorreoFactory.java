package sisplan;

import java.security.SecureRandom;
import java.util.Locale;
import org.keycloak.authentication.*;
import org.keycloak.authentication.authenticators.browser.OTPFormAuthenticator;
import org.keycloak.authentication.authenticators.browser.OTPFormAuthenticatorFactory;
import org.keycloak.email.EmailException;
import org.keycloak.email.EmailSenderProvider;
import org.keycloak.models.KeycloakSession;

/** Solo para la demostración de un nodo. Un reinicio invalida cualquier envío pendiente. */
public final class CorreoFactory extends OTPFormAuthenticatorFactory {
    private final Correo paso = new Correo();
    @Override public String getId() { return "sisplan-correo-demo"; }
    @Override public String getDisplayType() { return "SISPLAN · correo de demostración o TOTP"; }
    @Override public Authenticator create(KeycloakSession session) { return paso; }

    private static final class Correo extends OTPFormAuthenticator {
        private final SecureRandom random = new SecureRandom();
        private final int segundos = "true".equals(System.getenv("SISPLAN_PRUEBA_CORTA")) ? 8 : 180;
        private String sesion, codigo;
        private long vence, proximo;
        private int intentos;

        private boolean demo(AuthenticationFlowContext c) {
            return "sisplan".equals(c.getRealm().getName()) && "sisplan-web".equals(c.getAuthenticationSession().getClient().getClientId())
                && "30000000-0000-4000-8000-000000000004".equals(c.getUser().getId())
                && c.getUser().isEmailVerified() && c.getUser().getEmail()!=null
                && c.getUser().getEmail().equals(System.getenv("SISPLAN_CORREO_VERIFICADO"));
        }
        private String clave(AuthenticationFlowContext c) {
            var s = c.getAuthenticationSession();
            return s.getParentSession().getId() + ":" + s.getTabId();
        }
        private void error(AuthenticationFlowContext c, String mensaje) {
            c.failureChallenge(AuthenticationFlowError.INVALID_CREDENTIALS,
                c.form().setError(mensaje).createForm("sisplan-correo.ftl"));
        }
        @Override public void authenticate(AuthenticationFlowContext c) {
            if (!demo(c)) { super.authenticate(c); return; }
            synchronized (this) {
                long ahora = System.currentTimeMillis();
                if (ahora < proximo) { error(c,"Espera antes de solicitar otro código."); return; }
                proximo = ahora + (segundos == 8 ? 3000 : 30000);
                codigo = null;
                var valor = String.format(Locale.ROOT, "%06d", random.nextInt(1000000));
                try {
                    c.getSession().getProvider(EmailSenderProvider.class).send(c.getRealm().getSmtpConfig(),
                        c.getUser(), "SISPLAN · Inicio de sesión", "Código: " + valor + ". Vence en " + segundos + " segundos. No lo compartas.", null);
                } catch (EmailException ex) { error(c,"No se pudo enviar el código. Reinicia el acceso."); return; }
                codigo = valor;
                sesion = clave(c);
                vence = System.currentTimeMillis() + segundos * 1000L;
                intentos = 3;
            }
            c.challenge(c.form().createForm("sisplan-correo.ftl"));
        }
        @Override public void action(AuthenticationFlowContext c) {
            if (!demo(c)) { super.action(c); return; }
            synchronized (this) {
                if (codigo == null || !clave(c).equals(sesion) || System.currentTimeMillis() >= vence) {
                    error(c,"Código vencido o no disponible. Reinicia el acceso."); return;
                }
                if (!codigo.equals(c.getHttpRequest().getDecodedFormParameters().getFirst("correo"))) {
                    if (--intentos == 0) codigo = null;
                    error(c, intentos == 0 ? "Límite de intentos. Reinicia el acceso." : "Código incorrecto."); return;
                }
                codigo = null;
            }
            c.success();
        }
    }
}
