"""Install only the isolated Lecto sign-in frame in the existing ReID HTTPS vhost."""
import hashlib,os,shutil,subprocess,tempfile,time
from pathlib import Path
src=Path(__file__).resolve().parent
domain=os.environ.get('REID_WIDGET_HOST','id-re.ru')
if domain not in ('id-re.ru','id-re.online'):
 raise ValueError('unsupported ReID host')
mirrors=os.environ.get('REID_MIRRORS_ENABLED')=='true'
if domain=='id-re.online' and not mirrors:
 raise ValueError('enable mirrors before installing on id-re.online')
portals='https://lecto.clashcloud.dev'+(' https://folio.re-l.ru' if mirrors else '')
conf=Path('/etc/nginx/fastpanel2-available/id_re_ru_usr')/(domain+'.conf')
old=conf.read_text()
assert f'server_name {domain};' in old and old.count('location ^~ /api/auth/')==1
paths={'login':'index.html','confirm':'confirm.html','ui.js':'ui.js','confirm.js':'confirm.js','ui.css':'ui.css'}
target=Path('/var/www/reid-lecto-widget')
target.mkdir(mode=0o755,exist_ok=True)
assert target.is_dir() and not target.is_symlink() and target.stat().st_uid==0
stamp=str(time.time_ns())
dest=target/stamp
dest.mkdir(mode=0o755)
os.chmod(dest,0o755)
sections=[]
for uri,file in paths.items():
 shutil.copyfile(src/file,dest/file)
 os.chmod(dest/file,0o644)
 mime={'.html':'text/html','.js':'application/javascript','.css':'text/css'}[Path(file).suffix]
 ancestors=portals if file=='index.html' else "'none'"
 csp="default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors "+ancestors
 if file=='confirm.html':
  csp=csp.replace("form-action 'none'", "form-action 'self' "+portals)
 if file=='index.html':
  csp="default-src 'none'; script-src 'self' https://smartcaptcha.yandexcloud.net https://smartcaptcha.cloud.yandex.ru; style-src 'self' 'unsafe-inline'; frame-src https://smartcaptcha.yandexcloud.net https://smartcaptcha.cloud.yandex.ru; connect-src 'self' https://smartcaptcha.yandexcloud.net https://smartcaptcha.cloud.yandex.ru; img-src 'self' data: https://smartcaptcha.yandexcloud.net; base-uri 'none'; form-action 'none'; frame-ancestors "+ancestors
 sections.append(f""" location = /embed/lecto/{uri} {{
   alias {dest/file};
   types {{ }}
   default_type {mime};
   add_header Content-Security-Policy "{csp}" always;
   add_header X-Content-Type-Options nosniff always;
   add_header Referrer-Policy strict-origin always;
   add_header Cache-Control "no-store" always;
   limit_except GET {{ deny all; }}
 }}
""")
start='# BEGIN LECTO WIDGET'
end='# END LECTO WIDGET'
new=old
if start in new:
 new=new[:new.index(start)]+new[new.index(end)+len(end)+1:]
assert '/embed/lecto/' not in new
i=new.index('location ^~ /api/auth/')
new=new[:i]+start+'\n'+''.join(sections)+end+'\n'+new[i:]
backup=Path('/opt/reid')/('pre-widget-'+stamp+'.conf')
shutil.copy2(conf,backup)
assert conf.read_text()==old
def test():
 subprocess.run(['nginx','-t'],check=True)
 subprocess.run(['systemctl','reload','nginx'],check=True)
try:
 conf.write_text(new)
 test()
except BaseException:
 conf.write_text(old)
 test()
 raise
print('ReID static widget installed',stamp)
