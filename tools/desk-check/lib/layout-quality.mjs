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
  return 15*(Math.abs(a[0]-b[0])+Math.abs(a[1]-b[1])) +
    15*(Math.abs(a[2]-b[2])+Math.abs(a[3]-b[3])) + 20*Math.abs(a[4]-b[4]) +
    20*Math.abs(a[5]-b[5])/Math.max(a[5],b[5]);
}

function directed(a,b) {
  let total = 0;
  for (const p of a) {
    let best = Infinity;
    for (const q of b) best = Math.min(best,pocketGap(p,q));
    total += best;
  }
  return total/a.length;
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

export function comparisonFor(a) {
  const original = profile(a);
  const orientations = [];
  for (const swap of [false,true]) for (const mirrorX of [false,true]) for (const mirrorY of [false,true]) {
    const transformed = original.map(([cx,cy,w,h,r,d]) => {
      if (swap) [cx,cy,w,h] = [cy,cx,h,w];
      return [mirrorX ? 1-cx : cx, mirrorY ? 1-cy : cy,w,h,r,d];
    });
    orientations.push(transformed);
  }
  return (b, floor=Infinity) => {
    const reference = profile(b);
    const countChange = Math.abs(original.length-reference.length)/Math.max(original.length,reference.length);
    // Radius and depth are invariant under all eight alignments. Their
    // nearest-neighbour cost lower-bounds the full cost in each direction.
    // Use this only to prove clearance, never as a reported distance.
    if (Number.isFinite(floor) && !(original.length === 1 && reference.length === 1)) {
      const invariant = (from,to) => {
        let sum = 0;
        for (const p of from) {
          let least = Infinity;
          for (const q of to) least = Math.min(least,20*Math.abs(p[4]-q[4]) +
            20*Math.abs(p[5]-q[5])/Math.max(p[5],q[5]));
          sum += least;
        }
        return sum/from.length;
      };
      if ((invariant(original,reference)+invariant(reference,original))/2+25*countChange >= floor) return floor;
    }
    let best = Infinity;
    for (const transformed of orientations) {
      const difference = (directed(transformed,reference) + directed(reference,transformed))/2;
      best = Math.min(best,difference);
    }
    return Math.min(singleAdjustment(a,b) ? 2 : 100,best + 25*countChange);
  };
}

export function layoutDistance(a,b) {
  return comparisonFor(a)(b);
}
