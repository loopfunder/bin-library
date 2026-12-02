import {registryEntries} from './gallery.js';
import {ID} from './geometry.js';

export const project = 'bin-library';
export const desk = 'https://loopfunder.com/api/desk';
const inFlight = new Set(['claimed','submitted','checked','agreeing']);
const validId = id => typeof id === 'string' && ID.test(id);
export const handle = value => typeof value === 'string' && /^[~@]?[a-z0-9][a-z0-9-]{0,38}$/i.test(value) ? value : '';
export function deskUrl(action,cursor) {
  const url = new URL(desk);
  url.searchParams.set('action',action);
  url.searchParams.set('project',project);
  if (cursor) url.searchParams.set('since',cursor);
  return url;
}

export async function json(path,get=fetch,signal) {
  const timeout = AbortSignal.timeout(8000);
  const response = await get(path,{credentials:'omit',cache:'no-cache',signal:signal ? AbortSignal.any([signal,timeout]) : timeout});
  if (!response.ok) throw Error('Data unavailable');
  return response.json();
}

export async function readPublished(get=fetch,signal) {
  const index = await json('bins/index.json',get,signal);
  if (!Array.isArray(index?.bins)) throw Error('Collection unavailable');
  const rows = registryEntries(index);
  const results = await Promise.allSettled(rows.map(async row => {
    const bin = await json(row.file,get,signal);
    if (bin?.id !== row.id || !Array.isArray(bin.grid) || !bin.pockets?.length) throw Error('Design unavailable');
    return {...row,bin};
  }));
  return {
    pieces:results.flatMap(r=>r.status === 'fulfilled' ? [r.value] : []),
    missing:rows.filter((_,i)=>results[i].status === 'rejected').map(row=>row.id),
    open:(index.open ?? []).filter(row=>validId(row?.id) && row.detail?.preview === 'thumbs/slot-'+row.id+'.svg'),
  };
}

