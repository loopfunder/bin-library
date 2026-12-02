#!/usr/bin/env node
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { slotId } from './bin.mjs';

const tasks = [
  ['Small washers','Cable clips','Sewing buttons','Earplug pairs','Seed envelopes','Mini erasers','Spare key rings','Paper clips','Guitar picks','Bobbin clips'],
  ['Driver bits and sockets','Sewing clips and chalk','Connector housings and caps','Hex keys and spare screws','Crimp terminals and ferrules','Zipper slides and stops','Cable ties and anchors','Pencil leads and sharpeners','Brush tips and nibs','Measuring spoons and clips'],
  ['Electronics repair assortments','Precision tool tips and shanks','Thread adapters and seals','Miniature assembly hardware','Bicycle repair fittings','Watch repair supplies','Mechanical keyboard hardware','Model making fasteners','Robotics bench connectors','Letterpress spacing pieces'],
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
const tierNames = ['starter','standard','showcase'];
const levels = [[1,60,100,0,4],[2,60,150,20,5],[4,75,220,45,6]];

// The drawing shows the commissioned footprint. Only accepted bins get cut plans.
function briefPreview(id, holds, tier, spec) {
  const [cols, rows] = spec.grid;
  const cells = [];
  const side = 26;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      cells.push(`<rect x="${110 + (col-cols/2)*side}" y="${62 + (row-rows/2)*side}" width="26" height="26" rx="2"/>`);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="220" height="140" viewBox="0 0 220 140" role="img">
<title>${holds} · ${id} commissioned footprint</title>
<rect width="220" height="140" fill="#eff0e3"/>
<g font-family="monospace" font-size="11" fill="#304a3e"><text x="10" y="16">${id.toUpperCase()}</text><text x="210" y="16" text-anchor="end">${tier.toUpperCase()}</text></g>
<g fill="#d0d7c3" stroke="#465547" stroke-dasharray="3 2">${cells.join('')}</g>
<g font-family="sans-serif" text-anchor="middle" fill="#304a3e"><text x="110" y="106" font-size="12">${holds}</text><text x="110" y="126" font-size="11">${cols} × ${rows} cells · ${spec.height.join('–')} height units</text></g></svg>\n`;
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
    return {id,item,preview:briefPreview(id,holds,detail.tier,spec)};
  }));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 2) throw new Error('Usage: node tools/desk-check/make-items.mjs');
  const root = fileURLToPath(new URL('../../',import.meta.url));
  for (const {id,item} of planItems()) {
    writeFileSync(join(root,'desk','items',id+'.json'),JSON.stringify(item,null,2)+'\n');
  }
}
