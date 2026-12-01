import { join } from 'node:path';
import { checkFile, verdictFor } from './bin.mjs';

export function runTemplateCheck({ file, itemId, root, published = false }) {
  return verdictFor(checkFile(file, itemId, join(root, 'bins'), file, published), itemId);
}
