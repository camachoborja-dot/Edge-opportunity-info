"""Optional Chromium integration test. Run: python test/browser-smoke.py [project root]
Requires Python Playwright + Chromium (pip install playwright; playwright install chromium).
All feed responses are simulated; no external requests or credentials are used.
"""
import asyncio, contextlib, functools, http.server, json, os, pathlib, shutil, sys, threading
from playwright.async_api import async_playwright
root=pathlib.Path(sys.argv[1]).resolve() if len(sys.argv)>1 else pathlib.Path(__file__).resolve().parents[1]
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(root/'public')))
threading.Thread(target=server.serve_forever,daemon=True).start(); origin=f'http://localhost:{server.server_port}'
from urllib.parse import urlparse, parse_qs

def response(city):
    def item(id,title,scope,cityids):return {'id':id,'title':title,'category':'Career','signal':'TEST','description':'Fixture de prueba, no oferta real','value':'Test','source':'Mock','geo':{'scope':scope,'country':'MX' if scope!='global' else None,'cityIds':cityids}}
    local=[item('cdmx','Local CDMX','local',['mx-cdmx']),item('gdl','Local Guadalajara','local',['mx-guadalajara'])]
    if city:local=[x for x in local if city in x['geo']['cityIds']]
    return {'location':{'country':'MX','city':city},'items':local+[item('national','Oferta nacional','national',[]),item('global','Señal internacional','global',[])],'statuses':[{'name':'Mock','ok':True,'status':'4 resultados'}],'fetchedAt':'2026-12-13T00:00:00Z'}

async def run():
    async with async_playwright() as pw:
        exe=os.environ.get('CHROMIUM_PATH') or shutil.which('chromium') or shutil.which('google-chrome');browser=await pw.chromium.launch(executable_path=exe,headless=True,args=['--no-sandbox'])
        ctx=await browser.new_context(geolocation={'latitude':19.4326,'longitude':-99.1332,'accuracy':50},permissions=['geolocation'],viewport={'width':390,'height':844})
        requests=[];errors=[];delay_cdmx=False
        async def route(r):
            u=urlparse(r.request.url)
            if u.netloc!=urlparse(origin).netloc:return await r.abort()
            if u.path!='/api/feed':
                static={'/':('dashboard.html','text/html; charset=utf-8'),'/index.html':('dashboard.html','text/html; charset=utf-8'),'/edge-geo.js':('edge-geo.js','text/javascript'),'/edge-location.js':('edge-location.js','text/javascript'),'/edge-location.css':('edge-location.css','text/css')}
                f=static.get(u.path)
                if f:return await r.fulfill(body=(root/'public'/f[0]).read_bytes(),content_type=f[1])
                return await r.fulfill(status=404,body='Not found')
            q=parse_qs(u.query);requests.append(q);assert set(q)<= {'city','country'};assert q.get('country')==['MX'];city=q.get('city',[None])[0]
            if city=='mx-cdmx' and delay_cdmx:await asyncio.sleep(.35)
            with contextlib.suppress(Exception):await r.fulfill(json=response(city))
        await ctx.route('**/*',route)
        page=await ctx.new_page();page.on('pageerror',lambda e:errors.append(str(e)))
        await page.add_init_script("""window.geoCalls=0;const g=navigator.geolocation;const original=g.getCurrentPosition.bind(g);g.getCurrentPosition=(...a)=>{window.geoCalls++;return original(...a)};""")
        await page.goto(origin);await page.get_by_role('heading',name='Oferta nacional').wait_for();assert await page.evaluate('window.geoCalls')==0;assert requests[-1]=={'country':['MX']};print('PASS 1: no automatic GPS permission; general feed')
        await page.locator('#edge-detect').click();await page.wait_for_function("document.querySelector('#edge-city').value==='mx-cdmx'");assert await page.evaluate('window.geoCalls')==1;assert requests[-1]=={'country':['MX']};assert await page.evaluate("localStorage.getItem('edge.location.city.v1')") is None
        await page.locator('#edge-apply').click();await page.get_by_role('heading',name='Local CDMX').wait_for();await page.wait_for_function("!Array.from(document.querySelectorAll('h3')).some(x=>x.textContent==='Local Guadalajara')");assert requests[-1]['city']==['mx-cdmx'];assert await page.evaluate("localStorage.getItem('edge.location.city.v1')") is None;print('PASS 2: actual browser geolocation, explicit city confirmation, no GPS transmission or default persistence')
        await page.locator('#edge-scope').select_option('national');await page.get_by_role('heading',name='Oferta nacional').wait_for();assert await page.get_by_role('heading',name='Local CDMX').count()==0;await page.locator('#edge-scope').select_option('local');assert await page.get_by_role('heading',name='Oferta nacional').count()==0;await page.locator('#edge-scope').select_option('all');print('PASS 3: national and local filters')
        await page.locator('#edge-city').select_option('mx-guadalajara');await page.locator('#edge-remember').check();await page.locator('#edge-apply').click();await page.get_by_role('heading',name='Local Guadalajara').wait_for();assert await page.get_by_role('heading',name='Local CDMX').count()==0;assert await page.evaluate("localStorage.getItem('edge.location.city.v1')")=='mx-guadalajara';await page.reload();await page.get_by_role('heading',name='Local Guadalajara').wait_for();assert await page.evaluate('window.geoCalls')==0;print('PASS 4: manual city, opt-in persistence and reload')
        delay_cdmx=True;await page.locator('#edge-city').select_option('mx-cdmx');await page.locator('#edge-apply').click();await page.wait_for_timeout(50);await page.locator('#edge-city').select_option('mx-guadalajara');await page.locator('#edge-apply').click();await page.get_by_role('heading',name='Local Guadalajara').wait_for();await page.wait_for_timeout(450);assert await page.get_by_role('heading',name='Local CDMX').count()==0;print('PASS 5: rapid city change does not render stale city data')
        await page.locator('#edge-reset').click();await page.get_by_role('heading',name='Oferta nacional').wait_for();assert await page.evaluate("localStorage.getItem('edge.location.city.v1')") is None;assert requests[-1]=={'country':['MX']};await page.evaluate("() => { navigator.geolocation.getCurrentPosition=(_ok,fail)=>fail({code:1}); }");await page.locator('#edge-detect').click();await page.get_by_text('No se concedió el permiso.',exact=False).wait_for();await page.locator('#edge-city').select_option('mx-guadalajara');await page.locator('#edge-apply').click();await page.get_by_role('heading',name='Local Guadalajara').wait_for();print('PASS 6: forget city, denied permission, manual fallback')
        assert not errors,errors;await browser.close();print('6 browser scenarios passed; no JavaScript errors')
try:asyncio.run(run())
finally:server.shutdown();server.server_close()
