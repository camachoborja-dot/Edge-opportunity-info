"""Create an offline HTML preview; fail if any real image is unavailable."""
from pathlib import Path
import base64, hashlib, json, re, subprocess, tempfile, urllib.request, urllib.parse, shutil, time, urllib.error, email.utils, datetime
root=Path(__file__).resolve().parents[1]
data=json.loads((root/'review/edge-preview-4.3.json').read_text())
photos={}
agent='EDGE editorial preview/4.3 (github.com/camachoborja-dot/Edge-opportunity-info)'
with tempfile.TemporaryDirectory() as tmp:
    for index,a in enumerate(data['assets']):
        if index: time.sleep(10)
        filename=a['filename'].replace(' ','_')
        digest=hashlib.md5(filename.encode()).hexdigest()
        url='https://upload.wikimedia.org/wikipedia/commons/'+digest[0]+'/'+digest[:2]+'/'+urllib.parse.quote(filename)
        req=urllib.request.Request(url,headers={'User-Agent':agent})
        for attempt in range(2):
            try:
                response=urllib.request.urlopen(req,timeout=35)
                break
            except urllib.error.HTTPError as err:
                if err.code!=429 or attempt: raise
                retry=err.headers.get('Retry-After')
                try: delay=int(retry)
                except (ValueError,TypeError):
                    if retry:
                        delay=int((email.utils.parsedate_to_datetime(retry)-datetime.datetime.now(datetime.timezone.utc)).total_seconds())+1
                    else: delay=30
                delay=max(30,delay)
                if delay>90: raise RuntimeError('Source requests a longer cooldown; stop without bypassing.')
                print('RATE LIMIT: waiting',delay,'seconds',flush=True)
                time.sleep(delay)
        with response as res:
            if urllib.parse.urlparse(res.geturl()).hostname not in ('upload.wikimedia.org','thumb.wikimedia.org'):
                raise RuntimeError('Unexpected image host')
            if res.headers.get_content_type() not in ('image/jpeg','image/png'):
                raise RuntimeError('Not an image: '+a['id'])
            payload=res.read(13*1024*1024)
        if len(payload)>=13*1024*1024:
            raise RuntimeError('Image size exceeded')
        original=Path(tmp)/(a['id']+Path(filename).suffix.lower())
        original.write_bytes(payload)
        out=Path(tmp)/(a['id']+'.jpg')
        magick=shutil.which('magick') or shutil.which('convert')
        b=payload
        mime=res.headers.get_content_type()
        resized=False
        if magick:
            subprocess.run([magick,str(original),'-auto-orient','-resize','1100x1100>','-strip','-quality','86',str(out)],check=True,timeout=30)
            b=out.read_bytes()
            mime='image/jpeg'
            resized=True
        else:
            try:
                from PIL import Image, ImageOps
            except ImportError:
                pass
            else:
                with Image.open(original) as im:
                    im=ImageOps.exif_transpose(im).convert('RGB')
                    im.thumbnail((1100,1100))
                    im.save(out,'JPEG',quality=86)
                b=out.read_bytes()
                mime='image/jpeg'
                resized=True
        if len(b)<1000 or not (b.startswith(b'\xff\xd8') if mime=='image/jpeg' else b.startswith(b'\x89PNG\r\n\x1a\n')):
            raise RuntimeError('Invalid image bytes')
        photos[a['id']]={**a,'image':'data:'+mime+';base64,'+base64.b64encode(b).decode('ascii'),'resized':resized}
        print('PHOTO',a['id'],len(b),flush=True)
assert len(photos)==6
assert all(c['id'] in photos and all(o[3] in photos for o in c['options']) for c in data['cards'])
html=(root/'review/edge-preview-4.3.template.html').read_text()
assert html.count('__EDGE_DATA__')==1
html=html.replace('__EDGE_DATA__',json.dumps({'cards':data['cards'],'photos':photos},ensure_ascii=False).replace('<','\\u003c'))
out=root/'review-artifact'
out.mkdir(exist_ok=True)
(out/'EDGE-4.3.html').write_text(html)
(out/'LEEME.txt').write_text('Abre EDGE-4.3.html en tu navegador. Las seis fotos están incrustadas y no requieren internet. 4 fichas, 13 alternativas. Selección editorial fechada; no hay cuenta ni publicación en producción.')
print('PASS: 6 embedded photos, 4 cards, 13 options')
