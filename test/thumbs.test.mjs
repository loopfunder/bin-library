import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeThumbs, plate } from '../tools/make-thumbs.mjs';
import { planItems } from '../tools/desk-check/make-items.mjs';

test('slot plates show the commissioned footprint, switch to the accepted plan and reopen deterministically', t=>{
  const directory = mkdtempSync(join(tmpdir(),'drawer-plates-'));
  t.after(()=>rmSync(directory,{recursive:true,force:true}));
  const plans = planItems();
  const generate = bins=>makeThumbs(bins,plans,{directory});
  const image = id=>readFileSync(join(directory,id+'.svg'),'utf8');
  generate([]);
  const ghosts = plans.map(p=>image('slot-'+p.id));
  assert.equal(new Set(ghosts).size,30);
  const actual = {...JSON.parse(readFileSync(new URL('../bins/b004.json',import.meta.url))),title:'Washers and shims'};
  generate([actual]);
  assert.equal(image('slot-b004'),image('b004'));
  assert.match(image('b004'),/Washers and shims/);
  makeThumbs([actual],plans,{directory,check:true});
  generate([]);
  assert.equal(readdirSync(directory).length,30);
  assert.deepEqual(plans.map(p=>image('slot-'+p.id)),ghosts);
});

const sampleInventory = {
  id: 'sample', title: 'Mock packing bench',
  bays: [
    {name:'sample ring', size:[8,8,2], pack:[1,2,3], mode:'pinch', lip:3},
    {name:'paper strip', size:[24,5,1], pack:[2,1,2], mode:'end', lip:3},
  ],
};

test('inventory preview depicts named stock, quantity and pickup independent of station placement', async () => {
  const {stockIllustration} = await import('../tools/stock-illustration.mjs');
  const svg = stockIllustration(sampleInventory);
  assert.match(svg, /sample ring/);
  assert.match(svg, /paper strip/);
  assert.match(svg, /×6/);
  assert.match(svg, /×4/);
  assert.match(svg, /side pinch/i);
  assert.match(svg, /end grip/i);
  assert.ok(svg.indexOf('paper strip') < svg.indexOf('sample ring'));
  assert.equal(svg, stockIllustration({...sampleInventory, bays:sampleInventory.bays.toReversed(),
    get layout() { throw new Error('preview read station placement'); },
    get pockets() { throw new Error('preview read cuts'); },
  }));
  const revised = structuredClone(sampleInventory);
  Object.assign(revised.bays[0], {name:'glass & brass', pack:[2,2,2], mode:'scoop'});
  const newSvg = stockIllustration(revised);
  assert.match(newSvg, /glass &amp; brass/);
  assert.match(newSvg, /×8/);
  assert.match(newSvg, /Scoop/);
  assert.doesNotMatch(newSvg, /sample ring|Side pinch/);
  assert.ok(Buffer.byteLength(svg) < 20000);
});

test('a stock preview reopens after the occupied slot is removed', t => {
  const directory = mkdtempSync(join(tmpdir(),'inventory-plates-'));
  t.after(()=>rmSync(directory,{recursive:true,force:true}));
  // Use an archived example to exercise the two image states in isolation.
  const historical = planItems()[0];
  const preview = '<svg xmlns="http://www.w3.org/2000/svg"><title>Practice inventory</title></svg>';
  const plan = {id:historical.id, item:historical.item, preview};
  const image = () => readFileSync(join(directory,'slot-'+plan.id+'.svg'),'utf8');
  makeThumbs([], [plan], {directory});
  assert.equal(image(), preview);
  makeThumbs([JSON.parse(readFileSync(new URL('../bins/b004.json',import.meta.url)))], [plan], {directory});
  assert.equal(image(), readFileSync(join(directory,plan.id+'.svg'),'utf8'));
  makeThumbs([], [plan], {directory});
  assert.equal(image(), preview);
  makeThumbs([], [plan], {directory,check:true});
});

test('metalwork inventory distinguishes fastener heads, threads and washer bores', async () => {
  const {stockIllustration} = await import('../tools/stock-illustration.mjs');
  const symbol = name => stockIllustration({id:'b135', title:'Illustration sample',
    bays:[{name,size:[16,16,5],pack:[1,1,1],mode:'tip',lip:3}]})
    .match(/stroke-linecap="round">([\s\S]*?)<\/g>\s*<text/)[1];
  const drawings = ['fixing screw','spacing washer','barrel nut','guide bush','test block'].map(symbol);
  assert.equal(new Set(drawings).size,drawings.length);
});

test('accepted bin plate renders an angled 3D view with cavity depth, height label and clips within budget', () => {
  const tray = JSON.parse(readFileSync(new URL('../bins/b028.json', import.meta.url)));
  const svg = plate(tray);
  assert.ok(Buffer.byteLength(svg) < 20000, 'b028 plate must stay under 20 KB');
  assert.match(svg, /Wheelhouse Service Tray/);
  assert.match(svg, /125\.5 × 83\.5 × 35 mm/);
  assert.match(svg, /<clipPath\b/, 'pocket cavities use clipped interior wall and floor geometry');
  const clips = svg.match(/<clipPath\b/g) ?? [];
  assert.equal(clips.length, tray.pockets.length, 'each pocket gets its own clipped cavity');
  // Cavity depth must change the rendered geometry, not just a flat colour tint.
  const shallow = { ...tray, pockets: tray.pockets.map(p => ({ ...p, depth: 80 })) };
  const deep = { ...tray, pockets: tray.pockets.map(p => ({ ...p, depth: 264 })) };
  assert.notEqual(plate(shallow), plate(deep));
  // Dense 8-pocket tray must also stay under the 20 KB plate budget.
  const dense = {
    id: 'b024', title: 'Eight pocket tray', holds: 'Hardware', grid: [3, 2], height: 5,
    pockets: Array.from({ length: 8 }, (_, j) => ({
      x: 30 + (j % 4) * 305, y: 34 + Math.floor(j / 4) * 392,
      width: 263, length: 348, radius: 60, depth: 120 + j * 15,
    })),
  };
  assert.ok(Buffer.byteLength(plate(dense)) < 20000, '8-pocket plate must stay under 20 KB');
});
