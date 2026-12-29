import type { ReactNode } from "react";
import { COUNTRIES } from "../lib/util";

export function Facts({ items }: { items: [string, ReactNode | null | undefined][] }) {
  return (
    <dl className="facts">
      {items.map(([k, v]) => (
        <div key={k}><dt>{k}</dt><dd className={v == null || v === "" ? "unknown" : ""}>{v == null || v === "" ? "Not published" : v}</dd></div>
      ))}
    </dl>
  );
}
export function Tags({ items }: { items: (string | false | null | undefined)[] }) {
  const list = items.filter(Boolean) as string[];
  return list.length ? <ul className="tags">{list.map((t) => <li key={t}>{t}</li>)}</ul> : null;
}
export function Links({ links }: { links: ([string, string | null | undefined] | false)[] }) {
  return (
    <div className="links">
      {links.filter((l): l is [string, string] => !!l && !!l[1]).map(([label, href], i) => (
        <a key={label} className={i === 0 ? "btn primary" : "btn"} href={href} target="_blank" rel="noreferrer">{label} ↗</a>
      ))}
    </div>
  );
}
export function CountryTag({ code }: { code: string | undefined }) {
  return code ? <span className="ctag" title={COUNTRIES[code]?.name}>{code}</span> : null;
}
export const yesNo = (v: boolean | null | undefined) => (v == null ? null : v ? "Yes" : "No");
