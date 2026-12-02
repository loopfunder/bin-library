#!/usr/bin/env node
import {
  linkSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { ID } from '../src/geometry.js';
import { loadExisting, slotId, SLOT_COUNT } from './desk-check/bin.mjs';
import { loadProject, matchSlot, readBaseJson } from './desk-check/lib/common.mjs';
import { expansionPlans } from './expansion-plans.mjs';
import { planItems } from './desk-check/make-items.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const usage = 'Usage: node tools/make-items.mjs --count N [--out-dir DIRECTORY]';

function alreadyWritten(path, bytes) {
  const info = lstatSync(path, { throwIfNoEntry: false });
  if (!info) return false;
  if (info.isFile() && info.size === bytes.length && readFileSync(path).equals(bytes)) return true;
  throw new Error('Output conflict at ' + basename(path));
}

function publish(files, outDir) {
  const pending = files.filter(file => !alreadyWritten(join(outDir, file.name), file.bytes));
  if (!pending.length) return 0;
  mkdirSync(outDir, { recursive: true });
  const staging = mkdtempSync(join(outDir, '.slot-batch-'));
  let emitted = 0;
  try {
    for (const { name, bytes } of pending) {
      const temp = join(staging, basename(name));
      const dest = join(outDir, name);
      writeFileSync(temp, bytes, { flag: 'wx' });
      mkdirSync(dirname(dest), { recursive: true });
      // Publish complete bytes exclusively, including when two runs overlap.
      try {
        linkSync(temp, dest);
        if (name.endsWith('.json')) emitted++;
      } catch (error) {
        if (error.code !== 'EEXIST' || !alreadyWritten(dest, bytes)) throw error;
      }
    }
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
  return emitted;
}

// The CLI always uses the checkout's item inventory. Tests can replay an
// earlier inventory while retaining the actual checker, plans and merged bins.
export function makeItems({
  count, outDir = join(root, 'generated-items'), itemsDirectory = join(root, 'desk', 'items'),
  binsDirectory = join(root, 'bins'),
}) {
  if (!Number.isSafeInteger(count) || count < 0) throw new Error(usage);
  const project = loadProject(join(root, 'desk', 'project.json'));
  const seeds = Object.keys(readBaseJson(join(root, 'desk', 'seeds.json')));
  const peers = loadExisting(binsDirectory, root);
  const built = new Set(peers.values());
  const tickets = readdirSync(itemsDirectory).filter(name => /^b\d+\.json$/.test(name))
    .map(name => basename(name, '.json'));
  const last = Math.max(0, ...[...seeds, ...built, ...tickets].map(id => Number(id.slice(1))));
  const open = new Set(tickets.filter(id => !built.has(id) && ID.test(id)));
  const plans = [...planItems(), ...expansionPlans()];
  const candidates = plans.filter(({ id, item }) => {
    const ordinal = Number(id.slice(1));
    return ordinal > last && ordinal <= SLOT_COUNT && ID.test(id) && matchSlot(project, item.slot_path)?.itemId === id;
  });
  if (count > candidates.length) {
    throw new Error(`Requested ${count}, ${candidates.length} additional checked plans available after ${slotId(last)}. ` +
      `Checker ceiling ${slotId(SLOT_COUNT)}, ${open.size} open tickets in the snapshot. 0 emitted.`);
  }
  if (!count) return { emitted: 0, open: open.size };

  const selected = candidates.slice(0, count);
  const selectedIds = new Set(selected.map(plan => plan.id));
  const files = [];
  for (const { id, item, preview } of plans) {
    const isNew = selectedIds.has(id);
    if (!isNew && !open.has(id)) continue;
    const installed = isNew ? item : readBaseJson(join(itemsDirectory, id + '.json'));
    if (!isDeepStrictEqual(installed, item)) {
      throw new Error(`Installed brief ${id} differs from its declared commission`);
    }
    if (isNew) {
      files.push({ name: item.detail.preview, bytes: Buffer.from(preview) });
      files.push({ name: id + '.json', bytes: Buffer.from(JSON.stringify(item, null, 2) + '\n') });
    }
  }
  return { emitted: publish(files, outDir), open: open.size };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { values } = parseArgs({ options: { count: { type: 'string' }, 'out-dir': { type: 'string' } } });
    if (!/^(0|[1-9]\d*)$/.test(values.count) || values['out-dir'] === '') throw new Error(usage);
    const result = makeItems({ count: Number(values.count), outDir: values['out-dir'] });
    console.log(`${result.emitted} emitted, ${result.open} open tickets in the source snapshot.`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
