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

test('the catalogue supplies an illustration for shared links within its image budget', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const image = html.match(/property="og:image" content="(\.\/src\/[^"#]+)"/);
  assert.ok(image, 'relative social preview image');
  const bytes = readFileSync(new URL('../' + image[1], import.meta.url));
  assert.ok(bytes.length > 0 && bytes.length <= 200000);
});
