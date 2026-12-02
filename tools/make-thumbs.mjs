import { mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bodySize, bodyOutline, ID, pocketOutline } from '../src/geometry.js';
import { expansionPlans } from './expansion-plans.mjs';
import { planItems } from './desk-check/make-items.mjs';

const root = fileURLToPath(new URL('../',import.meta.url));
const xml = value => String(value).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

export function commissionedPlans(ids) {
  return [...planItems(),...expansionPlans()].filter(plan=>ids.has(plan.id));
}

export function plate(bin, tier) {
  const [width,length] = bodySize(bin.grid);
  const scale = Math.min(176/width,85/length);
  const x0 = (220-width*scale)/2, y0 = 71-length*scale/2;
  function path(ring) {
    return 'M'+ring.map(([x,y])=>[(x0+x*scale).toFixed(2),(y0+y*scale).toFixed(2)].join(',')).join('L')+'Z';
  }
  const base = path(bodyOutline(bin.grid));
  const pockets = bin.pockets.map(p=>{
    const tone = Math.round(173-105*p.depth/(bin.height*70));
    const fill = tier ? '#e9ebd9' : `rgb(${tone-23},${tone+12},${tone+2})`;
    return `<path d="${path(pocketOutline(p))}" fill="${fill}" stroke="#345347" stroke-width="1.4"${tier ? ' stroke-dasharray="4 2"' : ''}/>`;
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="220" height="140" viewBox="0 0 220 140" role="img">
<title>${xml(bin.title)} · ${tier || 'accepted plan'}</title>
<defs><pattern id="grid" width="10" height="10" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".7" fill="#abb4a6"/></pattern></defs>
<rect width="220" height="140" fill="#eff0e3"/><rect width="220" height="140" fill="url(#grid)"/>
<g font-family="monospace" font-size="11" fill="#304a3e"><text x="10" y="16">${bin.id.toUpperCase()}</text><text x="210" y="16" text-anchor="end">${tier?.toUpperCase() || 'PLAN'}</text></g>
<path d="${base}" transform="translate(1 3)" fill="#a1aa95"/><path d="${base}" fill="${tier ? '#d0d7c3' : '#d6b97c'}" stroke="#465547" stroke-width="1.3"/>${pockets}
<text x="110" y="131" text-anchor="middle" font-family="monospace" font-size="11" fill="#304a3e">${width/1000} × ${length/1000} mm</text></svg>\n`;
}

export function makeThumbs(bins, plans, {directory=join(root,'thumbs'),check=false}={}) {
  const images = new Map(bins.map(bin=>[bin.id,plate(bin)]));
  for (const {id,preview} of plans) {
    images.set('slot-'+id, images.get(id) ?? preview);
  }
  if (!check) mkdirSync(directory,{recursive:true});
  for (const file of readdirSync(directory)) {
    const id = file.replace(/^slot-/,'').replace(/\.svg$/,'');
    if (file.endsWith('.svg') && ID.test(id) && !images.has(file.slice(0,-4))) {
      if (check) throw new Error(file+' belongs to a removed bin');
      unlinkSync(join(directory,file));
    }
  }
  for (const [name,svg] of images) {
    if (Buffer.byteLength(svg)>=20000) throw new Error(name+' exceeds the 20 KB plate budget');
    const output = join(directory,name+'.svg');
    if (check) {
      if (readFileSync(output,'utf8')!==svg) throw new Error(name+' preview is stale');
    } else writeFileSync(output,svg);
  }
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const bins = readdirSync(join(root,'bins')).filter(f=>f.endsWith('.json') && ID.test(f.slice(0,-5)))
    .map(f=>JSON.parse(readFileSync(join(root,'bins',f))));
  const ids = new Set(readdirSync(join(root,'desk/items')).map(f=>f.replace(/\.json$/,'')));
  makeThumbs(bins,commissionedPlans(ids),{check:process.argv.includes('--check')});
}
