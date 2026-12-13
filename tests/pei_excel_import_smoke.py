"""Prueba RF061-062 con matriz DIGEMAPS real y API/BD desechables."""
import json, os, uuid
from urllib.error import HTTPError
from urllib.request import Request, urlopen
base=os.getenv('SISPLAN_API_BASE','http://127.0.0.1:5080/api/v1').rstrip('/')
headers={'Authorization':'Bearer '+os.environ['SISPLAN_ANALISTA_TOKEN'],'X-Institucion-Id':os.getenv('SISPLAN_INSTITUCION_ID','00000000-0000-4000-8000-000000000001'),'Accept':'application/json'}
def call(path,status,method='GET',payload=None,extra=None):
 h=headers|(extra or {}); body=None
 if payload is not None:h['Content-Type']='application/json';body=json.dumps(payload).encode()
 try:r=urlopen(Request(base+path,data=body,headers=h,method=method),timeout=25)
 except HTTPError as e:r=e
 with r:
  data=r.read();assert r.status==status,(path,r.status,status,data[:500])
  return (json.loads(data) if data else None),r.headers
pei,_=call('/peis',201,'POST',{'nombre':'PEI DIGEMAPS '+uuid.uuid4().hex[:8],'tipo':'ordinario','fechaInicio':'2026-01-01','fechaFin':'2029-12-31','mision':'','vision':'','valores':''})
path=f"/peis/{pei['id']}/excel"; blob=open(os.environ['SISPLAN_MATRIZ_PEI'],'rb').read();assert len(blob)<3_000_000
try:r=urlopen(Request(base+path,data=blob,headers=headers|{'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'},method='POST'),timeout=30)
except HTTPError as e:r=e
with r:
 raw=r.read();assert r.status==200,(r.status,raw[:500]);stage=json.loads(raw)
items=stage['revision']['objetivos'];assert len(items)==20 and len({x['eje'] for x in items})==6 and not stage['revision']['incidencias']
call(path,200);confirm=path+'/'+stage['id']+'/confirmar';call(confirm,400,'POST',{'objetivos':items[:-1]})
assert call(f"/peis/{pei['id']}/mapa",200)[0]['ejes']==[]
call(confirm,200,'POST',{'objetivos':items});mapa,_=call(f"/peis/{pei['id']}/mapa",200)
assert len(mapa['ejes'])==6 and sum(len(e['objetivos']) for e in mapa['ejes'])==20
assert sum(len(o['indicadores']) for e in mapa['ejes'] for o in e['objetivos'])==20
objetivos=[o for eje in mapa['ejes'] for o in eje['objetivos']]; assert all(any(o['descripcion']==fila['nombre'] for o in objetivos) for fila in items), 'Descripción original truncada'
assert call(path,200)[0]['confirmada'];call(confirm,409,'POST',{'objetivos':items})
print('RF061-062 PEI: matriz real (6 ejes, 20 objetivos/indicadores), omisión no persistió, confirmación e idempotencia verificadas.')
