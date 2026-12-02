"""Headless interaction checks. All desk and presence responses stay in this process."""
import json
import re
import sys
import subprocess
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tools'))
from viewer_browser import SITE, browser_page
from playwright.sync_api import expect

FAKE_MODULE = """
export function createPresence() {
  return {join(project,{initialPoint,onChange}) {
    window.joins=(window.joins||0)+1;
    window.startPoint=initialPoint;
    onChange({enabled:true,count:3,selfKey:'self',visitors:[
      {key:'self',x:.5,y:.5},{key:'other',x:2.5,y:22.5,handle:'ada-dev'},
      {key:'anon',x:99,y:-99,handle:'<bad>'},{key:'invalid',x:'bad',y:0}
    ]});return {active:true};
  },move(p){window.lastPoint=p;document.documentElement.dataset.point=p.slot;},leave(){window.leaves=(window.leaves||0)+1;}};
}
"""
expect.set_options(timeout=45000)
def check(width, webgl, motion, site_root):
    index=json.loads((site_root/'bins/index.json').read_text())
    target=next(slot for slot in reversed(index['open']) if slot['id']>'b033')
    target_id=target['id']
    fixture=json.loads((ROOT/'test/fixtures/workshop-activity.json').read_text())
    for update in fixture:
        for entry in [*update['live'], *update['events']]:
            if entry['item_id']=='b007':
                entry.update(item_id=target_id,title=target['title'])
    timeline=json.loads((ROOT/'test/fixtures/bin-library-history.json').read_text())
    sample=json.loads((ROOT/'bins/b001.json').read_text())
    sample['id']=target_id
    # The Pages registry generates a new plan SVG alongside each accepted bin.
    plate=subprocess.check_output(['node','--input-type=module','-e',
        "import {plate} from './tools/make-thumbs.mjs';import {readFileSync} from 'node:fs';"
        "process.stdout.write(plate(JSON.parse(readFileSync(0,'utf8'))))"],
        cwd=ROOT,input=json.dumps(sample).encode())
    published=False
    seq=-1
    listed=False
    counts={'board':0,'activity':0,'timeline':0,'module':0,'index':0}
    queries=[]
    deny=[]
    def external(route):
        url=urlsplit(route.request.url)
        params=parse_qs(url.query)
        if url.netloc!='loopfunder.com' or route.request.method!='GET':
            deny.append(route.request.url)
            return route.abort()
        if url.path=='/js/world-presence.js':
            counts['module']+=1
            return route.fulfill(body=FAKE_MODULE,content_type='text/javascript',headers={'Access-Control-Allow-Origin':'*'})
        action=params.get('action',[''])[0]
        if url.path!='/api/desk' or params.get('project')!=['bin-library'] or action not in ('timeline','activity','board'):
            deny.append(route.request.url)
            return route.abort()
        counts[action]+=1
        if action=='activity':
            queries.append(params)
            if seq==6:
                return route.abort()
            data=fixture[seq] if seq>=0 else {'cursor':'0','live':[],'events':[]}
        elif action=='board':
            if seq==6:
                return route.abort()
            data={'project':{'slug':'bin-library','state':'open'},'items':[
                {'item_id':slot['id'],'slot_path':'bins/'+slot['id']+'.json','state':'open','blocked':None,'live_agents':0,
                 **{k:slot[k] for k in ('title','detail','points','check_kind')}}
                for slot in index['open'] if slot['id']<='b033' or (listed and slot['id']==target_id)]}
        else:
            data=timeline
        route.fulfill(json=data,headers={'Access-Control-Allow-Origin':'*'})
    def local(route,path):
        if path=='bins/index.json':
            counts['index']+=1
            data={**index}
            if published:
                data['open']=[s for s in index['open'] if s['id']!=target_id]
                data['bins']=[*index['bins'],{'id':target_id,'file':f'bins/{target_id}.json','title':sample['title'],'author':'~ada','tier':target['detail']['tier']}]
            route.fulfill(json=data);return True
        if path==f'thumbs/{target_id}.svg':
            route.fulfill(body=plate,content_type='image/svg+xml');return True
        if path==f'bins/{target_id}.json' and published:
            route.fulfill(json=sample);return True

    with browser_page(width, 900, motion, external, local, webgl, site_root) as (p,errors):
        p.set_default_timeout(90000)
        p.goto(SITE,wait_until='domcontentloaded',timeout=120000)
        cell=p.locator(f'[data-slot={target_id}]')
        def visible(value):
            p.evaluate('''v=>{Object.defineProperty(document,"hidden",{configurable:true,value:!v});document.dispatchEvent(new Event("visibilitychange"));}''',value)
        def refresh():
            visible(False)
            visible(True)
        expect(cell).to_have_attribute('data-state','unlisted',timeout=120000)
        older=next((slot for slot in index['open'] if slot['id']<='b033'),None)
        if older:
            expect(p.locator('#'+older['id'])).to_have_attribute('data-state','open')
        expect(p.locator('#catalogue')).to_contain_text('@msanchezgrice')
        expect(p.locator('#catalogue')).to_contain_text('~sol-seed-c')
        expect(p.locator('#bin-list li')).to_have_count(sum(1 for row in index['bins'] if row.get('floor')!='early'))
        expect(p.locator('#early-bin-list li')).to_have_count(sum(1 for row in index['bins'] if row.get('floor')=='early'))
        expect(p.locator('#catalogue .bin-grid li')).to_have_count(len(index['bins']))
        expect(p.locator('#bin-list li .card').first).to_contain_text('Wheelhouse Service Tray')
        expect(p.locator('#measured-plan')).to_be_visible()
        accelerated=webgl and p.evaluate("!!document.createElement('canvas').getContext('webgl2')")
        expect(p.locator('#world' if accelerated else '#fallback')).to_be_visible()
        if accelerated:
            p.locator('[data-action=right]').click()
            p.locator('[data-action=reset]').click()
        assert p.evaluate('document.documentElement.scrollWidth <= innerWidth')
        if width<=700:
            expect(p.locator('#open-slots article')).to_have_count(6)
            p.locator('#show-briefs').click()
            expect(p.locator('#show-briefs')).to_have_attribute('aria-expanded','true')
        else:
            expect(p.locator('#show-briefs')).to_be_hidden()
        cards=p.locator('#open-slots article').evaluate_all("""nodes=>nodes.map(card=>({
          href:card.querySelector('a[href*="?claim="]')?.href,status:card.innerText,info:card.querySelector('.dimensions').textContent,
          tier:card.querySelector('.tag').textContent,image:card.querySelector('img').getAttribute('src'),
          className:card.className,alt:card.querySelector('img').alt
        }))""")
        assert len(cards)==len(index['open'])
        for slot,card in zip(index['open'],cards):
            if slot['id']<='b033':
                assert card['href']=='https://loopfunder.com/help-build/bin-library?claim='+slot['id']
            else:
                assert not card.get('href') and 'Awaiting desk listing' in card['status'], card
            assert card['tier']==slot['id']+' · '+slot['detail']['tier']
            effort=slot['detail']['effort']
            assert card['info']==f"{effort['minutes']} min · {effort['model']} effort"
            assert effort['model'] in ('light','standard','heavy')
            assert card['image']==slot['detail']['preview']
            assert card['className']=='commission'
            caption='Stock inventory and pickup methods for ' if slot['id']>'b033' else 'Commissioned footprint for '
            assert card['alt']==caption+slot['title']
        # Select every open cell through the shipped handler and read the rendered detail.
        drawer=p.locator('.drawer-slot[data-state=open], .drawer-slot[data-state=unlisted]').evaluate_all("""cells=>cells.map(cell=>{
          cell.click();
          const body=document.querySelector('#slot-body');
          return {id:cell.id,label:cell.getAttribute('aria-label'),title:document.querySelector('#slot-title').textContent,
            alt:body.querySelector('img').alt,href:body.querySelector('a[href*="?claim="]')?.href,brief:body.querySelector('details p')?.textContent,effort:body.querySelector('strong').textContent};
        })""")
        assert len(drawer)==len(cards)
        for slot,card,detail in zip(index['open'],cards,drawer):
            assert detail['id']==slot['id'] and detail['title']==slot['title']
            state='Open' if slot['id']<='b033' else 'Awaiting desk listing'
            assert detail['label']==f"{slot['id']} · {slot['title']} · {state}"
            assert detail['alt']==card['alt'] and detail.get('href')==card.get('href')
            assert detail['brief']==slot['brief']
            assert detail['effort']==slot['detail']['tier']+' · '+card['info']
        p.locator('#close-slot').click()
        assert counts['board']==counts['index'] and counts['board']<=2
        # Opening every drawer above used a single project-level snapshot. A new listing
        # on the next refresh enables the named action in both views.
        stable=p.locator('#open-slots article').filter(has_text=older['title'].replace(' drawer slot','')).locator('details').last
        stable.locator('summary').click()
        stable.locator('summary').focus()
        listed=True
        refresh()
        expect(cell).to_have_attribute('data-state','open')
        expect(stable).to_have_attribute('open','')
        expect(stable.locator('summary')).to_be_focused()
        expect(p.locator(f'#open-slots a[href$="claim={target_id}"]')).to_have_count(1)
        cell.focus()
        cell.press('Enter')
        expect(p.locator('#slot-title')).to_be_focused()
        expect(p.locator('#slot-body a')).to_have_attribute('href',f'https://loopfunder.com/help-build/bin-library?claim={target_id}')
        expect(p.locator('#slot-body img')).to_be_visible()
        expect(p.locator('#slot-body')).to_contain_text(f"{target['detail']['tier']} · {target['detail']['effort']['minutes']} min")
        p.locator('#close-slot').click()
        expect(cell).to_be_focused()
        if motion=='reduce':
            assert counts['module']==0
            p.locator('#show-people').check()
        expect(p.locator('.peer')).to_have_count(2)
        expect(p.locator('#people-count')).to_have_text('3 people here')
        if p.locator('[data-slot=b135]').count():
            assert p.locator('[data-slot=b135]').evaluate("""cell=>{
              const {x,y}=document.querySelector('.peer[title="@ada-dev"]').getBoundingClientRect();
              const rect=cell.getBoundingClientRect();
              return x>=rect.left && x<=rect.right && y>=rect.top && y<=rect.bottom;
            }""")
            p.locator('[data-slot=b135]').focus()
            expect(p.locator('html')).to_have_attribute('data-point','b135')
            assert p.evaluate('lastPoint.x===2.5 && lastPoint.y===22.5')
        p.locator('[data-slot=b014]').focus()
        expect(p.locator('html')).to_have_attribute('data-point','b014')
        assert p.evaluate('lastPoint.x===1.5 && lastPoint.y===2.5')
        p.locator('#show-people').uncheck()
        expect(p.locator('.peer')).to_have_count(0)
        print(f'{width}px {len(cards)} commission cards and drawer details, labels and presence verified.',flush=True)
        for seq,state in enumerate(['claimed','checking','checking','checking','pending']):
            refresh()
            expect(cell).to_have_attribute('data-state',state)
            expect(cell).to_have_attribute('data-phase',fixture[seq]['live'][0]['state'] if seq<4 else 'pending')
            expect(cell).to_have_attribute('title',re.compile('~ada' if seq<4 else 'awaiting publication'))
            expect(p.locator(f'#open-slots a[href$="claim={target_id}"]')).to_have_count(0)
            if seq==0:
                expect(p.locator('#now-list')).to_contain_text('Claimed by ~ada')
                cell.click()
                expect(p.locator('#slot-body a')).to_have_count(0)
                p.locator('#close-slot').click()
            if seq==1 and motion=='reduce':
                assert cell.evaluate('e=>getComputedStyle(e).animationName')=='none'
        published=True
        refresh()
        expect(cell).to_have_attribute('data-state','built')
        expect(cell.locator('canvas')).to_have_count(1)
        expect(p.locator('#now-list')).to_contain_text('Placed by ~ada')
        cell.click()
        expect(p.locator('#model-title')).to_have_text(sample['title'])
        expect(p.locator('#download')).to_be_visible()
        order=p.locator('#catalogue .card').evaluate_all('cards=>cards.map(a=>a.dataset.binId)')
        i=order.index(target_id)
        neighbor=order[i+1] if i+1<len(order) else order[i-1]
        p.locator('#download').focus()
        seq=5
        refresh()
        expect(cell).to_have_attribute('data-state','unavailable')
        expect(p.locator('#model-title')).to_be_focused()
        assert p.url.endswith('#'+neighbor)
        expect(p.locator('#catalogue .bin-grid li')).to_have_count(len(index['bins']))
        published=False
        listed=False
        seq=-1
        refresh()
        expect(cell).to_have_attribute('data-state','unlisted')
        cell.click()
        detail=p.locator('#slot-body details')
        detail.locator('summary').click()
        detail.locator('summary').focus()
        seq=6
        refresh()
        expect(cell).to_have_attribute('data-state','unknown')
        expect(p.locator('#slot-body')).to_contain_text('Desk availability unknown')
        expect(detail).to_have_attribute('open','')
        expect(detail.locator('summary')).to_be_focused()
        expect(p.locator('#open-slots a[href*="?claim="]')).to_have_count(0)
        # An outage and a CDN miss cannot revive the explicitly withdrawn download.
        published=True
        refresh()
        expect(cell).to_have_attribute('data-state','unavailable')
        expect(cell).to_have_attribute('aria-label',re.compile('Removed · formerly ~ada'))
        published=False
        refresh()
        expect(cell).to_have_attribute('data-state','unknown')
        print(f'{width}px publication transitions verified.',flush=True)
        # Advance real viewer timers while requests stay entirely local.
        p.clock.install()
        refresh()
        p.wait_for_timeout(150)
        before=counts.copy()
        visible(False)
        p.clock.fast_forward(65000)
        assert counts==before
        visible(True)
        p.wait_for_timeout(150)
        assert counts['index']>before['index']
        if counts['activity']>before['activity']:
            retries=counts['activity']
            p.clock.fast_forward(15500)
            p.wait_for_timeout(150)
            assert counts['activity']==retries
        assert any('since' in query for query in queries)
        p.locator('#replay-link').click()
        expect(p.locator('#scrub')).to_be_enabled()
        assert 'replay=1' in p.url
        # Pause motion if playing and seek by keyboard.
        if p.locator('#play').inner_text()=='Pause':
            p.locator('#play').click()
        slider=p.locator('#scrub')
        slider.focus();slider.press('Home')
        expect(p.locator('[data-state=built]')).to_have_count(0)
        expect(p.locator('#download')).to_be_hidden()
        expect(p.locator('#model-title')).to_have_text('An empty drawer')
        # Published pieces missing from the recorded timeline appear before its first dated event.
        recorded={item['item_id'] for item in timeline['items']}
        missing_dates=sum(row['id'] not in recorded for row in index['bins'])
        for _ in range(missing_dates+1):
            slider.press('ArrowRight')
        expect(p.locator('[data-slot=b004]')).to_have_attribute('data-state','historical')
        slider.press('ArrowRight')
        expect(p.locator('[data-slot=b004]')).to_have_attribute('data-state','empty')
        for rate in ('4','16','1'):
            p.locator('#speed').select_option(rate)
        p.locator('#play').click()
        p.clock.fast_forward(45000)
        expect(p.locator('#replay-status')).to_contain_text('Present drawer')
        expect(p.locator('[data-state=built]')).to_have_count(len(index['bins']))
        p.locator('#back-live').click()
        expect(cell).to_be_enabled()
        expect(p.locator('#catalogue .bin-grid li')).to_have_count(len(index['bins']))
        p.locator('#replay-link').click()
        expect(slider).to_be_enabled()
        assert counts['timeline']==1
        p.go_back()
        expect(cell).to_be_enabled()
        assert 'replay=1' not in p.url
        p.goto(SITE+'?replay=1#drawer',wait_until='commit')
        expect(slider).to_be_enabled()
        assert p.evaluate('document.documentElement.scrollWidth <= innerWidth')
        assert not re.search(r'!|\b(?:token|Sokoban)\b',p.locator('body').inner_text(),re.I)
        assert not errors and not deny,(errors,deny)
        print(f'{width}px {motion}, {"WebGL" if accelerated else "plan"}: claim, presence, arrivals, withdrawal, offline, replay and return verified.',flush=True)


if __name__=='__main__':
    site_root = Path(sys.argv[1]).resolve() if len(sys.argv)>1 else ROOT
    check(375,False,'reduce',site_root)
    check(1440,True,'no-preference',site_root)
