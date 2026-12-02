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

export async function json(path,get=fetch,signal,integrity) {
  const timeout = AbortSignal.timeout(8000);
  const response = await get(path,{credentials:'omit',cache:'no-cache',integrity,signal:signal ? AbortSignal.any([signal,timeout]) : timeout});
  if (!response.ok) throw Error('Data unavailable');
  return response.json();
}

export async function readPublished(get=fetch,signal) {
  const index = await json('bins/index.json',get,signal);
  if (!Array.isArray(index?.bins)) throw Error('Collection unavailable');
  const rows = registryEntries(index);
  const results = await Promise.allSettled(rows.map(async row => {
    // Fetch verifies the exact bytes from the Git-derived row before JSON decoding.
    if (row.integrity !== undefined && !/^sha256-[A-Za-z0-9+/]{43}=$/.test(row.integrity)) {
      throw Error('Invalid publication digest');
    }
    const bin = await json(row.file,get,signal,row.integrity);
    if (row.title && row.title !== bin?.title) throw Error('Publication changed');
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
  boardStates = null;
  boardSuppressed = new Set();
  latest = new Map();
  withdrawn = new Map();
  retiredArt = new Map();
  formerCredit = new Map();
  observed = new Map();
  known = new Set();
  seq = -1;
  ready = false;
  isOffline = false;
  lastMerged = new Map();
  confirmedOrder = new Map();
  absent = new Map();
  cursor = '';
  retire(id, piece) {
    if (!piece) return;
    let retired = this.retiredArt.get(id);
    if (!retired) {
      retired = new Map();
      this.retiredArt.set(id,retired);
    }
    const art = signature(piece);
    retired.set(art,Math.max(retired.get(art) ?? 0,piece.publication_order ?? 0));
    const credit = piece.displayAuthor || piece.author;
    if (credit) this.formerCredit.set(id, credit);
  }
  isRetired(id, piece) {
    if (!piece) return false;
    const order = this.retiredArt.get(id)?.get(signature(piece));
    if (order === undefined) return false;
    // Only an integrity-checked later Git addition can reinstall identical bytes.
    return !(order > 0 && piece.integrity && piece.publication_order > order);
  }
  isBoardSuppressed(id, piece) {
    if (this.boardSuppressed.has(id)) return true;
    const state = this.boardStates?.get(id);
    if (!piece || !state || state === 'merged') return false;
    if (this.withdrawn.has(id) || piece.floor === 'early') return true;
    const event = this.latest.get(id);
    return !this.isOffline && !(event?.kind === 'accepted' && belongsTo(piece,event));
  }
  reconcile(id) {
    const piece = this.published.get(id);
    if (!piece) return;
    const withdrawal = this.withdrawn.get(id);
    if (withdrawal) {
      const {event, accepted} = withdrawal;
      // A removal can arrive after Pages has already moved on to the next maker.
      if (!withdrawal.art && belongsTo(piece,event) && !addedAfter(piece,event)) {
        withdrawal.art = signature(piece);
        this.retire(id,piece);
      }
      if (!accepted || !belongsTo(piece,accepted) || this.isRetired(id,piece) ||
          this.isBoardSuppressed(id,piece)) return;
      this.withdrawn.delete(id);
      if (this.boardStates?.get(id) === 'merged') this.lastMerged.set(id,piece);
      if (piece.publication_order) this.confirmedOrder.set(id,piece.publication_order);
    }
    if (this.boardStates?.get(id) === 'merged' && !this.lastMerged.has(id) && !this.isRetired(id,piece)) {
      this.lastMerged.set(id,piece);
    }
    // On startup the first Pages row may already be the waiting replacement.
    // An early plate identifies archived art. An arbitrary current row does not.
    if (this.boardStates?.has(id) && this.boardStates.get(id) !== 'merged' &&
        !this.boardSuppressed.has(id) && (piece.floor === 'early' || !this.observed.has(id))) {
      this.boardSuppressed.add(id);
      if (piece.floor === 'early') this.retire(id,piece);
    }
  }
  publish({pieces,open,missing=[]}, now = new Date().toISOString()) {
    const previous = this.published;
    this.published = new Map(pieces.map(piece=>[piece.id,piece]));
    for (const id of missing) if (previous.has(id)) this.published.set(id,previous.get(id));
    this.briefs = new Map(open.map(slot=>[slot.id,slot]));
    this.known = new Set([...this.published.keys(),...this.briefs.keys(),...missing,...this.withdrawn.keys(),...this.boardSuppressed]);
    for (const id of this.published.keys()) {
      if (this.ready && !previous.has(id)) {
        this.observed.set(id,now);
      }
      this.absent.delete(id);
      this.reconcile(id);
    }
    for (const id of previous.keys()) if (!this.published.has(id)) {
      const prevPiece = previous.get(id);
      this.observed.delete(id);
      // Pages can regress to the gap between two installations. Only desk evidence
      // retires an installation. Keep the last readable piece for a delayed removal.
      this.absent.set(id,{piece:prevPiece,at:now});
    }
    this.ready = true;
  }
  activity(page) {
    if (!Array.isArray(page?.live) || !Array.isArray(page.events) || typeof page.cursor !== 'string') throw Error('Activity unavailable');
    this.isOffline = false;
    this.cursor = page.cursor;
    this.live = new Map(page.live.filter(r=>validId(r?.item_id) && inFlight.has(r.state)).map(r=>[r.item_id,r]));
    for (const e of page.events) {
      if (!validId(e?.item_id) || !Number.isSafeInteger(e.seq) || e.seq <= this.seq) continue;
      this.seq = e.seq;
      if (!['accepted','removed','released','rejected'].includes(e.kind)) continue;
      const id = e.item_id;
      this.latest.set(id,e);
      if (e.kind === 'removed') {
        const previous = this.lastMerged.get(id) ?? this.absent.get(id)?.piece;
        const retired = belongsTo(previous,e) && !addedAfter(previous,e) ? previous : null;
        this.withdrawn.set(id,{event:e,art:signature(retired)});
        if (this.boardStates?.has(id) && this.boardStates.get(id) !== 'merged') this.boardSuppressed.add(id);
        if (retired) this.retire(id,retired);
        if (handle(e.handle)) this.formerCredit.set(id,handle(e.handle));
        this.observed.delete(id);
      } else if (e.kind === 'accepted' && this.withdrawn.has(id)) {
        this.withdrawn.get(id).accepted = e;
      }
      this.reconcile(id);
    }
  }
  board(page) {
    if (page?.project?.slug !== project || typeof page.project.state !== 'string' || !Array.isArray(page.items)) {
      this.listed=null;
      // Keep the last observed disposition across a transport failure.
      return;
    }
    const previousStates=this.boardStates;
    this.listed=new Map();
    this.boardStates=new Map();
    for (const item of page.items) {
      const id=item?.item_id;
      if (!validId(id)) continue;
      if (typeof item.state === 'string' && !this.boardStates.has(id)) {
        this.boardStates.set(id, item.state);
        if (item.state === 'merged') {
          this.boardSuppressed.delete(id);
        } else if (previousStates?.get(id) === 'merged' || this.lastMerged.has(id)) {
          if (!this.boardSuppressed.has(id)) this.retire(id,this.lastMerged.get(id));
          this.boardSuppressed.add(id);
          // Keep the former installation for a signed removal delivered after Pages.
        } else if (this.withdrawn.has(id)) {
          this.boardSuppressed.add(id);
        }
      }
      const available=page.project.state==='open' && !this.listed.has(id) && item.state==='open' &&
        item.live_agents===0 && (item.blocked==null || item.blocked===false);
      this.listed.set(id,available ? item : null);
    }
    for (const [id,piece] of this.published) {
      this.reconcile(id);
      if (this.boardStates.get(id) === 'merged' && this.slot(id).state === 'built') this.lastMerged.set(id,piece);
    }
  }
  offline() { this.isOffline = true; this.live.clear(); }
  slot(id) {
    const event = this.latest.get(id), row = this.live.get(id), piece = this.published.get(id);
    const brief = this.briefs.get(id);
    const base = {id,title:brief?.title || piece?.title || event?.title || id,brief};
    const boardRemoved = this.isBoardSuppressed(id, piece);
    const staleRemoved = Boolean(piece && (this.withdrawn.has(id) || event?.kind === 'removed' || boardRemoved || this.isRetired(id, piece) ||
      (piece.publication_order ?? 0) < (this.confirmedOrder.get(id) ?? 0)));
    if (piece && !staleRemoved) {
      return {...base,state:'built',piece,handle:piece.displayAuthor || piece.author,
        at:event?.kind === 'accepted' ? event.at : this.observed.get(id)};
    }
    if (row) return {...base,state:row.state,handle:handle(row.handle),at:row.since};
    if (event?.kind === 'accepted' && !boardRemoved) return {...base,state:'pending',handle:handle(event.handle),at:event.at};
    let state = 'unavailable';
    if (brief) {
      state = this.listed===null ? 'unknown' : this.listed.has(id) ? 'desk-unavailable' : 'unlisted';
      const ticket=this.listed?.get(id);
      if (ticket && brief.slot_path==='bins/'+id+'.json' && ticket.slot_path===brief.slot_path &&
          Number.isInteger(brief.points) && ticket.points===brief.points && brief.check_kind==='auto' &&
          ticket.check_kind===brief.check_kind && ticket.title===brief.title && brief.detail &&
          detailKey(ticket.detail)===detailKey(brief.detail)) state='open';
    }
    const absence = this.absent.get(id);
    const removal = this.withdrawn.get(id)?.event;
    const reason = boardRemoved || removal || staleRemoved ? 'removed' : (event?.kind ?? (absence && 'removed'));
    const credit = reason === 'removed' && (handle(removal?.handle) || this.formerCredit.get(id) ||
      absence?.piece.displayAuthor || absence?.piece.author);
    return {...base,state,at:removal?.at ?? event?.at ?? absence?.at,reason,...(credit ? {handle:credit} : {})};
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
  if (!piece) return null;
  const {id,title,holds,grid,height,pockets} = piece.bin;
  return JSON.stringify([id,title,holds,grid,height,
    pockets?.map(({x,y,width,length,radius,depth})=>[x,y,width,length,radius,depth])]);
}
function belongsTo(piece,event) {
  return Boolean(piece && handle(event?.handle) && (piece.author === event.handle || piece.displayAuthor === event.handle));
}
function addedAfter(piece,event) {
  return Date.parse(piece.added_at) > Date.parse(event.at);
}

export function replayPlan(world,items=[]) {
  const pieces = world.pieces();
  const byId = new Map(pieces.map(p=>[p.id,p]));
  const steps = [], covered = new Set(), former = new Set();
  for (const item of items) {
    const id = item?.item_id, start = Date.parse(item?.accepted_at), end = Date.parse(item?.removed_at);
    if (!validId(id) || !Number.isFinite(start) || end < start) continue;
    const mismatch = handle(item.handle) && !belongsTo(byId.get(id),item);
    const placement = {id,time:start,date:item.accepted_at,handle:handle(item.handle),title:item.title,historical:Number.isFinite(end) || !byId.has(id) || Boolean(mismatch)};
    steps.push(placement);
    if (Number.isFinite(end)) {
      steps.push({...placement,time:end,date:item.removed_at,remove:placement});
      former.add(id);
    } else if (mismatch) former.add(id);
    else covered.add(id);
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
