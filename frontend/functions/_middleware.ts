// Access gate for the published demo. It runs before everything Pages serves:
// the page, the JavaScript bundle and the /api functions.
//
// Why: the demo build carries the demo agent's key so that the in-browser agent
// can pay without any setup. That key must not be downloadable by anyone, so
// nothing is served without one of the access codes.
//
// ACCESS_CODES is a Pages secret: codes separated by commas, so each group
// (the team, the jury) can have its own and one can be withdrawn without
// touching the others.
//
//   npx wrangler pages secret put ACCESS_CODES --project-name ulysses-wallet
//
// A visitor gets a page with one field. A right code sets a cookie that lasts a
// week; the cookie holds a hash of the code, never the code. A script can send
// the code as an HTTP Basic password instead. With no ACCESS_CODES set the site
// refuses everything: a build that carries a key must never end up open because
// a secret was forgotten.

interface Env {
  ACCESS_CODES?: string;
}

const COOKIE = "ulysses_access";
const WEEK_S = 7 * 24 * 3600;
const encoder = new TextEncoder();

async function sha256Hex(text: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(text)));
  return [...digest].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** What the cookie carries for a code. */
const tokenOf = (code: string) => sha256Hex(`ulysses-access:${code}`);

/** Equal or not, in the same time either way. Both are hex digests of one length. */
function same(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function cookieOf(request: Request): string | null {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const [name, ...value] = part.trim().split("=");
    if (name === COOKIE) return value.join("=");
  }
  return null;
}

function basicPasswordOf(request: Request): string | null {
  const header = request.headers.get("authorization") ?? "";
  if (!header.toLowerCase().startsWith("basic ")) return null;
  try {
    const decoded = atob(header.slice(6).trim());
    const colon = decoded.indexOf(":");
    return colon < 0 ? null : decoded.slice(colon + 1);
  } catch {
    return null;
  }
}

const noStore = { "cache-control": "no-store" };

function gatePage(wrong: boolean, status: number): Response {
  const html = `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Ulysses</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #14161c; color: #e8e9ee;
         font: 16px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
  main { width: min(26rem, calc(100vw - 3rem)); }
  h1 { margin: 0 0 .25rem; font-size: 1.5rem; font-weight: 650; letter-spacing: -.01em; }
  p { margin: 0 0 1.5rem; color: #a3a7b4; }
  label { display: block; margin-bottom: .4rem; font-size: .875rem; color: #c9ccd6; }
  input { width: 100%; padding: .7rem .8rem; border-radius: .5rem; border: 1px solid #343846; background: #1b1e26;
          color: inherit; font: inherit; }
  input:focus-visible, button:focus-visible { outline: 2px solid #8b7cf6; outline-offset: 2px; }
  button { margin-top: 1rem; width: 100%; padding: .7rem .8rem; border: 0; border-radius: .5rem; background: #6d5df0;
           color: #fff; font: inherit; font-weight: 600; cursor: pointer; }
  button:hover { background: #7c6df3; }
  .error { margin: .6rem 0 0; color: #f0a35c; font-size: .875rem; }
  .note { margin-top: 1.5rem; font-size: .8125rem; color: #8b8fa0; }
</style>
</head>
<body>
<main>
  <h1>Ulysses</h1>
  <p>Demo privada. Entrá con el código de acceso que te pasó el equipo.</p>
  <form method="post" action="/__access" autocomplete="off">
    <label for="code">Código de acceso</label>
    <input id="code" name="code" type="password" required autofocus spellcheck="false" autocapitalize="off">
    ${wrong ? '<p class="error" role="alert">Ese código no es válido. Revisá que esté completo, sin espacios.</p>' : ""}
    <button type="submit">Entrar</button>
  </form>
  <p class="note">La demo corre en la red de prueba de Cardano (preprod). No hay fondos reales.</p>
</main>
</body>
</html>`;
  return new Response(html, { status, headers: { "content-type": "text/html; charset=utf-8", ...noStore } });
}

export const onRequest: PagesFunction<Env> = async (context) => {
  const { request } = context;
  const url = new URL(request.url);
  const codes = (context.env.ACCESS_CODES ?? "")
    .split(",")
    .map((c) => c.trim())
    .filter((c) => c.length >= 12);
  if (codes.length === 0) {
    return new Response("This demo is not open yet: no access code is configured.", { status: 503, headers: noStore });
  }
  const tokens = await Promise.all(codes.map(tokenOf));
  const isCode = async (given: string) => {
    const token = await tokenOf(given.trim());
    return tokens.some((t) => same(t, token)) ? token : null;
  };

  // The form of the gate page.
  if (url.pathname === "/__access" && request.method === "POST") {
    const form = await request.formData().catch(() => null);
    const token = await isCode(String(form?.get("code") ?? ""));
    if (!token) return gatePage(true, 401);
    return new Response(null, {
      status: 303,
      headers: {
        location: "/",
        "set-cookie": `${COOKIE}=${token}; Path=/; Max-Age=${WEEK_S}; HttpOnly; Secure; SameSite=Lax`,
        ...noStore,
      },
    });
  }

  const cookie = cookieOf(request);
  const basic = basicPasswordOf(request);
  const allowed =
    (cookie !== null && tokens.some((t) => same(t, cookie))) || (basic !== null && (await isCode(basic)) !== null);
  if (allowed) {
    const response = await context.next();
    // What is behind the gate must not be kept by shared caches.
    const headers = new Headers(response.headers);
    headers.set("cache-control", "private, no-store");
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }

  // A person opening the site gets the page with the field; anything else
  // (a script, a request of the app itself) gets a plain refusal.
  const wantsPage = request.method === "GET" && (request.headers.get("accept") ?? "").includes("text/html");
  return wantsPage
    ? gatePage(false, 401)
    : new Response("Ulysses demo: an access code is required.", {
        status: 401,
        headers: { "content-type": "text/plain; charset=utf-8", ...noStore },
      });
};
