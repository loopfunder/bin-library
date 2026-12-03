import { binFromKey } from './desk-check/bin.mjs';
import { comparisonFor, qualityMeasures } from './desk-check/lib/layout-quality.mjs';

export function tightestLayout(bin, quality, existing, formatExample) {
  const distanceTo = comparisonFor(bin);
  const formatDistance = distanceTo(formatExample);
  let tightest = {
    label: 'format example', distance: formatDistance, minimum: quality.minDistance,
    margin: formatDistance - quality.minDistance,
  };
  for (const [key, label] of existing) {
    const minimum = Math.max(quality.minDistance, existing.minimums.get(label) ?? 0);
    const distance = distanceTo(binFromKey(key));
    const margin = distance - minimum;
    if (margin < tightest.margin) tightest = { label, distance, minimum, margin };
  }
  return tightest;
}

export function printMeasurements({ bin, stats }, spec, existing, formatExample) {
  const { quality } = spec;
  const measures = qualityMeasures(bin);
  const peer = tightestLayout(bin, quality, existing, formatExample);
  console.log(`Pocket volume: ${stats.shareTenths / 10}% (minimum ${spec.minVolumePercent}%)`);
  console.log(`Top opening: ${measures.minOpeningPercent}% (minimum ${quality.minOpeningPercent}%)`);
  console.log(`Pocket count: ${measures.minPockets} (minimum ${quality.minPockets})`);
  console.log(`Largest radius: ${measures.minRadius / 10} mm (minimum ${quality.minRadius / 10} mm)`);
  console.log(`Largest/smallest pocket area: ${measures.minAreaRatio / 100}× (minimum ${quality.minAreaRatio / 100}×)`);
  console.log(`Depth spread: ${measures.minDepthSpread / 10} mm (minimum ${quality.minDepthSpread / 10} mm)`);
  const position = peer.margin === 0 ? 'at minimum' :
    `${Math.abs(peer.margin).toFixed(2)} ${peer.margin > 0 ? 'above' : 'below'} minimum`;
  console.log(`Smallest layout margin: ${peer.label}, ${position} ${peer.minimum} (distance ${peer.distance.toFixed(2)})`);
}
