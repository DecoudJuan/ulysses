import { afterEach, describe, expect, it, vi } from "vitest";
import { handleChainProxy } from "./chainProxy";

function lastAuth(fetchMock: ReturnType<typeof vi.fn>): string | null {
  const init = (fetchMock.mock.calls.at(-1) as unknown[])[1] as RequestInit;
  return new Headers(init.headers).get("authorization");
}

describe("chain proxy", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("drops the browser authorization header and calls keyless Koios", async () => {
    const fetchMock = vi.fn(async () => new Response("[]", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const req = new Request("http://x/api/chain/tip", { headers: { authorization: "Bearer undefined" } });
    await handleChainProxy(req, "/tip", {});
    expect((fetchMock.mock.calls[0] as unknown[])[0]).toBe("https://preprod.koios.rest/api/v1/tip");
    expect(lastAuth(fetchMock)).toBeNull();
  });

  it("adds the operator Koios key on the server side", async () => {
    const fetchMock = vi.fn(async () => new Response("[]", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await handleChainProxy(new Request("http://x/api/chain/tip"), "/tip", { KOIOS_API_KEY: " k123 " });
    expect(lastAuth(fetchMock)).toBe("Bearer k123");
  });
});
