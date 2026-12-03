#!/usr/bin/env node
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { comparisonFor, layoutDistance, qualityMeasures } from './lib/layout-quality.mjs';
export { layoutDistance, qualityMeasures };
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { parseStrictJson } from './lib/strict-json.mjs';
import { decodeUtf8, finish, safeText, summary } from './lib/common.mjs';
import { ID, UNIT, PLATFORM, bodySize, bodyOutline, pocketOutline, topHeight, cross, edges, measureBin } from '../../src/geometry.js';

import {isTeachingLayout} from './lib/teaching-layout.mjs';
import {commissions} from '../drawer-stock.mjs';
import {commissionItem} from '../expansion-plans.mjs';
import {verifyStock} from '../stock-fit.mjs';

const stockById = new Map(commissions.map(job=>[job.id,job]));
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const TOP = ['id', 'title', 'holds', 'grid', 'height', 'pockets'];
const CUT = ['x', 'y', 'width', 'length', 'radius', 'depth'];
const SPEC = ['grid', 'height', 'pockets', 'minWall', 'minFloor', 'minWidth', 'minDepth', 'minVolumePercent'];
const ITEM = ['item_id', 'title', 'brief', 'acceptance', 'slot_path', 'spec', 'points', 'check_kind', 'depends_on', 'detail'];
export const MAX_BYTES = 4096;
// Desk brief text can use 12,000 characters plus 8,000 for acceptance,
// including JSON's six-byte spelling of a single UTF-16 code unit.
const MAX_BRIEF_BYTES = 128 * 1024;
export const SLOT_COUNT = 135;
export const slotId = n => `b${String(n).padStart(3, '0')}`;
const MAX_POCKETS = 8;
const FORMAT_EXAMPLE = {
  grid:[1,1], height:2,
  pockets:[{x:29,y:28,width:352,length:356,radius:38,depth:70}],
};

const between = (n, lo, hi) => Number.isInteger(n) && n >= lo && n <= hi;
const reject = reason => ({ ok: false, reason });

function fields(obj, keys, label) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return `${label} must be a JSON object`;
  for (const key of Object.keys(obj)) if (!keys.includes(key)) return `${label}: unknown field "${safeText(key, 32)}"`;
  for (const key of keys) if (!Object.hasOwn(obj, key)) return `${label}: missing ${key}`;
  return null;
}

const gridValid = grid => Array.isArray(grid) && grid.length === 2 && between(grid[0], 1, 3) && between(grid[1], 1, 2);
const rangeValid = (range, lo, hi) => Array.isArray(range) && range.length === 2 && between(range[0], lo, hi) && between(range[1], range[0], hi);

function validateItemMetadata(item, id) {
  const shape = fields(item, ITEM, `base brief ${id}`);
  if (shape) throw new Error(shape);
  const invalid = key => { throw new Error(`base brief ${id} has an invalid ${key}`); };
  if (item.item_id !== id) invalid('item_id');
  for (const [key, limit] of [['title', 120], ['brief', 12000], ['acceptance', 8000]]) {
    if (typeof item[key] !== 'string' || !between(item[key].length, 1, limit)) invalid(key);
  }
  if (id > 'b033' && (!item.title.trim() ||
      [item.title,item.brief,item.acceptance].some(s=>s.includes('\0') || !s.isWellFormed()))) invalid('text');
  const d = item.detail;
  const line = (s,min,max) => typeof s === 'string' && between(s.length,min,max) && !/[\r\n]/.test(s);
  if (fields(d,['summary','tier','effort','preview','needs'],'detail') ||
      !line(d.summary,20,600) || !['starter','standard','showcase'].includes(d.tier) ||
      fields(d.effort,['minutes','model','why'],'effort') || !between(d.effort.minutes,1,600) ||
      !['light','standard','heavy'].includes(d.effort.model) || !line(d.effort.why,1,200) ||
      typeof d.preview !== 'string' || !/^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.(svg|png|jpg|webp)$/.test(d.preview) ||
      !Array.isArray(d.needs) || !between(d.needs.length,1,8) || !d.needs.every(n => line(n,1,120))) invalid('detail');
  if (!between(item.points, 1, 200)) invalid('points');
  if (!['auto', 'creator'].includes(item.check_kind)) invalid('check_kind');
  if (id > 'b033' && Array.isArray(item.depends_on) &&
      new Set(item.depends_on).size !== item.depends_on.length) invalid('depends_on');
  if (!Array.isArray(item.depends_on) || !item.depends_on.every(dep =>
    typeof dep === 'string' && ID.test(dep) && dep >= 'b004' && (id > 'b033' || dep <= 'b033') && dep !== id)) invalid('depends_on');
}

