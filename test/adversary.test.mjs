import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, truncateSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { planItems } from '../tools/desk-check/make-items.mjs';
import { checkBin, fingerprint } from '../tools/desk-check/bin.mjs';

const read = path => JSON.parse(readFileSync(new URL('../' + path, import.meta.url)));
const {quality: starterQuality, ...brief} = read('desk/items/b004.json').spec;
const seed = n => read('bins/b00' + n + '.json');
const cut = (x, y, width, length, radius, depth) => ({ x, y, width, length, radius, depth });
const sample = {
  id: 'b004', title: 'Drawer', holds: 'Washers', grid: [1, 1], height: 2,
  pockets: [cut(29, 28, 352, 356, 38, 70)],
};

// Reference geometry in hundredths of a millimetre. Form a convex hull of
// translated corner profiles, independently of the production ring traversal.
const turn = ([ax, ay], [bx, by], [cx, cy]) => (bx-ax)*(cy-ay) - (by-ay)*(cx-ax);
function hull(points) {
  const sorted = points.toSorted(([x,y], [u,v]) => x-u || y-v);
  function chain(list) {
    const result = [];
    for (const point of list) {
      while (result.length >= 2 && turn(result.at(-2), result.at(-1), point) <= 0) result.pop();
      result.push(point);
    }
    return result.slice(0, -1);
  }
  return [...chain(sorted), ...chain(sorted.toReversed())];
}

function outline(x, y, w, h, r) {
  const points = [];
  for (const i of [-1, 1]) for (const j of [-1, 1]) {
    const cx = i < 0 ? x+r : x+w-r, cy = j < 0 ? y+r : y+h-r;
    for (const [u,v] of [[0,5], [3,4], [4,3], [5,0]]) {
      points.push([cx+i*u*r/5, cy+j*v*r/5]);
    }
  }
  return hull(points);
}

function signedDistance(point, polygon) {
  let dist = Infinity, inside = true;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i], b = polygon[(i+1) % polygon.length];
    const dx = b[0]-a[0], dy = b[1]-a[1], x = point[0]-a[0], y = point[1]-a[1];
    const t = Math.max(0, Math.min(1, (x*dx + y*dy) / (dx*dx + dy*dy)));
    dist = Math.min(dist, Math.hypot(x-t*dx, y-t*dy));
    if (turn(a,b,point) < 0) inside = false;
  }
  return inside ? dist : -dist;
}

// Distance between two convex sets equals the distance from the origin to
// their difference. A contained origin means a collision, including nesting.
function gap(a, b) {
  const difference = hull(a.flatMap(([x,y]) => b.map(([u,v]) => [x-u,y-v])));
  return -signedDistance([0,0], difference);
}

// Chords retain 37/50 of each corner square. Thus 25 times section area
// is 25*w*h - 26*r*r. Integrate each linearly varying foot dimension
// symbolically: the mean square along a ramp is (a*a + a*b + b*b)/3.
const area25 = (w,h,r) => 25*w*h - 26*r*r;
function volumeShare(bin) {
  const [cols,rows] = bin.grid;
  const foot = [[0,3540,70], [80,3700,150], [260,3700,150], [475,4130,365]];
  let footVolume = 0;
  const sumSquares = (a,b) => a*a+a*b+b*b;
  for (let i=1; i<foot.length; i++) {
    const [z,a,r] = foot[i-1], [top,b,s] = foot[i];
    footVolume += (top-z) * (25*sumSquares(a,b)-26*sumSquares(r,s));
  }
  const solid = BigInt(footVolume*cols*rows +
    3*area25(4200*cols-50, 4200*rows-50, 375)*(700*bin.height-475));
  const removed = BigInt(bin.pockets.reduce((acc,p) =>
    acc + 3*area25(10*p.width,10*p.length,10*p.radius)*10*p.depth, 0));
  return { solid, removed };
}

