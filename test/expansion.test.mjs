import assert from 'node:assert/strict';
import {test} from 'node:test';
import {copyFileSync, mkdtempSync, readdirSync, statSync, rmSync, readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {makeItems} from '../tools/make-items.mjs';
import {expansionPlans} from '../tools/expansion-plans.mjs';
import {ID} from '../src/geometry.js';
import {checkBin,fingerprint,publicationSpec,loadSpec} from '../tools/desk-check/bin.mjs';
import {loadProject, matchSlot} from '../tools/desk-check/lib/common.mjs';

const requests = JSON.parse(readFileSync(new URL('./fixtures/expansion/requests.json',import.meta.url)));

const expanded = Array.from({length:102}, (_,i) => 'b'+String(i+34).padStart(3,'0'));

// Replay the original ticket inventory even after later stock bins are built.
function historicOccupancy(root) {
  const binsDirectory = join(root,'historic-bins');
  mkdirSync(binsDirectory);
  const files = readdirSync('bins').filter(name => /^b[0-9]{3}\.json$/.test(name) && name <= 'b033.json');
  for (const file of files) copyFileSync(join('bins',file),join(binsDirectory,file));
  return {binsDirectory, open:30-files.filter(name=>name >= 'b004.json').length};
}

test('project and geometry admit exactly the commissioned namespace through b135', () => {
  const project = loadProject('desk/project.json');
  for (let n=0;n<1000;n++) {
    const id = 'b'+String(n).padStart(3,'0');
    const allowed = n >= 1 && n <= 135;
    assert.equal(ID.test(id), allowed, id);
    assert.equal(matchSlot(project,'bins/'+id+'.json')?.itemId, allowed ? id : undefined, id);
  }
  assert.deepEqual(expansionPlans().map(({id})=>id), expanded);
});

test('b034 through b135 can be commissioned, with no implicit trusted brief', t => {
  const outDir = mkdtempSync(join(tmpdir(),'bin-expansion-'));
  t.after(()=>rmSync(outDir,{recursive:true,force:true}));
  const itemsDirectory = join(outDir,'prefix');
  mkdirSync(itemsDirectory);
  for (let n=4;n<=33;n++) {
    const file='b'+String(n).padStart(3,'0')+'.json';
    copyFileSync(join('desk/items',file),join(itemsDirectory,file));
  }
  const {binsDirectory} = historicOccupancy(outDir);
  assert.equal(makeItems({count:102,outDir,itemsDirectory,binsDirectory}).emitted,102);
  assert.deepEqual(readdirSync(outDir).filter(name=>name.endsWith('.json')).sort(),expanded.map(id=>id+'.json'));
  assert.deepEqual(readdirSync(join(outDir,'thumbs')).sort(),expanded.map(id=>'slot-'+id+'.svg'));
  for (const {id,item,preview} of expansionPlans()) {
    assert.equal(readFileSync(join(outDir,id+'.json'),'utf8'),JSON.stringify(item,null,2)+'\n',id);
    assert.equal(readFileSync(join(outDir,item.detail.preview),'utf8'),preview,id);
  }
  const project = loadProject('desk/project.json');
  for (const id of requests.uncommissioned) {
    assert.equal(matchSlot(project,'bins/'+id+'.json')?.itemId,id);
    assert.throws(()=>loadSpec(id,outDir),/cannot read base brief/);
  }
  for (const id of requests.outside) {
    assert.equal(matchSlot(project,'bins/'+id+'.json'),null);
  }
  const items = join(outDir,'desk/items');
  mkdirSync(items,{recursive:true});
  const item = JSON.parse(readFileSync(join(outDir,'b066.json')));
  const file = join(items,'b066.json');
  for (const change of requests.invalidBriefOverrides) {
    writeFileSync(file,JSON.stringify({...item,...change}));
    assert.throws(()=>loadSpec('b066',outDir),/base brief/);
  }
  for (const change of [
    {...item, spec:{...item.spec,minWall:item.spec.minWall-1}},
    {...item, acceptance:'Store the same parts with different pickup clearances.'},
  ]) {
    writeFileSync(file,JSON.stringify(change));
    assert.throws(()=>loadSpec('b066',outDir),/base brief/);
  }
  writeFileSync(file,JSON.stringify(item));
  assert.deepEqual(loadSpec('b066',outDir),item.spec);
});

test('a partially installed expansion emits exactly its remaining suffix, then reruns without writes', t => {
  const root = mkdtempSync(join(tmpdir(),'bin-prefix-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const itemsDirectory = join(root,'desk/items');
  const prefix = join(root,'prefix-export');
  const suffix = join(root,'suffix-export');
  mkdirSync(itemsDirectory,{recursive:true});
  for (let n=4;n<=33;n++) {
    const name = 'b'+String(n).padStart(3,'0')+'.json';
    copyFileSync(join('desk/items',name),join(itemsDirectory,name));
  }
  const {binsDirectory, open} = historicOccupancy(root);
  const generate = (count,outDir) => makeItems({count,outDir,itemsDirectory,binsDirectory});
  const conflict = join(root,'conflict');
  mkdirSync(join(conflict,'thumbs'),{recursive:true});
  const artwork = join(conflict,'thumbs','slot-b040.svg');
  writeFileSync(artwork,'existing local illustration');
  assert.throws(()=>generate(7,conflict),/conflict.*slot-b040/i);
  assert.deepEqual(readdirSync(conflict),['thumbs']);
  assert.deepEqual(readdirSync(join(conflict,'thumbs')),['slot-b040.svg']);
  assert.equal(readFileSync(artwork,'utf8'),'existing local illustration');

  assert.deepEqual(generate(7,prefix),{emitted:7,open});
  mkdirSync(join(root,'thumbs'));
  function install(ids,from) {
    for (const id of ids) {
      copyFileSync(join(from,id+'.json'),join(itemsDirectory,id+'.json'));
      const preview = join('thumbs','slot-'+id+'.svg');
      copyFileSync(join(from,preview),join(root,preview));
    }
  }
  install(expanded.slice(0,7),prefix);
  assert.deepEqual(generate(95,suffix),{emitted:95,open:open+7});
  const files = expanded.slice(7).flatMap(id=>[id+'.json','thumbs/slot-'+id+'.svg']);
  const mtimes = () => files.map(name=>statSync(join(suffix,name),{bigint:true}).mtimeNs);
  const original = mtimes();
  assert.deepEqual(readdirSync(suffix).sort(),[...expanded.slice(7).map(id=>id+'.json'),'thumbs']);
  assert.deepEqual(readdirSync(join(suffix,'thumbs')).sort(),expanded.slice(7).map(id=>'slot-'+id+'.svg'));
  assert.deepEqual(generate(95,suffix),{emitted:0,open:open+7});
  assert.deepEqual(mtimes(),original);
  install(expanded.slice(7),suffix);
  assert.deepEqual(generate(0,suffix),{emitted:0,open:open+102});
  assert.throws(()=>generate(1,suffix),/0 additional .*after b135/i);
});

test('expanded catalogue exposes only the brief and inventory illustration', () => {
  const previews = new Set();
  for (const plan of expansionPlans()) {
    assert.deepEqual(Object.keys(plan).sort(), ['id', 'item', 'preview']);
    assert.match(plan.preview, /^<svg\b/);
    assert.match(plan.item.brief, /nominal/i);
    assert.match(plan.item.acceptance, /clearance/i);
    previews.add(plan.preview);
  }
  assert.equal(previews.size, expanded.length);
});

test('renamed seeds and accepted bins retain their copy rejections', () => {
  const cases = ['b001','b006','b015'].map(id=>{
    const text = readFileSync('bins/'+id+'.json','utf8');
    return [JSON.parse(text),publicationSpec(id,text)];
  });
  for (const [peer,spec] of cases) {
    const candidate = {...peer,id:'b066',title:'Refill tray'};
    const existing = new Map([[fingerprint(peer),peer.id]]);
    const verify = ()=>checkBin(JSON.stringify(candidate),{expectedId:candidate.id,spec,existing});
    assert.match(verify().reason,new RegExp('copy of '+peer.id));
    if (spec.quality) {
      candidate.pockets = candidate.pockets.map((p,i)=>i ? p : {...p,depth:p.depth-1});
      assert.match(verify().reason,/layout distance/);
    }
  }
});
