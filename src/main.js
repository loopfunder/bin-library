import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { bodyOutline, bodySize, pocketOutline, topHeight, measureBin } from './geometry.js';
import { buildMesh, binarySTL } from './mesh.js';
import { inspectionEntry, pieceUrl, selectedId } from './gallery.js';

import { mountWorkshop } from './workshop.js';
import { layoutNote, renderOpenSlots } from './commissions.js';

const el = id => document.getElementById(id);
const canvas = el('world');
const fallback = el('fallback');
const list = el('bin-list');
const briefViewport = matchMedia('(max-width: 700px)');
const colors = ['#d9a74e', '#819b9e', '#a0ae76', '#c48566', '#c3b593'];
let entries = [];
let chosen = null;
let viewer = null;
let focusSelection = false;
let replaying = false;
let liveInspection;
let initialized = false;
let openKey, galleryKey;
const tint = id => colors[(Number(id.slice(1))-1) % colors.length];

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
    const scale = Math.min(cellW / w, cellH / h) * (stage ? .66 : .58);
    const transform = ([x,y]) => [cellW*(i%cols + .5) + (x-w/2)*scale, cellH*(Math.floor(i/cols) + .5) + (y-h/2)*scale];
    fill(bodyOutline(e.bin.grid),transform,e.color,'#374736');
    for (const pocket of e.bin.pockets) {
      const outline = pocketOutline(pocket);
      fill(outline,transform,'#526359','#374736');
      g.save();
      g.clip();
      fill(outline,point => { const [left,top] = transform(point); return [left + 3,top + 4]; }, e.color,'#526359');
      g.restore();
    }
    if (!stage) {
      const [left,top] = transform([0,0]);
      const right = left + w*scale;
      g.strokeStyle = '#5c685d';
      g.lineWidth = 1;
      g.beginPath(); g.moveTo(left,top-7); g.lineTo(right,top-7);
      for (const edge of [left,right]) { g.moveTo(edge,top-11); g.lineTo(edge,top-3); }
      g.stroke();
      g.font = '12px monospace'; g.textAlign = 'center'; g.fillStyle = '#39483c';
      g.fillText(`${w/1000} mm`,(left+right)/2,top-13);
    }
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
    span = Math.max(10, Math.hypot(size.x,size.y,size.z)*(n === 1 ? 1.18 : 1.02));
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
  chosen = replaying ? null : inspectionEntry(location.hash,entries,chosen);
  const specimens = chosen ? [chosen] : entries;
  el('copy').textContent = 'Copy link';
  el('copy-status').textContent = '';
  el('share-url').hidden = true;
  el('overview').hidden = el('copy').hidden = el('download').hidden = el('model-stats').hidden = !chosen;
  el('stage-label').textContent = `${viewer ? '3D inspection' : 'Plan inspection'} / ${chosen?.id ?? 'Assembly'}`;
  document.title = chosen ? `${chosen.title} · Bin Library` : 'Bin Library';
  el('model-label').textContent = replaying ? 'Replay / Assembly' : chosen ? `No. ${chosen.id.slice(1)} / By ${chosen.displayAuthor || chosen.author}` : 'Assembly / All pieces';
  el('model-title').textContent = chosen?.title ?? 'Library overview';
  const description = replaying ? 'The bench shows the published bins present at this point in the replay.' : chosen
    ? `For ${chosen.bin.holds[0].toLowerCase()+chosen.bin.holds.slice(1)}.`
    : 'All bins in the collection. Choose a design below to inspect its pockets and download the STL.';
  if (el('model-description').textContent !== description) el('model-description').textContent = description;
  el('model-stats').replaceChildren(...(chosen ? stats(chosen).map(([label,value]) => {
    const row = document.createElement('div'), dt = document.createElement('dt'), dd = document.createElement('dd');
    dt.textContent = label;
    dd.textContent = value;
    row.append(dt,dd);
    return row;
  }) : []));
  el('layout-note').textContent = chosen ? layoutNote(chosen.bin) : '';
  const details = el('pocket-details');
  details.hidden = !chosen;
  if (details.dataset.piece !== chosen?.id) details.open = false;
  details.dataset.piece = chosen?.id ?? '';
  el('pocket-list').replaceChildren(...(chosen?.bin.pockets ?? []).map(pocket => {
    const item = document.createElement('li');
    item.textContent = `${mm(pocket.width)} × ${mm(pocket.length)} mm · ${mm(pocket.depth)} mm deep · radius ${mm(pocket.radius)} mm`;
    return item;
  }));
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
    const thumb = document.createElement('img');
    thumb.src = 'thumbs/'+e.id+'.svg';
    thumb.alt = 'Plan of '+e.title;
    thumb.width = 220;
    thumb.height = 140;
    const body = document.createElement('span'), tag = document.createElement('span');
    const title = document.createElement('strong'), credit = document.createElement('small');
    body.className = 'card-body';
    tag.className = 'tag';
    tag.textContent = `${e.id} · ${e.tier || e.bin.grid.join(' × ')+' grid'}`;
    title.textContent = e.title;
    const count = e.bin.pockets.length;
    credit.textContent = `By ${e.displayAuthor || e.author}`;
    const dimensions = document.createElement('span');
    dimensions.className = 'dimensions';
    dimensions.textContent = `${stats(e)[1][1]} · ${count} ${count === 1 ? 'pocket' : 'pockets'}`;
    body.append(tag,title,credit,dimensions);
    e.link.append(thumb,body);
    li.append(e.link);
    return li;
  });
  list.replaceChildren(...cards);

}

