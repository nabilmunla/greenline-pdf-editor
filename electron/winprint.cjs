// Windows' default printer. Electron's printer list has no "default" mark since Electron 36
// (PrinterInfo is name / displayName / description / options only), so up to 0.8.6 the Print
// dialog never knew it and offered the first printer of the list (often Fax or Microsoft Print to
// PDF). Windows keeps the default printer as the person's "Device" value
// (HKCU\Software\Microsoft\Windows NT\CurrentVersion\Windows: "<printer name>,winspool,Ne01:") -
// also when "Let Windows manage my default printer" changes it (GetDefaultPrinter reads the same).
'use strict';
const i18n = require('./i18n.cjs');
const KEY = 'HKCU\\Software\\Microsoft\\Windows NT\\CurrentVersion\\Windows';

/** the printer name from `reg query <KEY> /v Device` output ('' if none) - a printer name can't
 *  hold a comma, so it is everything before the first one */
function defaultFromReg(out) {
  const m = /^\s*Device\s+REG_SZ\s+(.*?)\s*$/im.exec(String(out || ''));
  if (!m) return '';
  return m[1].split(',')[0].trim();
}

/** the default printer: Windows' (registry) or CUPS' on Linux ('' when it can't be read) */
function defaultPrinter() {
  // (Linux: CUPS - "system default destination: <name>"; '' when there is none or no lpstat)
  if (process.platform === 'linux') {
    return new Promise((res) => require('child_process').execFile('lpstat', ['-d'], { timeout: 5000, env: { ...process.env, LC_ALL: 'C' } }, (err, so) => {
      const m = /destination:\s*(\S+)/.exec(String(so || ''));
      res(!err && m ? m[1] : '');
    }));
  }
  if (process.platform !== 'win32') return Promise.resolve('');
  return new Promise((res) => {
    require('child_process').execFile('reg', ['query', KEY, '/v', 'Device'], { windowsHide: true, timeout: 5000 }, (err, so) => res(err ? '' : defaultFromReg(so)));
  });
}

/** the printers with the default one marked (by name, as Windows writes it, any case) */
function markDefault(list, name) {
  const n = String(name || '').toLowerCase();
  return list.map((p) => ({ ...p, isDefault: !!n && String(p.name).toLowerCase() === n }));
}

// ---------------------------------------------------------------- the paper a job asks for
// Electron's print() gives Windows the paper only as a width and height (dmPaperWidth / Length);
// many drivers go by the paper code (dmPaperSize) and keep their default - A3 asked, A4 came out
// with part of the drawing on it (Electron issue 31705). Chromium sets the paper code when the job's
// media size carries a vendor_id, so the job's media size is passed in full, with Windows' code for
// the standard papers (DMPAPER_*). A0 / A1 have no standard code: their size alone, as before.
const PAPER_IDS = [
  { name: 'ISO_A3', label: 'A3', w: 297, h: 420, id: 8 },
  { name: 'ISO_A4', label: 'A4', w: 210, h: 297, id: 9 },
  { name: 'ISO_A5', label: 'A5', w: 148, h: 210, id: 11 },
  { name: 'ISO_A2', label: 'A2', w: 420, h: 594, id: 66 },
  { name: 'ISO_A6', label: 'A6', w: 105, h: 148, id: 70 },
  { name: 'NA_LETTER', label: 'Letter', w: 215.9, h: 279.4, id: 1 },
  { name: 'NA_LEGAL', label: 'Legal', w: 215.9, h: 355.6, id: 5 },
  { name: 'NA_LEDGER', label: 'Tabloid', w: 279.4, h: 431.8, id: 3 },
];
const MM = 72 / 25.4;
/** the media size of a sheet (points, either way round) for webContents.print's mediaSize */
function mediaSizeFor(wPt, hPt) {
  const s = Math.min(wPt, hPt) / MM, l = Math.max(wPt, hPt) / MM;
  const um = (mm) => Math.round(mm * 1000);
  const known = PAPER_IDS.find((p) => Math.abs(p.w - s) <= 2 && Math.abs(p.h - l) <= 2);
  const w = known ? um(known.w) : um(s), h = known ? um(known.h) : um(l);
  return {
    name: known ? known.name : 'CUSTOM', custom_display_name: known ? known.label : 'Custom',
    width_microns: w, height_microns: h,
    imageable_area_left_microns: 0, imageable_area_bottom_microns: 0, imageable_area_right_microns: w, imageable_area_top_microns: h,
    ...(known ? { vendor_id: String(known.id) } : {}),
  };
}

