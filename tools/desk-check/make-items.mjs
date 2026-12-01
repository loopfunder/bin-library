#!/usr/bin/env node
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { slotId } from './bin.mjs';

const tasks = [
  ['Small washers','Cable clips','Sewing buttons','Earplug pairs','Seed envelopes','Mini erasers','Spare key rings','Paper clips','Guitar picks','Bobbin clips'],
  ['Driver bits and sockets','Sewing clips and chalk','Connector housings and caps','Hex keys and spare screws','Crimp terminals and ferrules','Zipper slides and stops','Cable ties and anchors','Pencil leads and sharpeners','Brush tips and nibs','Measuring spoons and clips'],
  ['Electronics repair assortments','Precision tool tips and shanks','Thread adapters and seals','Miniature assembly hardware','Bicycle repair fittings','Watch repair supplies','Mechanical keyboard hardware','Model making fasteners','Robotics bench connectors','Letterpress spacing pieces'],
];

// Each row gives successive bay widths as proportions. Unequal row heights
// let one long tool share the footprint with shorter accessories below it.
const layouts = [
  [[1]], [[1]], [[1]], [[1]], [[1]], [[1]], [[1]], [[1]], [[1]], [[1]],
  [[5,2]], [[4,2,1]], [[1,1],[1]], [[1],[1,3]], [[1,3,2]], [[2,5]], [[1],[2]], [[1,5,1]], [[2,1,3]], [[1],[1,1]],
  [[4,1],[1,3,2]], [[1],[3,2,1,1]], [[2,1,3],[1,2]], [[3,1],[1,1,1,2]], [[1,2,1],[3,1]],
  [[2,1],[1,3],[1,2]], [[5,1,1],[1,1,4]], [[1,1,4],[2,1,2]], [[1,2,3,1],[3,1,1]], [[1],[1,2],[2,1,1]],
];
const notes = [
  "Gather thin shims in a broad scoop. A rounded corner gives a fingertip room to slide under the last washer.",
  "Set the bay width from a clip with its adhesive pad attached. A deep mouth lets the loose clips stand together at the wiring bench.",
  "Size the mouth for a stack of coat buttons. Leave room along the stack for a thumb to lift it out intact.",
  "Lay a pair of foam plugs side by side. Give them a rounded landing that can be swept clean between uses.",
  "Stand folded seed envelopes on edge. Leave enough of the packet exposed to read its label in the drawer.",
  "Nest short erasers in a broad well. A curved end collects crumbs where a brush can reach them.",
  "Stack key rings flat with room to tip one stack upright. The pocket should take split rings without catching their open ends.",
  "Lay paper clips lengthwise with space at the end for a fingertip. A continuous curved wall lets the last clip slide into reach.",
  "Rest a stack of picks on one face. Size the short axis so the pointed tips can be lifted without scattering the stack.",
  "Gather loose bobbin clips by the sewing machine. Leave a curved pickup edge for a clip lying on its side.",
  "Give sockets a deep bay and short driver bits a shallower landing. The difference makes the two sets easy to pick out at the driver station.",
  "Separate dusty tailor’s chalk from the spring clips. Give the chalk a wider bay so a worn triangle can be lifted by its edges.",
  "Sort connector shells apart from their protective caps. Use different floor levels so shallow caps stay within reach.",
  "Lay hex keys along the long edge. A short screw bay keeps fasteners out of the bend in each key.",
  "Reserve one bay for ferrules that are hard to pinch. Put insulated terminals in a deeper pocket so the two sizes stay visible.",
  "Give zipper slides room for their pull tabs. Keep tiny stops in the shallower bay for pickup with tweezers.",
  "Lay short ties straight in one lane. Give adhesive anchors their own bay so backing papers stay together.",
  "Lay lead tubes along the long wall. Keep sharpeners and their loose caps away from the fragile refills.",
  "Protect brush tips in a long pocket. Nibs need a shorter pickup bay where their points stay visible.",
  "Nest measuring spoons in the broad bay. Store clips at a second depth so one can be picked without lifting the spoons.",
  "Arrange test hooks, jumpers and adapter heads around a lead bay. A change of floor level should keep small contacts visible beside coiled wire.",
  "Run long shanks down a continuous lane. Fan the shorter tips into bays sized for their collets and protective caps.",
  "Separate male adapters, sleeves and loose seals by size. Shallow seal pockets should sit beside deeper metal fittings.",
  "Stage an assembly in order from spacers to fasteners. Give loose nuts a shallower floor than the larger brackets.",
  "Give cable ends and ferrules separate pickup bays. A longer pocket takes valve tools while larger housings occupy the deeper cuts.",
  "Keep spring bars away from case clamps. Small pins need shallow access beside deep pockets for the watchmaker’s larger fittings.",
  "Separate switch housings, springs and stabilizer wires. A long wire pocket keeps bent ends from tangling with the loose springs.",
  "Stage model screws by length beside a broad bracket bay. Deep cuts should hold bulk stock while shallow cuts present the next fastener.",
  "Group sensor plugs, power shells and jumper leads by reach. Vary the pockets so cable loops can sit beside loose contacts.",
  "Lay long spacing strips along an uninterrupted edge. Shorter sorts and quads need separate pockets for composing a line.",
];
const starterCuts = [
  [370,282,70,70,2],[300,367,82,135,3],[350,350,150,119,3],[280,373,128,126,3],[370,253,69,117,3],
  [307,315,64,133,3],[370,372,168,132,3],[375,256,99,136,3],[329,366,90,103,3],[372,350,61,128,3],
];
const tierNames = ['starter','standard','showcase'];
const levels = [[1,60,100,0,4],[2,60,150,20,5],[4,75,220,45,6]];

