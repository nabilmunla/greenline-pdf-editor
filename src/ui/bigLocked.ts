// The notice for a protected or signed file over 1.2 GB (PLAN 10.7b): its saves can run out of memory.
import type { LockedBig } from '../engine/mu';
import { t } from '../i18n';

/** shown once, when such a file is opened (the same place as the damaged-file notice) */
export function lockedBigNotice(name: string, kind: LockedBig): string {
  if (kind === 'both') return t('{name} is protected and digitally signed and over 1.2 GB. You can view it and mark it up, but saving it may fail. To keep your work, print the pages you need to a PDF, or ask for an unprotected, unsigned copy.', { name });
  if (kind === 'protected') return t('{name} is protected and over 1.2 GB. You can view it and mark it up, but saving it may fail. To keep your work, print the pages you need to a PDF, or ask for an unprotected copy.', { name });
  return t('{name} is digitally signed and over 1.2 GB. You can view it and mark it up, but saving it may fail. To keep your work, print the pages you need to a PDF, or ask for an unsigned copy.', { name });
}
