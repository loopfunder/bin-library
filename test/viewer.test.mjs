import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';

test('the static gallery has accessible navigation and a download control', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /<title>Bin Library<\/title>/);
  assert.match(html, /<nav[^>]+aria-label="Bins"/);
  assert.match(html, /<button[^>]+id="download"/);
  assert.match(html, /aria-describedby="view-help model-description"/);
  assert.match(html, /href="https:\/\/loopfunder\.com\/help-build\/bin-library"/);
});

test('phone layout fits a long title and allows scrolling over a static plan', () => {
  const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
  // The canvas drawing buffer can exceed the column width on high-DPI screens.
  const phone = css.slice(css.indexOf('@media (max-width: 800px)'));
  assert.match(phone, /\.bench\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)/);
  assert.match(css, /\.detail h2\s*\{[^}]*overflow-wrap:\s*anywhere/);
  assert.match(css, /#world\s*\{[^}]*touch-action:\s*none/);
  assert.doesNotMatch(css, /\.stage canvas\s*\{[^}]*touch-action:\s*none/);
});

test('a nested gallery resolves its entry points and authorizes the inline import map', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const mapText = html.match(/<script type="importmap">([\s\S]+?)<\/script>/)[1];
  const digest = createHash('sha256').update(mapText).digest('base64');
  assert.ok(html.includes(`'sha256-${digest}'`));
  const page = new URL('https://example.invalid/projects/bin-library/#b001');
  const imports = JSON.parse(mapText).imports;
  const resources = [
    html.match(/<link rel="stylesheet" href="([^"]+)"/)[1],
    html.match(/<script type="module" src="([^"]+)"/)[1],
    imports.three,
    imports['three/addons/'] + 'controls/OrbitControls.js',
  ];
  for (const path of resources) {
    const url = new URL(path, page);
    assert.equal(url.origin, page.origin);
    const prefix = '/projects/bin-library/';
    assert.ok(url.pathname.startsWith(prefix), path);
    assert.ok(readFileSync(new URL('../' + url.pathname.slice(prefix.length), import.meta.url)).length);
  }
});

test('the catalogue only uses safe relative paths and fixed id fragments', async () => {
  const { registryEntries, selectedId } = await import('../src/gallery.js');
  const first = { id: 'b001', file: 'bins/b001.json' };
  const other = { id: 'b003', file: 'bins/b003.json' };
  const entries = registryEntries({ bins: [other, first, first, { id: 'b002', file: '//example.org/b002.json' }, { id: 'b999', file: 'bins/b999.json' }] });
  assert.deepEqual(entries, [first, other]);
  assert.equal(selectedId('#b003', entries), 'b003');
  assert.equal(selectedId('#b002', entries), null);
  assert.equal(selectedId('#%62%30%30%33', entries), null);
});

function inspect(triangles) {
  const edgeCount = new Map();
  let sixVolume = 0n;
  for (const [[ax,ay,az],[bx,by,bz],[cx,cy,cz]] of triangles) {
    const ab = [bx-ax,by-ay,bz-az], ac = [cx-ax,cy-ay,cz-az];
    assert.ok(ab.some((_,i) => ab[(i+1)%3]*ac[(i+2)%3]-ab[(i+2)%3]*ac[(i+1)%3]));
    sixVolume += BigInt(ax)*BigInt(by*cz-bz*cy)+BigInt(ay)*BigInt(bz*cx-bx*cz)+BigInt(az)*BigInt(bx*cy-by*cx);
  }
  for (const t of triangles) {
    for (let i=0;i<3;i++) {
      const a = t[i].join(), b = t[(i+1)%3].join();
      const key = [a,b].sort().join('|');
      const [count,direction] = edgeCount.get(key) ?? [0,0];
      edgeCount.set(key,[count+1,direction+(a<b?1:-1)]);
    }
  }
  for (const [edge, value] of edgeCount) assert.deepEqual(value,[2,0],edge);
  return sixVolume;
}

test('mesh is outward, watertight, and has the exact checked solid volume and STL scale', async () => {
  const { buildMesh, binarySTL } = await import('../src/mesh.js');
  const { measureBin } = await import('../src/geometry.js');
  for (const width of [1,2,3]) for (const length of [1,2]) for (const radius of [0,250,600]) {
    const bin = { grid: [width,length], height: 4, pockets: [
      { x: 30, y: 35, width: 120, length: 230, depth: 100, radius: radius/10 },
      { x: 180, y: 35, width: 130, length: 270, depth: 180, radius: radius/10 },
    ] };
    const triangles = buildMesh(bin);
    const { bodyVolume6, pocketVolume6 } = measureBin(bin);
    assert.equal(inspect(triangles),bodyVolume6-pocketVolume6);
    const buffer = binarySTL(triangles), view = new DataView(buffer);
    assert.equal(view.getUint32(80,true),triangles.length);
    assert.equal(buffer.byteLength,84+triangles.length*50);
    for (let i=0;i<triangles.length;i++) {
      for (let j=0;j<3;j++) for (let k=0;k<3;k++) {
        assert.ok(Math.abs(view.getFloat32(96+50*i+12*j+4*k,true)-triangles[i][j][k]/1000)<0.00001);
      }
    }
  }
});

test('mesh topology and volume agree on the published collection and on dense rounded eight-pocket cases', async () => {
  const { buildMesh } = await import('../src/mesh.js');
  const { measureBin } = await import('../src/geometry.js');
  const { checkBin, loadSpec } = await import('../tools/desk-check/bin.mjs');
  const directory = new URL('../bins/',import.meta.url);
  let state = 65719;
  const pick = n => (state = (Math.imul(state,1664525)+1013904223) >>> 0) % n;
  const bins = readdirSync(directory).filter(file=>/^b\d{3}\.json$/.test(file))
    .map(file=>JSON.parse(readFileSync(new URL(file,directory))));
  for (let i=0;i<125;i++) {
    bins.push({ id:'b024',title:'Eight pocket tray',holds:'Small supplies',
      grid:[3,2],height:4,pockets:Array.from({length:8},(_,j)=>({
        x:30+(j%4)*305+pick(8),y:34+Math.floor(j/4)*392+pick(8),width:263+pick(7),
        length:348+pick(8),radius:pick(131),depth:193+pick(14),
      })) });
  }
  for (const bin of bins) {
    const {quality, ...geometry}=loadSpec(bin.id);
    const checked=checkBin(JSON.stringify(bin),{expectedId:bin.id,spec:geometry});
    assert.equal(checked.ok,true,checked.reason);
    const { bodyVolume6,pocketVolume6 } = measureBin(bin);
    assert.equal(inspect(buildMesh(bin)),bodyVolume6-pocketVolume6);
  }
});
