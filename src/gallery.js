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

export function inspectionEntry(hash, entries, previous) {
  if (hash === '#collection') return null;
  const id = selectedId(hash, entries);
  return entries.find(entry => entry.id === id) ?? (hash ? previous : null) ?? entries.findLast(entry=>entry.tier === 'showcase') ?? entries.at(-1) ?? null;
}

export function pieceUrl(id, location) {
  const link = new URL(location);
  link.hash = id;
  return link.href;
}
