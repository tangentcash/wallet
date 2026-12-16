import { useMemo } from "react";

export function ViewLinks(props: { links: { href: string, label: string }[] }) {
  const links = useMemo(() => props.links, [props.links.map((x) => x.href + x.label).join('|')]);
  return <nav className="view-links" aria-hidden="true">{links.map((x) => <a key={x.href} href={x.href}>{x.label}</a>)}</nav>;
}