function equivalent(a,b) {
  if (a.height !== b.height || a.pockets.length !== b.pockets.length) return false;
  const centers = bin => bin.pockets.map(p => [
    2*p.x+p.width-(420*bin.grid[0]-5), 2*p.y+p.length-(420*bin.grid[1]-5),
    p.width,p.length,p.radius,p.depth,
  ]);
  const key = parts => parts.map(p => JSON.stringify(p)).sort().join('|');
  const target = key(centers(b));
  for (const mirror of [1,-1]) {
    let parts = centers(a).map(([x,y,...rest]) => [mirror*x,y,...rest]);
    let [cols,rows] = a.grid;
    for (let rotation=0; rotation<4; rotation++) {
      if (cols===b.grid[0] && rows===b.grid[1] && key(parts)===target) return true;
      parts = parts.map(([x,y,w,h,...rest]) => [-y,x,h,w,...rest]);
      [cols,rows] = [rows,cols];
    }
  }
  return false;
}

function reference(bin, spec, merged=[]) {
  const [cols,rows] = spec.grid;
  const within = (v,lo,hi) => Number.isInteger(v) && v>=lo && v<=hi;
  if (bin.grid[0]!==cols || bin.grid[1]!==rows || !within(bin.height,...spec.height) ||
      !within(bin.pockets.length,...spec.pockets)) return false;
  const w=420*cols-5, h=420*rows-5;
  const body = outline(0,0,10*w,10*h,375), rings = [];
  const min = spec.minWall*10 - 1e-8; // rounding tolerance below one nanometre
  for (const p of bin.pockets) {
    if (!within(p.x,0,w) || !within(p.y,0,h) || !within(p.width,spec.minWidth,w) ||
        !within(p.length,spec.minWidth,h) || !within(p.radius,0,Math.floor(Math.min(p.width,p.length)/2)) ||
        !within(p.depth,spec.minDepth,560) || 10*(p.depth+spec.minFloor)+475>700*bin.height) return false;
    const ring = outline(...[p.x,p.y,p.width,p.length,p.radius].map(n=>10*n));
    if (ring.some(v=>signedDistance(v,body)<min) || rings.some(r=>gap(ring,r)<min)) return false;
    rings.push(ring);
  }
  const { solid, removed } = volumeShare(bin);
  return 100n*removed >= BigInt(spec.minVolumePercent)*solid && !merged.some(b=>equivalent(b,bin));
}

const run = (bin, spec=brief, merged=[]) => checkBin(JSON.stringify(bin), {
  expectedId: bin.id, spec, existing: new Map(merged.map(b=>[fingerprint(b),b.id])),
});

test('independent convex-distance and analytical-volume judge on generated layouts', t => {
  let state=0x8fa437b1;
  const integer = (lo,hi) => {
    state = (Math.imul(state,1664525)+1013904223) >>> 0;
    return lo+Math.floor((hi-lo+1)*state/2**32);
  };
  let accepted=0, rejected=0;
  const seen = new Set();
  for (let i=0; i<1400; i++) {
    const grid=[integer(1,3),integer(1,2)], nx=integer(1,grid[0]+1), ny=integer(1,2);
    const height=integer(2,8), wall=integer(15,32), floor=integer(15,40);
    const cw=(grid[0]*420-5)/nx, ch=(grid[1]*420-5)/ny;
    const pockets=[];
    for (let row=0; row<ny; row++) for (let col=0; col<nx; col++) {
      const pad=wall+integer(1,9);
      const w=Math.floor(cw)-2*pad, h=Math.floor(ch)-2*pad;
      pockets.push(cut(Math.floor(col*cw)+pad,Math.floor(row*ch)+pad,w,h,
        integer(0,Math.floor(Math.min(w,h)/2)),integer(30,Math.floor(height*70-47.5-floor))));
    }
    const bin={...sample, grid, height, pockets};
    const spec={ grid, height:[2,8], pockets:[1,8], minWall:wall, minFloor:floor,
      minWidth:60, minDepth:30, minVolumePercent:1 };
    const p=pockets[integer(0,pockets.length-1)];
    switch (i%7) {
      case 0: p.x=wall+integer(-1,1); break;
      case 1: p.radius=Math.floor(Math.min(p.width,p.length)/2)+integer(-1,1); break;
      case 2: p.depth=Math.floor(height*70-47.5-floor)+integer(-1,1); break;
      case 3: if (pockets.length>1) pockets[1].x=pockets[0].x+pockets[0].width+wall+integer(-2,2); break;
      case 4: p.width=spec.minWidth+integer(-1,1); break;
      case 5: if (pockets.length>1) Object.assign(pockets[1],pockets[0]); break;
    }
    const {solid,removed}=volumeShare(bin);
    spec.minVolumePercent=Math.max(1,Math.min(90, Number(100n*removed/solid)+integer(-2,1)));
    const merged=i%13===0 ? [{ ...bin, id:'b003', pockets:pockets.toReversed() }] : [];
    const expected=reference(bin,spec,merged), actual=run(bin,spec,merged);
    assert.equal(actual.ok,expected,'case '+i+' '+JSON.stringify({bin,spec,reason:actual.reason}));
    if (expected) {
      accepted++;
      assert.equal(actual.stats.shareTenths, Number(1000n*removed/solid));
    } else rejected++;
    seen.add(JSON.stringify(bin));
  }
  assert.equal(seen.size,1400);
  assert.ok(accepted>250 && rejected>250);
  t.diagnostic(accepted+' accepted, '+rejected+' rejected');
});

