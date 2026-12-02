import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verifyStock } from '../tools/stock-fit.mjs';

// A bench-gauge coupon with two adjacent stacks. These are isolated pocket
// cross sections in tenths of a millimetre, without a drawer body or slot ID.
const coupon = { name:'test coupon', size:[12,4,2], pack:[2,1,3], mode:'tip', lip:4 };
const opening = { x:0, y:0, width:300, length:70, radius:0, depth:100 };
function check(bay = {}, cut = {}) {
  return verifyStock({ bays:[{...coupon,...bay}], order:[] }, {pockets:[{...opening,...cut}]});
}

test('each stack gets the oriented stock envelope and its own pickup clearance', () => {
  assert.equal(check(), null);
  for (const cut of [{width:299}, {length:69}, {radius:15}]) {
    assert.match(check({},cut), /opening|clearance/);
  }
  for (const bay of [
    {size:[4,12,2]}, {size:[13,4,2]}, {pack:[3,1,3]}, {pack:[2,2,3]},
    {mode:'end'}, {mode:'pinch'}, {mode:'scoop'},
  ]) assert.match(check(bay), /opening|clearance/);
});

test('the full stack and lip fit at the lower limit and the last piece remains reachable at the upper limit', () => {
  assert.equal(check({}, {depth:100}), null);
  for (const bay of [{lip:5}, {pack:[2,1,4]}, {size:[12,4,3]}]) {
    assert.match(check(bay), /stack|lip/);
  }
  assert.match(check({}, {depth:99}), /stack|lip/);
  assert.equal(check({}, {depth:250}), null);
  assert.match(check({}, {depth:251}), /reach/);
});

test('each station needs a distinct pocket in the commissioned spatial order', () => {
  const bays = Array.from({length:3}, (_,i)=>({...coupon,name:'coupon '+i}));
  const fixture = {bays,order:[['x',0,1],['x',0,2],['y',1,2]]};
  const pockets = [opening,{...opening,x:330},{...opening,x:330,y:90}];
  assert.equal(verifyStock(fixture,{pockets}),null);
  assert.equal(verifyStock(fixture,{pockets:[pockets[2],pockets[0],pockets[1]]}),null);
  assert.match(verifyStock(fixture,{pockets:pockets.slice(1)}),/distinct|station/);
  const interleaved = [opening,pockets[1],{...pockets[2],y:65}];
  assert.match(verifyStock(fixture,{pockets:interleaved}),/order|station/);
});
