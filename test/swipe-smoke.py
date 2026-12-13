"""Mobile swipe UI, actual app with mocked /api/feed. No secrets or deployments."""
import asyncio, contextlib, functools, http.server, os, pathlib, shutil, threading
from urllib.parse import urlparse, parse_qs
from playwright.async_api import async_playwright
root=pathlib.Path(__file__).resolve().parents[1]
class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(root/'public')))
threading.Thread(target=server.serve_forever,daemon=True).start(); origin=f'http://localhost:{server.server_port}'
def item(id,title,scope,cityids,category):
    return {'id':id,'title':title,'category':category,'signal':'TEST','description':'Fixture de prueba, no oferta real','value':'Test','source':'Mock','url':'https://example.com/','geo':{'scope':scope,'country':'MX' if scope!='global' else None,'cityIds':cityids}}
async def run():
    async with async_playwright() as pw:
        exe=os.environ.get('CHROMIUM_PATH') or shutil.which('chromium') or shutil.which('google-chrome')
        browser=await pw.chromium.launch(executable_path=exe,headless=True,args=['--no-sandbox'])
        ctx=await browser.new_context(viewport={'width':390,'height':844},is_mobile=True,has_touch=True,geolocation={'latitude':19.4326,'longitude':-99.1332,'accuracy':50},permissions=['geolocation'])
        errors=[];requests=[]
        async def route(r):
            u=urlparse(r.request.url)
            if u.netloc!=urlparse(origin).netloc:return await r.abort()
            if u.path!='/api/feed':
                f={'/':('index.html','text/html; charset=utf-8'),'/edge-geo.js':('edge-geo.js','text/javascript'),'/edge-content.js':('edge-content.js','text/javascript')}.get(u.path)
                if not f:return await r.fulfill(status=404,body='Not found')
                return await r.fulfill(body=(root/'public'/f[0]).read_bytes(),content_type=f[1])
            q=parse_qs(u.query);requests.append(q);assert set(q)<= {'city','country'}
            city=q.get('city',[None])[0]
            rows=[item('cdmx','Local CDMX','local',['mx-cdmx'],'Career'),item('gdl','Local Guadalajara','local',['mx-guadalajara'],'Career'),item('mx','Oferta nacional','national',[],'Markets'),item('global','Tendencia global','global',[],'Trends')]
            if city: rows=[x for x in rows if x['geo']['scope']!='local' or city in x['geo']['cityIds']]
            return await r.fulfill(json={'location':{'country':'MX','city':city},'items':rows,'statuses':[],'fetchedAt':'2026-12-13T00:00:00Z'})
        await ctx.route('**/*',route);p=await ctx.new_page();p.on('pageerror',lambda e:errors.append(str(e)))
        await p.add_init_script("""window.geoCalls=0;const g=navigator.geolocation;const original=g.getCurrentPosition.bind(g);g.getCurrentPosition=(...a)=>{window.geoCalls++;return original(...a)};""")
        await p.goto(origin);await p.locator('.slide').first.wait_for();assert await p.locator('.slide').count()==4;assert await p.evaluate('window.geoCalls')==0;assert requests[-1]=={'country':['MX']}
        # A native touch drag must move exactly one snap page.
        c=await ctx.new_cdp_session(p);r=await p.locator('#feed').bounding_box();x=r['x']+r['width']*.45;y0=r['y']+r['height']*.72;y1=r['y']+r['height']*.16
        await c.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y0}]})
        for i in range(1,13):
            await c.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x,'y':y0+(y1-y0)*i/12}]});await p.wait_for_timeout(22)
        await c.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]});await p.wait_for_function("document.querySelector('#counter').textContent==='2 / 4'");print('PASS 1: native touch snap')
        await p.locator('.slide').nth(1).locator('[data-detail]').click();await p.locator('[data-action=toggle-save]').click();await p.locator('[data-action=close]').click();await p.locator('#nav [data-nav=saved]').click();assert await p.locator('.listrow').count()==1;print('PASS 2: details and collection')
        await p.locator('#nav [data-nav=explore]').click();await p.locator('#search').fill('Guadalajara');assert await p.locator('#results .listrow').count()==1;await p.locator('#results .listrow').first.click();assert await p.locator('#feed').count()==1;print('PASS 3: search and jump')
        await p.locator('#labMode').click();assert await p.locator('.slide').count()==14;assert 'CONCEPTO' in await p.locator('.slide').first.inner_text();await p.locator('#feed').evaluate('(el)=>el.scrollTop=el.scrollHeight');await p.wait_for_function("document.querySelector('#counter').textContent==='14 / 14'");print('PASS 4: all 14 labelled lab cards')
        await p.locator('#liveMode').click();await p.locator('#locationButton').click();await p.locator('[data-action=gps]').click();await p.wait_for_function("document.querySelector('#citySelect').value==='mx-cdmx'");assert await p.evaluate('window.geoCalls')==1;assert requests[-1]=={'country':['MX']};await p.locator('[data-action=apply-city]').click();await p.wait_for_function("document.querySelectorAll('.slide').length===3");assert requests[-1]=={'country':['MX'],'city':['mx-cdmx']};assert 'Local Guadalajara' not in await p.locator('#feed').inner_text();print('PASS 5: GPS confirmation and city filtering')
        await p.locator('[data-action=filters]').click();await p.locator('#scopeSelect').select_option('global');await p.locator('[data-action=apply-filters]').click();assert await p.locator('.slide').count()==1;print('PASS 6: scope filters')
        await p.locator('#nav [data-nav=sources]').click();assert await p.locator('.listrow').count()==70
        await p.locator('#nav [data-nav=radar]').click();await p.locator('#radarForm input').fill('Local');await p.locator('#radarForm button').click();assert await p.locator('[data-remove]').count()==1;print('PASS 7: catalog and radar')
        await p.set_viewport_size({'width':360,'height':640});assert await p.evaluate('document.documentElement.scrollWidth')<=360;assert not errors,errors;print('7 mobile swipe scenarios passed; no JS errors')
        await browser.close()
try:asyncio.run(run())
finally:server.shutdown();server.server_close()