test('every required field, text boundary, integer spelling and document envelope', () => {
  const raw=JSON.stringify(sample);
  const verify=text=>checkBin(text, {expectedId:sample.id,spec:brief});
  for (const key of Object.keys(sample)) {
    const bin=structuredClone(sample);
    delete bin[key];
    assert.match(verify(JSON.stringify(bin)).reason, /missing/);
  }
  for (const key of Object.keys(sample.pockets[0])) {
    const bin=structuredClone(sample);
    delete bin.pockets[0][key];
    assert.match(run(bin).reason, /missing/);
  }
  for (const [field,max] of [['title',64],['holds',100]]) {
    for (const value of ['Z', 'a'.repeat(max), "Z9 (a-b), c's", 'a  b']) {
      assert.equal(run({...sample,[field]:value}).ok,true);
    }
    for (const value of ['', 'a'.repeat(max+1), '99()', ' name','name ','a\nb','a/b','a.b','é',null,0]) {
      assert.match(run({...sample,[field]:value}).reason,new RegExp(field));
    }
  }
  for (const id of ['b000','b034','B004','b04','b004 ','b033',42]) {
    assert.match(verify(JSON.stringify({...sample,id})).reason,/id must equal/);
  }
  for (const token of ['+2','02','-0','-2','2.0','2e0','2E+0','10000','"2"','null','true']) {
    assert.equal(verify(raw.replace('"height":2','"height":'+token)).ok,false,token);
  }
  for (const token of ['0','9999']) {
    assert.match(verify(raw.replace('"height":2','"height":'+token)).reason,/height must be/);
  }
  for (const key of ['prototype','constructor','__proto__']) {
    assert.match(verify(raw.replace('"title":','"'+key+'":0,"title":')).reason,/forbidden/);
  }
  const duplicate=String.raw`"\u0078":0,"x":`;
  assert.match(verify(raw.replace('"x":',duplicate)).reason,/duplicate/);
  for (const text of ['', 'null', raw.slice(0,-1), raw+'{}',raw.replace('"x":','"z":'),
    raw.replace('"grid":[1,1]','"grid":[[1],1]'),raw.replace('"x":29','"x":[]'),
    '\uFEFF'+raw, raw+'\u0000', raw+'\u00a0', '['.repeat(2048)+']'.repeat(2048)]) {
    assert.equal(verify(text).ok,false);
  }
  for (const text of [' \t\n\r'+raw, raw.padEnd(4095), raw.padEnd(4096),
    raw.replace('"title"',String.raw`"ti\u0074le"`)]) assert.equal(verify(text).ok,true);
  assert.match(verify(raw.padEnd(4097)).reason,/too large/);
});

