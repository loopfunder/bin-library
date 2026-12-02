import assert from 'node:assert/strict';
import { test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { evaluateGate } from '../tools/desk-check/gate.mjs';
import { loadProject } from '../tools/desk-check/lib/common.mjs';
import { planItems } from '../tools/desk-check/make-items.mjs';

const dir = new URL('../tools/desk-check/',import.meta.url);
const node = (script,args) => spawnSync(process.execPath,[new URL(script,dir).pathname,...args],
  { encoding:'utf8', env:{ PATH:process.env.PATH } });
const plan = planItems()[0];
const accepted = JSON.parse(readFileSync(new URL('../bins/b004.json',import.meta.url)));
const seed = readFileSync(new URL('../bins/b001.json',import.meta.url));
const project = loadProject(new URL('../desk/project.json',import.meta.url));

test('actual project gate, check and final enforce accepted adds, desk removals and failed copies', () => {
  const root = mkdtempSync(join(tmpdir(),'bin-check-'));
  const base = join(root,'base');
  const scratch = join(root,'scratch');
  const gatePath = join(scratch,'gate.json');
  const submission = join(scratch,'submission.json');
  mkdirSync(base);
  mkdirSync(scratch);
  writeFileSync(join(base,'b001.json'),seed);
  const bin = existing => node('bin.mjs',['--gate',gatePath,'--out',scratch,...(existing ? ['--existing',existing] : [])]);
  const final = () => node('final.mjs',['--stage','bin','--out',scratch]);
  try {
    const bytes = Buffer.from(JSON.stringify(accepted));
    const gate = evaluateGate({ project,title:plan.id,nameStatus:`A\0${plan.item.slot_path}\0`,
      git:{ entryAt:()=>({mode:'100644',type:'blob',oid:'fixture'}),existsOnBase:()=>false,size:()=>bytes.length,read:()=>bytes } });
    assert.equal(gate.ok,true,gate.reason);
    writeFileSync(gatePath,JSON.stringify({kind:gate.kind,path:gate.path,item_id:gate.itemId,file:'submission.json'}));
    writeFileSync(submission,gate.bytes);
    const passed = bin(base);
    assert.equal(passed.status,0,passed.stdout+passed.stderr);
    assert.match(passed.stdout,/ACCEPTED: b004 .*pocket volume/);
    assert.equal(final().status,0);
    const wrongStage = node('final.mjs',['--stage','gate','--out',scratch]);
    assert.equal(wrongStage.status,1);
    for (const [data,message] of [
      [{ ...accepted,spec:{minWall:0} },/unknown field/],
      [{ ...accepted,pockets:[{...accepted.pockets[0],depth:55,width:130,length:130,radius:25}] },/pocket volume/],
      [{ ...JSON.parse(seed), id:plan.id, title:'Renamed bin' },/copy of b001/],
    ]) {
      writeFileSync(submission,JSON.stringify(data));
      assert.match(bin(base).stdout,message);
      assert.equal(final().status,1);
    }
    writeFileSync(submission,bytes);
    assert.match(bin().stdout,/missing --existing/);
    assert.equal(bin(join(root,'missing')).status,1);
    const other = join(base,'b002.json');
    writeFileSync(other,'{}');
    assert.match(bin(base).stdout,/merged b002 is invalid/);
    rmSync(other);
    symlinkSync(submission,other);
    assert.match(bin(base).stdout,/cannot read merged b002/);
    rmSync(other);
    for (const [hostile,message] of [
      [Buffer.from([0xc0,0xaf]),/UTF-8/],
      [Buffer.concat([Buffer.from([0xef,0xbb,0xbf]),bytes]),/byte order mark/],
      [Buffer.concat([bytes,Buffer.from([0])]),/NUL/],
      [Buffer.alloc(4097,32),/too large to verify/],
    ]) {
      writeFileSync(submission,hostile);
      const result = bin(base);
      assert.equal(result.status,1);
      assert.match(result.stdout,message);
      assert.equal(final().status,1);
    }
    const facts = { authorId:String(project.desk_bot_id),baseRepo:'loopfunder/bin-library',
      headRepo:'loopfunder/bin-library',headRef:'desk/remove-b001-deadbeef' };
    const removed = evaluateGate({ project,pr:facts,nameStatus:'D\0bins/b001.json\0',
      git:{existsOnBase:()=>true,entryAt:()=>null} });
    assert.equal(removed.ok,true,removed.reason);
    rmSync(submission);
    writeFileSync(gatePath,JSON.stringify({kind:removed.kind,path:removed.path,item_id:removed.itemId}));
    assert.match(bin().stdout,/ACCEPTED: b001 \(desk removal\)/);
    assert.equal(final().status,0);
  } finally {
    rmSync(root,{recursive:true,force:true});
  }
});

test('final requires a named stage and an assigned item on an accepted verdict', t => {
  const root = mkdtempSync(join(tmpdir(),'bin-final-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  for (const [stage, item, args] of [
    [undefined,'b004',[]],
    ['bin',undefined,['--stage','bin']],
    ['bin','b207',['--stage','bin']],
  ]) {
    writeFileSync(join(root,'verdict.json'),JSON.stringify({accepted:true,stage,item_id:item}));
    const result=node('final.mjs',['--out',root,...args]);
    assert.equal(result.status,1);
    assert.match(result.stdout,/^REJECTED:/);
  }
});
