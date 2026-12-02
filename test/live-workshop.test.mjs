import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {watchPresence} from '../src/workshop-presence.js';
import {Workshop, replayPlan, readPublished} from '../src/workshop-state.js';

const fixture=JSON.parse(readFileSync(new URL('./fixtures/workshop-activity.json',import.meta.url)));
const piece=(id,author='~ada')=>({id,author,title:id,bin:{id,title:id+' by '+author}});
const source = JSON.parse(readFileSync(new URL('../desk/items/b007.json',import.meta.url)));
const open={id:source.item_id,title:source.title,detail:source.detail,points:source.points,check_kind:source.check_kind,slot_path:source.slot_path};
test('a lease leaves a marker, checking retains it, and only a published bin can land',()=>{
  const world=new Workshop();
  world.publish({pieces:[],open:[open]});
  for (const [i,state] of ['claimed','submitted','checked','agreeing','pending'].entries()) {
    world.activity(fixture[i]);
    assert.equal(world.slot('b007').state,state);
    assert.equal(world.slot('b007').handle,'~ada');
    assert.equal(world.pieces().length,0);
  }
  world.publish({pieces:[piece('b007')],open:[]});
  assert.equal(world.slot('b007').state,'built');
  assert.equal(world.slot('b007').handle,'~ada');
  world.activity(fixture[5]);
  assert.equal(world.pieces().length,0);
  world.activity(fixture[4]); // repeated earlier event must not resurrect old art
  assert.equal(world.pieces().length,0);
});
test('released and rejected slots reopen, and local publication works while the desk is offline',()=>{
  const world=new Workshop();
  world.publish({pieces:[],open:[open]});
  world.board(boardPage([boardRow(open.id)]));
  let seq=0;
  for (const kind of ['released','rejected']) {
    world.activity({...fixture[0],cursor:String(++seq),events:[]});
    assert.equal(world.slot('b007').state,'claimed');
    ++seq;
    world.activity({live:[],cursor:String(seq),events:[{...fixture[5].events[0],seq,kind}]});
    assert.equal(world.slot('b007').state,'open');
    assert.equal(world.slot('b007').reason,kind);
  }
  world.activity(fixture[0]);
  world.offline();
  assert.equal(world.slot('b007').state,'open');
  world.publish({pieces:[piece('b007')],open:[]});
  assert.ok(world.slot('b007').at);
  assert.equal(world.slot('b007').state,'built');
});
test('replay leaves removed pieces out, preserves seeds and matches published geometry at the end',()=>{
  const world=new Workshop();
  world.publish({pieces:[piece('b001'),piece('b004')],open:[open]});
  const plan=replayPlan(world,[
    {item_id:'b004',accepted_at:'2026-12-01',removed_at:null},
    {item_id:'b004',accepted_at:'2026-11-01',removed_at:'2026-11-02'}
  ]);
  assert.equal(plan.steps.length,2);
  assert.ok(plan.steps.every(step=>!step.remove && !step.historical));
  assert.equal(plan.frame(0).pieces.length,0);
  assert.deepEqual(plan.frame(1).pieces.map(p=>p.id),['b001']);
  assert.equal(plan.frame(1).historical.size,0);
  assert.deepEqual(plan.frame(2).pieces,world.pieces());
  assert.equal(plan.duration,500);
});
test('published loader fetches bin geometry only from fixed relative index paths',async()=>{
  const paths=[];
  const data=await readPublished(async path=>{
    paths.push(path);
    return {ok:true,json:async()=>path==='bins/index.json'?{bins:[
      {id:'b001',file:'bins/b001.json'},{id:'b002',file:'https://elsewhere.invalid/x'}
    ],open:[]}:{id:'b001',grid:[1,1],pockets:[{}]}};
  });
  assert.deepEqual(paths,['bins/index.json','bins/b001.json']);
  assert.equal(data.pieces[0].id,'b001');
});

test('a new publication after a confirmed withdrawal can arrive while offline',()=>{
  const world=new Workshop();
  world.publish({pieces:[piece('b007')],open:[]});
  world.activity(fixture[5]);
  world.publish({pieces:[],open:[open]});
  world.activity({live:[],cursor:'7',events:[{...fixture[4].events[0],seq:7,handle:'~new'}]});
  world.offline();
  world.publish({pieces:[piece('b007','~new')],open:[]});
  assert.equal(world.slot('b007').state,'built');
  assert.equal(world.slot('b007').handle,'~new');
});

