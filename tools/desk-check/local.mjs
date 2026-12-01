#!/usr/bin/env node
import { lstatSync, realpathSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { finish, isProtected, isSafePath, loadProject, matchSlot } from './lib/common.mjs';
import { checkFile, verdictFor } from './bin.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

function main() {
  if (process.argv.length !== 3) {
    console.log('usage: node tools/desk-check/local.mjs bins/b004.json');
    return 2;
  }
  let verdict;
  try {
    const file = resolve(process.argv[2]);
    if (!lstatSync(file).isFile()) throw new Error('the submission must be a regular file');
    const actual = join(realpathSync(dirname(file)),file.split(sep).at(-1));
    const path = relative(realpathSync(ROOT), actual).split(sep).join('/');
    const project = loadProject(join(ROOT,'desk','project.json'));
    const match = matchSlot(project, path);
    if (isSafePath(path) || isProtected(project,path) || !match) throw new Error('put the file at its assigned path, such as bins/b004.json');
    console.log(`Slot: ${path} · Pull request title: ${match.itemId}`);
    verdict = verdictFor(checkFile(actual, match.itemId, join(ROOT,'bins'), actual), match.itemId);
  } catch (error) {
    verdict = { accepted:false, reason: error.message };
  }
  return finish(null,verdict);
}

process.exitCode = main();
