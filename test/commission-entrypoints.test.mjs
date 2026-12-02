import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { evaluateGate } from '../tools/desk-check/gate.mjs';
import { loadProject } from '../tools/desk-check/lib/common.mjs';
import { checkBin } from '../tools/desk-check/bin.mjs';
import { commissions } from '../tools/drawer-stock.mjs';
import { expansionPlans } from '../tools/expansion-plans.mjs';

const source = fileURLToPath(new URL('../', import.meta.url));

test('local, registry and gated checks require the exact base record for a synthetic stock commission', async t => {
  const root = mkdtempSync(join(tmpdir(), 'bin-commission-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  // Seven calibration gauges in one linear rack. Even after relabelling,
  // changing the body or rotating the rack, it exceeds every live bay count.
  const id = commissions[0].id;
  const names = ['span', 'zero', 'low', 'mid', 'high', 'end', 'shim'];
  const job = {
    id, title:'Gauge calibration', task:'Stage seven labelled calibration gauges in reading order.',
    grid:[3,1], height:4, order:names.slice(1).map((_,i)=>['x',i,i+1]),
    bays:names.map((name,i)=>({name, size:i===0?[16,19,7]:[4,8,2],
      pack:[1,1,2], mode:'tip', lip:i===0?5:3})),
  };
  const gauge = {id, title:'Gauge rack', holds:'Seven calibration gauges', grid:[3,1], height:4, pockets:[
    {x:28,y:28,width:310,length:358,radius:78,depth:190},
    {x:365,y:28,width:120,length:358,radius:24,depth:134},
    {x:511,y:28,width:120,length:358,radius:24,depth:199},
    {x:657,y:28,width:120,length:358,radius:24,depth:199},
    {x:803,y:28,width:120,length:358,radius:24,depth:199},
    {x:949,y:28,width:120,length:358,radius:24,depth:199},
    {x:1095,y:28,width:120,length:358,radius:24,depth:199},
  ]};
  for (const live of expansionPlans()) {
    for (const swap of [false,true]) for (const mirrorX of [false,true]) for (const mirrorY of [false,true]) {
      const {grid, height} = live.item.spec;
      const pockets = gauge.pockets.map(cut => {
        const [x,y,w,h] = swap ? [cut.y,cut.x,cut.length,cut.width] : [cut.x,cut.y,cut.width,cut.length];
        return {...cut, width:w, length:h, x:mirrorX ? 420*grid[0]-5-x-w : x,
          y:mirrorY ? 420*grid[1]-5-y-h : y};
      });
      for (let level = height[0]; level <= height[1]; level++) {
        const candidate = {...gauge,id:live.id,grid,height:level,pockets};
        const result = checkBin(JSON.stringify(candidate),{expectedId:live.id,spec:live.item.spec});
        assert.equal(result.ok,false,live.id+' must require its own design in every orientation');
      }
    }
  }
  // The rehearsal starts before this ticket and its bin have been installed.
  const replaced = new Set([join(source,'desk','items',id+'.json'),join(source,'bins',id+'.json')]);
  for (const name of ['tools', 'src', 'desk', 'bins', 'thumbs', 'package.json']) {
    cpSync(join(source, name), join(root, name), { recursive: true,
      filter: path => !replaced.has(path) });
  }
  const catalog = commissions.map(existing => existing.id === id ? job : existing);
  writeFileSync(join(root,'tools','drawer-stock.mjs'), 'export const commissions = '+JSON.stringify(catalog)+';\n');
  const {expansionPlans: fixturePlans} = await import(pathToFileURL(join(root,'tools','expansion-plans.mjs')));
  const {item} = fixturePlans().find(plan => plan.id === id);
  const scratch = join(root, 'receipt');
  mkdirSync(scratch);
  let bytes = Buffer.from(JSON.stringify(gauge));
  const itemPath = join(root, 'desk', 'items', id + '.json');
  const binPath = join(root, item.slot_path);
  writeFileSync(binPath, bytes, { flag: 'wx' });
  const project = loadProject(join(root, 'desk', 'project.json'));
  function cli(script, args, status, expected) {
    const child = spawnSync(process.execPath, ['tools/' + script, ...args], {
      cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH },
    });
    assert.ifError(child.error);
    const message = child.stdout + child.stderr;
    assert.equal(child.status, status, basename(script) + ' ' + message);
    if (expected) assert.match(message, expected);
  }
  function workflow(kind, status, expected) {
    const removal = kind === 'remove';
    const gate = evaluateGate({ project, title: id, nameStatus: (removal ? 'D' : 'A') + '\0' + item.slot_path + '\0',
      pr: { authorId: String(project.desk_bot_id), baseRepo: 'loopfunder/bin-library',
        headRepo: 'loopfunder/bin-library', headRef: 'desk/remove-' + id + '-aabbccdd' },
      git: { entryAt: () => removal ? null : { mode: '100644', type: 'blob', oid: 'fixture' },
        existsOnBase: () => removal, size: () => bytes.length, read: () => bytes } });
    assert.ok(gate.ok, gate.reason);
    const receipt = { kind: gate.kind, item_id: gate.itemId, path: gate.path };
    if (!removal) {
      receipt.file = 'submission.json';
      receipt.bytes = gate.bytes.length;
      receipt.sha256 = createHash('sha256').update(gate.bytes).digest('hex');
      writeFileSync(join(scratch, receipt.file), gate.bytes);
    }
    writeFileSync(join(scratch, 'gate.json'), JSON.stringify(receipt));
    cli('desk-check/receipt.mjs', ['--project', 'desk/project.json', '--out', scratch], 0);
    // The trusted add checker sees the base catalogue before the addition.
    if (!removal) rmSync(binPath);
    try {
      cli('desk-check/bin.mjs', ['--gate', join(scratch, 'gate.json'), '--out', scratch,
        '--existing', 'bins'], status, expected);
    } finally {
      if (!removal) writeFileSync(binPath, bytes, { flag: 'wx' });
    }
    cli('desk-check/final.mjs', ['--out', scratch, '--stage', 'bin', '--verify-gate'], status, expected);
  }
  for (const state of ['missing', 'invalid', 'weakened', 'commissioned']) {
    if (state === 'invalid') writeFileSync(itemPath, JSON.stringify({ ...item, slot_path: 'bins/b007.json' }));
    if (state === 'weakened') writeFileSync(itemPath, JSON.stringify({
      ...item, spec:{...item.spec,minVolumePercent:item.spec.minVolumePercent-1},
    }));
    if (state === 'commissioned') writeFileSync(itemPath, JSON.stringify(item));
    const valid = state === 'commissioned';
    const expected = valid ? /ACCEPTED/ : /base brief b034/;
    const status = valid ? 0 : 1;
    cli('desk-check/local.mjs', [item.slot_path], status, expected);
    cli('registry/build-bins-index.mjs', ['--no-history'], status, valid ? /bins\/index.json/ : expected);
    workflow('add', status, expected);
    workflow('remove', status, expected);
  }

  // This floor still clears the geometry and volume thresholds but leaves
  // only 4.9 mm above two 7 mm gauges, below their specified 5 mm lip.
  const shortLip = structuredClone(gauge);
  shortLip.pockets[0].depth = 189;
  bytes = Buffer.from(JSON.stringify(shortLip));
  writeFileSync(binPath, bytes);
  cli('desk-check/local.mjs', [item.slot_path], 1, /stack|lip/);
  cli('registry/build-bins-index.mjs', ['--no-history'], 1, /stack|lip/);
  workflow('add', 1, /stack|lip/);
});