test('a replacement acceptance cannot draw the withdrawn file while Pages catches up',()=>{
  const world=new Workshop();
  world.publish({pieces:[piece('b007')],open:[]});
  world.activity(fixture[5]);
  world.activity({live:[],cursor:'7',events:[{...fixture[4].events[0],seq:7,handle:'~new'}]});
  assert.equal(world.slot('b007').state,'pending');
  world.publish({pieces:[piece('b007')],open:[]});
  assert.equal(world.slot('b007').state,'pending');
  world.publish({pieces:[piece('b007','~new')],open:[]});
  assert.equal(world.slot('b007').state,'built');
});

test('the recorded public timeline never shows the removed first b004, only the current one arriving',()=>{
  const world=new Workshop();
  world.publish({pieces:['b001','b002','b003','b004','b005','b006'].map(id=>piece(id,'~sol-seed-c')),open:[]});
  const recording=JSON.parse(readFileSync(new URL('./fixtures/bin-library-history.json',import.meta.url)));
  const plan=replayPlan(world,recording.items);
  assert.equal(plan.steps.length,6);
  assert.ok(plan.steps.every(step=>step.handle!=='~pilot-builder' && !step.remove));
  for (let i=0;i<plan.steps.length;i++) assert.equal(plan.frame(i).historical.size,0);
  assert.deepEqual(plan.frame(3).pieces.map(p=>p.id),['b001','b002','b003']);
  assert.ok(plan.frame(4).pieces.some(p=>p.id==='b004'));
  assert.deepEqual(plan.frame(6).pieces,world.pieces());
});

test('initial public history can precede either generation of the same published file',()=>{
  const world=new Workshop();
  const history=JSON.parse(readFileSync(new URL('./fixtures/bin-library-history.json',import.meta.url)));
  const [old,current]=history.items;
  const activity=JSON.parse(readFileSync(new URL('./fixtures/bin-library-activity.json',import.meta.url)));
  world.activity(activity);
  world.publish({pieces:[piece('b004',old.handle)],open:[]});
  assert.equal(world.slot('b004').state,'pending');
  world.publish({pieces:[piece('b004',current.handle)],open:[]});
  assert.equal(world.slot('b004').state,'built');
});

test('offline removal reports the observed time while a failed piece fetch retains its geometry',()=>{
  const world=new Workshop();
  world.publish({pieces:[piece('b007')],open:[]});
  world.publish({pieces:[],open:[],missing:['b007']});
  assert.equal(world.slot('b007').state,'built');
  const removed='2026-12-01T12:00:00Z';
  world.publish({pieces:[],open:[open]},removed);
  assert.equal(world.slot('b007').state,'unknown');
  assert.equal(world.slot('b007').reason,'removed');
  assert.equal(world.slot('b007').at,removed);
});

test('optional presence clamps coordinates, caps peer markers, ignores self and closes stale callbacks',async()=>{
  let change,peers,count,left=false;
  const channel={join(project,opts){assert.equal(project,'bin-library');change=opts.onChange;},move(){},leave(){left=true;}};
  const presence=watchPresence((rows,n)=>{peers=rows;count=n;},async()=>channel);
  await presence.enable(true);
  const row={key:'peer',x:30,y:-1,handle:'<bad>'};
  change({enabled:true,selfKey:'self',count:72,visitors:[{...row,key:'self'},...Array(70).fill(row)]});
  assert.equal(peers.length,50);
  assert.deepEqual(peers[0],{x:6,y:0,label:'a visitor'});
  assert.equal(count,72);
  // The presence endpoint only supplies a bare handle for a verified GitHub session.
  change({enabled:true,visitors:[{...row,handle:'ada-dev'}]});
  assert.equal(peers[0].label,'@ada-dev');
  await presence.enable(false);
  change({enabled:true,count:1,visitors:[row]});
  assert.ok(left);
  assert.deepEqual(peers,[]);
  assert.equal(count,null);
  const unavailable=watchPresence(()=>{},async()=>{throw Error('unavailable');});
  await unavailable.enable(true);
  await unavailable.enable(false);
});

