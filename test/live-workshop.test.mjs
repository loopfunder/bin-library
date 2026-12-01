import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {watchPresence} from '../src/workshop-presence.js';
import {Workshop, replayPlan, readPublished} from '../src/workshop-state.js';

const fixture=JSON.parse(readFileSync(new URL('./fixtures/workshop-activity.json',import.meta.url)));
const piece=(id,author='~ada')=>({id,author,title:id,bin:{id}});
const open={id:'b007',title:'Earplug pairs drawer slot'};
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
test('replay orders installations and withdrawals, preserves seeds and matches published geometry at the end',()=>{
  const world=new Workshop();
  world.publish({pieces:[piece('b001'),piece('b004')],open:[open]});
  const plan=replayPlan(world,[
    {item_id:'b004',accepted_at:'2026-12-01',removed_at:null},
    {item_id:'b004',accepted_at:'2026-11-01',removed_at:'2026-11-02'}
  ]);
  assert.equal(plan.frame(0).pieces.length,0);
  assert.deepEqual(plan.frame(1).pieces.map(p=>p.id),['b001']);
  assert.deepEqual([...plan.frame(2).historical.keys()],['b004']);
  assert.equal(plan.frame(3).historical.size,0);
  assert.deepEqual(plan.frame(4).pieces,world.pieces());
  assert.equal(plan.duration,1000);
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

test('the recorded public timeline withdraws the first b004 before the currently published b004 appears',()=>{
  const world=new Workshop();
  world.publish({pieces:['b001','b002','b003','b004','b005','b006'].map(id=>piece(id)),open:[]});
  const recording=JSON.parse(readFileSync(new URL('./fixtures/bin-library-history.json',import.meta.url)));
  const plan=replayPlan(world,recording.items);
  assert.equal(plan.frame(4).historical.get('b004').handle,'~pilot-builder');
  assert.equal(plan.frame(5).historical.size,0);
  assert.ok(plan.frame(6).pieces.some(p=>p.id==='b004'));
  assert.deepEqual(plan.frame(8).pieces,world.pieces());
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
  assert.equal(world.slot('b007').state,'open');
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
  await presence.enable(false);
  change({enabled:true,count:1,visitors:[row]});
  assert.ok(left);
  assert.deepEqual(peers,[]);
  assert.equal(count,null);
  const unavailable=watchPresence(()=>{},async()=>{throw Error('unavailable');});
  await unavailable.enable(true);
  await unavailable.enable(false);
});