export function loadSpec(id, root = ROOT) {
  if (typeof id !== 'string' || !ID.test(id)) throw new Error('expected a drawer slot ID from b001 to b135');
  const seed = id <= 'b003';
  const path = seed ? join(root, 'desk', 'seeds.json') : join(root, 'desk', 'items', `${id}.json`);
  let data;
  try {
    data = parseStrictJson(readBounded(path, id > 'b033' ? 32768 : MAX_BRIEF_BYTES), { maxLength: MAX_BRIEF_BYTES });
  } catch (error) {
    throw new Error(`cannot read base brief ${id}: ${error.message}`, { cause: error });
  }
  const item = seed ? data?.[id] : data;
  if (item?.slot_path !== `bins/${id}.json`) throw new Error(`base brief ${id} has the wrong slot_path`);
  if (!seed) validateItemMetadata(item, id);
  if (!item.spec?.quality || !validSpec(item.spec)) throw new Error(`base brief ${id} has an invalid spec`);
  if (id > 'b033') {
    const job = stockById.get(id);
    if (!job || !isDeepStrictEqual(item, commissionItem(job))) {
      throw new Error(`base brief ${id} differs from its declared commission`);
    }
  }
  return item.spec;
}

function validSpec(spec) {
  const q = spec?.quality;
  const bounds = { minOpeningPercent:[1,100], minPockets:[1,8], minRadius:[0,420], minAreaRatio:[100,30000], minDepthSpread:[0,530], minDistance:[1,100] };
  if (q !== undefined && (fields(q,Object.keys(bounds),'quality') ||
      !Object.entries(bounds).every(([key,range]) => between(q[key],...range)))) return false;
  return !fields(spec, q === undefined ? SPEC : [...SPEC,'quality'], 'base brief') && gridValid(spec.grid) &&
    rangeValid(spec.height, 2, 8) && rangeValid(spec.pockets, 1, MAX_POCKETS) &&
    between(spec.minWall, 15, 100) && between(spec.minFloor, 15, 100) &&
    between(spec.minWidth, 60, 200) && between(spec.minDepth, 30, 100) &&
    between(spec.minVolumePercent, 1, 90);
}

