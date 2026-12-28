FROM quay.io/keycloak/keycloak:26.8.2 AS build
WORKDIR /tmp
COPY CorreoFactory.java sisplan-correo.ftl ./
RUN mkdir -p out/META-INF/services out/theme-resources/templates && \
    printf '%s\n' sisplan.CorreoFactory > out/META-INF/services/org.keycloak.authentication.AuthenticatorFactory && \
    cp sisplan-correo.ftl out/theme-resources/templates/ && \
    printf -v cp "%s:" /opt/keycloak/lib/lib/main/*.jar && java -m jdk.compiler/com.sun.tools.javac.Main -proc:none -cp "$cp" -d out CorreoFactory.java && \
    java -m jdk.jartool/sun.tools.jar.Main cf correo.jar -C out .
FROM quay.io/keycloak/keycloak:26.8.2
COPY --from=build /tmp/correo.jar /opt/keycloak/providers/
