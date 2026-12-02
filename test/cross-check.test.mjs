import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const limits = { grid: [1, 1], height: [2, 8], pockets: [1, 8], minWall: 15, minFloor: 15, minWidth: 60, minDepth: 30, minVolumePercent: 10 };
const pocket = (x, y, width = 130, length = 130, radius = 25, depth = 100) => ({ x, y, width, length, radius, depth });
const bin = (...pockets) => ({ id: 'b004', title: 'Bench bin', holds: 'Spare washers', grid: [1, 1], height: 3, pockets });
const run = (check, data, spec = limits, other = {}) => check(JSON.stringify(data), { expectedId: 'b004', spec, ...other });

test('the checker accepts a rounded bin, checks the trusted brief and ignores text and order in copies', async () => {
  const { checkBin, fingerprint } = await import('../tools/desk-check/bin.mjs').catch(() => ({}));
  assert.equal(typeof checkBin, 'function', 'bin checker is implemented');
  const good = bin(pocket(28, 35), pocket(180, 140, 190, 220, 55));
  assert.equal(run(checkBin, good).ok, true);
  assert.match(run(checkBin, good, { ...limits, grid: [2, 1] }).reason, /grid/);
  const reflected = { ...good, id: 'b001', title: 'Other title', pockets: good.pockets.map(p => ({ ...p, x: 415 - p.x - p.width })).reverse() };
  assert.match(run(checkBin, good, limits, { existing: new Map([[fingerprint(reflected), 'b001']]) }).reason, /copy.*b001/);
});

test('hand-made adversarial submissions fail for the applicable rule', async () => {
  const { checkBin } = await import('../tools/desk-check/bin.mjs');
  const good = bin(pocket(30, 30, 340, 350, 35));
  function rejects(data, pattern, spec = limits) {
    assert.match(run(checkBin, data, spec).reason, pattern);
  }
  for (const [data, pattern] of [
    [[], /object/], [{ ...good, id: 'b005' }, /id/], [{ ...good, extra: 1 }, /unknown/],
    [{ ...good, title: ' ' }, /title/], [{ ...good, title: 'A'.repeat(65) }, /title/],
    [{ ...good, holds: 'https://example.org' }, /holds/],
    [{ ...good, holds: 'Washers\u202e' }, /holds/],
    [{ ...good, holds: 'Washers\ud800' }, /holds/],
    [{ ...good, grid: [1, 1, 1] }, /grid/], [{ ...good, grid: ['1', 1] }, /grid/],
    [{ ...good, height: 1 }, /height/], [{ ...good, height: 9 }, /height/],
    [bin(), /pockets/], [bin(...Array(9).fill(good.pockets[0])), /pockets/],
    [bin(null), /object/], [bin({ ...good.pockets[0], z: 10 }), /unknown/],
    [bin({ ...good.pockets[0], radius: undefined }), /missing radius/],
    [bin(pocket(-1, 30)), /unsigned integer/], [bin(pocket(30, -1)), /unsigned integer/],
    [bin(pocket(30, 30, 59, 340, 0)), /width/],
    [bin(pocket(30, 30, 340, 59, 0)), /length/],
    [bin(pocket(30, 30, 340, 340, 171)), /radius/],
    [bin(pocket(30, 30, 340, 340, -1)), /unsigned integer/],
    [bin(pocket(30, 30, 340, 340, 0, 29)), /depth/],
    [bin(pocket(30, 30, 340, 340, 0, 148)), /floor/],
    [bin(pocket(16, 16, 340, 340, 0)), /outer wall/],
    [bin(pocket(30, 30, 386, 350, 35)), /outer wall/],
    [bin(pocket(30, 30, 340, 350, 35), pocket(100, 100)), /pockets 1 and 2/],
    [bin(pocket(25, 30), pocket(155, 30)), /pockets 1 and 2/],
    [bin(pocket(25, 30), pocket(170, 30), pocket(25, 185, 135, 190)), /^$/],
    [bin(pocket(40, 40, 60, 60, 30, 30)), /volume/],
  ]) {
    if (pattern.source === '^$') assert.equal(run(checkBin, data).ok, true);
    else rejects(data, pattern);
  }
  const raw = JSON.stringify(good);
  for (const [text, pattern] of [
    [raw.replace('"id":', '"i\\u0064":"b004","id":'), /duplicate/],
    [raw.replace('"id":', '"__proto__":{},"id":'), /forbidden/],
    [raw.replace('"radius":35', '"radius":35.000000000000000001'), /integer/],
    [raw.replace('"radius":35', '"radius":350e-1'), /integer/],
    [raw.replace('"radius":35', '"radius":-0'), /integer/],
    [raw.replace('"radius":35', '"radius":9999999999999999999'), /integer/],
    ['['.repeat(500) + ']'.repeat(500), /nesting/],
    [raw + '{}', /trailing/], [raw + ' '.repeat(4096), /too large to verify/],
  ]) assert.match(checkBin(text, { expectedId: 'b004', spec: limits }).reason, pattern);
  assert.match(checkBin(raw, { expectedId: 'b004' }).reason, /base brief/);
  assert.match(run(checkBin, good, { ...limits, minVolumePercent: 90 }).reason, /volume/);
});

