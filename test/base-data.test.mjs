import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadExisting, loadSpec } from '../tools/desk-check/bin.mjs';

const brief = JSON.parse(readFileSync(new URL('../desk/items/b004.json', import.meta.url)));

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'base-data-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'desk', 'items'), { recursive: true });
  return { root, item: join(root, 'desk', 'items', 'b004.json') };
}

test('desk briefs support their published text lengths independently of the submission limit', t => {
  const { root, item } = fixture(t);
  const text = JSON.stringify({ ...brief, brief: '組'.repeat(12000), acceptance: '線'.repeat(8000) });
  const padded = text + ' '.repeat(128 * 1024 - Buffer.byteLength(text));
  writeFileSync(item, padded);
  assert.deepEqual(loadSpec('b004', root), brief.spec);
  writeFileSync(item, padded + '\n');
  assert.throws(() => loadSpec('b004', root), /too large to verify/);
});

test('brief identity and geometry limits must be valid when loaded', t => {
  const { root, item } = fixture(t);
  writeFileSync(item, JSON.stringify({ ...brief, item_id: 'b005' }));
  assert.throws(() => loadSpec('b004', root), /b004.*item_id/);
  writeFileSync(item, JSON.stringify({ ...brief, spec: { ...brief.spec, grid: [0, 1] } }));
  assert.throws(() => loadSpec('b004', root), /b004.*spec/);
});

test('non-seed briefs must contain the desk fields that describe the work item', t => {
  const { root, item } = fixture(t);
  for (const [key, badValue] of [
    ['title', ''], ['brief', undefined], ['acceptance', []], ['points', 0],
    ['check_kind', 'unknown'], ['depends_on', 'b005'],
  ]) {
    writeFileSync(item, JSON.stringify({ ...brief, [key]: badValue }));
    assert.throws(() => loadSpec('b004', root), new RegExp('base brief b004.*' + key));
  }
  writeFileSync(item, JSON.stringify({ ...brief, check_kind: 'creator', depends_on: ['b005'] }));
  assert.deepEqual(loadSpec('b004', root), brief.spec);
  writeFileSync(item, JSON.stringify({ ...brief, target: 50 }));
  assert.throws(() => loadSpec('b004', root), /unknown field "target"/);
});

test('trusted item and seed limits must be unambiguous', t => {
  const { root, item } = fixture(t);
  const duplicateTarget = '"minVolumePercent":30,"minVolumePercent":25';
  writeFileSync(item, JSON.stringify(brief).replace('"minVolumePercent":25', duplicateTarget));
  assert.throws(() => loadSpec('b004', root), /duplicate key/);
  writeFileSync(join(root, 'desk', 'seeds.json'), JSON.stringify({
    b001: { slot_path: 'bins/b001.json', spec: brief.spec },
  }).replace('"minVolumePercent":25', duplicateTarget));
  assert.throws(() => loadSpec('b001', root), /duplicate key/);
});

test('merged slots must have distinct geometry and may be absent after a removal', t => {
  const { root } = fixture(t);
  const dir = join(root, 'bins');
  mkdirSync(dir);
  assert.equal(loadExisting(dir).size, 0);
  const seedPath = new URL('../bins/b001.json', import.meta.url);
  copyFileSync(seedPath, join(dir, 'b001.json'));
  const seed = JSON.parse(readFileSync(seedPath));
  writeFileSync(join(dir, 'b004.json'), JSON.stringify({ ...seed, id: 'b004' }));
  assert.throws(() => loadExisting(dir), /merged b004 is invalid: copy of b001/);
});

test('base work items require scoped quality limits and desk-valid detail', t => {
  const {root,item} = fixture(t);
  const {quality,...geometry} = brief.spec;
  for (const spec of [geometry,{...geometry,quality:{...quality,minDistance:0}},
    {...geometry,quality:{...quality,extra:3}}, {...geometry,quality:null}]) {
    writeFileSync(item,JSON.stringify({...brief,spec}));
    assert.throws(()=>loadSpec('b004',root),/invalid spec/);
  }
  const d = brief.detail;
  for (const detail of [undefined,{...d,preview:'/thumbs/b004.svg'},{...d,preview:'../outside.svg'},
    {...d,needs:[]},{...d,tier:'other'},{...d,summary:'short'},{...d,extra:'wrong'},
    {...d,effort:{...d.effort,minutes:2.5}},{...d,effort:{...d.effort,why:'x'.repeat(201)}}]) {
    writeFileSync(item,JSON.stringify({...brief,detail}));
    assert.throws(()=>loadSpec('b004',root),/detail/);
  }
});
