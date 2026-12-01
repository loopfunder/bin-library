// Dev renderer. Neither the check nor the browser viewer imports this file.
import {mkdtemp, mkdir, copyFile, rm} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import {deskUrl,json} from '../src/workshop-state.js';

const root=fileURLToPath(new URL('../',import.meta.url));
const scratch=join(root,'scratch');
await mkdir(scratch,{recursive:true});
const work=await mkdtemp(join(scratch,'replay-capture-'));
function run(command,args,input) {
  const result=spawnSync(command,args,{cwd:root,input,encoding:'utf8',stdio:['pipe','pipe','inherit']});
  if (result.error || result.status!==0) throw result.error ?? Error(command+' failed');
  return result.stdout.trim();
}
try {
  const [timeline,activity]=await Promise.all([
    json(deskUrl('timeline')).catch(()=>({project:'bin-library',items:[],truncated:true})),
    json(deskUrl('activity')).catch(()=>({cursor:'',events:[],live:[]})),
  ]);
  const count=Number(run('python3',['-B','tools/viewer_browser.py',work],JSON.stringify({timeline,activity})));
  if (!Number.isSafeInteger(count) || count<1) throw Error('No placements to record');
  const rate=Math.max(4,count/40);
  run('ffmpeg',['-v','error','-filter_threads','1','-framerate',String(rate),'-i',join(work,'frame-%05d.png'),'-vf',
    'pad=ceil(iw/2)*2:ceil(ih/2)*2,tpad=stop_mode=clone:stop_duration=1,fps=24',
    '-c:v','libvpx-vp9','-threads','2','-pix_fmt','yuv420p',join(work,'replay.webm')]);
  await mkdir(join(root,'shots'),{recursive:true});
  await copyFile(join(work,'replay.webm'),join(root,'shots/workshop-history.webm'));
  await copyFile(join(work,'poster.jpg'),join(root,'shots/workshop-history.jpg'));
  console.log(count+' transitions rendered to shots/workshop-history.webm and shots/workshop-history.jpg');
} finally {
  await rm(work,{recursive:true,force:true});
}
