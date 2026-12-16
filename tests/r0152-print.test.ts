// 0.15.2: Ctrl+P closed the whole app on a company PC (16 Dec 2026, every file). 0.15.1 read each
// printer's papers / sides / colour through powershell.exe as the Print panel opened; Sophos
// Endpoint's "Lockdown" ("malicious behavior prevented") kills an installed app that starts
// PowerShell - the app closed at once, no log, no crash report. Security products treat a desktop
// app starting a script host as an attack, so the app never starts one.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

const src = (f: string) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
/** the script hosts security software stops a desktop app from starting */
const HOSTS = /\b(powershell|pwsh|wscript|cscript|mshta|wmic)(\.exe)?\b/i;

test('0.15.2: nothing the app runs starts PowerShell or another script host', () => {
  const files = [
    ...readdirSync(new URL('../electron/', import.meta.url)).filter((f) => f.endsWith('.cjs')).map((f) => 'electron/' + f),
    'src/ui/PrintDlg.tsx', 'src/ui/printcaps.ts', 'src/ui/api.ts',
  ];
  for (const f of files) {
    // (comments may name them: only code counts)
    const code = src(f).split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).map((l) => l.replace(/\s\/\/.*$/, '')).join('\n');
    assert.doesNotMatch(code, HOSTS, f + ' starts a script host');
  }
});

test('0.15.2: the Print panel no longer asks Windows for a printer\'s settings (it took PowerShell)', () => {
  assert.doesNotMatch(src('electron/main.cjs'), /'print:caps'/, 'no print:caps in main');
  for (const f of ['electron/preload.cjs', 'src/ui/api.ts', 'src/ui/PrintDlg.tsx']) assert.doesNotMatch(src(f), /printerCaps/, f);
  const w = require('../electron/winprint.cjs');
  assert.equal(w.printerCaps, undefined);
  assert.equal(w.parseCaps, undefined);
});
