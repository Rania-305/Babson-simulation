"""Run locally with Python 3 and internet access. Downloads references, not game textures."""
import json, pathlib, urllib.request, concurrent.futures
root=pathlib.Path(__file__).resolve().parent
jobs=[]
for b in json.loads((root/'buildings.json').read_text()):
 for n,p in enumerate(b['photos'],1): jobs.append((b['id'],n,p))
def fetch(job):
 i,n,p=job; folder=root/'photos'/i; folder.mkdir(parents=True,exist_ok=True)
 try:
  req=urllib.request.Request(p['url'],headers={'User-Agent':'BabsonSimulatorReference/1.0 (educational visual reference)'})
  with urllib.request.urlopen(req,timeout=30) as r:
   typ=r.headers.get_content_type(); ext={'image/jpeg':'jpg','image/png':'png','image/webp':'webp'}.get(typ)
   if not ext: raise ValueError('Not a supported image: '+typ)
   dest=folder/f'{n:02d}.{ext}'; dest.write_bytes(r.read())
  return {'id':i,'index':n,'path':str(dest.relative_to(root)),**p}
 except Exception as e: return {'id':i,'index':n,'error':str(e),**p}
with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool: results=list(pool.map(fetch,jobs))
(root/'download-results.json').write_text(json.dumps(results,indent=2)); print(sum('path' in x for x in results),'downloaded of',len(results),'references; see download-results.json')
