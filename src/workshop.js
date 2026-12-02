import {Workshop,deskUrl,json,readPublished} from './workshop-state.js';
import {claimUrl,previewLabel,fullBrief} from './commissions.js';
import {mountReplay} from './workshop-replay.js';
import {watchPresence} from './workshop-presence.js';
import {countLine,validBoard} from './count-line.js';
import {COUNT_WORDS,PROJECT,SEED_IDS} from './count-words.js';

const el=id=>document.getElementById(id);
function node(tag,text) {
  const element=document.createElement(tag);
  if (text) element.textContent=text;
  return element;
}
function label(slot) {
  switch (slot.state) {
    case 'built': return 'Placed by '+slot.handle;
    case 'claimed': return ['Claimed',slot.handle].filter(Boolean).join(' by ');
    case 'pending': return 'Accepted · awaiting publication';
    case 'historical': return slot.handle ? 'Historical · '+slot.handle : 'Historical outline';
    case 'empty': return 'Empty';
    case 'open': return 'Open';
    case 'unknown': return 'Desk availability unknown';
    case 'unlisted': return 'Awaiting desk listing';
    case 'desk-unavailable': return 'Unavailable on the desk';
    case 'unavailable': return slot.reason==='removed'?'Open':'Awaiting published details';
    default: return ['Being checked',slot.handle].filter(Boolean).join(' · ');
  }
}
function relative(at) {
  const age=Math.max(0,(Date.now()-Date.parse(at))/60000);
  if (!Number.isFinite(age)) return '';
  if (age<1) return 'Just now';
  if (age<60) return Math.floor(age)+' min ago';
  if (age<1440) return Math.floor(age/60)+' hr ago';
  return Math.floor(age/1440)+' d ago';
}

