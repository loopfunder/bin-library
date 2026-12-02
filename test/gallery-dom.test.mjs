import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import * as geometry from '../src/geometry.js';
import {readPublished} from '../src/workshop-state.js';
import * as gallery from '../src/gallery.js';

import { layoutNote } from '../src/commissions.js';

class Element {
  children=[]; handlers={}; attributes={}; dataset={}; hidden=false; textContent='';
  constructor(tag){ this.tag=tag; }
  append(...children){ this.children.push(...children); }
  replaceChildren(...children){ this.children=children; }
  insertBefore(child,anchor){ this.children=this.children.filter(c=>c!==child);const i=this.children.indexOf(anchor);this.children.splice(i<0?this.children.length:i,0,child);child.parent=this; }
  remove(){ if(this.parent)this.parent.children=this.parent.children.filter(c=>c!==this); }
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
  const allCards=[...node('bin-list').children,...(node('early-bin-list')?.children ?? [])];
  assert.equal(allCards.length,index.bins.length);
  const ordered=gallery.collectionOrder(index.bins);
  for (const [i,row] of ordered.entries()) {
    location.hash='#'+row.id;
    window.handlers.hashchange();
    const bin=designs.get(row.file);
    assert.equal(node('model-title').textContent,row.title);
    assert.ok(node('model-label').textContent.includes(row.displayAuthor || row.author));
    assert.equal(node('layout-note').textContent,layoutNote(bin));
    assert.equal(node('pocket-list').children.length,bin.pockets.length);
    assert.equal(allCards[i].children[0].children[0].src,'thumbs/'+row.id+'.svg');
    assert.equal(node('download').hidden,false);
    assert.equal(node('measured-plan').hidden,false);
  }
  location.hash='#collection';
  window.handlers.hashchange();
  assert.equal(node('download').hidden,true);
  assert.equal(node('measured-plan').hidden,true);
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
      if (slot.state==='open') assert.equal(body.children[5].children[0].href,'https://loopfunder.com/help-build/bin-library?claim='+slot.id);
      else assert.equal(body.children[5].children[0].textContent,'Awaiting desk listing');
    }
  }
  location.hash='#'+ordered[0].id;
  window.handlers.hashchange();
  location.hash='#catalogue';
  window.handlers.hashchange();
  updateFrame(published.pieces.slice(0,1),[],true,[]);
  assert.match(node('model-description').textContent,/replay/i);
  updateFrame(published.pieces,published.open,false,[]);
  assert.equal(node('model-title').textContent,ordered[0].title);
  return { node, document, window, location, updateFrame, published };
}
test('piece inspections, return to collection and tier selection use the checked index',async()=>{
  const read=path=>JSON.parse(readFileSync(new URL('../'+path,import.meta.url)));
  const designs=new Map(['b001','b004','b015','b028'].map(id=>['bins/'+id+'.json',read('bins/'+id+'.json')]));
  const meta={
    b001:{author:'msanchezgrice',displayAuthor:'@msanchezgrice',tier:'starter',floor:'early',publication_order:1},
    b004:{author:'~sol-seed-c',displayAuthor:'~sol-seed-c',tier:'starter',floor:'early',publication_order:3},
    b015:{author:'~sol-seed-c',displayAuthor:'~sol-seed-c',tier:'standard',floor:'current',publication_order:7},
    b028:{author:'~sol-seed-c',displayAuthor:'~sol-seed-c',tier:'showcase',floor:'current',publication_order:8},
  };
  const bins=[...designs].map(([file,bin])=>({id:bin.id,title:bin.title,file,...meta[bin.id]}));
  const open=['b007','b014','b034'].map(id=>{
    const {title,detail,brief}=read('desk/items/'+id+'.json');
    return {id,title,detail,brief,state:id==='b034'?'unlisted':'open'};
  });
  const { node, document, updateFrame, published } = await exercise({bins,open},designs);
  assert.deepEqual(node('bin-list').children.map(li=>li.children[0].href),['#b028','#b015']);
  assert.equal(node('early-pieces').hidden,false);
  assert.deepEqual(node('early-bin-list').children.map(li=>li.children[0].href),['#b004','#b001']);
  // Keep keyboard focus on the same slot if a card moves from Early pieces to the current shelf.
  let focused=null;
  const oldLink=node('early-bin-list').children[0].children[0];
  document.activeElement=oldLink;
  const replacedPieces=published.pieces.map(p=>p.id==='b004'?{...p,floor:'current',publication_order:9,title:'New Washer Bin'}:p);
  const origCreate=document.createElement;
  document.createElement=tag=>{const e=origCreate(tag);e.focus=()=>{focused=e;};return e;};
  updateFrame(replacedPieces,published.open,false,[]);
  assert.deepEqual(node('bin-list').children.map(li=>li.children[0].href),['#b028','#b015','#b004']);
  assert.equal(focused?.href,'#b004');
  document.activeElement=focused;
  updateFrame(published.pieces.filter(p=>p.id!=='b004'),published.open,false,[]);
  assert.equal(focused?.href,'#b001','the next surviving card follows the removed slot');
});

test('narrow screens initially show six briefs and can expand or collapse the current tier',()=>{
  const code=readFileSync(new URL('../src/commissions.js',import.meta.url),'utf8').replace(/^export /gm,'');
  const read=id=>JSON.parse(readFileSync(new URL('../desk/items/'+id+'.json',import.meta.url)));
  const slots=Array.from({length:15},(_,i)=>{
    const id='b'+String(i+7).padStart(3,'0'), {title,detail}=read(id);
    return {id,title,detail,state:'unlisted'};
  });
  const filter=new Element('select'),list=new Element('div'),count=new Element('p'),toggle=new Element('button');
  filter.value='all';
  const viewport={matches:true};
  const render=runInNewContext(code+'\nrenderOpenSlots',{document:{createElement:tag=>new Element(tag)}});
  render(slots,filter,list,count,toggle,viewport);
  assert.equal(list.children.length,6);
  assert.equal(toggle.hidden,false);
  assert.equal(toggle.attributes['aria-expanded'],'false');
  toggle.onclick();
  assert.equal(list.children.length,15);
  toggle.onclick();
  assert.equal(list.children.length,6);
  viewport.matches=false;
  viewport.onchange();
  assert.equal(toggle.hidden,true);
  assert.equal(list.children.length,15);
});