// Independent oracle uses winding, explicit intersections and projected
// distances in millimetres. Near threshold cases are covered by separate fixtures.
function polygon(x, y, w, h, r) {
  if (!r) return [[x, y], [x+w, y], [x+w, y+h], [x, y+h]];
  const quarter = [[1, 0], [.8, .6], [.6, .8], [0, 1]];
  const centers = [[x+w-r,y+h-r], [x+r,y+h-r], [x+r,y+r], [x+w-r,y+r]];
  const out = [];
  for (let turn = 0; turn < 4; turn++) {
    for (const vector of quarter) {
      let [a,b] = vector;
      for (let i = 0; i < turn; i++) [a,b] = [-b,a];
      const p = [centers[turn][0]+a*r,centers[turn][1]+b*r];
      if (Math.hypot(p[0]-(out.at(-1)?.[0] ?? Infinity), p[1]-(out.at(-1)?.[1] ?? Infinity)) > 1e-8) out.push(p);
    }
  }
  if (Math.hypot(out[0][0]-out.at(-1)[0], out[0][1]-out.at(-1)[1]) < 1e-8) out.pop();
  return out;
}
const edges = v => v.map((p,i) => [p, v[(i+1)%v.length]]);
const cross = ([ax,ay], [bx,by], [px,py]) => (bx-ax)*(py-ay)-(by-ay)*(px-ax);
function inside(p, poly) {
  let hits = 0;
  for (const [[a,b],[c,d]] of edges(poly)) {
    if ((b > p[1]) !== (d > p[1]) && p[0] < a + (c-a)*(p[1]-b)/(d-b)) hits++;
  }
  return hits % 2 !== 0;
}
function pointDistance([px,py], [[ax,ay],[bx,by]]) {
  const t = Math.max(0, Math.min(1, ((px-ax)*(bx-ax)+(py-ay)*(by-ay))/((bx-ax)**2+(by-ay)**2)));
  return Math.hypot(px-ax-t*(bx-ax),py-ay-t*(by-ay));
}
function distance(a,b) {
  let best = Infinity;
  for (const e of edges(a)) for (const f of edges(b)) {
    if (cross(...e,f[0])*cross(...e,f[1]) < -1e-10 && cross(...f,e[0])*cross(...f,e[1]) < -1e-10) return 0;
    best = Math.min(best, ...e.map(p=>pointDistance(p,f)), ...f.map(p=>pointDistance(p,e)));
  }
  return best;
}
const area = p => Math.abs(edges(p).reduce((n, [[x,y],[a,b]]) => n + x*b-y*a, 0))/2;

function oracle(data, share) {
  const outer = polygon(0,0,41.5,41.5,3.75);
  const cuts = data.pockets.map(p => polygon(p.x/10,p.y/10,p.width/10,p.length/10,p.radius/10));
  for (let i = 0; i < cuts.length; i++) {
    const a = cuts[i];
    if (a.some(p => !inside(p,outer)) || distance(a,outer) < 1.5-1e-8) return false;
    if (data.height*7-4.75-data.pockets[i].depth/10 < 1.5) return false;
    for (const b of cuts.slice(0,i)) {
      if (a.some(p => inside(p,b)) || b.some(p => inside(p,a)) || distance(a,b) < 1.5-1e-8) return false;
    }
  }
  // Exact for this linear profile via two-point Gauss integration of each quadratic area.
  let total = area(outer)*(data.height*7-4.75);
  const bands = [[0,35.4,.7], [.8,37,1.5], [2.6,37,1.5], [4.75,41.3,3.65]];
  for (let i = 1; i < bands.length; i++) {
    const [z,w,r] = bands[i-1], [zz,ww,rr] = bands[i];
    for (const t of [.5-Math.sqrt(1/12),.5+Math.sqrt(1/12)]) {
      const width = w+t*(ww-w);
      total += area(polygon(0,0,width,width,r+t*(rr-r)))*(zz-z)/2;
    }
  }
  return cuts.reduce((v,p,i)=>v+area(p)*data.pockets[i].depth/10,0)/total*100 >= share-1e-9;
}

