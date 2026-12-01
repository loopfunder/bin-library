import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { bodyOutline, bodySize, pocketOutline, topHeight, measureBin } from './geometry.js';
import { buildMesh, binarySTL } from './mesh.js';
import { registryEntries, selectedId } from './gallery.js';

const el = id => document.getElementById(id);
const canvas = el('world');
const fallback = el('fallback');
const list = el('bin-list');
const colors = ['#edba54', '#7fb8a2', '#d4876b', '#9da9cf', '#e4cc90'];
let entries = [];
let chosen = null;
let viewer = null;
let focusSelection = false;

function drawPlan(canvas, specimens, stage = false) {
  const g = canvas.getContext('2d');
  const { width, height } = canvas;
  g.clearRect(0,0,width,height);
  const cols = Math.min(specimens.length, width > 600 ? 5 : 3);
  if (!cols) return;
  const rows = Math.ceil(specimens.length / cols);
  const cellW = width / cols, cellH = height / rows;
  function fill(ring, transform, color, stroke) {
    g.beginPath();
    ring.forEach((p,i) => {
      const [x,y] = transform(p);
      if (i) g.lineTo(x,y);
      else g.moveTo(x,y);
    });
    g.closePath();
    g.fillStyle = color;
    g.fill();
    g.strokeStyle = stroke;
    g.lineWidth = 1.5;
    g.stroke();
  }
  for (const [i,e] of specimens.entries()) {
    const [w,h] = bodySize(e.bin.grid);
    const scale = Math.min(cellW / w, cellH / h) * .72;
    const transform = ([x,y]) => [cellW*(i%cols + .5) + (x-w/2)*scale, cellH*(Math.floor(i/cols) + .5) + (y-h/2)*scale];
    fill(bodyOutline(e.bin.grid),transform,e.color,stage ? '#f8edcf' : '#41554b');
    for (const p of e.bin.pockets) fill(pocketOutline(p),transform,stage ? '#314c43' : '#7a8e77','#41554b');
  }
}

function initViewer() {
  // Probe first so supported text and download controls remain usable on systems without WebGL 2.
  if (!canvas.getContext('webgl2', { alpha:true, antialias:true })) throw new Error('WebGL 2 unavailable');
  const renderer = new THREE.WebGLRenderer({ canvas,alpha:true,antialias:true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio,2));
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1,1,1,-1,1,9000);
  const orbit = new OrbitControls(camera,canvas);
  orbit.enablePan = false;
  orbit.minZoom = .45;
  orbit.maxZoom = 5;
  orbit.minPolarAngle = .08;
  orbit.maxPolarAngle = 2.95;
  scene.add(new THREE.HemisphereLight(0xfff1d7,0x546d6e,2.1));
  const key = new THREE.DirectionalLight(0xffe4ba,2.55);
  key.position.set(-220,450,150);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xbce9ff,.8);
  fill.position.set(170,80,-250);
  scene.add(fill);
  const models = new THREE.Group();
  scene.add(models);

  let span = 100;
  let visible = [];
  let framed = false;
  function render() {
    const { clientWidth:w,clientHeight:h } = canvas;
    if (!w || !h) return;
    const ratio = w/h;
    const half = span / 2;
    camera.left = -half * Math.max(1,ratio);
    camera.right = -camera.left;
    camera.top = half * Math.max(1,1/ratio);
    camera.bottom = -camera.top;
    camera.updateProjectionMatrix();
    renderer.setSize(w,h,false);
    renderer.render(scene,camera);
  }
  function reset() {
    orbit.target.set(0,0,0);
    camera.position.set(span*.65,span*.8,span);
    camera.zoom = 1;
    orbit.update();
  }
  function layout() {
    if (!visible.length) return;
    const n = visible.length;
    const columns = n === 3 && canvas.clientWidth < 550 ? 2 : Math.min(n, Math.ceil(Math.sqrt(n*1.45)));
    const rows = Math.ceil(n / columns);
    const step = Math.max(...visible.map(e => Math.max(...bodySize(e.bin.grid))/1000)) * 1.16;
    visible.forEach((e,i) => {
      const row = Math.floor(i/columns);
      const rowLength = Math.min(columns, n-row*columns);
      e.mesh.position.set((i%columns-(rowLength-1)/2)*step,0,(row-(rows-1)/2)*step);
    });
    const box = new THREE.Box3().setFromObject(models);
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    visible.forEach(e => e.mesh.position.sub(center));
    span = Math.max(10, Math.hypot(size.x,size.y,size.z)*1.1);
    if (!framed) {
      framed = true;
      reset();
    }
  }
  function show(specimens) {
    visible = specimens;
    models.clear();
    for (const e of visible) {
      if (!e.mesh) {
        const [w,h] = bodySize(e.bin.grid);
        const vertices = buildMesh(e.bin).flatMap(t => t.flatMap(([x,y,z]) => [(x-w/2)/1000,z/1000,-(y-h/2)/1000]));
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
        geometry.computeVertexNormals();
        e.mesh = new THREE.Mesh(geometry,new THREE.MeshStandardMaterial({ color:e.color,roughness:.83 }));
      }
      models.add(e.mesh);
    }
    framed = false;
    layout();
    render();
  }

  const delta = { ArrowLeft:[-.21,0], ArrowRight:[.21,0], ArrowUp:[0,-.16], ArrowDown:[0,.16] };
  function action(key) {
    if (key === 'reset') reset();
    else if (key === '+' || key === '-') camera.zoom = Math.min(5,Math.max(.45,camera.zoom*(key === '+' ? 1.2 : 1/1.2)));
    else if (delta[key]) {
      const [az,pol] = delta[key];
      const spherical = new THREE.Spherical().setFromVector3(camera.position.clone().sub(orbit.target));
      spherical.theta += az;
      spherical.phi += pol;
      spherical.makeSafe();
      camera.position.setFromSpherical(spherical).add(orbit.target);
      orbit.update();
    } else return false;
    render();
    return true;
  }
  const actions = { left:'ArrowLeft',right:'ArrowRight',in:'+',out:'-',reset:'reset' };
  el('controls').addEventListener('click', event => action(actions[event.target.dataset.action]));
  canvas.addEventListener('keydown', event => {
    if (action(event.key === '=' ? '+' : event.key)) event.preventDefault();
  });
  orbit.addEventListener('change',render);
  new ResizeObserver(() => { layout(); render(); }).observe(canvas);
  return { show };
}

