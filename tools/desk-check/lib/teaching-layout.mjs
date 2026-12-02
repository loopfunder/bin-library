import {createHash} from 'node:crypto';
import reserved from './teaching-mouths.json' with {type:'json'};

const teachingMouths = new Set(reserved);

// Keep mouth spans with either their curvature or their pickup depth. Both
// projections ignore translation, orientation, order and body height. Two
// staggered millimetre grids tolerate rounding without shipping a cut plan.
export function mouthSignatures(bin) {
  const signatures = [];
  const footprint = [...bin.grid].sort().join('x');
  for (const offset of [0,5]) {
    const tick = n => Math.floor((n + offset) / 10);
    for (const feature of ['radius','depth']) {
      const orientations = [false,true].map(swap => bin.pockets.map(p => {
        const spans = swap ? [p.length,p.width] : [p.width,p.length];
        return [...spans,p[feature]].map(tick).join(',');
      }).sort().join('|'));
      const key = [footprint,feature,offset,orientations.sort()[0]].join(':');
      signatures.push(createHash('sha256').update(key).digest('hex'));
    }
  }
  return signatures;
}

export function isTeachingLayout(bin) {
  return mouthSignatures(bin).some(signature => teachingMouths.has(signature));
}
