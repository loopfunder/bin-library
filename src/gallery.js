import { ID } from './geometry.js';

const TIERS = ['showcase', 'standard', 'starter'];
const tierRank = entry => {
  const rank = TIERS.indexOf(entry?.tier);
  return rank === -1 ? TIERS.length : rank;
};

export function collectionOrder(entries) {
  return [...entries].sort((a, b) =>
    Number(a.floor === 'early') - Number(b.floor === 'early') ||
    tierRank(a) - tierRank(b) ||
    (b.publication_order || 0) - (a.publication_order || 0) ||
    a.id.localeCompare(b.id));
}

export function splitCollection(entries) {
  const ordered = collectionOrder(entries);
  return {
    current: ordered.filter(entry => entry.floor !== 'early'),
    early: ordered.filter(entry => entry.floor === 'early'),
  };
}

export function registryEntries(index) {
  const seen = new Set();
  if (!Array.isArray(index?.bins)) return [];
  return index.bins.filter(entry => {
    if (typeof entry?.id !== 'string' || !ID.test(entry.id) ||
        entry.file !== `bins/${entry.id}.json` || seen.has(entry.id)) return false;
    seen.add(entry.id);
    return true;
  }).sort((a,b) => a.id.localeCompare(b.id));
}

export function selectedId(hash, entries) {
  const id = hash.slice(1);
  return hash.startsWith('#') && entries.some(entry => entry.id === id) ? id : null;
}

export function inspectionEntry(hash, entries, previous) {
  if (hash === '#collection') return null;
  const id = selectedId(hash, entries);
  const direct = entries.find(entry => entry.id === id);
  if (direct) return direct;
  if (hash && previous && entries.includes(previous)) return previous;
  const hasMetadata = entries.some(entry =>
    entry.floor !== undefined || entry.tier !== undefined || entry.publication_order !== undefined);
  return hasMetadata ? collectionOrder(entries)[0] ?? null : entries.at(-1) ?? null;
}

export function pieceUrl(id, location) {
  const link = new URL(location);
  link.hash = id;
  return link.href;
}
