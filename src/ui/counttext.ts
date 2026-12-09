// The user counter's words: ONE place. The same statement is in Rev Radar (the user's decision, 16 Nov):
// project doc claude/user-counter-popup.md. A change goes there first; tests/count.test.ts compares these.
import { t } from '../i18n';
// (COUNT_TITLE stays a plain English line: tests/e2e-bridge.mjs reads it from this file; the window shows countTitle() - the same words, translated)
export const COUNT_TITLE = 'This app counts its users';
export const countTitle = () => t('This app counts its users');
export const COUNT_BODY = [
  t('This app counts how many people use it, to see how popular it is. Nothing more. It helps a lot.'),
  t('It takes no information about you, your computer or your files. Once a day it sends only a random number (not linked to you), the app version, and Windows or Linux.'),
  t('You can turn it off now, or later in Settings › Privacy.'),
];
export const COUNT_KEEP = t('Keep it on');
export const COUNT_OFF = t('Turn it off');
export const COUNT_SWITCH = t('Count me as a user of this app');
export const COUNT_HINT = t('Once a day, this app sends a random number, its version, and Windows or Linux, only to count users; nothing about you, your computer or your files is sent.');
