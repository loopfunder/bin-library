import { commissions } from './drawer-stock.mjs';
import { retrieval } from './stock-fit.mjs';
import { stockIllustration } from './stock-illustration.mjs';

function describeOrder({order, bays}) {
  const clauses = [];
  for (const [axis, relation] of [['x', 'left of'], ['y', 'in front of']]) {
    for (const [i, bay] of bays.entries()) {
      const following = order.filter(([direction, before]) => direction === axis && before === i);
      if (following.length) {
        clauses.push(bay.name + ' ' + relation + ' ' + following.map(([, , j]) => bays[j].name).join(', '));
      }
    }
  }
  return 'Keep the entire openings in this relative order. ' + clauses.join('. ') + '.';
}

// The catalog declares the footprint and stock. Designers choose the cuts.
export function commissionItem(job) {
  const {id, title, task, bays, grid, height} = job;
  const count = bays.length;
  const showcase = count >= 4;
  const quality = {
    minPockets: showcase ? 4 : 2, minRadius: showcase ? 75 : 60,
    minAreaRatio: showcase ? 220 : 150, minDepthSpread: showcase ? 45 : 20,
    minDistance: showcase ? 6 : 5, minOpeningPercent: showcase ? 64 : 58,
  };
  const spec = {
    grid, height: [height, height], pockets: [count, count],
    minWall: showcase ? 25 : 22, minFloor: showcase ? 25 : 22,
    minWidth: 100, minDepth: showcase ? 80 : 65, minVolumePercent: showcase ? 45 : 34, quality,
  };
  const summary = task + ' Design one open pocket per stock group. The dimensions are author-defined nominal envelopes in stored X × Y × Z orientation.';
  const needs = bays.map(({name, size, pack, mode, lip}) => {
    const access = retrieval[mode];
    return name + ': ' + pack.join('×') + ' at ' + size.join('×') + ' mm, ' + access.label +
      ', side gaps ' + access.x + '/' + access.y + ' mm, lip ' + lip + ' mm, reach ' + access.reach + ' mm.';
  });
  const packing = 'Read quantities as columns × rows × layers. Give each stack the specified clearance on each X and Y face and a vertical pickup path. Leave the stated lip above a full stack and limit reach from rim to the top of the last piece.';
  const geometry = [
    'Use a ' + grid.join(' × ') + ' grid at ' + height + ' height units with ' + count + ' distinct open pockets.',
    'Leave at least ' + spec.minWall/10 + ' mm of wall and ' + spec.minFloor/10 + ' mm of floor above the feet.',
    'Each pocket must span at least 10 mm in both directions and be at least ' + spec.minDepth/10 + ' mm deep.',
    'Remove at least ' + spec.minVolumePercent + '% of volume and open at least ' + quality.minOpeningPercent + '% of the top.',
    'Include a corner radius of at least ' + quality.minRadius/10 + ' mm. The largest opening rectangle must be at least ' + quality.minAreaRatio/100 + ' times the smallest.',
    'Vary depths by at least ' + quality.minDepthSpread/10 + ' mm and clear existing layouts by at least ' + quality.minDistance + ' distance points.',
  ].join(' ');
  const acceptance = [geometry, describeOrder(job), packing, ...needs].join(' ');
  return {
    item_id: id, check_kind: 'auto', depends_on: [], title: title + ' drawer slot',
    brief: summary + ' ' + acceptance + ' See docs/QUALITY.md.', acceptance,
    points: showcase ? 6 : 3, slot_path: 'bins/' + id + '.json', spec,
    detail: {
      summary, tier: showcase ? 'showcase' : 'standard',
      effort: {
        minutes: showcase ? 35 : 18, model: showcase ? 'heavy' : 'standard',
        why: showcase ? 'Fit several stock families while keeping each grip accessible.' : 'Balance divider placement and pickup depth for the different parts.',
      },
      preview: 'thumbs/slot-' + id + '.svg',
      needs: ['Counts = columns × rows × layers. Gaps per X/Y side. Reach is rim to top of last piece.', ...needs],
    },
  };
}

export const expansionPlans = () => commissions.map(job => ({
  id: job.id, item: commissionItem(job), preview: stockIllustration(job),
}));
