import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as gallery from '../src/gallery.js';
import { readFileSync } from 'node:fs';

test('a shared piece link keeps the nested site path, replacing any previous fragment', () => {
  assert.equal(typeof gallery.pieceUrl, 'function');
  assert.equal(gallery.pieceUrl('b002', 'https://example.org/bin-library/#catalogue'), 'https://example.org/bin-library/#b002');
});

test('returning to the unfragmented catalogue restores the default inspection', () => {
  const older = { id: 'b001' };
  const newest = { id: 'b002' };
  const entries = [older, newest];
  const chosen = gallery.inspectionEntry('#b001', entries, newest);
  assert.equal(chosen, older);
  assert.equal(gallery.inspectionEntry('', entries, chosen), newest);
  assert.equal(gallery.inspectionEntry('#catalogue', entries, chosen), older);
  assert.equal(gallery.inspectionEntry('#bench', entries, chosen), older);
  assert.equal(gallery.inspectionEntry('#collection', entries, chosen), null);
});

test('collectionOrder and splitCollection lead with newest current showcase and group early pieces', () => {
  const sample = [
    { id: 'b001', tier: 'starter', floor: 'early', publication_order: 1 },
    { id: 'b002', tier: 'standard', floor: 'early', publication_order: 1 },
    { id: 'b003', tier: 'showcase', floor: 'early', publication_order: 1 },
    { id: 'b004', tier: 'starter', floor: 'early', publication_order: 3 },
    { id: 'b005', tier: 'starter', floor: 'early', publication_order: 4 },
    { id: 'b006', tier: 'starter', floor: 'early', publication_order: 5 },
    { id: 'b015', tier: 'standard', floor: 'current', publication_order: 7 },
    { id: 'b022', tier: 'standard', floor: 'current', publication_order: 6 },
    { id: 'b028', tier: 'showcase', floor: 'current', publication_order: 8 },
  ];
  const ordered = gallery.collectionOrder(sample);
  assert.deepEqual(ordered.map(e => e.id), ['b028', 'b015', 'b022', 'b003', 'b002', 'b006', 'b005', 'b004', 'b001']);
  const { current, early } = gallery.splitCollection(sample);
  assert.deepEqual(current.map(e => e.id), ['b028', 'b015', 'b022']);
  assert.deepEqual(early.map(e => e.id), ['b003', 'b002', 'b006', 'b005', 'b004', 'b001']);
  // Default inspection selects newest current showcase, even ahead of an early showcase.
  assert.equal(gallery.inspectionEntry('', ordered, null)?.id, 'b028');
  assert.equal(gallery.inspectionEntry('', sample, null)?.id, 'b028');
  // A removed previous entry is never retained on non-piece hashes.
  const removed = { id: 'b004', tier: 'starter', floor: 'early', publication_order: 3 };
  const remaining = ordered.filter(e => e.id !== 'b004');
  assert.equal(gallery.inspectionEntry('#catalogue', remaining, removed)?.id, 'b028');
});

test('the catalogue supplies an illustration for shared links within its image budget', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const image = html.match(/property="og:image" content="(\.\/src\/[^"#]+)"/);
  assert.ok(image, 'relative social preview image');
  const bytes = readFileSync(new URL('../' + image[1], import.meta.url));
  assert.ok(bytes.length > 0 && bytes.length <= 200000);
});