function plain(value, max) {
  return typeof value === 'string' && value.length <= max && /[A-Za-z]/.test(value) &&
    value === value.trim() && !/[^A-Za-z0-9 ,()'\-]/.test(value);
}

// These products (up to ~10^11 before squaring) all fit exactly in JS
// integers. Square and compare in BigInt to avoid rounding near a boundary.
const sq = n => n*n;
function innerClearance(outer, inner, gap2) {
  for (const [a,b] of outer) {
    const length2 = BigInt(sq(b[0] - a[0]) + sq(b[1] - a[1]));
    for (const p of inner) {
      const side = cross(a,b,p);
      if (side < 0 || sq(BigInt(side)) < gap2 * length2) return false;
    }
  }
  return true;
}

function pointNear([px,py], [[ax,ay],[bx,by]], gap2) {
  const dx = bx-ax, dy = by-ay;
  const x = px-ax, y = py-ay;
  const projection = x*dx + y*dy, length2 = sq(dx) + sq(dy);
  if (projection <= 0) return BigInt(sq(x) + sq(y)) < gap2;
  if (projection >= length2) return BigInt(sq(px-bx) + sq(py-by)) < gap2;
  return sq(BigInt(dx*y-dy*x)) < gap2 * BigInt(length2);
}

function separate(a, b, margin) {
  const p = a.cut, q = b.cut;
  if (p.x + p.width + margin <= q.x || q.x + q.width + margin <= p.x ||
      p.y + p.length + margin <= q.y || q.y + q.length + margin <= p.y) return true;
  // Separating-axis test for two convex rings, including nesting and crossing.
  const outside = (own, other) => own.edges.some(([v,w]) => other.ring.every(r => cross(v,w,r) < 0));
  if (!outside(a,b) && !outside(b,a)) return false;
  const gap2 = sq(BigInt(margin * UNIT));
  return !a.ring.some(p => b.edges.some(e => pointNear(p,e,gap2))) &&
         !b.ring.some(p => a.edges.some(e => pointNear(p,e,gap2)));
}

export function fingerprint(bin) {
  const [w,l] = bodySize(bin.grid).map(n => n / UNIT);
  const variants = [];
  for (const swap of [false, true]) for (const flipX of [false, true]) for (const flipY of [false, true]) {
    const size = swap ? [l,w] : [w,l];
    const cuts = bin.pockets.map(p => {
      let { x, y, width, length, depth, radius } = p;
      if (swap) [x,y,width,length] = [y,x,length,width];
      if (flipX) x = size[0]-x-width;
      if (flipY) y = size[1]-y-length;
      return [x,y,width,length,depth,radius].join(',');
    }).sort();
    variants.push(`${size},${bin.height}|${cuts.join('|')}`);
  }
  return variants.sort()[0];
}

// The canonical key retains all pocket geometry, even for older Map callers.
// Immutable canonical strings are the only cache keys. Limit retention even
// when many catalogues are verified in a long-lived generator process.
const decodedPeers = new Map();
export function binFromKey(key) {
  if (decodedPeers.has(key)) return decodedPeers.get(key);
  const [body,...cuts] = key.split('|');
  const [w,h,height] = body.split(',').map(Number);
  const bin = { grid:[(w+5)/420,(h+5)/420], height, pockets:cuts.map(cut => {
    const [x,y,width,length,depth,radius] = cut.split(',').map(Number);
    return {x,y,width,length,depth,radius};
  }) };
  if (decodedPeers.size === SLOT_COUNT) decodedPeers.delete(decodedPeers.keys().next().value);
  decodedPeers.set(key,bin);
  return bin;
}

const readArchive = root => parseStrictJson(readBounded(join(root,'desk','legacy.json'),MAX_BRIEF_BYTES));

export function publicationSpec(id, text, root = ROOT, archive = readArchive(root)) {
  const current = loadSpec(id,root);
  const entry = archive[id];
  if (!entry || createHash('sha256').update(text).digest('hex') !== entry.sha256) return current;
  if (entry.spec?.quality || !validSpec(entry.spec)) throw new Error('invalid historical spec for '+id);
  return entry.spec;
}

function peerRejection(bin, quality, existing) {
  const copy = existing.get(fingerprint(bin));
  if (copy) return `copy of ${copy}: the same bin geometry under a turn or mirror`;
  if (quality) {
    const distanceTo = comparisonFor(bin);
    if (existing.size > SLOT_COUNT) return 'too many reference bins to verify';
    for (const [key,id] of existing) {
      const limit = Math.max(quality.minDistance,existing.minimums?.get(id) ?? 0);
      const peer = binFromKey(key);
      // This nonnegative term alone can clear the floor. For single-well
      // adjustments the counts are equal, so this never skips their cap.
      const a = bin.pockets.length, b = peer.pockets.length;
      if (25*Math.abs(a-b)/Math.max(a,b) >= limit) continue;
      const distance = distanceTo(peer,limit);
      if (distance < limit) return `layout distance from ${id} is ${distance.toFixed(2)}; needs at least ${limit} (short by ${(limit-distance).toFixed(2)})`;
    }
  }
  return null;
}

export function checkBin(text, { expectedId, spec, existing = new Map() } = {}) {
  if (!validSpec(spec)) return reject('base brief is missing or invalid; ask the project maintainer');
  if (typeof text !== 'string') return reject('submission must be text');
  if (text.length > MAX_BYTES || Buffer.byteLength(text) > MAX_BYTES) return reject(`too large to verify: use at most ${MAX_BYTES} bytes`);
  let bin;
  try {
    bin = parseStrictJson(text, { maxDepth: 3, maxLength: MAX_BYTES, unsignedIntegers: true });
  } catch (error) {
    return reject(`invalid JSON: ${safeText(error.message)}`);
  }
  const shape = fields(bin, TOP, 'submission');
  if (shape) return reject(shape);
  if (typeof bin.id !== 'string' || !ID.test(bin.id) || bin.id !== expectedId) {
    return reject(`id must equal the assigned file name ${expectedId ?? '(b001 to b135)'}`);
  }
  for (const [name, max] of [['title',64],['holds',100]]) {
    if (!plain(bin[name], max)) return reject(`${name} must be 1 to ${max} plain characters with a letter and no surrounding spaces; see docs/FORMAT.md`);
  }
  if (!gridValid(bin.grid) || bin.grid.some((n,i) => n !== spec.grid[i])) return reject(`grid must be [${spec.grid}] for ${bin.id}`);
  if (!between(bin.height, ...spec.height)) return reject(`height must be ${spec.height.join(' to ')} units of 7 mm`);
  if (!Array.isArray(bin.pockets) || !between(bin.pockets.length, ...spec.pockets)) return reject(`pockets must contain ${spec.pockets.join(' to ')} entries`);

  const [width, length] = bodySize(bin.grid).map(n => n / UNIT);
  const outer = edges(bodyOutline(bin.grid));
  const gap2 = sq(BigInt(spec.minWall * UNIT));
  const cuts = [];
  for (const [i, cut] of bin.pockets.entries()) {
    const at = `pocket ${i + 1}`;
    const error = fields(cut, CUT, at);
    if (error) return reject(error);
    for (const [key, min, max] of [
      ['x',0,width], ['y',0,length], ['width',spec.minWidth,width], ['length',spec.minWidth,length],
      ['radius',0,Math.floor(Math.min(cut.width,cut.length)/2)], ['depth',spec.minDepth,560],
    ]) {
      if (!between(cut[key], min, max)) return reject(`${at}: ${key} must be ${min} to ${max} tenths of a mm`);
    }
    if ((cut.depth + spec.minFloor) * UNIT + PLATFORM > topHeight(bin.height)) {
      return reject(`${at}: reduce depth to leave a floor at least ${spec.minFloor} tenths of a mm above the feet`);
    }
    const ring = pocketOutline(cut);
    if (!innerClearance(outer, ring, gap2)) return reject(`${at}: leave an outer wall at least ${spec.minWall} tenths of a mm, including at rounded corners`);
    const next = { cut, ring, edges: edges(ring) };
    for (const [j, prior] of cuts.entries()) {
      if (!separate(prior, next, spec.minWall)) {
        return reject(`pockets ${j + 1} and ${i + 1} overlap or leave less than ${spec.minWall} tenths of a mm of wall`);
      }
    }
    cuts.push(next);
  }

  const { pocketVolume6, bodyVolume6, shareTenths } = measureBin(bin);
  if (100n * pocketVolume6 < BigInt(spec.minVolumePercent) * bodyVolume6) {
    return reject(`pocket volume is ${shareTenths / 10}% of the uncut body; increase it to at least ${spec.minVolumePercent}%`);
  }
  const peerReason = peerRejection(bin,spec.quality,existing);
  if (peerReason) return reject(peerReason);
  if (spec.quality) {
    const labels = { minOpeningPercent:'open area (%)', minPockets:'pocket count', minRadius:'largest radius (tenths of a mm)',
      minAreaRatio:'largest to smallest bounding area (%)', minDepthSpread:'depth spread (tenths of a mm)' };
    for (const [key,value] of Object.entries(qualityMeasures(bin))) {
      const limit = spec.quality[key];
      if (value < limit) return reject(`${labels[key]} is ${value}; this slot needs at least ${limit} (short by ${limit-value})`);
    }

    const exampleDistance = layoutDistance(bin,FORMAT_EXAMPLE);
    if (exampleDistance < spec.quality.minDistance) {
      const limit = spec.quality.minDistance;
      return reject(`layout distance from format example is ${exampleDistance.toFixed(2)}; needs at least ${limit} (short by ${(limit-exampleDistance).toFixed(2)})`);
    }

    if (isTeachingLayout(bin)) return reject('reserved teaching layout: size new pocket mouths for the contents of this brief');
  }
  const job = stockById.get(bin.id);
  if (job) {
    const stockError = verifyStock(job,bin);
    if (stockError) return reject(stockError);
  }
  const stats = { width, length, height: topHeight(bin.height) / UNIT, pockets: cuts.length, shareTenths };
  return { ok: true, bin, stats };
}

export function readBounded(path, maxBytes = MAX_BYTES) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile()) throw new Error('expected a regular file');
    if (stat.size > maxBytes) throw new Error(`too large to verify: use at most ${maxBytes} bytes`);
    const buffer = Buffer.alloc(stat.size + 1);
    const n = readSync(fd, buffer, 0, buffer.length, 0);
    if (n > maxBytes) throw new Error(`too large to verify: use at most ${maxBytes} bytes`);
    if (n !== stat.size) throw new Error('file size changed while reading');
    const decoded = decodeUtf8(buffer.subarray(0, n));
    if (decoded.reason) throw new Error(decoded.reason);
    return decoded.text;
  } finally {
    closeSync(fd);
  }
}

