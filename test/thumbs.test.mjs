import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeThumbs } from '../tools/make-thumbs.mjs';
import { planItems } from '../tools/desk-check/make-items.mjs';

test('slot plates show the requested study, switch to the accepted plan and reopen deterministically', t=>{
  const directory = mkdtempSync(join(tmpdir(),'drawer-plates-'));
  t.after(()=>rmSync(directory,{recursive:true,force:true}));
  const plans = planItems();
  const generate = bins=>makeThumbs(bins,plans,{directory});
  const image = id=>readFileSync(join(directory,id+'.svg'),'utf8');
  generate([]);
  const ghosts = plans.map(p=>image('slot-'+p.id));
  assert.equal(new Set(ghosts).size,30);
  const actual = {...plans[0].witness,title:'Washers and shims'};
  generate([actual]);
  assert.equal(image('slot-b004'),image('b004'));
  assert.match(image('b004'),/Washers and shims/);
  makeThumbs([actual],plans,{directory,check:true});
  generate([]);
  assert.equal(readdirSync(directory).length,30);
  assert.deepEqual(plans.map(p=>image('slot-'+p.id)),ghosts);
});
