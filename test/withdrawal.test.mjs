import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {Workshop, readPublished, replayPlan} from '../src/workshop-state.js';

const read = name => JSON.parse(readFileSync(new URL(name, import.meta.url)));
const recorded = read('./fixtures/bin-library-activity.json');
const [first, removed, accepted] = recorded.events;
const id = removed.item_id;
const prior = {id, author:first.handle, floor:'early', publication_order:2,
  bin:{id,title:'Former fixture',pockets:[]}};
const current = {id, author:accepted.handle, floor:'early', publication_order:4, bin:read('../bins/b004.json')};
const board = state => ({project:{slug:'bin-library',state:'open'},items:[{item_id:id,state}]});
const activity = (...events) => ({cursor:String(events.at(-1).seq),live:[],events});
const pages = (...pieces) => ({pieces,open:[]});
const fixture = {id, author:'~replacement', floor:'current', publication_order:10,
  // State-only sentinel. The private browser check uses the validated replacement.
  bin:{id,title:'Replacement fixture',pockets:[]}};
const fresh = {...accepted,seq:201,at:'2026-12-02T05:40:00Z',handle:fixture.author};
const withdrawCurrent = {...removed,seq:200,at:'2026-12-02T05:39:00Z',handle:current.author};

for (const order of ['PBA','PAB','ABP','APB','BPA','BAP']) {
  test('explicit withdrawal waits for matching later activity, merged board and Pages in order '+order,()=>{
    const w = new Workshop();
    w.publish(pages(current)); w.board(board('merged')); w.activity(recorded);
    assert.equal(w.slot(id).state,'built','first activity may arrive after current Pages');
    w.activity(activity(withdrawCurrent)); w.board(board('open'));
    const steps = {P:()=>w.publish(pages(fixture)),B:()=>w.board(board('merged')),A:()=>w.activity(activity(fresh))};
    for (const [i,key] of [...order].entries()) {
      steps[key]();
      assert.equal(w.pieces().length, i===2 ? 1 : 0, order.slice(0,i+1));
    }
    assert.equal(w.slot(id).handle,fixture.author);
    w.publish(pages(current));
    assert.equal(w.pieces().length,0,'returning stale edge');
    w.publish(pages(fixture));
    assert.equal(w.pieces().length,1);
  });
}

test('withdrawal survives missing files, release, stale acceptance, outages and an index gap',()=>{
  const w = new Workshop();
  w.publish(pages(prior)); w.activity(activity(first,removed));
  w.publish({...pages(),missing:[id]}); w.publish(pages());
  w.activity(activity({...removed,seq:95,kind:'released'}));
  w.activity(activity(first)); w.board(null); w.offline();
  w.publish(pages(current));
  assert.equal(w.pieces().length,0);
  assert.equal(w.slot(id).handle,removed.handle);
  w.activity(activity({...accepted,seq:97,handle:'~wrong'}));
  assert.equal(w.pieces().length,0);
  w.activity(activity(accepted)); assert.equal(w.slot(id).state,'built');
  w.publish(pages(prior)); assert.equal(w.pieces().length,0);
});

test('open board retires the former installation once, never the waiting candidate',()=>{
  for (const pagesFirst of [false,true]) {
    const w=new Workshop();
    w.publish(pages(current)); w.board(board('merged'));
    if (pagesFirst) w.publish(pages(fixture));
    w.board(board('open')); w.publish(pages(fixture)); w.board(board('open'));
    assert.equal(w.slot(id).handle,current.author);
    w.board(null); w.offline(); assert.equal(w.pieces().length,0);
    w.board(board('merged')); assert.equal(w.slot(id).handle,fixture.author);
    assert.equal(w.slot(id).state,'built');
  }
});

test('same maker may return with a distinct publication after a later acceptance',()=>{
  const w=new Workshop(), next={...fixture,author:current.author};
  w.publish(pages(current)); w.activity(activity(withdrawCurrent));
  w.publish(pages(next)); assert.equal(w.pieces().length,0);
  w.publish(pages(current)); w.activity(activity({...fresh,handle:current.author}));
  assert.equal(w.pieces().length,0);
  w.publish(pages(next)); assert.equal(w.slot(id).state,'built');
});

test('a later registry row cannot lend its credit to a stale file at the same URL',async()=>{
  const raw=JSON.stringify(current.bin);
  const row={id,file:'bins/'+id+'.json',author:current.author,title:current.bin.title,
    integrity:'sha256-'+createHash('sha256').update(raw).digest('base64')};
  const load=body=>readPublished((path,options)=>path==='bins/index.json'
    ? new Response(JSON.stringify({bins:[row]}))
    : fetch('data:application/json;base64,'+Buffer.from(body).toString('base64'),options));
  // Same title and id, different pocket geometry.
  assert.deepEqual((await load(JSON.stringify({...prior.bin,title:current.bin.title}))).missing,[id]);
  assert.equal((await load(raw)).pieces[0].author,current.author);
  row.integrity='unavailable';
  assert.deepEqual((await load(raw)).missing,[id]);
});