export function loadExisting(dir, root, skipPath) {
  if (!lstatSync(dir).isDirectory()) throw new Error('merged bins path must be a directory');
  const existing = new Map();
  existing.minimums = new Map();
  // Fixed namespace, fixed read budget, no listing or recursion.
  let archive;
  for (let n = 1; n <= SLOT_COUNT; n++) {
    const id = slotId(n);
    const path = resolve(dir, `${id}.json`);
    if (path === skipPath) continue;
    let text;
    try {
      text = readBounded(path);
    } catch (error) {
      if (error.code === 'ENOENT') continue;
      throw new Error(`cannot read merged ${id}: ${error.message}`);
    }
    archive ??= readArchive(root ?? ROOT);
    const spec = publicationSpec(id,text,root,archive);
    const result = checkBin(text, { expectedId:id, spec, existing });
    if (!result.ok) throw new Error(`merged ${id} is invalid: ${result.reason}`);
    existing.minimums.set(id,spec.quality?.minDistance ?? 0);
    existing.set(fingerprint(result.bin), id);
  }
  return existing;
}

export function verdictFor(result, id) {
  if (!result.ok) return { stage: 'bin', accepted: false, reason: result.reason };
  const { width, length, height, pockets, shareTenths } = result.stats;
  return { stage: 'bin', accepted: true, item_id: id, stats: result.stats,
    summary: `${id} (${width / 10} × ${length / 10} × ${height / 10} mm, ${pockets} ${pockets === 1 ? 'pocket' : 'pockets'}, ${shareTenths / 10}% pocket volume)` };
}

