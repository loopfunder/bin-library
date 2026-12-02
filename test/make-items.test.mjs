import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {plate} from '../tools/make-thumbs.mjs';
import { planItems } from '../tools/desk-check/make-items.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const briefs = join(root, 'desk', 'items');
const cli = join(root, 'tools', 'make-items.mjs');

const inventory = readdirSync(briefs).filter(name=>/^b[0-9]{3}\.json$/.test(name));
const last = inventory.sort().at(-1).slice(0,-5);
const remaining = 135-Number(last.slice(1));
const openCount = inventory.filter(file=>!existsSync(join(root,'bins',file))).length;

function workspace(t) {
  const dir = mkdtempSync(join(root, '.slot-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// Replay the original six-piece inventory for the historic prefix cases.
function originalBins(dir) {
  const path = join(dir, 'original-bins');
  mkdirSync(path);
  for (const id of ['b001','b002','b003','b004','b005','b006']) {
    copyFileSync(join(root,'bins',id+'.json'), join(path,id+'.json'));
  }
  return path;
}

function run(...args) {
  return spawnSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
}

test('the requested total exceeds the actual namespace before any writes', t => {
  const out = join(workspace(t), 'out');
  const result = run('--count', String(remaining+1), '--out-dir', out);
  assert.equal(result.status, 1);
  assert.match(result.stderr, new RegExp('requested '+(remaining+1)+'.*'+remaining+' additional.*'+last,'i'));
  assert.match(result.stderr, new RegExp(openCount+' open','i'));
  assert.equal(existsSync(out), false);
});

test('zero reports the snapshot and malformed counts leave the output absent', t => {
  const out = join(workspace(t), 'out');
  const result = run('--count', '0', '--out-dir', out);
  assert.equal(result.status, 0);
  assert.match(result.stdout, new RegExp('0 emitted.*'+openCount+' open','i'));
  for (const value of ['-1', '2.5', '1e2', '999999999999999999']) {
    assert.notEqual(run('--count', value, '--out-dir', out).status, 0);
  }
  assert.equal(existsSync(out), false);
});

test('a temporary catalogue prefix produces exact, repeatable briefs and previews', async t => {
  const { makeItems } = await import('../tools/make-items.mjs');
  const dir = workspace(t);
  const itemsDirectory = join(dir, 'prefix');
  const outDir = join(dir, 'output');
  const binsDirectory = originalBins(dir);
  mkdirSync(itemsDirectory);
  // b007 is deliberately absent. New work starts after the highest existing ID.
  copyFileSync(join(briefs, 'b008.json'), join(itemsDirectory, 'b008.json'));
  const generate = count => makeItems({ count, outDir, itemsDirectory, binsDirectory });
  assert.equal(generate(2).emitted, 2);
  const first = join(outDir, 'b009.json');
  const modified = statSync(first, { bigint: true }).mtimeNs;
  assert.equal(generate(2).emitted, 0);
  assert.equal(generate(25).emitted, 23);
  assert.equal(statSync(first, { bigint: true }).mtimeNs, modified);
  assert.deepEqual(readdirSync(itemsDirectory), ['b008.json']);
  assert.deepEqual(readdirSync(outDir).sort(), [
    ...planItems().filter(p => p.id > 'b008').map(p => p.id + '.json'), 'thumbs',
  ]);
  for (const { id, item, preview:expectedPreview } of planItems().filter(p => p.id > 'b008')) {
    assert.deepEqual(readFileSync(join(outDir, id + '.json')), readFileSync(join(briefs, id + '.json')));
    const preview = readFileSync(join(outDir, item.detail.preview),'utf8');
    assert.equal(preview, expectedPreview);
    const published = join(root,'bins',id+'.json');
    const installed = readFileSync(join(root,item.detail.preview),'utf8');
    if (installed !== preview) {
      assert.equal(installed,plate(JSON.parse(readFileSync(published))),id);
    }
  }
});

test('an existing conflicting preview prevents a partial batch', async t => {
  const { makeItems } = await import('../tools/make-items.mjs');
  const dir = workspace(t);
  const itemsDirectory = join(dir, 'prefix');
  const outDir = join(dir, 'output');
  const binsDirectory = originalBins(dir);
  mkdirSync(itemsDirectory);
  mkdirSync(join(outDir, 'thumbs'), { recursive: true });
  const preview = join(outDir, 'thumbs', 'slot-b008.svg');
  writeFileSync(preview, 'local drawing');
  assert.throws(() => makeItems({ count: 2, outDir, itemsDirectory, binsDirectory }), /conflict.*slot-b008.svg/i);
  assert.deepEqual(readdirSync(outDir), ['thumbs']);
  assert.deepEqual(readdirSync(join(outDir, 'thumbs')), ['slot-b008.svg']);
  assert.equal(readFileSync(preview, 'utf8'), 'local drawing');
});

test('a different existing brief is preserved and a matching preview can finish a rerun', async t => {
  const { makeItems } = await import('../tools/make-items.mjs');
  const dir = workspace(t);
  const itemsDirectory = join(dir, 'prefix');
  const outDir = join(dir, 'output');
  const binsDirectory = originalBins(dir);
  mkdirSync(itemsDirectory);
  mkdirSync(join(outDir, 'thumbs'), { recursive: true });
  const preview = join(outDir, 'thumbs', 'slot-b007.svg');
  const commission = planItems().find(plan => plan.id === 'b007');
  writeFileSync(preview, commission.preview);
  const modified = statSync(preview, { bigint: true }).mtimeNs;
  const generate = count => makeItems({ count, outDir, itemsDirectory, binsDirectory });
  assert.equal(generate(1).emitted, 1);
  assert.equal(statSync(preview, { bigint: true }).mtimeNs, modified);
  const brief = join(outDir, 'b009.json');
  writeFileSync(brief, 'existing work');
  assert.throws(() => generate(3), /conflict.*b009.json/i);
  assert.equal(readFileSync(brief, 'utf8'), 'existing work');
  assert.equal(existsSync(join(outDir, 'b008.json')), false);
});

test('historical commissions expose only briefs and footprint previews', () => {
  for (const plan of planItems()) {
    assert.deepEqual(Object.keys(plan).sort(), ['id','item','preview']);
    assert.match(plan.preview, /commissioned footprint/);
    assert.match(plan.preview, /height units/);
    assert.doesNotMatch(plan.preview, /<path/);
  }
  const generator = join(root,'tools/desk-check/make-items.mjs');
  const result = spawnSync(process.execPath,[generator,'--witnesses'],{encoding:'utf8'});
  assert.equal(result.status,1);
  assert.match(result.stderr,/Usage:/);
});