test('coordinate, radius, count, floor and volume limits on both sides', () => {
  // Relax the percentage only here to isolate the other individual limits.
  const spec={...brief,minVolumePercent:1};
  const change=(props, base=cut(55,57,300,298,0,65))=>({...sample,pockets:[{...base,...props}]});
  const accept=(bin,s=spec)=>{
    assert.equal(reference(bin,s),true);
    const result=run(bin,s);
    assert.equal(result.ok,true,result.reason);
  };
  const reject=(bin,reason,s=spec)=>assert.match(run(bin,s).reason,reason);
  for (const [name,capacity] of [['x',415],['y',415]]) {
    reject(change({[name]:-1}),/integer/);
    for (const n of [0,capacity]) reject(change({[name]:n}),/outer wall/);
    reject(change({[name]:capacity+1}),new RegExp(name+' must be'));
    accept(change({[name]:18}));
    reject(change({[name]:17}),/outer wall/);
    const farLimit=capacity-18-(name==='x' ? 300 : 298);
    accept(change({[name]:farLimit}));
    reject(change({[name]:farLimit+1}),/outer wall/);
  }
  for (const key of ['width','length']) {
    accept(change({[key]:100}));
    reject(change({[key]:99}),new RegExp(key));
    reject(change({[key]:415}),/outer wall/);
    reject(change({[key]:416}),new RegExp(key));
  }
  for (const size of [199,200]) {
    accept(change({width:size,radius:0}));
    accept(change({width:size,radius:Math.floor(size/2)}));
    reject(change({width:size,radius:1+Math.floor(size/2)}),/radius/);
  }
  accept(change({depth:55}));
  reject(change({depth:54}),/depth/);
  accept(change({depth:72}));
  reject(change({depth:73}),/floor/); // Platform is at a half-tenth.
  reject(change({depth:560}),/floor/);
  reject(change({depth:561}),/depth/);
  for (const height of [2,3]) accept({...sample,height});
  for (const height of [1,4]) reject({...sample,height},/height/);
  for (const grid of [[],[1],[1,1,1],[0,1],[4,1],[1,3],[2,1],[1,'1']]) {
    reject({...sample,grid},/grid/);
  }
  const eight=Array.from({length:8},(_,i)=>cut(35+300*(i%4),35+400*Math.floor(i/4),240,300,50,170));
  const dense={...sample,grid:[3,2],pockets:eight,height:4};
  const many={...spec,grid:[3,2],height:[4,6],pockets:[4,8]};
  for (const n of [4,8]) accept({...dense,pockets:eight.slice(0,n)},many);
  for (const pockets of [[],eight.slice(0,3),[...eight,eight[0]]]) reject({...dense,pockets},/pockets must/,many);
  for (const bin of [sample, dense]) {
    const {removed,solid}=volumeShare(bin);
    const share=Number(100n*removed/solid);
    const limits={...(bin===dense ? many : spec),minVolumePercent:share};
    accept(bin,limits);
    reject(bin,/volume/,{...limits,minVolumePercent:share+1});
  }
});

test('actual seed copies in all orientations, with independent centered-coordinate comparison', () => {
  for (let n=1; n<=3; n++) {
    const source=seed(n), id=['b004','b014','b024'][n-1], spec=read('desk/items/'+id+'.json').spec;
    for (const reflected of [false,true]) {
      let bin={...source, id, title:'Parts tray', holds:'Parts', pockets:source.pockets.toReversed()};
      if (reflected) bin={...bin,pockets:bin.pockets.map(p=>({...p,x:420*bin.grid[0]-5-p.x-p.width}))};
      for (let rot=0; rot<4; rot++) {
        assert.equal(equivalent(bin,source),true);
        assert.equal(fingerprint(bin),fingerprint(source));
        const result=run(bin,spec,[source]);
        assert.equal(result.ok,false);
        if (bin.grid[0]===spec.grid[0] && bin.grid[1]===spec.grid[1]) assert.match(result.reason,/copy/);
        else assert.match(result.reason,/grid/);
        const h=420*bin.grid[1]-5;
        bin={...bin,grid:bin.grid.toReversed(),pockets:bin.pockets.map(p=>({
          ...p,x:h-p.y-p.length,y:p.x,width:p.length,length:p.width,
        }))};
      }
    }
  }
});