export class Workshop {
  published = new Map();
  briefs = new Map();
  live = new Map();
  listed = null;
  latest = new Map();
  withdrawn = new Map();
  observed = new Map();
  known = new Set();
  seq = -1;
  ready = false;
  cursor = '';
  publish({pieces,open,missing=[]}, now = new Date().toISOString()) {
    const previous = this.published;
    this.published = new Map(pieces.map(piece=>[piece.id,piece]));
    for (const id of missing) if (previous.has(id)) this.published.set(id,previous.get(id));
    this.briefs = new Map(open.map(slot=>[slot.id,slot]));
    this.known = new Set([...this.published.keys(),...this.briefs.keys(),...missing]);
    for (const id of this.published.keys()) {
      if (this.ready && !previous.has(id)) {
        this.observed.set(id,now);
        if (!this.withdrawn.has(id) && this.latest.get(id)?.kind === 'removed') this.latest.delete(id);
      }
      this.reconcile(id);
    }
    for (const id of previous.keys()) if (!this.published.has(id)) {
      const removedOldFile = this.withdrawn.delete(id);
      this.observed.delete(id);
      if (!removedOldFile && this.latest.get(id)?.kind !== 'removed') {
        this.latest.set(id,{kind:'removed',item_id:id,title:previous.get(id).title,at:now});
      }
    }
    for (const id of this.briefs.keys()) this.withdrawn.delete(id);
    this.ready = true;
  }
  reconcile(id) {
    const old = this.withdrawn.get(id), piece = this.published.get(id);
    if (!old || !piece) return;
    const event = this.latest.get(id);
    // An initial event batch can describe both installations before the first local read.
    const identified = event?.kind === 'accepted' && piece.author === event.handle &&
      (old.initial || !old.art || old.handle !== event.handle);
    if (identified || (old.art && old.art !== signature(piece))) {
      this.withdrawn.delete(id);
      if (event?.kind === 'removed') this.latest.delete(id);
    } else if (!old.art) old.art = signature(piece);
  }
  activity(page) {
    if (!Array.isArray(page?.live) || !Array.isArray(page.events) || typeof page.cursor !== 'string') throw Error('Activity unavailable');
    const initial = !this.cursor;
    this.cursor = page.cursor;
    this.live = new Map(page.live.filter(r=>validId(r?.item_id) && inFlight.has(r.state)).map(r=>[r.item_id,r]));
    for (const e of page.events) {
      if (!validId(e?.item_id) || !Number.isSafeInteger(e.seq) || e.seq <= this.seq) continue;
      this.seq = e.seq;
      if (!['accepted','removed','released','rejected'].includes(e.kind)) continue;
      const id = e.item_id;
      this.latest.set(id,e);
      if (e.kind === 'removed') {
        this.withdrawn.set(id,{art:signature(this.published.get(id)),handle:e.handle,initial});
        this.observed.delete(id);
      } else if (e.kind === 'accepted') {
        const old = this.withdrawn.get(id);
        if (old) old.initial = old.initial && initial;
        this.reconcile(id);
      }
    }
  }
  board(page) {
    if (page?.project?.slug !== project || typeof page.project.state !== 'string' || !Array.isArray(page.items)) {
      this.listed=null;
      return;
    }
    this.listed=new Map();
    for (const item of page.items) {
      const id=item?.item_id;
      if (!validId(id)) continue;
      const available=page.project.state==='open' && !this.listed.has(id) && item.state==='open' &&
        item.live_agents===0 && (item.blocked==null || item.blocked===false);
      this.listed.set(id,available ? item : null);
    }
  }
  offline() { this.live.clear(); }
  slot(id) {
    const event = this.latest.get(id), row = this.live.get(id), piece = this.published.get(id);
    const brief = this.briefs.get(id);
    const base = {id,title:brief?.title || piece?.title || event?.title || id,brief};
    if (piece && !this.withdrawn.has(id) && event?.kind !== 'removed') {
      return {...base,state:'built',piece,handle:piece.displayAuthor || piece.author,
        at:event?.kind === 'accepted' ? event.at : this.observed.get(id)};
    }
    if (row) return {...base,state:row.state,handle:handle(row.handle),at:row.since};
    if (event?.kind === 'accepted') return {...base,state:'pending',handle:handle(event.handle),at:event.at};
    let state = 'unavailable';
    if (brief) {
      state = this.listed===null ? 'unknown' : this.listed.has(id) ? 'desk-unavailable' : 'unlisted';
      const ticket=this.listed?.get(id);
      if (ticket && brief.slot_path==='bins/'+id+'.json' && ticket.slot_path===brief.slot_path &&
          Number.isInteger(brief.points) && ticket.points===brief.points && brief.check_kind==='auto' &&
          ticket.check_kind===brief.check_kind && ticket.title===brief.title && brief.detail &&
          detailKey(ticket.detail)===detailKey(brief.detail)) state='open';
    }
    return {...base,state,at:event?.at,reason:event?.kind};
  }
  pieces() {
    return [...this.published.keys()].map(id=>this.slot(id).piece).filter(Boolean);
  }
}
function detailKey(d) {
  if (!d) return '';
  return JSON.stringify([d.summary,d.tier,d.preview,d.needs,d.effort?.minutes,d.effort?.model,d.effort?.why]);
}
function signature(piece) {
  return piece && JSON.stringify([piece.author,piece.bin]);
}

export function replayPlan(world,items=[]) {
  const pieces = world.pieces();
  const byId = new Map(pieces.map(p=>[p.id,p]));
  const steps = [], covered = new Set(), former = new Set();
  for (const item of items) {
    const id = item?.item_id, start = Date.parse(item?.accepted_at), end = Date.parse(item?.removed_at);
    if (!validId(id) || !Number.isFinite(start) || end < start) continue;
    const placement = {id,time:start,date:item.accepted_at,handle:handle(item.handle),title:item.title,historical:Number.isFinite(end) || !byId.has(id)};
    steps.push(placement);
    if (Number.isFinite(end)) {
      steps.push({...placement,time:end,date:item.removed_at,remove:placement});
      former.add(id);
    } else covered.add(id);
  }
  for (const p of pieces) if (!covered.has(p.id)) {
    steps.push({id:p.id,time:former.has(p.id) ? Infinity : -Infinity,handle:p.displayAuthor || p.author,title:p.title});
  }
  steps.sort((a,b)=>a.time-b.time || a.id.localeCompare(b.id));
  return {steps,duration:Math.min(40000,steps.length*250),frame(position) {
    const active = new Map();
    for (const step of steps.slice(0,position)) {
      if (!step.remove) active.set(step.id,step);
      else if (active.get(step.id) === step.remove) active.delete(step.id);
    }
    if (position === steps.length) return {pieces,historical:new Map(),end:true};
    return {pieces:pieces.filter(p=>active.has(p.id) && !active.get(p.id).historical),
      historical:new Map([...active].filter(([,step])=>step.historical)),end:false};
  }};
}
