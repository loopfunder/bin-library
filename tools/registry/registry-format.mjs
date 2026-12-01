#!/usr/bin/env node
import { credit, addedCredit } from './history.mjs';
import { loadProject } from '../desk-check/lib/common.mjs';
// Builds bins/index.json from the bin files and the git history. The file
// is never committed: .github/workflows/main.yml builds it when the site is
// deployed, and you build it locally to preview.
//   node tools/registry/build-bins-index.mjs           write bins/index.json
//   node tools/registry/build-bins-index.mjs --check   exit 1 if it would change
//
// Author: the GitHub handle of whoever added the file, taken from the commit
// that added it (git log --diff-filter=A). A bin can be removed by the desk and
// added again later, so the credit comes from the most recent addition: the
// file as it exists now. With squash merges made through the
// GitHub API that commit's author is the pull request author; the handle is
// read from the noreply e-mail when present, otherwise the author name is used
// if it looks like a handle.
//
// A builder without a GitHub account: the desk's GitHub App opens the pull request and squash-merges
// it with the message "Builder: ~name". Only when the adding commit was authored by that App (its
// noreply e-mail) and its message has that exact line is the author "~name". The same line in
// anyone else's commit is ignored.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkBin, publicationSpec, readBounded } from '../desk-check/bin.mjs';
import { planItems } from '../desk-check/make-items.mjs';
import { makeThumbs } from '../make-thumbs.mjs';
import { ID } from '../../src/geometry.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
export { handleFrom, parseLog } from './history.mjs';
export function authorFrom(record) {
  return credit(record, loadProject(join(ROOT, 'desk/project.json')).desk_bot_id);
}

// entries: [{ file: 'b001.json', text, email, name, message }] -> { index, skipped }
export function buildBinsIndex(entries) {
  const seeds = JSON.parse(readFileSync(join(ROOT,'desk/seeds.json')));
  const bins = [];
  const skipped = [];
  for (const e of [...entries].sort((a, b) => a.file.localeCompare(b.file))) {
    const id = e.file.replace(/\.json$/, '');
    const r = checkBin(e.text, { expectedId: id, spec: publicationSpec(id,e.text) });
    if (!r.ok) {
      skipped.push({ file: e.file, reason: r.reason });
      continue;
    }
    const tier = seeds[id]?.tier ?? JSON.parse(readFileSync(join(ROOT,'desk/items',id+'.json'))).detail.tier;
    bins.push({ id,tier, title: r.bin.title, author: authorFrom(e) ?? (id <= 'b003' ? 'Loopfunder' : 'Unknown'),
      file: `bins/${e.file}`, ...r.stats });
  }
  return { index: { version: 1, generated_by: 'tools/registry/build-bins-index.mjs', bins }, skipped };
}

export function serialize(index) {
  return `${JSON.stringify(index, null, 2)}\n`;
}

export function addedBy(file, cwd = ROOT) {
  return addedCredit("bins/" + file, cwd);
}

export function main() {
  const dir = join(ROOT, 'bins');
  const files = readdirSync(dir).filter(f => f.endsWith('.json') && ID.test(f.slice(0,-5)));
  const entries = files.map((file) => ({ file, text: readBounded(join(dir,file)), ...(process.argv.includes('--no-history') ? {} : addedBy(file)) }));
  const { index, skipped } = buildBinsIndex(entries);
  if (skipped.length) throw new Error(skipped.map(s => `${s.file}: ${s.reason}`).join('\n'));
  const built = new Set(index.bins.map(row=>row.id));
  const items = readdirSync(join(ROOT,'desk/items')).sort().map(file=>JSON.parse(readFileSync(join(ROOT,'desk/items',file))));
  index.open = items.filter(item=>!built.has(item.item_id)).map(({item_id:id,title,detail})=>({id,title,detail}));
  const plans = planItems();
  makeThumbs(entries.map(e=>JSON.parse(e.text)),plans,{check:process.argv.includes('--check')});
  const next = serialize(index);
  const target = join(dir, 'index.json');
  let prev = '';
  try {
    prev = readFileSync(target, 'utf8');
  } catch {}
  if (process.argv.includes('--check')) {
    if (prev !== next) {
      console.log('bins/index.json is out of date');
      process.exit(1);
    }
    return;
  }
  if (prev !== next) writeFileSync(target, next);
  console.log(`bins/index.json: ${index.bins.length} bins${prev === next ? ' (unchanged)' : ''}`);
}