function layout(index, tier, spec) {
  if (tier === 0) {
    const [width,length,radius,depth,height] = starterCuts[index];
    return { height, pockets:[{x:Math.floor((415-width)/2),y:Math.floor((415-length)/2),width,length,radius,depth}] };
  }
  const rows = layouts[index];
  const heights = index === 19 ? [59,41] : index === 27 ? [68,32] : index === 16 ? [65,35] : [[1],[52,48],[33,38,29]][rows.length-1];
  const height = spec.height[index % 3 === 1 ? 1 : 0];
  const deep = Math.floor(height*70-47.5-spec.minFloor);
  const wall = spec.minWall+1;
  const span = spec.grid[0]*420-5, length = spec.grid[1]*420-5;
  let y = wall;
  const pockets = [];
  for (const [r,row] of rows.entries()) {
    const h = Math.floor((length-(rows.length+1)*wall)*heights[r]/heights.reduce((a,b)=>a+b));
    let x = wall;
    for (const [c,weight] of row.entries()) {
      const width = Math.floor((span-(row.length+1)*wall)*weight/row.reduce((a,b)=>a+b));
      const radius = Math.min(Math.floor(Math.min(width,h)/2), index === 17 ? 140 : (r+c)%2 ? 24 : 80 + index%4*7);
      const depth = deep - (pockets.length === 1 ? (tier===2 ? 54 : 29) : (r+c)%3*4);
      pockets.push({x,y,width,length:h,radius,depth});
      x += width+wall;
    }
    y += h+wall;
  }
  return {height,pockets};
}

export function planItems() {
  return tasks.flatMap((titles,tier) => titles.map((holds,i) => {
    const index = 10*tier+i, id = slotId(4+index);
    const grid = [[1,1],[2,1],[3,2]][tier];
    const height = [[2,3],[3,4],[4,6]][tier];
    const pockets = [[1,1],[2,3],[4,8]][tier];
    const [minWall,minFloor,minWidth,minDepth] = [[18,20,100,55],[22,22,100,65],[25,25,100,80]][tier];
    const minVolumePercent = [25,30,41][tier]+i;
    const [minPockets,minRadius,minAreaRatio,minDepthSpread,minDistance] = levels[tier];
    const minOpeningPercent = [50,58,64][tier];
    const quality = {minPockets,minRadius,minAreaRatio,minDepthSpread,minDistance,minOpeningPercent};
    const spec = { grid,height,pockets,minWall,minFloor,minWidth,minDepth,minVolumePercent,quality };
    const needs = [
      `Use a ${grid.join(' × ')} grid, ${height.join('–')} height units and ${pockets[0]===pockets[1] ? 'one open pocket' : pockets.join('–')+' open pockets'}.`,
      `Allow ${minWall/10} mm walls and ${minFloor/10} mm of floor above the feet.`,
      `Give every cut at least ${minWidth/10} mm in both directions and ${minDepth/10} mm depth.`,
      `Remove at least ${minVolumePercent}% of the uncut volume. Round at least one corner to ${minRadius/10} mm radius or more.`,
      `Open at least ${minOpeningPercent}% of the top surface, measured inside the curved outlines.`,
      ...(tier ? [`Largest opening rectangle at least ${minAreaRatio/100}× the smallest. Depths must span at least ${minDepthSpread/10} mm.`] : []),
      `Clear every existing layout by at least ${minDistance} distance points.`,
    ];
    const detail = {summary:notes[index],tier:tierNames[tier],effort:{
      minutes:[8,18,35][tier],model:['light','standard','heavy'][tier],
      why:['Size the single cut, then check its radius, volume and distance from nearby wells.',
           'Balance pickup depth and divider placement while fitting two kinds of parts.',
           'Lay out several tool families and iterate on wall clearance, depth spread and usable volume.'][tier],
    },preview:`thumbs/slot-${id}.svg`,needs};
    const item = {item_id:id,check_kind:'auto',depends_on:[],title: holds+' drawer slot',
      brief:detail.summary+' '+needs.join(' ')+' See docs/QUALITY.md.',acceptance:needs.join(' '),
      points:[1,3,6][tier],slot_path:`bins/${id}.json`,spec,detail};
    const witness = {id,title:holds+' bin',holds,grid,...layout(index,tier,spec)};
    return {id,item,witness};
  }));
}

function main() {
  const root = fileURLToPath(new URL('../../',import.meta.url));
  const saveWitnesses = process.argv.includes('--witnesses');
  const output = join(root,'witnesses');
  if (saveWitnesses) mkdirSync(output,{ recursive:true });
  for (const { id,item,witness } of planItems()) {
    writeFileSync(join(root,'desk','items',id+'.json'),JSON.stringify(item,null,2)+'\n');
    if (saveWitnesses) writeFileSync(join(output,id+'.json'),JSON.stringify(witness,null,2)+'\n');
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
