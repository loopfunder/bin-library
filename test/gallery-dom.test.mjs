import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import * as geometry from '../src/geometry.js';
import {readPublished} from '../src/workshop-state.js';
import * as gallery from '../src/gallery.js';
import { planItems } from '../tools/desk-check/make-items.mjs';
import { layoutNote } from '../src/commissions.js';

class Element {
  children=[]; handlers={}; attributes={}; dataset={}; hidden=false; textContent='';
  constructor(tag){ this.tag=tag; }
  append(...children){ this.children.push(...children); }
  replaceChildren(...children){ this.children=children; }
  setAttribute(key,value){ this.attributes[key]=value; }
  removeAttribute(key){ delete this.attributes[key]; }
  addEventListener(name,fn){ this.handlers[name]=fn; }
  scrollIntoView(){}
  getContext(type){ return type === 'webgl2' ? null : new Proxy({}, {get:()=>()=>{}}); }
}

export async function exercise(index, designs) {
  const html = readFileSync(new URL('../index.html',import.meta.url),'utf8');
  const nodes = new Map([...html.matchAll(/id="([^"]+)"/g)].map(m=>[m[1],new Element('node')]));
  const document = {documentElement:new Element('html'),getElementById:id=>nodes.get(id),createElement:tag=>new Element(tag)};
  const window = new Element('window'), location={hash:''};
  const node = document.getElementById;
  node('tier-filter').value='all';
  const fetch = async path=>({ok:true,json:()=>path==='bins/index.json' ? index : designs.get(path)});
  const source = readFileSync(new URL('../src/main.js',import.meta.url),'utf8').replace(/^import .*;$/gm,'');
  // Execute the shipped entry point with a plan canvas and local fetch responses.
  // Inject the document into the module that constructs the commission cards.
  const commissions = readFileSync(new URL('../src/commissions.js',import.meta.url),'utf8').replace(/^export /gm,'');
  // Exercise the existing inspector with the published loader, independently of polling.
  let updateFrame, published;
  const mountWorkshop=async ({gallery:update})=>{
    updateFrame=update;
    const data=await readPublished(fetch);
    published=data;
    update(data.pieces,data.open,false,data.missing);
  };
  const globals={mountWorkshop,...geometry,...gallery,document,window,location,fetch,URL,
    matchMedia:()=>new Element('media'),ResizeObserver:class {observe(){}},console};
  runInNewContext(commissions+'\n'+source,globals);
  await new Promise(done=>setImmediate(done));
  assert.equal(node('bench').attributes['aria-busy'],'false');
  assert.equal(node('bin-list').children.length,index.bins.length);
  for (const [i,row] of index.bins.entries()) {
    location.hash='#'+row.id;
    window.handlers.hashchange();
    const bin=designs.get(row.file);
    assert.equal(node('model-title').textContent,row.title);
    assert.ok(node('model-label').textContent.includes(row.author));
    assert.equal(node('layout-note').textContent,layoutNote(bin));
    assert.equal(node('pocket-list').children.length,bin.pockets.length);
    assert.equal(node('bin-list').children[i].children[0].children[0].src,'thumbs/'+row.id+'.svg');
    assert.equal(node('download').hidden,false);
  }
  location.hash='#collection';
  window.handlers.hashchange();
  assert.equal(node('download').hidden,true);
  for (const tier of ['starter','standard','showcase','all']) {
    node('tier-filter').value=tier;
    node('tier-filter').onchange();
    const expected=index.open.filter(x=>tier==='all' || tier===x.detail.tier);
    assert.equal(node('open-slots').children.length,expected.length);
    for(const [i,slot] of expected.entries()){
      const [image,body]=node('open-slots').children[i].children;
      assert.equal(image.src,slot.detail.preview);
      assert.equal(body.children[2].textContent,slot.detail.summary);
      assert.ok(body.children[3].textContent.includes(slot.detail.effort.minutes+' min'));
      assert.deepEqual(body.children[4].children[1].children.map(li=>li.textContent),slot.detail.needs);
      assert.equal(body.children[5].href,'https://loopfunder.com/help-build/bin-library?claim='+slot.id);
    }
  }
  location.hash='#'+index.bins[0].id;
  window.handlers.hashchange();
  location.hash='#catalogue';
  window.handlers.hashchange();
  updateFrame(published.pieces.slice(0,1),[],true,[]);
  assert.match(node('model-description').textContent,/replay/i);
  updateFrame(published.pieces,published.open,false,[]);
  assert.equal(node('model-title').textContent,index.bins[0].title);
}
test('piece inspections, return to collection and tier selection use the checked index',async()=>{
  const plans=planItems(), built=plans.filter((_,i)=>[3,10,20].includes(i));
  const bins=built.map(({id,witness:b,item})=>({id,title:b.title,file:'bins/'+id+'.json',author:'Casey',tier:item.detail.tier}));
  const open=plans.filter(p=>!built.includes(p)).map(({id,item})=>({id,title:item.title,detail:item.detail}));
  await exercise({bins,open},new Map(built.map(({id,witness})=>['bins/'+id+'.json',witness])));
});