function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true, options: { gate: { type: 'string' }, existing: { type: 'string' }, out: { type: 'string' } },
  });
  const output = values.out ?? null;
  let verdict;
  try {
    if (values.gate) {
      if (!output || positionals.length) throw new Error('use --gate and --out without a positional file');
      const gate = JSON.parse(readBounded(values.gate));
      const id = gate.item_id;
      if (typeof id !== 'string' || !ID.test(id) || gate.path !== `bins/${id}.json`) throw new Error('invalid gate drawer slot');
      if (id > 'b033' && gate.kind === 'remove') loadSpec(id);
      if (gate.kind === 'remove') verdict = { stage: 'bin', accepted: true, item_id: id, summary: `${id} (desk removal)` };
      else {
        if (gate.kind !== 'add' || gate.file !== 'submission.json') throw new Error('invalid gate submission');
        if (!values.existing) throw new Error('missing --existing BASE bins directory');
        const result = checkFile(join(dirname(values.gate), 'submission.json'), id, values.existing);
        verdict = verdictFor(result, id);
      }
    } else {
      if (positionals.length !== 1) throw new Error('usage: node tools/desk-check/bin.mjs bins/b004.json [--existing bins]');
      const path = resolve(positionals[0]);
      const id = basename(path, '.json');
      if (basename(path) !== `${id}.json` || !ID.test(id)) throw new Error('file name must be b001.json to b135.json');
      verdict = verdictFor(checkFile(path, id, values.existing ?? join(ROOT, 'bins'), path), id);
    }
  } catch (error) {
    verdict = verdictFor(reject(error.message));
  }
  summary(`### Bin Library check\n\n\`\`\`text\n${safeText(verdict.summary ?? verdict.reason)}\n\`\`\``);
  process.exitCode = finish(output, verdict);
}

export function checkFile(path, id, existingDir, skipPath, published = false, reportMeasurements) {
  const text = readBounded(path);
  const spec = published ? publicationSpec(id,text) : loadSpec(id);
  const result = checkBin(text,{expectedId:id,spec});
  if (!result.ok) return result;
  const existing = loadExisting(existingDir,ROOT,skipPath);
  const reason = peerRejection(result.bin,spec.quality,existing);
  if (reportMeasurements && spec.quality) reportMeasurements(result, spec, existing, FORMAT_EXAMPLE);
  return reason ? reject(reason) : result;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