function initialize() {
  initialized = true;
  try {
    canvas.hidden = false;
    viewer = initViewer();
    el('controls').hidden = false;
  } catch {
    canvas.hidden = el('controls').hidden = true;
    fallback.hidden = false;
    el('view-help').textContent = 'Showing plans from above. STL downloads are available.';
    new ResizeObserver(select).observe(fallback);
  }
}

function updateGallery(pieces, open, replay, missing) {
  const nextOpen = JSON.stringify(open);
  if (openKey !== nextOpen) {
    openKey = nextOpen;
    renderOpenSlots(open,el('tier-filter'),el('open-slots'),el('slot-count'),el('show-briefs'),briefViewport);
  }
  el('commissions').hidden = el('catalogue').hidden = replay;
  const nextKey = JSON.stringify([pieces,replay,missing]);
  if (galleryKey === nextKey) return;
  const first = galleryKey === undefined;
  galleryKey = nextKey;
  if (replay && !replaying) liveInspection=chosen?.id;
  const selection = !replay && replaying ? liveInspection : chosen?.id;
  replaying = replay;
  const old = new Map(entries.map(e=>[e.id,e]));
  entries = pieces.map(p=>{
    const cached=old.get(p.id);
    if (cached && cached.signature===JSON.stringify(p)) {old.delete(p.id);return cached;}
    return {...p,color:tint(p.id),signature:JSON.stringify(p)};
  });
  for (const e of old.values()) {
    e.mesh?.geometry.dispose();
    e.mesh?.material.dispose();
  }
  chosen = entries.find(e=>e.id===selection) ?? null;
  el('count').textContent = entries.length+' '+(entries.length===1?'bin':'bins')+(missing.length?' · '+missing.length+' unavailable':'');
  renderCards();
  if (!entries.length) {
    chosen=null;
    for (const id of ['overview','copy','download','model-stats','pocket-details','share-url','view-help']) el(id).hidden=true;
    el('layout-note').textContent=el('copy-status').textContent='';
    el('model-label').textContent=replay?'Replay':'Assembly';
    document.title='Bin Library';
    viewer?.show([]);
    fallback.hidden=true;
    const unavailable=!replay && missing.length;
    showState(unavailable?'Collection unavailable':'An empty drawer',
      replay?'Move through the placements to see the assembly.':unavailable?'Waiting for published designs.':'The first checked piece will appear here.',
      unavailable?'Designs unavailable':'No bins on the bench');
    return;
  }
  if (!initialized) initialize();
  canvas.hidden=el('controls').hidden=!viewer;
  fallback.hidden=Boolean(viewer);
  el('bench').setAttribute('aria-busy','false');
  el('stage-message').hidden=true;
  el('view-help').hidden=false;
  select();
  if (first && !replay && selectedId(location.hash,entries)) el('bench').scrollIntoView({block:'start'});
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
function showState(title, description, message) {
  el('bench').setAttribute('aria-busy','false');
  canvas.hidden = el('controls').hidden = true;
  el('model-title').textContent = title;
  el('model-description').textContent = description;
  el('stage-message').hidden = false;
  el('stage-message').textContent = message;
}

el('copy').addEventListener('click', async () => {
  if (!chosen) return;
  const entry = chosen;
  const url = pieceUrl(entry.id,location.href);
  try {
    await navigator.clipboard.writeText(url);
    if (chosen !== entry) return;
    el('copy').textContent = 'Copied';
    el('copy-status').textContent = 'Piece link copied.';
  } catch {
    if (chosen !== entry) return;
    const input = el('share-url');
    input.value = url;
    input.hidden = false;
    input.focus(); input.select();
    el('copy-status').textContent = 'Copy the selected link.';
  }
});

const systemTheme = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  let theme;
  try { theme = localStorage.getItem('bin-library-theme'); } catch {}
  const dark = theme === 'dark' || (!theme && systemTheme.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  el('theme').setAttribute('aria-pressed',String(dark));
}
applyTheme();
systemTheme.addEventListener('change',applyTheme);
el('theme').addEventListener('click', () => {
  const dark = document.documentElement.dataset.theme !== 'dark';
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  el('theme').setAttribute('aria-pressed',String(dark));
  try { localStorage.setItem('bin-library-theme',dark ? 'dark' : 'light'); } catch {}
});
el('overview').addEventListener('click', event => {
  if (!event.button && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) focusSelection = true;
});
window.addEventListener('hashchange',select);
mountWorkshop({
  gallery:updateGallery,
  inspectionPoint:()=>chosen?.id,
  paint:(plan,piece)=>drawPlan(plan,[{...piece,color:tint(piece.id)}],true),
  inspect(id) {
    focusSelection=true;
    if (location.hash==='#'+id) select();
    else location.hash=id;
  },
  error() {
    el('count').textContent='Unavailable';
    showState('The drawer did not load','Waiting for the published collection.','Collection unavailable');
  }
});
