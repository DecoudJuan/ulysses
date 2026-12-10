// Access gate for the published demo. It runs before everything Pages serves:
// the page, the JavaScript bundle and the /api functions.
//
// Why: the demo build carries the demo agent's key so that the in-browser agent
// can pay without any setup. That key must not be downloadable by anyone, so
// nothing is served without one of the access codes.
//
// ACCESS_CODES is a Pages secret: codes separated by commas, so each group
// (the team, the jury) can have its own and one can be withdrawn without
// touching the others. The browser asks for it with its own sign-in prompt
// (HTTP Basic: any user name, the code as the password).
//
//   npx wrangler pages secret put ACCESS_CODES --project-name ulysses-wallet
//
// With no ACCESS_CODES set the site refuses everything: a build that carries a
// key must never end up open because a secret was forgotten.

interface Env {
  ACCESS_CODES?: string;
}

const encoder = new TextEncoder();

/** Compare without leaking, through timing, how much of the code matched. */
async function sameCode(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all(
    [a, b].map((v) => crypto.subtle.digest("SHA-256", encoder.encode(v))),
  );
  const left = new Uint8Array(x!);
  const right = new Uint8Array(y!);
  let diff = 0;
  for (let i = 0; i < left.length; i++) diff |= left[i]! ^ right[i]!;
  return diff === 0;
}

function passwordOf(request: Request): string | null {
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

const deny = (status: number, message: string, ask: boolean) =>
  new Response(message, {
    status,
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store",
      ...(ask ? { "www-authenticate": 'Basic realm="Ulysses demo", charset="UTF-8"' } : {}),
    },
  });

export const onRequest: PagesFunction<Env> = async (context) => {
  const codes = (context.env.ACCESS_CODES ?? "")
    .split(",")
    .map((c) => c.trim())
    .filter((c) => c.length >= 12);
  if (codes.length === 0) {
    return deny(503, "This demo is not open yet: no access code is configured.", false);
  }
  const given = passwordOf(context.request);
  if (given !== null) {
    for (const code of codes) {
      if (await sameCode(given, code)) {
        const response = await context.next();
        // What is behind the gate must not be kept by shared caches.
        const headers = new Headers(response.headers);
        headers.set("cache-control", "private, no-store");
        return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
      }
    }
  }
  return deny(401, "Ulysses demo: enter the access code as the password (any user name).", true);
};
