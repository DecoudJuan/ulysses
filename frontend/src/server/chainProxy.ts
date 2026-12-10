// Koios's public preprod API answers CORS preflights but not the actual GET
// /POST responses with Access-Control-Allow-Origin (verified 2026-12-10 —
// curl with an Origin header gets the header on OPTIONS, not on the real
// response), so direct browser calls get blocked by the browser's CORS
// check even though the brief assumed KoiosProvider('preprod') works
// client-side unmodified. Routing through this same-origin proxy sidesteps
// CORS entirely (server-to-server HTTP has no CORS concept), and is where
// an operator's own Koios key (KOIOS_API_KEY) is added: it stays on the
// server and never reaches the browser bundle. With no key, keyless Koios.
const KOIOS_BASE = "https://preprod.koios.rest/api/v1";

export interface ChainProxyEnv {
  /** An operator's Koios key (higher limits). Server side only. */
  KOIOS_API_KEY?: string;
}

// "authorization" is dropped deliberately, not just as hop-by-hop: Mesh's
// KoiosProvider(baseUrl) single-arg constructor always sends a bogus
// `Authorization: Bearer undefined` header (no second `token` arg to fill
// it), and Koios's real API rejects ANY Authorization header it can't
// validate with 403 — even "Bearer undefined" — so forwarding it blindly
// breaks every call. Verified 2026-12-10 against the public preprod API.
const HOP_BY_HOP_REQUEST_HEADERS = new Set(["host", "connection", "content-length", "origin", "authorization"]);
const HOP_BY_HOP_RESPONSE_HEADERS = new Set(["content-encoding", "content-length", "connection", "transfer-encoding"]);

export async function handleChainProxy(
  req: Request,
  pathSuffix: string,
  env: ChainProxyEnv,
): Promise<Response> {
  const incoming = new URL(req.url);
  const target = new URL(KOIOS_BASE + pathSuffix + incoming.search);

  const headers = new Headers();
  req.headers.forEach((value, key) => {
    if (!HOP_BY_HOP_REQUEST_HEADERS.has(key.toLowerCase())) headers.set(key, value);
  });
  const koiosKey = env.KOIOS_API_KEY?.trim();
  if (koiosKey) headers.set("authorization", `Bearer ${koiosKey}`);

  const hasBody = req.method !== "GET" && req.method !== "HEAD";
  const upstream = await fetch(target.toString(), {
    method: req.method,
    headers,
    body: hasBody ? await req.arrayBuffer() : undefined,
  });

  const responseHeaders = new Headers();
  upstream.headers.forEach((value, key) => {
    if (!HOP_BY_HOP_RESPONSE_HEADERS.has(key.toLowerCase())) responseHeaders.set(key, value);
  });

  return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
}