const boardRow=(id,overrides={})=>({item_id:id,title:open.title,detail:open.detail,points:open.points,check_kind:open.check_kind,slot_path:'bins/'+id+'.json',state:'open',live_agents:0,blocked:false,...overrides});
const boardPage=(items,state='open')=>({project:{slug:'bin-library',state},items});

test('source-only, unavailable and held commissions never acquire an open claim',()=>{
  const world=new Workshop();
  world.publish({pieces:[],open:[open]});
  assert.equal(world.slot(open.id).state,'unknown');
  world.board(boardPage([boardRow(open.id)]));
  assert.equal(world.slot(open.id).state,'open');
  for (const properties of [{state:'merged'},{live_agents:1},{blocked:true},{slot_path:'elsewhere'}]) {
    world.board(boardPage([boardRow(open.id,properties)]));
    assert.notEqual(world.slot(open.id).state,'open');
  }
  // The activity endpoint also accepts a signed-out claimed GitHub name.
  world.activity({...fixture[0],live:[{...fixture[0].live[0],handle:'ada-dev'}]});
  assert.equal(world.slot(open.id).handle,'ada-dev');
  world.offline();
  world.board(boardPage([boardRow(open.id)],'paused'));
  assert.notEqual(world.slot(open.id).state,'open');
  world.board(boardPage([boardRow(open.id)]));
  world.board(null);
  assert.equal(world.slot(open.id).state,'unknown');
});

test('the registry preserves raw attribution and marks only independently confirmed GitHub credit',async()=>{
  const {buildBinsIndex}=await import('../tools/registry/registry-format.mjs');
  const text=readFileSync(new URL('../bins/b001.json',import.meta.url),'utf8');
  const entry={file:'b001.json',text,email:'msanchezgrice@users.noreply.github.com'};
  function credit(extra){return buildBinsIndex([{...entry,...extra}]).index.bins[0];}
  assert.equal(credit({commit:'2c469d796b73e1ed4705bbdfcaa1db338a6d6ad7'}).displayAuthor,'@msanchezgrice');
  assert.equal(credit({name:'ada',email:'person@example.org'}).displayAuthor,'ada');
  assert.equal(credit({name:'ada',email:'person@example.org'}).author,'ada');
  assert.equal(credit({email:'363262555+loopfunder-desk[bot]@users.noreply.github.com',message:'Builder: ~ada'}).displayAuthor,'~ada');
});

test('Pages resolves a future addition once from its exact GitHub commit and keeps an offline fallback',async()=>{
  const {buildBinsIndex,verifiedAuthors}=await import('../tools/registry/registry-format.mjs');
  const commit='b'.repeat(40), other='c'.repeat(40), calls=[];
  const entry={file:'b001.json',text:readFileSync(new URL('../bins/b001.json',import.meta.url),'utf8'),
    name:'raw-name',email:'writer@example.org',commit};
  const authors=await verifiedAuthors([entry,entry,{...entry,commit:other}],async(url,options)=>{
    calls.push(url);
    assert.equal(options.redirect,'error');
    return {ok:true,json:async()=>({sha:commit,author:{type:'User',login:'Actual-Writer'}})};
  });
  assert.equal(calls.filter(url=>url.endsWith('/'+commit)).length,1);
  assert.equal(authors.has(other),false);
  const row=buildBinsIndex([entry],authors).index.bins[0];
  assert.equal(row.author,'raw-name');
  assert.equal(row.displayAuthor,'@actual-writer');
  const offline=await verifiedAuthors([entry],async()=>{throw Error('offline');});
  assert.equal(buildBinsIndex([entry],offline).index.bins[0].displayAuthor,'raw-name');
});

test('available metadata must match the published commission even when the board resolves before Pages',()=>{
  const world=new Workshop();
  world.board(boardPage([boardRow(open.id)]));
  world.publish({pieces:[],open:[open]}); assert.equal(world.slot(open.id).state,'open');
  for(const delta of [{title:'New title'},{points:open.points+1},{check_kind:'manual'},
    {detail:{...open.detail,preview:'elsewhere.svg'}},{detail:{...open.detail,summary:'Other shape'}},
    {detail:{...open.detail,needs:open.detail.needs.slice(1)}},
    {detail:{...open.detail,effort:{...open.detail.effort,minutes:60}}}]){
    world.board(boardPage([boardRow(open.id,delta)]));
    assert.equal(world.slot(open.id).state,'desk-unavailable');
  }
  world.board(boardPage([]));assert.equal(world.slot(open.id).state,'unlisted');
  world.board(null);assert.equal(world.slot(open.id).state,'unknown');
});