// ---------------------------------------------------------------- the printer's own preferences
// Windows' print dialog (print with silent: false) always opens on the default printer - Electron
// can't tell it which (another printer picked in the panel showed the default one's preferences).
// The picked printer's own "Printing preferences" window instead (what Settings > Printers opens):
// tray, quality, finishing - saved for this person, used by every print to that printer from now
// on; the panel still sets paper, copies, sides and colour. rundll32 printui.dll,PrintUIEntry /e is
// Windows' own way to open it; it returns when the window closes.
function openPrefs(name) {
  if (process.platform !== 'win32') return Promise.resolve({ ok: false, reason: i18n.t('Windows only') });
  const exe = require('path').join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'rundll32.exe');
  return new Promise((res) => {
    const t0 = Date.now();
    require('child_process').execFile(exe, ['printui.dll,PrintUIEntry', '/e', '/n', String(name)], { windowsHide: false }, (err) => {
      // (gone at once with an error: it didn't open - the printer is unknown to Windows)
      if (err && Date.now() - t0 < 1500) res({ ok: false, reason: String(err.message || err) });
      else res({ ok: true });
    });
  });
}

// ---------------------------------------------------------------- what the printer takes, and its defaults
// (0.15.1, P2) The Print panel kept one set of paper / sides / colour for every printer: picking
// the network copier still showed what was last used on the small office printer. Each printer's
// own papers, trays, two-sided and colour - and its defaults as set for this person in Windows
// (Printing preferences) - are read with .NET's PrinterSettings (the driver's DeviceCapabilities and
// its default DEVMODE). The name goes in through the environment, never into the script.
const CAPS_PS = [
  '$ErrorActionPreference="Stop"',
  '[Console]::OutputEncoding=[Text.Encoding]::UTF8',
  'Add-Type -AssemblyName System.Drawing',
  '$s=New-Object System.Drawing.Printing.PrinterSettings',
  '$s.PrinterName=$env:GCC_PRINTER',
  'if(-not $s.IsValid){"null";exit}',
  '$d=$s.DefaultPageSettings',
  '$o=[ordered]@{',
  ' papers=@($s.PaperSizes|ForEach-Object{[ordered]@{n=$_.PaperName;k=[int]$_.RawKind;w=$_.Width;h=$_.Height}})',
  ' trays=@($s.PaperSources|ForEach-Object{$_.SourceName})',
  ' canDuplex=$s.CanDuplex',
  ' canColor=$s.SupportsColor',
  ' paper=[ordered]@{n=$d.PaperSize.PaperName;k=[int]$d.PaperSize.RawKind;w=$d.PaperSize.Width;h=$d.PaperSize.Height}',
  ' tray=$d.PaperSource.SourceName',
  ' color=$d.Color',
  ' duplex=[string]$s.Duplex',
  '}',
  'ConvertTo-Json -InputObject $o -Depth 4 -Compress',
].join('\n');
/** hundredths of an inch (PrinterSettings) -> points */
const HI = 0.72;
/** PrinterSettings' answer (JSON) -> { papers [{name, w, h} pt], paper, trays, tray, canDuplex,
 *  canColor, duplex ('simplex' | 'longEdge' | 'shortEdge' | null), color } - null: not a printer */
function parseCaps(out) {
  let j;
  try { j = JSON.parse(String(out || '').trim() || 'null'); } catch { return null; }
  if (!j || typeof j !== 'object') return null;
  const list = (x) => (x == null ? [] : Array.isArray(x) ? x : [x]);
  const paper = (p) => (p && Number(p.w) > 0 && Number(p.h) > 0 ? { name: String(p.n || ''), w: Number(p.w) * HI, h: Number(p.h) * HI } : null);
  // (Windows' duplex: Vertical = flip on the long edge of a portrait sheet, Horizontal = short edge)
  const dup = { Simplex: 'simplex', Vertical: 'longEdge', Horizontal: 'shortEdge' }[String(j.duplex || '')] || null;
  return {
    papers: list(j.papers).map(paper).filter(Boolean),
    paper: paper(j.paper),
    trays: list(j.trays).map(String),
    tray: j.tray ? String(j.tray) : null,
    canDuplex: typeof j.canDuplex === 'boolean' ? j.canDuplex : null,
    canColor: typeof j.canColor === 'boolean' ? j.canColor : null,
    duplex: dup,
    color: typeof j.color === 'boolean' ? j.color : null,
  };
}
/** the printer's capabilities and defaults; null where they can't be read (not Windows, no such
 *  printer, a driver that doesn't answer in time) - the panel then offers everything, as before */
function printerCaps(name) {
  if (process.platform !== 'win32' || !name) return Promise.resolve(null);
  // (no -ExecutionPolicy Bypass: it is not needed for -Command, and security software on company PCs flags it)
  const exe = require('path').join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  return new Promise((res) => {
    require('child_process').execFile(exe, ['-NoProfile', '-NonInteractive', '-Command', CAPS_PS],
      { windowsHide: true, timeout: 20000, encoding: 'utf8', maxBuffer: 4 << 20, env: { ...process.env, GCC_PRINTER: String(name) } },
      (err, so) => res(err ? null : parseCaps(so)));
  });
}

module.exports = { defaultFromReg, defaultPrinter, markDefault, mediaSizeFor, openPrefs, parseCaps, printerCaps, PAPER_IDS };
