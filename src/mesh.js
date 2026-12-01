import { ShapeUtils, Vector2 } from '../vendor/three/three.module.js';
import { bodyOutline, cross, footRings, pocketOutline, PLATFORM, topHeight, UNIT } from './geometry.js';

const vertex = ([x,y], z) => [x,y,z];

function onSegment(a, b, p) {
  if (p === a || p === b) return false;
  return cross(a,b,p) === 0 && (p[0]-a[0])*(p[0]-b[0]) + (p[1]-a[1])*(p[1]-b[1]) < 0;
}

function cap(triangles, shell, holes, z, upward) {
  // The vendored triangulator chooses topology. All output vertices use the
  // original integer coordinates. Split any collinear diagonals spanning ring
  // vertices so caps and walls use identical edges, even at aligned openings.
  const points = [shell, ...holes].flat();
  const vectorRing = ring => ring.map(([x,y]) => new Vector2(x,y));
  const faces = ShapeUtils.triangulateShape(vectorRing(shell), holes.map(vectorRing))
    .map(face => face.map(i => points[i]));
  for (const p of points) {
    for (let i = faces.length - 1; i >= 0; i--) {
      const face = faces[i];
      for (let j = 0; j < 3; j++) {
        const a = face[j], b = face[(j+1)%3], c = face[(j+2)%3];
        if (onSegment(a,b,p)) {
          faces[i] = [a,p,c];
          faces.push([p,b,c]);
          break;
        }
      }
    }
  }
  for (const [a,b,c] of faces) {
    const oriented = (cross(a,b,c) > 0) === upward ? [a,b,c] : [a,c,b];
    triangles.push(oriented.map(p => vertex(p,z)));
  }
}

function side(triangles, lower, upper, zLow, zHigh, outward) {
  for (let i = 0; i < lower.length; i++) {
    const j = (i + 1) % lower.length;
    const a = vertex(lower[i],zLow), b = vertex(lower[j],zLow);
    const c = vertex(upper[j],zHigh), d = vertex(upper[i],zHigh);
    if (outward) triangles.push([a,b,c],[a,c,d]);
    else triangles.push([a,c,b],[a,d,c]);
  }
}

export function buildMesh(bin) {
  const triangles = [];
  const shell = bodyOutline(bin.grid);
  const top = topHeight(bin.height);
  const [cols,rows] = bin.grid;
  const feet = [];
  for (let row = 0; row < rows; row++) for (let col = 0; col < cols; col++) {
    const rings = footRings(col,row);
    cap(triangles, rings[0].ring, [], 0, false);
    for (let i = 1; i < rings.length; i++) {
      const lo = rings[i-1], hi = rings[i];
      side(triangles, lo.ring, hi.ring, lo.z, hi.z, true);
    }
    feet.push(rings.at(-1).ring);
  }
  const pockets = bin.pockets.map(pocketOutline);
  cap(triangles, shell, feet, PLATFORM, false);
  side(triangles, shell, shell, PLATFORM, top, true);
  cap(triangles, shell, pockets, top, true);
  for (const [i, ring] of pockets.entries()) {
    const bottom = top - bin.pockets[i].depth * UNIT;
    side(triangles, ring, ring, bottom, top, false);
    cap(triangles, ring, [], bottom, true);
  }
  return triangles;
}

export function binarySTL(triangles) {
  const buffer = new ArrayBuffer(84 + triangles.length * 50);
  new Uint8Array(buffer).set(new TextEncoder().encode('Bin Library | units: millimetres'));
  const view = new DataView(buffer);
  view.setUint32(80, triangles.length, true);
  let offset = 84;
  for (const triangle of triangles) {
    const [a,b,c] = triangle;
    const ab = a.map((v,i) => b[i]-v), ac = a.map((v,i) => c[i]-v);
    const normal = ab.map((_,i) => ab[(i+1)%3]*ac[(i+2)%3] - ab[(i+2)%3]*ac[(i+1)%3]);
    const magnitude = Math.hypot(...normal);
    for (const n of normal) {
      view.setFloat32(offset,n/magnitude,true);
      offset += 4;
    }
    for (const p of triangle) for (const value of p) {
      view.setFloat32(offset,value/1000,true);
      offset += 4;
    }
    offset += 2;
  }
  return buffer;
}