test('stale cached index entries are suppressed when the live desk board marks a removed slot non-merged',()=>{
  const world=new Workshop();
  const oldB004={id:'b004',author:'~sol-seed-c',displayAuthor:'~sol-seed-c',title:'Finch Shim Canoe',tier:'starter',floor:'early',bin:{id:'b004',grid:[1,1],height:2,pockets:[{x:23,y:55,width:369,length:305,radius:152,depth:70}]}};
  const currentB028={id:'b028',author:'~sol-seed-c',displayAuthor:'~sol-seed-c',title:'Wheelhouse Service Tray',tier:'showcase',floor:'current',bin:{id:'b028',grid:[3,2],height:5,pockets:[{x:55,y:34,width:1143,length:189,radius:85,depth:224}]}};
  world.publish({pieces:[oldB004,currentB028],open:[]});
  assert.deepEqual(world.pieces().map(p=>p.id),['b004','b028']);
  // Even if stale activity still carries the earlier accepted event, live board open overrides it.
  world.activity({live:[],cursor:'101',events:[{seq:101,at:'2026-12-01T18:18:23Z',kind:'accepted',item_id:'b004',title:'Small washers drawer slot',handle:'~sol-seed-c'}]});
  // Operator removes b004 and reopens it on the desk while Pages CDN still serves stale bins/index.json.
  world.board(boardPage([
    boardRow('b004',{state:'open'}),
    boardRow('b028',{state:'merged'}),
  ]));
  assert.deepEqual(world.pieces().map(p=>p.id),['b028']);
  assert.equal(world.slot('b004').state,'unavailable');
  assert.equal(world.slot('b004').reason,'removed');
  assert.equal(world.slot('b004').handle,'~sol-seed-c');
  // Even if the board later goes offline and a stale CDN edge re-serves oldB004, it must not resurrect.
  world.board(null);
  world.publish({pieces:[oldB004,currentB028],open:[]});
  assert.deepEqual(world.pieces().map(p=>p.id),['b028']);
  // Replay keeps the removed piece's credit as historical without rendering it as current at the end.
  const plan=replayPlan(world,[
    {item_id:'b004',title:'Small washers drawer slot',handle:'~sol-seed-c',accepted_at:'2026-12-01T18:18:23Z',removed_at:null},
    {item_id:'b028',title:'Wheelhouse Service Tray',handle:'~sol-seed-c',accepted_at:'2026-12-01T22:12:37Z',removed_at:null},
  ]);
  assert.equal(plan.frame(1).historical.get('b004').handle,'~sol-seed-c');
  assert.deepEqual(plan.frame(plan.steps.length).pieces.map(p=>p.id),['b028']);
  // A genuinely new replacement bin with different geometry lands cleanly once merged.
  const freshB004={...oldB004,author:'~new-maker',displayAuthor:'~new-maker',title:'Fresh Washer Tray',floor:'current',bin:{...oldB004.bin,pockets:[{x:25,y:25,width:360,length:360,radius:90,depth:72}]}};
  world.board(boardPage([boardRow('b004',{state:'merged'}),boardRow('b028',{state:'merged'})]));
  world.publish({pieces:[freshB004,currentB028],open:[]});
  assert.deepEqual(world.pieces().map(p=>p.id),['b004','b028']);
  assert.equal(world.slot('b004').handle,'~new-maker');
});

test('a stale CDN edge cannot resurrect a removed bin after a subsequent released or rejected event',()=>{
  const world=new Workshop();
  const oldB007=piece('b007','~ada');
  world.publish({pieces:[oldB007],open:[]});
  world.activity(fixture[5]); // removed
  world.publish({pieces:[],open:[open]});
  world.activity({live:[],cursor:'9',events:[{...fixture[5].events[0],seq:9,kind:'released'}]});
  // Stale CDN edge returns oldB007 again.
  world.publish({pieces:[oldB007],open:[]});
  assert.equal(world.pieces().length,0);
});
