import {cross,edges,pocketOutline,UNIT} from '../src/geometry.js';

// Each stack gets this much clear space on EACH side in X and Y, and a
// straight vertical approach. Reach is measured down to the last piece's top.
// These are design targets for hypothetical tools or fingertips, in mm.
export const retrieval = {
  tip:   {label:'tweezer pickup', x:1.5, y:1.5, reach:23},
  end:   {label:'end grip',       x:5,   y:1,   reach:18},
  pinch: {label:'side pinch',     x:1.5, y:4,   reach:18},
  scoop: {label:'scoop pickup',   x:2,   y:4,   reach:17},
};

// Match observed pocket bounds to the declared station order. The catalog
// has at most six stations (720 permutations before ordering prunes them).
function orderedStations(order, pockets) {
  const assigned = [];
  const used = new Set();
  function matches() {
    if (assigned.length === pockets.length) return true;
    const station = assigned.length;
    for (const candidate of pockets) {
      if (used.has(candidate)) continue;
      const fitsOrder = order.every(([axis, before, after]) => {
        if (after !== station) return true;
        const first = assigned[before];
        return first[axis] + first[axis === 'x' ? 'width' : 'length'] <= candidate[axis];
      });
      if (!fitsOrder) continue;
      used.add(candidate);
      assigned.push(candidate);
      if (matches()) return true;
      assigned.pop();
      used.delete(candidate);
    }
    return false;
  }
  return matches() ? assigned : null;
}

// The four corners of the packed array, including all pickup corridors,
// certify every cell by convexity. The format extrudes the same polygon from
// mouth to floor, so these corridors also clear the complete vertical path.
export function verifyStock(job,bin) {
  if (bin.pockets.length !== job.bays.length) return 'use one distinct pocket per stock station';
  const stations = orderedStations(job.order,bin.pockets);
  if (!stations) return 'arrange the stock stations in the commissioned order';
  for (const [i,bay] of job.bays.entries()) {
    const p = stations[i], access = retrieval[bay.mode];
    const [nx,ny,nz] = bay.pack, [sx,sy,sz] = bay.size;
    const halfX = nx*(sx+2*access.x)*500, halfY = ny*(sy+2*access.y)*500;
    const cx = (p.x+p.width/2)*UNIT, cy = (p.y+p.length/2)*UNIT;
    const sides = edges(pocketOutline(p));
    for (const x of [cx-halfX,cx+halfX]) for (const y of [cy-halfY,cy+halfY]) {
      if (sides.some(([a,b])=>cross(a,b,[x,y])<0)) return bay.name+' needs more opening for its oriented pieces and pickup clearance';
    }
    if (p.depth < 10*(nz*sz+bay.lip)) return bay.name+' needs more depth for the full stack and lip';
    if (p.depth > 10*(sz+access.reach)) return bay.name+' exceeds the pickup reach to the last piece';
  }
  return null;
}
