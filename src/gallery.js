import { ID } from './geometry.js';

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
