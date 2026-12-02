import { mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bodySize, bodyOutline, footRings, ID, PLATFORM, pocketOutline, topHeight, UNIT } from '../src/geometry.js';
import { expansionPlans } from './expansion-plans.mjs';
import { planItems } from './desk-check/make-items.mjs';

const root = fileURLToPath(new URL('../',import.meta.url));
const xml = value => String(value).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const TINTS = [[217,167,78],[129,155,158],[160,174,118],[196,133,102],[195,181,147]];

const norm = ([x,y,z]) => {
  const m = Math.hypot(x,y,z) || 1;
  return [x/m,y/m,z/m];
};
const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
const cross3 = (a,b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const VIEW = norm([0.62, 0.88, 1.0]);
const RIGHT = norm(cross3([0,1,0], VIEW));
const UP = cross3(VIEW, RIGHT);
const KEY_LIGHT = norm([-0.42, 0.82, 0.38]);

function shade(rgb, factor) {
  const c = v => Math.max(0, Math.min(255, Math.round(v * factor)));
  return `rgb(${c(rgb[0])},${c(rgb[1])},${c(rgb[2])})`;
}

export function commissionedPlans(ids) {
  return [...planItems(),...expansionPlans()].filter(plan=>ids.has(plan.id));
}

export function plate(bin, tier) {
  const [width, length] = bodySize(bin.grid);
  const height = topHeight(bin.height);
  if (tier) {
    const scale = Math.min(176/width,85/length);
    const x0 = (220-width*scale)/2, y0 = 71-length*scale/2;
    const planPath = ring => 'M'+ring.map(([x,y])=>[(x0+x*scale).toFixed(2),(y0+y*scale).toFixed(2)].join(',')).join('L')+'Z';
    const base = planPath(bodyOutline(bin.grid));
    const pockets = bin.pockets.map(p =>
      `<path d="${planPath(pocketOutline(p))}" fill="#e9ebd9" stroke="#345347" stroke-width="1.4" stroke-dasharray="4 2"/>`).join('');
    return `<svg xmlns="http://www.w3.org/2000/svg" width="220" height="140" viewBox="0 0 220 140" role="img">
<title>${xml(bin.title)} · ${tier}</title>
<defs><pattern id="grid" width="10" height="10" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".7" fill="#abb4a6"/></pattern></defs>
<rect width="220" height="140" fill="#eff0e3"/><rect width="220" height="140" fill="url(#grid)"/>
<g font-family="monospace" font-size="11" fill="#304a3e"><text x="10" y="16">${bin.id.toUpperCase()}</text><text x="210" y="16" text-anchor="end">${tier.toUpperCase()}</text></g>
<path d="${base}" transform="translate(1 3)" fill="#a1aa95"/><path d="${base}" fill="#d0d7c3" stroke="#465547" stroke-width="1.3"/>${pockets}
<text x="110" y="131" text-anchor="middle" font-family="monospace" font-size="11" fill="#304a3e">${width/1000} × ${length/1000} mm</text></svg>\n`;
  }

  const tint = TINTS[(Number(bin.id.slice(1)) - 1) % TINTS.length] ?? TINTS[0];
  const outer = bodyOutline(bin.grid);
  const raw = ([x, y], z) => {
    const p = [(x - width / 2) / 1000, z / 1000, -(y - length / 2) / 1000];
    return [dot(p, RIGHT), -dot(p, UP)];
  };
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const z of [0, height]) {
    for (const pt of outer) {
      const [u, v] = raw(pt, z);
      if (u < minX) minX = u;
      if (u > maxX) maxX = u;
      if (v < minY) minY = v;
      if (v > maxY) maxY = v;
    }
  }
  const scale = Math.min(192 / (maxX - minX), 98 / (maxY - minY));
  const ox = 110 - (minX + maxX) * scale / 2;
  const oy = 70 - (minY + maxY) * scale / 2;
  const project = (pt, z) => {
    const [u, v] = raw(pt, z);
    return [(ox + u * scale).toFixed(1), (oy + v * scale).toFixed(1)].join(',');
  };
  const ringPath = (ring, z) => 'M' + ring.map(pt => project(pt, z)).join('L') + 'Z';
  const quadD = (a, b, z0, z1) =>
    `M${project(a, z0)}L${project(b, z0)}L${project(b, z1)}L${project(a, z1)}Z`;
  const batchPaths = (groups, extra = '') =>
    [...groups].map(([fill, parts]) => `<path d="${parts.join('')}" fill="${fill}"${extra}/>`).join('');
  const addQuad = (groups, fill, d) => {
    const list = groups.get(fill);
    if (list) list.push(d);
    else groups.set(fill, [d]);
  };

  // Ground shadow directly beneath the bin footprint.
  const shadow = `<path d="${ringPath(outer, 0)}" transform="translate(2 3)" fill="#15231e" fill-opacity=".55"/>`;

  // Stepped Gridfinity base feet along the visible front/right perimeter, batched by shade.
  const [cols, rows] = bin.grid;
  const cells = [];
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      if (row > 0 && col < cols - 1) continue;
      const cx = (col + 0.5) * 42000 - width / 2;
      const cy = -((row + 0.5) * 42000 - length / 2);
      cells.push({ col, row, depth: dot([cx / 1000, 0, cy / 1000], VIEW) });
    }
  }
  cells.sort((a, b) => a.depth - b.depth);
  const footGroups = new Map();
  for (const { col, row } of cells) {
    const sections = footRings(col, row);
    for (const [lo, hi] of [[sections[0], sections[2]], [sections[2], sections[3]]]) {
      for (let i = 0; i < lo.ring.length; i++) {
        const j = (i + 1) % lo.ring.length;
        const [ax, ay] = hi.ring[i], [bx, by] = hi.ring[j];
        const n3 = norm([by - ay, 0, -(ax - bx)]);
        if (dot(n3, VIEW) <= 0.04) continue;
        const lit = Math.round((0.42 + 0.24 * Math.max(0, dot(n3, KEY_LIGHT))) * 20) / 20;
        addQuad(footGroups, shade(tint, lit), `M${project(lo.ring[i], lo.z)}L${project(lo.ring[j], lo.z)}L${project(hi.ring[j], hi.z)}L${project(hi.ring[i], hi.z)}Z`);
      }
    }
  }
  const feet = batchPaths(footGroups);

  // Outer vertical walls from platform to rim with directional shading.
  const wallGroups = new Map();
  for (let i = 0; i < outer.length; i++) {
    const a = outer[i], b = outer[(i + 1) % outer.length];
    const n3 = norm([b[1] - a[1], 0, -(a[0] - b[0])]);
    if (dot(n3, VIEW) <= 0.01) continue;
    const lit = Math.round((0.54 + 0.28 * Math.max(0, dot(n3, KEY_LIGHT))) * 20) / 20;
    addQuad(wallGroups, shade(tint, lit), quadD(a, b, PLATFORM, height));
  }
  const walls = [...wallGroups].map(([fill, parts]) =>
    `<path d="${parts.join('')}" fill="${fill}" stroke="${fill}" stroke-width=".4"/>`).join('');

  // Top rim / lip and internal partition top surfaces at z = height.
  const topRim = `<path d="${ringPath(outer, height)}" fill="${shade(tint, 1.13)}" stroke="#1b2b24" stroke-width="1.05" stroke-linejoin="round"/>`;

  // Pocket interiors: clipped strictly to each convex pocket mouth at z = height.
  const clips = [];
  const cavities = [];
  for (const [index, pocket] of bin.pockets.entries()) {
    const ring = pocketOutline(pocket);
    const mouth = ringPath(ring, height);
    const floorZ = height - pocket.depth * UNIT;
    const depthRatio = Math.min(1, pocket.depth / (bin.height * 70));
    clips.push(`<clipPath id="p${index}"><path d="${mouth}"/></clipPath>`);
    const innerGroups = new Map();
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i], b = ring[(i + 1) % ring.length];
      // Inward normal of CCW ring (x, y) is (-(by-ay), bx-ax) -> 3D (-(by-ay), 0, -(bx-ax)).
      const n3 = norm([-(b[1] - a[1]), 0, -(b[0] - a[0])]);
      if (dot(n3, VIEW) <= 0.01) continue;
      const lit = Math.round(((0.40 + 0.34 * Math.max(0, dot(n3, KEY_LIGHT))) * (1 - 0.14 * depthRatio)) * 20) / 20;
      addQuad(innerGroups, shade(tint, lit), quadD(a, b, floorZ, height));
    }
    const innerWalls = [...innerGroups].map(([fill, parts]) =>
      `<path d="${parts.join('')}" fill="${fill}" stroke="${fill}" stroke-width=".35"/>`).join('');
    const floorFill = shade(tint, 0.90 - 0.34 * depthRatio);
    const floorPath = `<path d="${ringPath(ring, floorZ)}" fill="${floorFill}" stroke="#1d2d26" stroke-opacity=".55" stroke-width=".65"/>`;
    const cavityBg = `<path d="${mouth}" fill="${shade(tint, 0.34)}"/>`;
    const rimEdge = `<path d="${mouth}" fill="none" stroke="#1b2b24" stroke-width="1.05" stroke-linejoin="round"/>`;
    cavities.push(`<g clip-path="url(#p${index})">${cavityBg}${innerWalls}${floorPath}</g>${rimEdge}`);
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="220" height="140" viewBox="0 0 220 140" role="img">
<title>${xml(bin.title)} · accepted angled bench view</title>
<defs><pattern id="grid" width="12" height="12" patternUnits="userSpaceOnUse"><path d="M12 0H0V12" fill="none" stroke="#afc6ad" stroke-opacity=".11" stroke-width=".7"/></pattern>${clips.join('')}</defs>
<rect width="220" height="140" fill="#263c36"/><rect width="220" height="140" fill="url(#grid)"/>
<g font-family="monospace" font-size="10.5" fill="#e7e3cf"><text x="10" y="15">${bin.id.toUpperCase()}</text></g>
${shadow}${feet}${walls}${topRim}${cavities.join('')}
<text x="110" y="132" text-anchor="middle" font-family="monospace" font-size="10.5" fill="#e7e3cf">${width/1000} × ${length/1000} × ${height/1000} mm</text></svg>\n`;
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
