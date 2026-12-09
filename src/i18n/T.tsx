// <T> - a whole sentence with a bold word or a link inside it, translated as one (PLAN-I18N 2.1):
//   <T k="Read as <1>{len}</1> {unit}." v={{ len, unit }} tags={{ 1: (s) => <b>{s}</b> }} />
// Word order is the translation's; values may be text or elements (right to left: in <bdi>).
import { Fragment, type ReactNode } from 'react';
import { raw, dir } from './index';

type Tags = Record<number, (children: ReactNode) => ReactNode>;

function values(s: string, v: Record<string, ReactNode> | undefined, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  s.split(/(\{\w+\})/).forEach((p, i) => {
    const m = /^\{(\w+)\}$/.exec(p);
    if (!m) { if (p) out.push(p); return; }
    const x = v?.[m[1]];
    if (x === undefined || x === null || x === false) return;
    out.push(dir() === 'rtl' ? <bdi key={key + i}>{x}</bdi> : <Fragment key={key + i}>{x}</Fragment>);
  });
  return out;
}

export function T({ k, ctx = '', v, tags }: { k: string; ctx?: string; v?: Record<string, ReactNode>; tags?: Tags }) {
  const s = raw(ctx, k);
  const out: ReactNode[] = [];
  const re = /<(\d+)>([\s\S]*?)<\/\1>/g;
  let at = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    out.push(...values(s.slice(at, m.index), v, 'a' + m.index));
    const inner = values(m[2], v, 'b' + m.index);
    const f = tags?.[Number(m[1])];
    out.push(<Fragment key={'t' + m.index}>{f ? f(inner) : inner}</Fragment>);
    at = m.index + m[0].length;
  }
  out.push(...values(s.slice(at), v, 'c'));
  return <>{out}</>;
}
