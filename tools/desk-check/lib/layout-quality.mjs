import {area2,bodyOutline,pocketOutline} from '../../../src/geometry.js';

// Inputs have passed the geometry checker: at most eight pockets in three by two cells.
export function qualityMeasures(bin) {
  const areas = bin.pockets.map(p => p.width * p.length);
  const depths = bin.pockets.map(p => p.depth);
  const opening = bin.pockets.reduce((sum,p) => sum+area2(pocketOutline(p)),0);
  return {
    minOpeningPercent: Math.floor(100*opening/area2(bodyOutline(bin.grid))),
    minPockets: bin.pockets.length,
    minRadius: Math.max(...bin.pockets.map(p => p.radius)),
    minAreaRatio: Math.floor(100 * Math.max(...areas) / Math.min(...areas)),
    minDepthSpread: Math.max(...depths) - Math.min(...depths),
  };
}

function profile(bin) {
  const [w,h] = bin.grid.map(n => 420*n-5);
  return bin.pockets.map(p => [
    (p.x+p.width/2)/w, (p.y+p.length/2)/h, p.width/w, p.length/h,
    2*p.radius/Math.min(p.width,p.length), p.depth,
  ]);
}

function pocketGap(a,b) {
  const gap = i => Math.abs(a[i]-b[i]);
  return 15*(gap(0)+gap(1)) + 15*(gap(2)+gap(3)) + 20*gap(4) +
    20*gap(5)/Math.max(a[5],b[5]);
}

function directed(a,b) {
  return a.reduce((total,p) => total + Math.min(...b.map(q => pocketGap(p,q))),0)/a.length;
}

// Compare raw tenths so a radius-only edit stays a single edit even when
// its normalized fillet and visible area change appreciably.
function singleAdjustment(a,b) {
  if (a.pockets.length !== 1 || b.pockets.length !== 1) return false;
  const p = a.pockets[0], q = b.pockets[0];
  for (const swap of [false,true]) {
    const [cols,rows] = swap ? [a.grid[1],a.grid[0]] : a.grid;
    if (cols !== b.grid[0] || rows !== b.grid[1]) continue;
    const [x,y,w,h] = swap ? [p.y,p.x,p.length,p.width] : [p.x,p.y,p.width,p.length];
    const shapeChanges = Number(w !== q.width) + Number(h !== q.length) +
      Number(p.radius !== q.radius) + Number(p.depth !== q.depth);
    for (const cx of [x,420*cols-5-x-w]) for (const cy of [y,420*rows-5-y-h]) {
      if (shapeChanges + Number(cx !== q.x) + Number(cy !== q.y) <= 1) return true;
    }
  }
  return false;
}

export function layoutDistance(a,b) {
  const original = profile(a), reference = profile(b);
  let best = Infinity;
  for (const swap of [false,true]) for (const mirrorX of [false,true]) for (const mirrorY of [false,true]) {
    const transformed = original.map(([cx,cy,w,h,r,d]) => {
      if (swap) [cx,cy,w,h] = [cy,cx,h,w];
      return [mirrorX ? 1-cx : cx, mirrorY ? 1-cy : cy,w,h,r,d];
    });
    const difference = (directed(transformed,reference) + directed(reference,transformed))/2;
    best = Math.min(best,difference);
  }
  const countChange = Math.abs(original.length-reference.length)/Math.max(original.length,reference.length);
  return Math.min(singleAdjustment(a,b) ? 2 : 100,best + 25*countChange);
}
