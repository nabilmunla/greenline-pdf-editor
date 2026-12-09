// Where the app keeps a test profile (--profile=<name>): its settings folder on this system, empty and with
// the settings given. On Windows the suites run with APPDATA, LOCALAPPDATA and USERPROFILE on a test folder.
import { join } from 'node:path';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';

export function freshProfile(name, settings) {
  const win = process.platform === 'win32';
  const data = win ? join(process.env.APPDATA, 'PDF Editor', 'profile-' + name) : join(process.env.HOME, '.config', 'PDF Editor', 'profile-' + name);
  const local = win ? join(process.env.LOCALAPPDATA, 'PDF Editor', 'profile-' + name) : data;
  for (const d of new Set([data, local])) { rmSync(d, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); mkdirSync(join(d, 'session'), { recursive: true }); }
  if (settings) writeFileSync(join(data, 'settings.json'), JSON.stringify(settings));
  return { data, local };
}