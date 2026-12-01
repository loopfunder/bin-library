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

const cut = (x,y,width,length,depth,radius) => ({ x,y,width,length,depth,radius });

export function planItems() {
  return tasks.flatMap((titles,tier) => titles.map((holds,i) => {
    const id = slotId(4+10*tier+i);
    const grid = [[1,1],[2,1],[3,2]][tier];
    const height = [[2,3],[3,4],[4,6]][tier];
    const pockets = [[1,1],[2,3],[4,8]][tier];
    const [minWall,minFloor,minWidth,minDepth] = [[18,20,100,55],[22,22,100,65],[25,25,100,80]][tier];
    const minVolumePercent = [25,30,41][tier]+i;
    const spec = { grid,height,pockets,minWall,minFloor,minWidth,minDepth,minVolumePercent };
    const item = {
      item_id: id,
      check_kind: 'auto',
      depends_on: [],
      title: holds + ' drawer slot',
      brief: `Design a ${grid.join(' by ')} bin for ${holds.toLowerCase()}. Pick pocket sizes and depths that suit the contents, allowing room to lift them out. Follow docs/FORMAT.md.`,
      acceptance: `${pockets[0] === pockets[1] ? pockets[0] : pockets.join(' to ')} top-open pockets, height ${height.join(' to ')} units, walls at least ${minWall/10} mm and floor at least ${minFloor/10} mm above the feet. Each pocket at least ${minWidth/10} mm wide and long and ${minDepth/10} mm deep. At least ${minVolumePercent}% of uncut volume in pockets, and original geometry.`,
      points: 10*(tier+1),
      slot_path: `bins/${id}.json`,
      spec,
    };
    const examples = [
      () => [cut(29,28,352+i,356,70,38+2*i)],
      () => [cut(28,32,355+i,346,136,22+3*i),cut(424,29,378,356,130+i,58)],
      () => [cut(32,34,565+i,355,204,42),cut(631,37,584,354,197+i,52),
             cut(33,426,565,366,192+i,37+3*i),cut(630,424,586,370,202,66)],
    ];
    const witness = { id, title: holds + ' bin', holds, grid, height:height[0], pockets:examples[tier]() };
    return { id,item,witness };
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
