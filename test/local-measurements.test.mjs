import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { fingerprint, layoutDistance } from '../tools/desk-check/bin.mjs';
import { tightestLayout } from '../tools/drawer-measurements.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

test('the normal contributor check reports the measured drawer against its brief', t => {
  const fixture = mkdtempSync(join(tmpdir(), 'drawer-measurements-'));
  t.after(() => rmSync(fixture, { recursive: true, force: true }));
  for (const path of ['tools', 'src/geometry.js', 'package.json', 'desk/project.json', 'desk/seeds.json', 'bins/b002.json']) {
    const target = join(fixture, path);
    mkdirSync(dirname(target), { recursive: true });
    cpSync(join(root, path), target, { recursive: true });
  }
  const run = spawnSync(process.execPath, ['tools/desk-check/local.mjs', 'bins/b002.json'],
    { cwd: fixture, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /Pocket volume: 39\.9% \(minimum 30%\)/);
  assert.match(run.stdout, /Top opening: 70% \(minimum 58%\)/);
  assert.match(run.stdout, /Largest radius: 6\.8 mm \(minimum 6 mm\)/);
  assert.match(run.stdout, /Smallest layout margin: .* above minimum .*distance/);
  assert.equal(run.stdout.trim().split('\n').at(-1).startsWith('ACCEPTED: b002'), true);
});

test('margin ranks every comparison by its own floor and includes the format drawing', () => {
  const well = (x, radius) => ({ grid: [1, 1], height: 3,
    pockets: [{ x, y: 30, width: 346, length: 351, radius, depth: 98 }] });
  const subject = well(24, 78);
  const nearer = well(25, 88);
  const stricter = well(26, 93);
  const drawing = well(30, 125);
  const refs = new Map([[fingerprint(nearer), 'b005'], [fingerprint(stricter), 'b028']]);
  refs.minimums = new Map([['b005', 4], ['b028', 6]]);
  const quality = { minDistance: 4 };
  const tightest = tightestLayout(subject, quality, refs, drawing);
  assert.ok(layoutDistance(subject, nearer) < layoutDistance(subject, stricter));
  assert.equal(tightest.label, 'b028');
  assert.ok(Math.abs(tightest.margin - (layoutDistance(subject, stricter) - 6)) < 1e-9);
  assert.ok(tightest.margin < 0);
  assert.equal(tightestLayout(subject, quality, new Map(), subject).label, 'format example');
});
