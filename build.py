from pathlib import Path
import base64, hashlib, json, re
root=Path(__file__).resolve().parent
source=root/'src'
commit='3538dc46a909c4d785464423041b72c9b797246c'
version=re.search(r"^\s+version:\s*'([^']+)'",(source/'sim.js').read_text(),re.M).group(1)
imports={}
module_names=sorted(path.stem for path in source.glob('*.js') if path.stem != 'main')
for name in module_names:
    code=(source/f'{name}.js').read_bytes()
    imports[f'@game/{name}']='data:text/javascript;base64,'+base64.b64encode(code).decode()
all_code='\n'.join((source/f'{name}.js').read_text() for name in module_names+['main'])
modules=sorted(set(re.findall(r"from ['\"]@gamekit/([^'\"]+)",all_code)))
for name in modules:
    imports[f'@gamekit/{name}']=f'https://cdn.jsdelivr.net/gh/byh-playground/bloom-gamekit@{commit}/{name}.js'
html=(source/'template.html').read_text().replace('{{GAME_VERSION}}',version).replace('/*__CSS__*/',(source/'style.css').read_text()).replace('/*__IMPORTMAP__*/',json.dumps({'imports':imports},ensure_ascii=False)).replace('/*__MAIN__*/',(source/'main.js').read_text())
dist=root/'dist';dist.mkdir(exist_ok=True)
# Keep the existing download path on the same release while links are migrated.
for name in ['index.html','pinmori.html','pin-village.html']:(dist/name).write_text(html)
(root/'.openai').mkdir(exist_ok=True)
(root/'.openai/hosting.json').write_text(json.dumps({'static':{'directory':'dist'}},indent=2))
print(json.dumps({'htmlBytes':len(html.encode()),'sha256':hashlib.sha256(html.encode()).hexdigest(),'externalModules':modules,'entrypoint':str(dist/'pinmori.html')},indent=2))