test('1,200 generated cases agree with an independent geometric and volume oracle', async () => {
  const { checkBin } = await import('../tools/desk-check/bin.mjs');
  let state = 9175;
  const pick = n => (state = (Math.imul(state,1664525)+1013904223) >>> 0) % n;
  let accepted = 0;
  for (let i = 0; i < 1200; i++) {
    const cuts = [];
    for (let j = 0, count = 1 + pick(i % 2 === 0 ? 1 : 5); j < count; j++) {
      const x = 17+pick(325), y = 17+pick(325), width = 60+pick(128), length = 60+pick(128);
      cuts.push(pocket(x,y,width,length,pick(1+Math.floor(Math.min(width,length)/2)),30+pick(130)));
    }
    const data = bin(...cuts);
    const share = 1 + pick(8);
    const expected = oracle(data,share);
    accepted += Number(expected);
    const result = run(checkBin,data,{ ...limits, minVolumePercent: share });
    assert.equal(result.ok,expected,JSON.stringify({ data, share, reason: result.reason }));
  }
  assert.ok(accepted > 100 && accepted < 900, `oracle accepted ${accepted}`);
});

test('the thirty historical briefs match their commissions and all three seeds pass', async t => {
  const { loadSpec, loadExisting } = await import('../tools/desk-check/bin.mjs');
  const root = fileURLToPath(new URL('../', import.meta.url));
  const existingBins = mkdtempSync(join(tmpdir(), 'bin-library-seeds-'));
  t.after(() => rmSync(existingBins, { recursive: true, force: true }));
  // Keep the original seed geometry as test data so the live catalogue can grow or change.
  const seeds = [
    { ...bin(pocket(25, 29, 360, 346, 95, 72)), id: 'b001', height: 2 },
    { ...bin(pocket(34, 34, 525, 342, 68, 120), pocket(584, 34, 218, 342, 68, 98)), id: 'b002', grid: [2, 1] },
    {
      ...bin(
        pocket(35, 38, 1180, 337, 81, 204), pocket(35, 415, 342, 378, 85, 180),
        pocket(409, 415, 340, 378, 36, 150), pocket(781, 415, 433, 378, 90, 198),
      ),
      id: 'b003', grid: [3, 2], height: 4,
    },
  ];
  for (const seed of seeds) {
    writeFileSync(join(existingBins, `${seed.id}.json`), JSON.stringify(seed));
  }
  const seen = loadExisting(existingBins, root);
  assert.deepEqual([...seen.values()], ['b001', 'b002', 'b003']);
  const { planItems } = await import('../tools/desk-check/make-items.mjs');
  const historicalIds = Array.from({length:30}, (_,i) => 'b'+String(i+4).padStart(3,'0'));
  const historical = planItems();
  assert.deepEqual(historical.map(({id})=>id),historicalIds);
  for (const { id, item } of historical) {
    const n = Number(id.slice(1));
    const brief = JSON.parse(readFileSync(join(root, 'desk', 'items', `${id}.json`), 'utf8'));
    assert.equal(brief.points, [1,3,6][Math.floor((n - 4)/10)]);
    for (const key of ['title','brief','acceptance','slot_path','spec']) assert.ok(Object.hasOwn(brief,key));
    assert.deepEqual(brief,item);
    assert.deepEqual(loadSpec(id),brief.spec);
  }
});

test('installed files and eligible stock slots match an exact prefix of the 102 commissions', async t => {
  const { expansionPlans } = await import('../tools/expansion-plans.mjs');
  const { loadSpec } = await import('../tools/desk-check/bin.mjs');
  const { makeThumbs, plate } = await import('../tools/make-thumbs.mjs');
  const directory = mkdtempSync(join(tmpdir(), 'stock-previews-'));
  t.after(() => rmSync(directory, { recursive:true, force:true }));
  const root = fileURLToPath(new URL('../',import.meta.url));
  const items = join(root,'desk/items');
  const files = readdirSync(items).sort();
  const supported = Array.from({length:132}, (_,i) => 'b'+String(i+4).padStart(3,'0')+'.json');
  assert.ok(files.length >= 30 && files.length <= supported.length);
  assert.deepEqual(files,supported.slice(0,files.length));
  for (const {id,item,preview:stockIllustration} of expansionPlans()) {
    const preview = join(root,item.detail.preview);
    if (!files.includes(id+'.json')) {
      assert.throws(()=>loadSpec(id,root),/cannot read base brief/);
      assert.equal(existsSync(preview),false,id+' has an uncommissioned preview');
      continue;
    }
    assert.deepEqual(JSON.parse(readFileSync(join(items,id+'.json'))),item);
    assert.deepEqual(loadSpec(id,root),item.spec);
    const built = join(root,'bins',id+'.json');
    const committedOrRendered = readFileSync(preview,'utf8');
    if (!existsSync(built)) {
      assert.equal(committedOrRendered, stockIllustration, id+' open preview');
      continue;
    }
    const bin = JSON.parse(readFileSync(built));
    const plan = plate(bin);
    // A contribution adds its JSON first. Pages then renders the occupied slot.
    assert.ok(committedOrRendered === stockIllustration || committedOrRendered === plan, id+' tracked preview');
    makeThumbs([bin], [{id, item, preview:stockIllustration}], {directory});
    assert.equal(readFileSync(join(directory,'slot-'+id+'.svg'),'utf8'), plan, id+' occupied preview');
    assert.equal(readFileSync(join(directory,id+'.svg'),'utf8'), plan, id+' accepted plan');
  }
});

