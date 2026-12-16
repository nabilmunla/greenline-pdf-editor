// Print jobs handed to the printer in the background (0.15.1, P1). Up to 0.15.0 the Print panel
// stayed open on "Sending to the printer…" until Windows answered that the job was in the
// printer's queue - 4 to 30 s mostly, but about 170 s on a network copier (then: "the printer
// hasn't confirmed the job"), and nothing else could be done meanwhile. Now the panel closes once
// the print file is made; the hand-over runs here, with a note in the corner (sending… / sent / the
// printer's answer), and the same print can't be sent a second time while it is still going.
import type { Toast } from './Modal';

export interface HandoffUi {
  toast(text: string, kind?: Toast['kind'], action?: Toast['action'], ms?: number): number;
  /** the app's way to end a busy note (with a last word, or none: gone) */
  endToast?(id: number, text?: string, kind?: Toast['kind']): void;
}
export interface HandoffTexts {
  /** while it goes: "Sending to the printer…" */
  busy: string;
  /** once the printer has it */
  done: string;
  /** the printer's (or Windows') answer when it didn't take it */
  failed(reason: string): string;
}
export type HandoffResult = { ok: boolean; reason: string };

const running = new Map<string, Promise<HandoffResult>>();

/** the same print (a key: file, pages, printer, settings) still being handed to the printer */
export const handoffRunning = (key: string) => running.has(key);

/** an error stays up longer than "sent": it may come minutes after the panel closed */
const FAIL_MS = 20000;

/**
 * Hand a print to the printer without waiting for it. false: the same print is still going (nothing
 * started). `run` does the hand-over (main's print:run); its answer ends the note.
 */
export function handOff(key: string, run: () => Promise<HandoffResult>, ui: HandoffUi, text: HandoffTexts): boolean {
  if (running.has(key)) return false;
  // (without the app's endToast a busy note could not be taken away: a short one instead)
  const id = ui.endToast ? ui.toast(text.busy, 'busy') : ui.toast(text.busy, 'info', undefined, 5000);
  const end = (r: HandoffResult) => {
    running.delete(key);
    if (r.ok) {
      if (ui.endToast) ui.endToast(id, text.done, 'ok'); else ui.toast(text.done, 'ok');
      return;
    }
    ui.endToast?.(id);
    // (Cancel in Windows' print dialog: nothing to say)
    if (/cancel/i.test(r.reason)) return;
    ui.toast(text.failed(r.reason), 'err', undefined, FAIL_MS);
  };
  const job = Promise.resolve().then(run).then(
    (r) => r ?? { ok: false, reason: '' },
    (e: unknown) => ({ ok: false, reason: String((e as Error)?.message || e) }),
  );
  running.set(key, job);
  void job.then(end);
  return true;
}

/** (tests) the hand-overs still going */
export const handoffs = () => [...running.keys()];
