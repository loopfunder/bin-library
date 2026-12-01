import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { planItems } from '../tools/desk-check/make-items.mjs';

test('every commissioning record reproduces its strictly sized desk detail', () => {
  for (const {item,id} of planItems()) {
    assert.deepEqual(JSON.parse(readFileSync(new URL('../desk/items/'+id+'.json',import.meta.url))),item);
    const {detail} = item;
    assert.deepEqual(Object.keys(detail).sort(), ['effort','needs','preview','summary','tier']);
    assert.deepEqual(Object.keys(detail.effort).sort(), ['minutes','model','why']);
    assert.ok(detail.summary.length >= 20 && detail.summary.length <= 600);
    assert.ok(['starter','standard','showcase'].includes(detail.tier));
    assert.ok(['light','standard','heavy'].includes(detail.effort.model));
    assert.ok(Number.isInteger(detail.effort.minutes) && detail.effort.minutes >= 1 && detail.effort.minutes <= 600);
    assert.ok(detail.effort.why.length <= 200 && !detail.effort.why.includes('\n'));
    assert.equal(detail.preview,'thumbs/slot-'+id+'.svg');
    assert.ok(detail.needs.length >= 1 && detail.needs.length <= 8);
    assert.ok(detail.needs.every(line => line.length > 0 && line.length <= 120 && !line.includes('\n')));
  }
});