const mm = tenths => tenths / 10;

function stats(entry) {
  const { bin } = entry;
  const [w,l] = bodySize(bin.grid).map(n => n/1000);
  return [
    ['Grid', bin.grid.join(' × ') + ' cells'],
    ['Size', `${w} × ${l} × ${topHeight(bin.height)/1000} mm`],
    ['Pockets', bin.pockets.length],
    ['Pocket volume', mm(measureBin(bin).shareTenths) + '%'],
  ];
}

function select() {
  if (!entries.length) return;
  const id = selectedId(location.hash,entries);
  chosen = entries.find(e => e.id === id) ?? null;
  const specimens = chosen ? [chosen] : entries;
  el('overview').hidden = el('download').hidden = el('model-stats').hidden = !chosen;
  el('model-label').textContent = chosen ? `${chosen.id.toUpperCase()} · BY ${chosen.author}` : '42 mm GRID';
  el('model-title').textContent = chosen?.title ?? 'Library overview';
  el('model-description').textContent = chosen
    ? `Holds ${chosen.bin.holds.toLowerCase()}. ${chosen.bin.pockets.map((p,i) => `Pocket ${i+1} is ${mm(p.width)} by ${mm(p.length)} mm and ${mm(p.depth)} mm deep.`).join(' ')}`
    : 'All bins in the collection. Choose a design below to inspect its pockets and download the STL.';
  el('model-stats').replaceChildren(...(chosen ? stats(chosen).map(([label,value]) => {
    const row = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd');
    dt.textContent = label;
    dd.textContent = value;
    row.append(dt,dd);
    return row;
  }) : []));
  for (const e of entries) {
    if (e === chosen) e.link.setAttribute('aria-current','true');
    else e.link.removeAttribute('aria-current');
  }
  if (focusSelection) {
    focusSelection = false;
    el('model-title').focus({ preventScroll:true });
    el('model-title').closest('section').scrollIntoView({ block:'start' });
  }
  if (viewer) viewer.show(specimens);
  else {
    fallback.width = Math.max(1,fallback.clientWidth);
    fallback.height = Math.max(1,fallback.clientHeight);
    drawPlan(fallback,specimens,true);
  }
}

function renderCards() {
  const cards = entries.map(e => {
    const li = document.createElement('li');
    e.link = document.createElement('a');
    e.link.href = '#' + e.id;
    e.link.className = 'card';
    e.link.addEventListener('click', event => {
      if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      focusSelection = true;
      if (location.hash === e.link.hash) select();
    });
    const thumb = document.createElement('canvas');
    thumb.width = 400;
    thumb.height = 186;
    thumb.setAttribute('aria-hidden','true');
    drawPlan(thumb,[e]);
    const body = document.createElement('span'), tag = document.createElement('span');
    const title = document.createElement('strong'), credit = document.createElement('small');
    body.className = 'card-body';
    tag.className = 'tag';
    tag.textContent = `${e.id} · ${e.bin.grid.join(' × ')} grid`;
    title.textContent = e.title;
    const count = e.bin.pockets.length;
    credit.textContent = `By ${e.author} · ${count} ${count === 1 ? 'pocket' : 'pockets'}`;
    body.append(tag,title,credit);
    e.link.append(thumb,body);
    li.append(e.link);
    return li;
  });
  list.replaceChildren(...cards);
}

async function getJSON(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error(`Could not load ${path}`);
  return response.json();
}

async function load() {
  const rows = registryEntries(await getJSON('bins/index.json'));
  const loaded = await Promise.allSettled(rows.map(async (entry,i) => ({
    ...entry, bin:await getJSON(entry.file), color:colors[i % colors.length],
  })));
  entries = loaded.flatMap(item => item.status === 'fulfilled' ? [item.value] : []);
  const missing = rows.length - entries.length;
  el('count').textContent = `${entries.length} ${entries.length === 1 ? 'bin' : 'bins'}${missing ? ` · ${missing} unavailable` : ''}`;
  if (!entries.length) {
    el('model-description').textContent = 'No bins are available.';
    el('controls').hidden = true;
    return;
  }
  try {
    viewer = initViewer();
  } catch {
    canvas.hidden = el('controls').hidden = true;
    fallback.hidden = false;
    el('view-help').textContent = 'Showing plans from above. STL downloads are available.';
    new ResizeObserver(select).observe(fallback);
  }
  renderCards();
  select();
}

el('download').addEventListener('click', () => {
  if (!chosen) return;
  const data = binarySTL(buildMesh(chosen.bin));
  const url = URL.createObjectURL(new Blob([data],{ type:'model/stl' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${chosen.id}.stl`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),1000);
});
window.addEventListener('hashchange',select);
load().catch(() => {
  el('model-description').textContent = 'The collection index could not be loaded. For a local preview, run npm run registry -- --no-history.';
  el('controls').hidden = true;
});
