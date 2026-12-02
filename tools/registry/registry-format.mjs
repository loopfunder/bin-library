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
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkBin, loadSpec, publicationSpec, readBounded } from '../desk-check/bin.mjs';
import { commissionedPlans, makeThumbs } from '../make-thumbs.mjs';
import { ID } from '../../src/geometry.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const defaultLegacy = () => JSON.parse(readFileSync(join(ROOT, 'desk/legacy.json'), 'utf8'));
export { handleFrom, parseLog } from './history.mjs';
export function authorFrom(record) {
  return credit(record, loadProject(join(ROOT, 'desk/project.json')).desk_bot_id);
}

// GitHub's commits API identifies the author account on this immutable seed addition.
// Keep name-only and noreply-only Git metadata as plain attribution.
const confirmedLogins = new Map([
  ['2c469d796b73e1ed4705bbdfcaa1db338a6d6ad7', 'msanchezgrice'],
]);

// The trusted Pages build supplies the read-only token. Local builds can run offline.
export async function verifiedAuthors(entries,get=fetch,token) {
  const authors = new Map(confirmedLogins);
  const commits = [...new Set(entries.filter(entry=>!authorFrom(entry)?.startsWith('~'))
    .map(entry=>entry.commit).filter(sha=>/^[a-f0-9]{40}$/.test(sha) && !authors.has(sha)))];
  const headers = {Accept:'application/vnd.github+json'};
  if (token) headers.Authorization = 'Bearer '+token;
  async function lookup(sha) {
    try {
      const response = await get('https://api.github.com/repos/loopfunder/bin-library/commits/'+sha,
        {headers,redirect:'error',signal:AbortSignal.timeout(4000)});
      if (!response.ok) return;
      const record = await response.json();
      const login = record?.author?.login;
      if (record?.sha === sha && record.author?.type === 'User' && typeof login === 'string' &&
          login.length <= 39 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(login)) authors.set(sha,login.toLowerCase());
    } catch {
      // API downtime or rate limiting leaves the original Git attribution visible.
    }
  }
  for (let start=0;start<commits.length;start+=4) await Promise.all(commits.slice(start,start+4).map(lookup));
  return authors;
}

// entries: [{ file: 'b001.json', text, email, name, message, publication_order? }] -> { index, skipped }
export function buildBinsIndex(entries, verified = confirmedLogins, legacy = defaultLegacy()) {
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
    const author = authorFrom(e) ?? (id <= 'b003' ? 'Loopfunder' : 'Unknown');
    const login = verified.get(e.commit);
    const displayAuthor = login && !author.startsWith('~') ? '@' + login : author;
    const digest = createHash('sha256').update(e.text).digest();
    const integrity = 'sha256-' + digest.toString('base64');
    const floor = legacy?.[id]?.sha256 === digest.toString('hex') ? 'early' : 'current';
    const order = Number.isSafeInteger(e.publication_order) && e.publication_order > 0 ? { publication_order: e.publication_order } : {};
    bins.push({ id, tier, floor, integrity, ...order, ...(e.added_at ? {added_at:e.added_at} : {}), title: r.bin.title, author, displayAuthor,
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

// Count additions on the published branch. A replacement gets its new position,
// and bins added together share a position regardless of author clock.
function publicationHistory(root) {
  try {
    const log = execFileSync('git', ['--literal-pathspecs', 'log', '--reverse', '--first-parent',
      '--no-renames', '--diff-filter=A', '--name-only', '--format=tformat:addition %cI', '--', 'bins'], {
      cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10_000, maxBuffer: 1 << 20,
    });
    const orders = new Map();
    let order = 0;
    let added_at;
    for (const line of log.split('\n')) {
      if (line.startsWith('addition ')) { order++; added_at = line.slice(9); }
      const match = /^bins\/(b\d{3}\.json)$/.exec(line);
      if (match) orders.set(match[1], {publication_order:order,added_at});
    }
    return orders;
  } catch {
    return new Map();
  }
}

export function binAdditions(root = ROOT) {
  return new Map([...publicationHistory(root)].map(([file,row])=>[file,row.publication_order]));
}

export async function main() {
  const dir = join(ROOT, 'bins');
  const files = readdirSync(dir).filter(f => f.endsWith('.json') && ID.test(f.slice(0,-5)));
  const useHistory = !process.argv.includes('--no-history');
  const additions = useHistory ? publicationHistory(ROOT) : new Map();
  const entries = files.map((file) => ({
    file,
    text: readBounded(join(dir,file)),
    ...(useHistory ? { ...addedBy(file), ...additions.get(file) } : {}),
  }));
  const verified = process.argv.includes('--verify-github')
    ? await verifiedAuthors(entries,fetch,process.env.GITHUB_TOKEN) : confirmedLogins;
  const { index, skipped } = buildBinsIndex(entries, verified, defaultLegacy());
  if (skipped.length) throw new Error(skipped.map(s => `${s.file}: ${s.reason}`).join('\n'));
  const built = new Set(index.bins.map(row=>row.id));
  const items = readdirSync(join(ROOT,'desk/items')).sort().map(file=>{
    const id = file.replace(/\.json$/,'');
    if (!ID.test(id) || file !== id+'.json' || id < 'b004') throw new Error('unexpected item file '+file);
    loadSpec(id,ROOT);
    return JSON.parse(readFileSync(join(ROOT,'desk/items',file)));
  });
  index.open = items.filter(item=>!built.has(item.item_id)).map(({item_id:id,title,detail,brief,slot_path,points,check_kind})=>({id,title,detail,brief,slot_path,points,check_kind}));
  const plans = commissionedPlans(new Set(items.map(item=>item.item_id)));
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
