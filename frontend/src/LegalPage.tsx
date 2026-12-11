import { useEffect, useState, type ReactNode } from "react";
import "@fontsource/instrument-serif/400.css";
import "./landing.css";
import { useLang } from "./lib/lang";

// The legal texts live in docs/legal/*.md (one source for the repo and the site).
const DOCS = import.meta.glob(["../../docs/legal/*.md", "../../docs/site/*.md"], { query: "?raw", import: "default" }) as Record<
  string,
  () => Promise<string>
>;

const TITLES_EN: Record<string, string> = {
  privacidad: "Privacy policy",
  terminos: "Terms of use",
  cookies: "Cookies and local storage",
  technical: "Technical details",
};

const TITLES: Record<string, string> = {
  privacidad: "Política de privacidad",
  terminos: "Términos de uso",
  cookies: "Cookies y almacenamiento local",
  technical: "Technical details",
};

function inline(text: string): ReactNode[] {
  // **bold** and [label](url), nothing else: the texts are ours, never user input.
  const out: ReactNode[] = [];
  const re = /\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)]+)\)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1]) out.push(<strong key={m.index}>{m[1]}</strong>);
    else
      out.push(
        <a key={m.index} href={m[3]} target={m[3].startsWith("http") ? "_blank" : undefined} rel="noreferrer">
          {m[2]}
        </a>,
      );
    last = re.lastIndex;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

/** A small Markdown subset: headings, paragraphs, lists, tables, blockquotes. */
function Markdown({ text }: { text: string }) {
  const lines = text.replace(/\r/g, "").split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    const t = line.trim();
    if (!t) {
      i++;
      continue;
    }
    const h = t.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      const level = h[1]!.length;
      const Tag = (level === 1 ? "h1" : level === 2 ? "h2" : "h3") as "h1" | "h2" | "h3";
      blocks.push(<Tag key={i}>{inline(h[2]!)}</Tag>);
      i++;
      continue;
    }
    if (t.startsWith("|")) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i]!.trim().startsWith("|")) {
        const cells = lines[i]!.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
        if (!cells.every((c) => /^:?-{2,}:?$/.test(c))) rows.push(cells);
        i++;
      }
      const [head, ...body] = rows;
      blocks.push(
        <div className="lg-table" key={i}>
          <table>
            {head && (
              <thead>
                <tr>
                  {head.map((c, k) => (
                    <th key={k}>{inline(c)}</th>
                  ))}
                </tr>
              </thead>
            )}
            <tbody>
              {body.map((r, k) => (
                <tr key={k}>
                  {r.map((c, j) => (
                    <td key={j}>{inline(c)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }
    if (/^([-*]|\d+[.)])\s+/.test(t)) {
      const ordered = /^\d/.test(t);
      const items: string[] = [];
      while (i < lines.length && /^([-*]|\d+[.)])\s+/.test(lines[i]!.trim())) {
        items.push(lines[i]!.trim().replace(/^([-*]|\d+[.)])\s+/, ""));
        i++;
      }
      const List = ordered ? "ol" : "ul";
      blocks.push(
        <List key={i}>
          {items.map((it, k) => (
            <li key={k}>{inline(it)}</li>
          ))}
        </List>,
      );
      continue;
    }
    if (t.startsWith(">")) {
      const quote: string[] = [];
      while (i < lines.length && lines[i]!.trim().startsWith(">")) {
        quote.push(lines[i]!.trim().replace(/^>\s?/, ""));
        i++;
      }
      blocks.push(<blockquote key={i}>{inline(quote.join(" "))}</blockquote>);
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i]!.trim() && !/^(#|\||>|[-*]\s|\d+[.)]\s)/.test(lines[i]!.trim())) {
      para.push(lines[i]!.trim());
      i++;
    }
    blocks.push(<p key={i}>{inline(para.join(" "))}</p>);
  }
  return <>{blocks}</>;
}

export function LegalPage({ slug }: { slug: string }) {
  const [text, setText] = useState<string | null>(null);
  const { lang, setLang } = useLang();
  useEffect(() => {
    // English uses <slug>.en.md when it exists; Spanish is the reference text.
    const find = (name: string) => Object.entries(DOCS).find(([p]) => p.endsWith(`/${name}`))?.[1];
    const load = (lang === "en" ? find(`${slug}.en.md`) : undefined) ?? find(`${slug}.md`);
    document.title = `${(lang === "en" ? TITLES_EN : TITLES)[slug] ?? "Ulysses"} · Ulysses`;
    // The build writes a head per page; this keeps it right if the SPA served index.html instead.
    const url = `${location.origin}/${slug}`;
    document.querySelector('link[rel="canonical"]')?.setAttribute("href", url);
    document.querySelector('meta[property="og:url"]')?.setAttribute("content", url);
    if (load) void load().then(setText);
    else setText(lang === "en" ? "# Not found" : "# No encontrado");
  }, [slug, lang]);

  return (
    <div className="lp lg">
      <nav className="lp-nav">
        <div className="lp-links">
          <a href="/">{lang === "en" ? "Home" : "Inicio"}</a>
          <button className="lg-lang" onClick={() => setLang(lang === "en" ? "es" : "en")}>
            {lang === "en" ? "Español" : "English"}
          </button>
        </div>
        <a className="lp-brand" href="/">
          <img src="/brand/ulysses-64.png" alt="" width={28} height={28} />
          ulysses
        </a>
        <div />
      </nav>
      <main className="lg-body">{text && <Markdown text={text} />}</main>
      <footer className="lp-foot">
        <span>Ulysses · Cardano DevX Hackathon 2026</span>
        <nav className="lp-legal">
          <a href="/privacidad">{lang === "en" ? "Privacy" : "Privacidad"}</a>
          <a href="/terminos">{lang === "en" ? "Terms" : "Términos"}</a>
          <a href="/cookies">Cookies</a>
        </nav>
      </footer>
    </div>
  );
}
