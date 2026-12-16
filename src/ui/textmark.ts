// Text markups made from selected text (Highlight, Underline, Strikeout, Squiggly): the drag of a
// text tool and the Highlight choice of the right-click menu make the same markup (0.15.1).
import type { AnnotSpec } from '../engine/mu';

export type PageChars = { text: string; box: Float32Array };
export type TextMarkType = 'Highlight' | 'Underline' | 'StrikeOut' | 'Squiggly';

/** one rectangle per line piece of the characters a..b */
export function rectsFor(c: PageChars, a: number, b: number): number[][] {
  const out: number[][] = [];
  let cur: number[] | null = null;
  for (let i = Math.min(a, b); i <= Math.max(a, b); i++) {
    const x0 = c.box[i * 4], y0 = c.box[i * 4 + 1], x1 = c.box[i * 4 + 2], y1 = c.box[i * 4 + 3];
    if (!(x1 > x0)) continue;
    if (cur && Math.abs((cur[1] + cur[3]) / 2 - (y0 + y1) / 2) < (cur[3] - cur[1]) * 0.6 && x0 >= cur[0] - 2 && x0 - cur[2] < (y1 - y0) * 3) {
      cur[0] = Math.min(cur[0], x0); cur[1] = Math.min(cur[1], y0); cur[2] = Math.max(cur[2], x1); cur[3] = Math.max(cur[3], y1);
    } else { cur = [x0, y0, x1, y1]; out.push(cur); }
  }
  return out;
}

/** the markup over the characters a..b of the page's text (null: nothing there to mark) */
export function textMarkSpec(c: PageChars, a: number, b: number, type: TextMarkType, style: { color: number[] | null; opacity?: number }, kind: string): AnnotSpec | null {
  const rects = rectsFor(c, a, b);
  if (!rects.length) return null;
  const contents = c.text.slice(Math.min(a, b), Math.max(a, b) + 1);
  return { type, quads: rects.map((r) => [r[0], r[1], r[2], r[1], r[0], r[3], r[2], r[3]]), color: style.color, opacity: style.opacity, contents, kind } as AnnotSpec;
}

/** the text tool that makes each markup (the markup's `kind`) */
export const TEXT_MARK_KIND: Record<TextMarkType, string> = { Highlight: 'highlight', Underline: 'underline', StrikeOut: 'strike', Squiggly: 'squiggly' };
