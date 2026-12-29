"""Solo para Compose desechable. Ninguna dirección externa recibe mensajes."""
import re
import secrets
import time
from urllib.request import urlopen
from playwright.sync_api import sync_playwright, expect
import f0

BUZON = 'http://127.0.0.1:8025/api/v1/'
password, seed = secrets.token_urlsafe(24), secrets.token_hex(32)
for _ in range(120):
    try:
        with urlopen(f0.ORIGEN + '/realms/sisplan', timeout=2):
            break
    except OSError:
        time.sleep(1)
else:
    raise SystemExit('No arrancó el realm de prueba')
f0.alta_usuarios(password, seed)
f0.habilitar_correo_local('127.0.0.1')

class Denegado(Exception):
    pass

def buzon():
    return f0.consultar(BUZON+'messages')['messages']

def probar(pagina, caso):
    campo = pagina.locator('[name=correo]')
    expect(campo).to_be_visible()
    if caso=='limite':
        expect(pagina.get_by_text('Espera antes', exact=False)).to_be_visible()
        raise Denegado
    mensaje = buzon()[0]
    assert [p['Address'] for p in mensaje['To']] == ['f0-analista@example.invalid']
    texto = f0.consultar(BUZON+'message/'+mensaje['ID'])['Text']
    codigo = re.search(r'Código: (\d{6})', texto)[1]
    def enviar(valor):
        campo.fill(valor)
        f0.enviar_formulario(pagina, 'form:has([name=correo]) [type=submit]')
    if caso=='caducidad':
        time.sleep(9)
        enviar(codigo)
        expect(pagina.get_by_text('Código vencido', exact=False)).to_be_visible()
        raise Denegado
    if caso=='intentos':
        for _ in range(3):
            enviar('000000' if codigo!='000000' else '111111')
        expect(pagina.get_by_text('Límite de intentos', exact=False)).to_be_visible()
        enviar(codigo)
        expect(campo).to_be_visible()
        raise Denegado
    enviar(codigo)

from http.server import BaseHTTPRequestHandler, HTTPServer
from threading import Thread

class Retorno(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response_only(200)
        self.end_headers()

server = HTTPServer(('127.0.0.1',4200), Retorno)
Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as pw, pw.chromium.launch() as browser:
    def entrar(caso):
        return f0.login(browser, f0.CLIENTE, 'analista', password, caso, segundo_factor=probar)
    def denegar(caso):
        try:
            entrar(caso)
        except Denegado:
            print(caso, 'PASS')
            return
        raise AssertionError(caso)
    assert f0.declaraciones(entrar('valido'))['sub']==f0.sub(4)
    print('Correo por SMTP local y canje OIDC con PKCE PASS')
    denegar('limite')
    time.sleep(3)
    denegar('caducidad')
    denegar('intentos')
    token=f0.login(browser, f0.CLIENTE,'auditor',password,f0.semilla_cuenta(seed,'auditor'))
    assert f0.declaraciones(token)['sub']==f0.sub(7) and len(buzon())==3
    print('Auditor mantiene TOTP sin correo PASS')
    admin = f0.token_admin()
    ruta = f0.ADMIN+'/users/'+f0.sub(4)
    perfil = f0.consultar(ruta, token=admin)
    perfil['emailVerified'] = False
    f0.consultar(ruta, token=admin, metodo='PUT', datos=perfil)
    token = f0.login(browser, f0.CLIENTE,'analista',password,f0.semilla_cuenta(seed,'analista'))
    assert f0.declaraciones(token)['sub']==f0.sub(4) and len(buzon())==3
    print('Sin verificación de correo se exige TOTP PASS')