test('bounded CLI reads of full-size catalogue, invalid bytes and oversized regular files', t => {
  const dir=mkdtempSync(join(tmpdir(),'bin-budget-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const base=join(dir,'base'), file=join(dir,'b033.json');
  mkdirSync(base);
  const pad=bin=>JSON.stringify(bin).padEnd(4096);
  for (const bin of [seed(1),seed(2),seed(3),...planItems().slice(0,-1).map(p=>p.witness)]) {
    writeFileSync(join(base,bin.id+'.json'),pad(bin));
  }
  const dense={
    ...sample,id:'b033',grid:[3,2],height:6,
    pockets:[cut(26,29,880,370,95,345),cut(933,29,290,370,56,286),
      ...Array.from({length:6},(_,i)=>cut(26+i*202,426,176,380,45+i,338))],
  };
  assert.ok(reference(dense,read('desk/items/b033.json').spec));
  const cli=fileURLToPath(new URL('../tools/desk-check/bin.mjs',import.meta.url));
  const times=[];
  function check(status, message, label) {
    const start=performance.now();
    const result=spawnSync(process.execPath,[cli,file,'--existing',base],{
      encoding:'utf8',timeout:20000,env:{PATH:process.env.PATH},
    });
    const duration=performance.now()-start;
    assert.ifError(result.error);
    assert.equal(result.signal,null);
    assert.equal(result.status,status,result.stdout+result.stderr);
    assert.match(result.stdout,message);
    times.push(label+' '+Math.round(duration)+' ms');
  }
  writeFileSync(file,pad(dense));
  for (let i=0; i<3; i++) check(0,/^ACCEPTED: b033 .*8 pockets/,'full catalogue');
  for (const [label,bytes,reason] of [
    ['truncated UTF-8', Buffer.from([0xe2,0x82]), /UTF-8/],
    ['UTF-8 BOM', Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),Buffer.from('{}')]), /byte order mark/],
    ['embedded NUL',Buffer.from('{\0}'),/NUL/],
    ['depth limit','['.repeat(2048)+']'.repeat(2048),/nesting/],
    ['byte limit',' '.repeat(4097),/too large/],
  ]) {
    writeFileSync(file,bytes);
    check(1,reason,label);
  }
  truncateSync(file,64*1024*1024);
  check(1,/^REJECTED: too large/,'64 MiB sparse file');
  t.diagnostic(times.join(', '));
});

test('actual b004 target distinguishes shares within five millionths of a percentage point', () => {
  for (const [w,h,r,d,expected] of [[297,340,12,56,true],[263,324,30,67,false]]) {
    const bin = {...sample,pockets:[cut(35,35,w,h,r,d)]};
    const {solid,removed} = volumeShare(bin);
    const delta = 100n*removed-25n*solid;
    assert.ok(delta !== 0n && (delta<0n ? -delta : delta)*200000n < solid);
    assert.equal(reference(bin,brief),expected);
    const result = run(bin);
    assert.equal(result.ok,expected);
    if (expected) assert.equal(result.stats.shareTenths,250);
    else assert.match(result.reason,/24\.9%/);
  }
  // With these integer units every pocket contributes a multiple of 3000
  // to removed. No shipped target is exactly representable at a legal height.
  const briefs=[...Object.values(read('desk/seeds.json')),...planItems().map(p=>p.item)];
  for (const {spec} of briefs) {
    for (let height=spec.height[0]; height<=spec.height[1]; height++) {
      const {solid}=volumeShare({grid:spec.grid,height,pockets:[]});
      assert.notEqual((BigInt(spec.minVolumePercent)*solid)%300000n,0n);
    }
  }
});

test('geometrically distinct bins can use the shortest legal descriptions', () => {
  const source=seed(1);
  const original={...source,id:'b004',title:'A',holds:'B'};
  assert.match(run(original,brief,[source]).reason,/copy/);
  const distinct={...original,pockets:source.pockets.map(p=>({...p,x:p.x+1}))};
  assert.equal(equivalent(source,distinct),false);
  assert.equal(run(distinct,brief,[source]).ok,true);
});

test('each checked-in item admits every named pocket count at both height endpoints', () => {
  for (const {id} of planItems()) {
    const spec=read('desk/items/'+id+'.json').spec;
    const [cols,rows]=spec.grid;
    for (let count=spec.pockets[0]; count<=spec.pockets[1]; count++) {
      for (const height of spec.height) {
        const pockets=[];
        let remaining=count;
        for (let row=0; row<rows; row++) {
          const across=Math.ceil(remaining/(rows-row));
          const w=(420*cols-5)/across, h=(420*rows-5)/rows;
          for (let col=0; col<across; col++) {
            const wall=spec.minWall;
            pockets.push(cut(Math.ceil(col*w)+wall,Math.ceil(row*h)+wall,
              Math.floor(w)-2*wall,Math.floor(h)-2*wall,38,Math.floor(height*70-47.5-spec.minFloor)));
          }
          remaining-=across;
        }
        const bin={...sample,id,grid:spec.grid,height,pockets};
        assert.ok(reference(bin,spec),id+' '+count+' pockets at '+height+' units');
        const {quality, ...geometry} = spec;
        const actual=run(bin,geometry);
        assert.equal(actual.ok,true,actual.reason);
      }
    }
  }
});
