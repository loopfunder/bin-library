import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { checkBin, layoutDistance, loadSpec, publicationSpec } from '../tools/desk-check/bin.mjs';

const read = id => readFileSync(new URL('../bins/'+id+'.json', import.meta.url),'utf8');
test('a tenth-millimetre edit and reordered reflected bays remain close', () => {
  const bin = JSON.parse(read('b003'));
  const reflected = { ...bin, pockets: bin.pockets.toReversed().map(p => ({ ...p, x: 1255-p.x-p.width })) };
  assert.ok(layoutDistance(bin, reflected) < 1e-8);
  reflected.pockets[0].depth++;
  assert.ok(layoutDistance(bin, reflected) < 1);
});
for (const id of ['b007','b014','b024']) {
  test(id+' accepts a developed layout and rejects a simpler valid cut plan', () => {
    const verify = dir => checkBin(
      readFileSync(new URL('./fixtures/studies/'+dir+id+'.json',import.meta.url),'utf8'),
      {expectedId:id,spec:loadSpec(id)});
    const result = verify('');
    assert.equal(result.ok,true,result.reason);
    const reasons = {b007:/radius.*at least/,b014:/depth spread.*at least/,b024:/area.*at least/};
    assert.match(verify('lazy/').reason,reasons[id]);
  });
}
test('historical limits are pinned to the original bytes and only apply for publication', () => {
  const seed = read('b001');
  assert.ok(loadSpec('b001').quality);
  assert.equal(publicationSpec('b001',seed).quality,undefined);
  assert.ok(publicationSpec('b001',seed+' ').quality);
});
test('current admission rejects tiny edits against a turned, renamed reference', async () => {
  const { fingerprint } = await import('../tools/desk-check/bin.mjs');
  const source = JSON.parse(read('b003'));
  const candidate = { ...source, id:'b024', title:'Sorted leads', pockets:source.pockets.toReversed().map(
    p => ({ ...p, x:1255-p.x-p.width, depth:p.depth+1 })) };
  const result = checkBin(JSON.stringify(candidate),{ expectedId:'b024',spec:loadSpec('b024'),
    existing:new Map([[fingerprint(source),'b003']]) });
  assert.match(result.reason,/layout distance from b003.*at least 6/);
});
test('a functional depth change and area contrast both count on multi-bay trays', () => {
  const source = JSON.parse(read('b002'));
  const verify = pockets => checkBin(JSON.stringify({...source,pockets}),{expectedId:'b002',spec:loadSpec('b002')});
  assert.match(verify(source.pockets.map(p => ({...p,depth:120}))).reason,/depth spread.*0.*at least 20/);
  assert.match(verify(source.pockets.map((p,i) => ({...p,x:30+i*395,width:360}))).reason,/area.*100.*at least 150/);
});
test('the true opening share includes the rounded corners and accepts equality', () => {
  const text = read('b001'), spec = loadSpec('b001');
  const verify = minOpeningPercent => checkBin(text,{
    expectedId:'b001',spec:{...spec,quality:{...spec.quality,minOpeningPercent}},
  });
  assert.equal(verify(67).ok,true);
  assert.match(verify(68).reason,/open area.*67.*at least 68.*short by 1/);
});
test('a single-well radius change alone cannot buy a second slot', () => {
  const source = JSON.parse(read('b001'));
  const other = {...source, height:3, pockets:source.pockets.map(p => ({...p,radius:160}))};
  assert.equal(layoutDistance(source,other),2);
});
test('a rounded-up copy of the format study still needs a new layout', () => {
  const bin = { id:'b004', title:'A wider scoop', holds:'Washers', grid:[1,1], height:2,
    pockets:[{x:29,y:28,width:352,length:356,radius:101,depth:70}] };
  const result = checkBin(JSON.stringify(bin),{expectedId:bin.id,spec:loadSpec(bin.id)});
  assert.match(result.reason,/format example.*2.00.*at least 4/);
});