test('exact minimums pass and a tenth below them fails, including diagonal walls', async () => {
  const { checkBin } = await import('../tools/desk-check/bin.mjs');
  const accept = data => assert.equal(run(checkBin,data).ok,true,JSON.stringify(data));
  const reject = (data, expected) => assert.match(run(checkBin,data).reason,expected);
  accept(bin(pocket(15,65,350,290,0,147)));
  reject(bin(pocket(14,65,350,290,0,147)),/outer wall/);
  reject(bin(pocket(15,65,350,290,0,148)),/floor/);
  const a = pocket(30,30,120,120,0,140);
  accept(bin(a,pocket(159,162,220,215,0,140))); // 9-12-15 diagonal
  reject(bin(a,pocket(158,162,220,215,0,140)),/pockets 1 and 2/);
  accept(bin(pocket(40,55,130,130,65,140),pocket(155,165,130,130,65,140)));
  reject(bin(pocket(40,55,130,130,65,140),pocket(133,140,130,130,65,140)),/pockets 1 and 2/);
  reject(bin(pocket(40,55,130,130,55,140),pocket(118,140,130,130,55,100)),/pockets 1 and 2/);
});

test('all eight orientations share a canonical key, including swapped grids', async () => {
  const { fingerprint } = await import('../tools/desk-check/bin.mjs');
  const original = { ...bin(pocket(35,40,300,130,45),pocket(40,180,510,180,65)), grid:[2,1] };
  const key = fingerprint(original);
  const variants = new Set();
  for (const transpose of [false,true]) for (const xFlip of [false,true]) for (const yFlip of [false,true]) {
    const grid = transpose ? [1,2] : [2,1];
    const transformed = { ...original, grid, pockets:original.pockets.map(p => {
      const [x,y,width,length] = transpose ? [p.y,p.x,p.length,p.width] : [p.x,p.y,p.width,p.length];
      return { ...p, x:xFlip ? 420*grid[0]-5-x-width : x, y:yFlip ? 420*grid[1]-5-y-length : y,width,length };
    }) };
    variants.add(JSON.stringify(transformed));
    assert.equal(fingerprint(transformed),key);
  }
  assert.equal(variants.size,8);
  assert.notEqual(fingerprint({ ...original, height:original.height+1 }),key);
  for (const field of ['x','y','width','length','depth','radius']) {
    const changed = { ...original, pockets:[{ ...original.pockets[0], [field]:original.pockets[0][field]+1 },original.pockets[1]] };
    assert.notEqual(fingerprint(changed),key);
  }
});

test('the format example falls below the radius floor and generated credit comes from trusted registry metadata', async () => {
  const { readFileSync } = await import('node:fs');
  const { checkBin, loadSpec } = await import('../tools/desk-check/bin.mjs');
  const { buildBinsIndex, authorFrom, parseLog } = await import('../tools/registry/build-bins-index.mjs');
  const doc = readFileSync(new URL('../docs/FORMAT.md',import.meta.url),'utf8');
  const [,text] = doc.match(/```json\n([\s\S]+?)\n```/);
  assert.match(checkBin(text,{ expectedId:'b004',spec:loadSpec('b004') }).reason,/radius.*38.*60/);
  const passing = readFileSync(new URL('../bins/b004.json',import.meta.url),'utf8');
  const actor = parseLog('123+alice@users.noreply.github.com\0Alice\0b004\n\nBuilder: ~grifter\x1e');
  assert.equal(authorFrom(actor),'alice');
  const desk = { ...actor, email:'363262555+loopfunder-desk[bot]@users.noreply.github.com', message:'b004\n\nBuilder: ~Caroline' };
  assert.equal(authorFrom(desk),'~caroline');
  const { index, skipped } = buildBinsIndex([{ file:'b004.json',text:passing,...desk }]);
  assert.deepEqual(skipped,[]);
  assert.equal(index.bins[0].author,'~caroline');
  assert.deepEqual([index.bins[0].file,index.bins[0].pockets],['bins/b004.json',1]);
});
