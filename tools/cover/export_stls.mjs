import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildMesh, binarySTL } from '../../src/mesh.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..');
const outDir = path.join(here, 'stl');
fs.mkdirSync(outDir, { recursive: true });

const ids = ['b004', 'b005', 'b006', 'b015', 'b022', 'b028'];
for (const id of ids) {
  const binPath = path.join(repoRoot, 'bins', `${id}.json`);
  const bin = JSON.parse(fs.readFileSync(binPath, 'utf8'));
  const tris = buildMesh(bin);
  const stl = binarySTL(tris);
  fs.writeFileSync(path.join(outDir, `${id}.stl`), Buffer.from(stl));
  console.log(`Exported ${id}.stl (${tris.length} triangles)`);
}
