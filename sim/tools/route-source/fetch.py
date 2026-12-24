from workspace import cache_dir
import json,gzip,urllib.request,pathlib,datetime
root=cache_dir('route-source')
air=json.load(open(cache_dir('airdata') / 'aircraft-final.json'));sur=json.load(gzip.open(cache_dir('surface') / 'tracks.json.gz'))
print(type(sur),list(sur)[:4] if isinstance(sur,dict) else len(sur),flush=True)
if isinstance(sur,dict):sur=sur['tracks']
ids=sorted({a['id'] for a in air+sur if not a['id'].startswith('~')})
payload={'limit':10000,'window_days':2,'end_date':'2026-12-13T23:50:00Z','start_from':'2026-12-12T22:00:00Z','include_path':False,'match':{'icao24':ids}}
def post(payload):
 req=urllib.request.Request('https://adsb.aero/api/v1/query',json.dumps(payload).encode(),headers={'Content-Type':'application/json','User-Agent':'BayArea-ADSB-replay'})
 with urllib.request.urlopen(req,timeout=90) as res:return json.load(res)
if __name__=='__main__':
 records=[]
 while True:
  data=post(payload);records.extend(data['flights']);print(len(records),flush=True)
  if not data['cursor']:break
  payload['cursor']=data['cursor']
 (root/'result.json').write_text(json.dumps(records))