test('a delayed empty index after convergence cannot permanently retire the replacement',()=>{
  const w=new Workshop();
  w.publish(pages(current)); w.board(board('merged')); w.activity(activity(withdrawCurrent));
  w.publish(pages(fixture)); w.activity(activity(fresh)); assert.equal(w.slot(id).state,'built');
  w.publish(pages()); w.publish(pages(current)); assert.equal(w.pieces().length,0);
  w.publish(pages(fixture)); assert.equal(w.slot(id).state,'built');
});

test('a stale file with older registry metadata is still the withdrawn design',()=>{
  const w=new Workshop();
  w.publish(pages(current)); w.activity(activity(withdrawCurrent));
  w.activity(activity({...fresh,handle:current.author}));
  const legacyRow={...current}; delete legacyRow.publication_order;
  w.publish(pages(legacyRow)); assert.equal(w.pieces().length,0);
});

test('the Git addition time separates same-maker crossed history on first load',()=>{
  const w=new Workshop();
  const attributed={...fixture,author:removed.handle,added_at:'2026-12-01T18:18:21Z'};
  w.publish(pages(attributed)); w.board(board('merged'));
  w.activity(activity(first,removed)); assert.equal(w.pieces().length,0);
  w.activity(activity({...accepted,handle:removed.handle}));
  assert.equal(w.slot(id).state,'built');
});

test('a later acceptance for another maker supersedes the old publication after a withdrawal',()=>{
  const w=new Workshop();
  w.publish(pages(prior)); w.activity(activity(first,removed,accepted)); w.publish(pages(current));
  w.activity(activity(withdrawCurrent));
  w.activity(activity({...fresh,handle:current.author}));
  w.publish(pages({...current,publication_order:5})); // metadata change, identical old design
  assert.equal(w.pieces().length,0);
  w.activity(activity({...fresh,seq:202})); w.publish(pages(fixture)); assert.equal(w.slot(id).state,'built');
});

test('a delayed timeline cannot attribute replacement geometry to the previous maker',()=>{
  const w=new Workshop();
  w.publish(pages(fixture));
  const history=read('./fixtures/bin-library-history.json');
  const plan=replayPlan(w,history.items);
  const i=plan.steps.findIndex(step=>step.handle===current.author && step.id===id);
  const frame=plan.frame(i+1);
  assert.equal(frame.historical.get(id)?.handle,current.author);
  assert.equal(frame.pieces.length,0);
  assert.equal(plan.frame(plan.steps.length).pieces[0].author,fixture.author);
});

test('an initial open board holds a current-floor candidate through an outage without retiring it',()=>{
  for (const pagesFirst of [true,false]) {
    const w=new Workshop();
    if (pagesFirst) w.publish(pages(fixture));
    w.board(board('open')); w.activity(activity(fresh));
    if (!pagesFirst) w.publish(pages(fixture));
    assert.equal(w.pieces().length,0);
    assert.notEqual(w.slot(id).handle,fixture.author,'waiting maker is not the former installation');
    w.board(null); w.offline(); assert.equal(w.pieces().length,0);
    w.board(board('merged')); assert.equal(w.slot(id).state,'built');
  }
});

test('a delayed same-maker withdrawal refers to the pre-reopening installation',()=>{
  const w=new Workshop(), next={...fixture,author:current.author};
  w.publish(pages(current)); w.board(board('merged'));
  w.board(board('open')); w.publish(pages(next));
  w.activity(activity(withdrawCurrent)); w.activity(activity({...fresh,handle:current.author}));
  assert.equal(w.pieces().length,0);
  w.board(board('merged'));
  assert.equal(w.slot(id).state,'built');
});

test('a legacy row carrying the new credit cannot reinstall the withdrawn geometry',()=>{
  const w = new Workshop();
  w.publish(pages(current)); w.activity(activity(withdrawCurrent,fresh));
  w.publish(pages({...fixture,bin:current.bin}));
  assert.equal(w.pieces().length,0,'matching handle alone cannot identify a stale model');
  w.publish(pages(fixture)); assert.equal(w.slot(id).state,'built');
});

test('an integrity-checked later Git addition may intentionally republish an identical design',()=>{
  const w=new Workshop();
  const next={...current,author:fresh.handle,publication_order:10,
    integrity:'sha256-'+createHash('sha256').update(readFileSync(new URL('../bins/b004.json',import.meta.url))).digest('base64')};
  w.publish(pages(current)); w.activity(activity(withdrawCurrent)); w.publish(pages(next));
  assert.equal(w.pieces().length,0);
  w.activity(activity(fresh)); assert.equal(w.slot(id).state,'built');
});