export function mountWorkshop({gallery,inspect,inspectionPoint,paint,error}) {
  const world=new Workshop(), grid=el('drawer-grid'), cells=new Map();
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const visitors=el('show-people');
  let selected=null, detailKey='', missing=[], selectionOrigin=null;
  let lastPieces=null, lastFrame=null;
  const presence=watchPresence((peers,count)=>{
    grid.querySelectorAll('.peer').forEach(p=>p.remove());
    el('people-count').textContent=count===null?'':count+(count===1?' person here':' people here');
    for (const peer of peers) {
      const marker=node('span');
      marker.className='peer';marker.title=peer.label;
      marker.setAttribute('role','img');marker.setAttribute('aria-label',peer.label);
      marker.style.left=(peer.x/6*100)+'%';
      marker.style.top='min(100%, calc(100% / var(--drawer-rows, 6) * '+peer.y+'))';
      grid.append(marker);
    }
  });
  function showCard(slot,focus=false) {
    selected=slot.id;
    el('slot-detail').hidden=false;
    el('now').hidden=false;
    const key=JSON.stringify([slot.id,slot.title,slot.brief]);
    const body=el('slot-body'), detail=slot.brief?.detail;
    if (key!==detailKey) {
      detailKey=key;
      el('slot-title').textContent=slot.title;
      body.replaceChildren(node('p'));
      if (detail) {
        const picture=node('img');
        picture.src=detail.preview;picture.alt=previewLabel(slot.id,slot.title);
        body.append(picture,node('strong',detail.tier+' · '+detail.effort.minutes+' min · '+detail.effort.model+' effort'),node('p',detail.summary));
      }
      if (slot.brief?.brief) body.append(fullBrief(slot.brief.brief));
      body.append(node('div'));
      delete body.dataset.state;
    }
    body.firstElementChild.textContent=label(slot);
    if (body.dataset.state!==slot.state) {
      body.dataset.state=slot.state;
      const action=body.lastElementChild;
      const focused=action.contains(document.activeElement);
      action.replaceChildren();
      if (slot.state==='open' && detail) {
        const link=node('a','Claim this spot');
        link.href=claimUrl(slot.id);
        action.append(link,node('p','How it works · Reserve this slot on the board and give its brief to your agent.'));
      }
      if (focused) (action.querySelector('a') || body.querySelector('summary') || el('slot-title')).focus();
    }
    if (focus) el('slot-title').focus();
  }
  function closeCard(focus=false) {
    const previous=selectionOrigin;
    selected=null;detailKey='';selectionOrigin=null;
    el('slot-detail').hidden=true;
    if (focus) previous?.focus();
  }
  el('close-slot').onclick=()=>closeCard(true);
  el('slot-detail').onkeydown=e=>{if (e.key==='Escape') closeCard(true);};
  function choose(id) {
    if (player.active) return;
    const slot=world.slot(id);
    presence.focus(id);
    if (slot.piece) {closeCard();inspect(id);return;}
    selectionOrigin=cells.get(id);
    showCard(slot,true);
  }
  function newCell(id) {
    const cell=node('button');
    cell.type='button';cell.className='drawer-slot';cell.dataset.slot=id;cell.id=id;
    const n=Number(id.slice(1))-1;
    cell.style.gridColumn=String(n%6+1);cell.style.gridRow=String(Math.floor(n/6)+1);
    cell.onclick=()=>choose(id);
    cell.onfocus=()=>presence.focus(id);
    cell.onpointermove=event=>{if (event.movementX || event.movementY) presence.focus(id);};
    cells.set(id,cell);
    grid.append(cell);
    return cell;
  }
  function paintCell(slot,arriving,replay) {
    const cell=cells.get(slot.id) ?? newCell(slot.id);
    const state=['submitted','checked','agreeing'].includes(slot.state)?'checking':slot.state;
    const key=JSON.stringify([state,label(slot),slot.title,slot.piece?.bin]);
    cell.disabled=replay;
    cell.dataset.phase=slot.state;
    if (slot.handle && (state==='claimed' || state==='checking')) cell.dataset.builder=slot.handle;
    else delete cell.dataset.builder;
    if (key===cell.dataset.key) return;
    cell.dataset.key=key;
    cell.dataset.state=state;
    cell.title=slot.id+' · '+slot.title+' · '+label(slot);
    cell.setAttribute('aria-label',cell.title);
    cell.replaceChildren();
    if (slot.piece) {
      const plan=node('canvas');plan.width=150;plan.height=70;plan.setAttribute('aria-hidden','true');
      paint(plan,slot.piece);cell.append(plan);
    }
    cell.append(node('span',slot.id));
    if (!['built','open','empty'].includes(state)) cell.append(node('small',state==='checking'?'Being checked':state==='claimed'?'Claimed':state==='pending'?'Accepted':label(slot)));
    cell.classList.toggle('arrival',arriving && !reduced.matches);
  }
  function strip(slots) {
    const live=slots.filter(s=>['claimed','submitted','checked','agreeing','pending'].includes(s.state));
    // Removals stay out of the public feed: a removed piece is simply absent and its refill arrives as a placement.
    const recent=slots.filter(s=>s.state==='built' || (['released','rejected'].includes(s.reason) && s.state==='open'))
      .sort((a,b)=>(Date.parse(b.at)||0)-(Date.parse(a.at)||0)).slice(0,6);
    const list=el('now-list');
    const rows=[...live,...recent].map(s=>({id:s.id,text:s.id+' · '+s.title+' · '+(s.state==='open'?'Reopened':label(s)),at:s.at}));
    if (!rows.length) rows.push({id:'none',text:'The drawer is quiet.'});
    const old=new Map([...list.children].map(li=>[li.dataset.id,li]));
    for (const [i,row] of rows.entries()) {
      const li=old.get(row.id) ?? node('li');
      li.dataset.id=row.id;
      if (li.firstChild?.textContent!==row.text) {
        const time=node('time');time.setAttribute('aria-live','off');
        li.replaceChildren(node('span',row.text),time);
      }
      const age=relative(row.at);
      if (li.lastChild.textContent!==age) li.lastChild.textContent=age;
      if (list.children[i]!==li) list.insertBefore(li,list.children[i] ?? null);
      old.delete(row.id);
    }
    for (const li of old.values()) li.remove();
  }
  function draw(frame=null) {
    lastFrame=frame;
    const pieces=frame && !frame.end ? frame.pieces : world.pieces();
    const built=new Map(pieces.map(p=>[p.id,p]));
    const ids=new Set([...world.known,...(frame?.historical.keys() ?? [])]);
    const lastSlot=Math.max(33,...Array.from(ids,id=>Number(id.slice(1))));
    grid.style.setProperty('--drawer-rows',String(Math.ceil(lastSlot/6)));
    const slots=[];
    for (const id of [...ids].sort()) {
      let slot=world.slot(id);
      if (frame && !frame.end) {
        const historical=frame.historical.get(id);
        slot=built.has(id)?{...slot,piece:built.get(id),state:'built'}:{id,state:historical?'historical':'empty',title:historical?.title || slot.title,handle:historical?.handle};
      }
      slots.push(slot);
      paintCell(slot,Boolean(lastPieces && !lastPieces.has(id) && built.has(id)),Boolean(frame));
      if (selected===id && !frame) {
        if (slot.piece) closeCard();
        else showCard(slot);
      }
    }
    for (const [id,cell] of cells) if (!ids.has(id)) {cell.remove();cells.delete(id);}
    if (selected && !ids.has(selected)) closeCard();
    lastPieces=new Set(built.keys());
    if (!frame) strip(slots);
    const commissions=slots.filter(s=>s.brief && !s.piece)
      .map(s=>({...s.brief,state:s.state}));
    gallery(pieces,commissions,Boolean(frame),missing);
  }
  function syncPresence() {
    presence.enable(visitors.checked && !document.hidden && !player.active);
  }
  visitors.checked=!reduced.matches;
  visitors.onchange=syncPresence;
  reduced.addEventListener('change',()=>{visitors.checked=!reduced.matches;syncPresence();});
  const player=mountReplay(world,draw,active=>{
    closeCard();
    lastPieces=null;
    el('now').hidden=active;
    syncPresence();
    if (!active) {draw();if (!document.hidden) resume();}
  },reduced);
  function update() {
    if (player.active) {if (lastFrame && !lastFrame.end) draw(lastFrame);player.prepare();}
    else draw();
  }
  let timer,request,failures=0,retryAt=0,deskBoard=null;
  function showCount() {
    const line=el('count-line');
    if (!line || !world.ready) return;
    line.textContent=countLine(world.pieces().map(p=>p.id),deskBoard,COUNT_WORDS,SEED_IDS,PROJECT).text;
  }
  function stop() {
    clearTimeout(timer);request?.abort();request=null;
  }
  async function poll() {
    if (document.hidden || request) return;
    const started=Date.now();
    const current=new AbortController(), {signal}=current;
    request=current;
    await Promise.all([
      readPublished(fetch,signal).then(data=>{
        if (signal.aborted) return;
        missing=data.missing;
        world.publish(data);update();showCount();
      }).catch(()=>{if (!signal.aborted && !world.ready) error();}),
      json(deskUrl('board'),fetch,signal).catch(()=>null).then(page=>{
        if (signal.aborted) return;
        world.board(page);
        if (validBoard(page,PROJECT)) deskBoard=page;
        if (world.ready) {update();showCount();}
      }),
      Date.now()>=retryAt && json(deskUrl('activity',world.cursor),fetch,signal).then(page=>{
        if (signal.aborted) return;
        world.activity(page);failures=0;retryAt=0;
        if (world.ready) update();
      }).catch(()=>{
        if (signal.aborted) return;
        retryAt=Date.now()+Math.min(240000,15000*2**Math.min(4,++failures));
        world.offline();if (world.ready) update();
      })
    ]);
    if (request===current) {request=null;timer=setTimeout(poll,Math.max(0,15000-(Date.now()-started)));}
  }
  function resume() {clearTimeout(timer);void poll();}
  document.addEventListener('visibilitychange',()=>{syncPresence();if (document.hidden) stop();else resume();});
  window.addEventListener('pagehide',()=>{stop();presence.enable(false);});
  window.addEventListener('pageshow',()=>{if (!document.hidden) {syncPresence();resume();}});
  function openFragment() {
    const id=location.hash.slice(1);
    if (!player.active && world.briefs.has(id)) choose(id);
  }
  el('bench').addEventListener('focusin',()=>presence.focus(inspectionPoint()));
  el('bench').addEventListener('pointerdown',()=>presence.focus(inspectionPoint()));
  window.addEventListener('hashchange',()=>{
    presence.focus(location.hash.slice(1));openFragment();
  });
  const first=location.hash.slice(1);
  if (first) selected=first;
  player.sync();
  syncPresence();
  resume();
}
