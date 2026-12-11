import { afterEach, describe, expect, it, vi } from "vitest";
import { loadDemoDeployment } from "./deployment";
import { resolveService } from "./demoServices";
import record from "../../../deployments/preprod.json";


const real = record as unknown as Record<string, any>;

function serve(body: string, contentType = "application/json", status = 200) {
  vi.stubGlobal("fetch", vi.fn(async () => new Response(body, { status, headers: { "content-type": contentType } })));
}

describe("deployments/preprod.json at the app boundary", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("accepts the record the deploy script wrote", async () => {
    serve(JSON.stringify(real));
    const result = await loadDemoDeployment();
    expect(result.status).toBe("ok");
    if (result.status === "ok") {
      expect(resolveService(result.record, "clima")?.address).toBe(real.merchants["clima-api"]);
      expect(resolveService(result.record, "gpu")?.priceAda).toBe(15);
    }
  });

  it("accepts a record with the hours, payment count and expiry clauses", async () => {
    serve(
      JSON.stringify({
        ...real,
        deployment: {
          ...real.deployment,
          hoursMenu: [{ fromHour: 12, toHour: 21 }, { fromHour: 11, toHour: 1 }],
          paymentCountMenu: [5, 10, 30],
        },
        rules: [
          ...real.rules,
          { kind: "hours", fromHour: 11, toHour: 1 },
          { kind: "payCount", max: 10 },
          { kind: "expiry", untilMs: 1_800_000_000_000, slot: 0 },
        ],
        scripts: {
          ...real.scripts,
          hoursMenu: [{ fromHour: 12, toHour: 21, hash: "ab".repeat(28) }],
          paymentCountMenu: [{ max: 5, hash: "cd".repeat(28) }],
          expirySlots: [{ slot: 0, hash: "ef".repeat(28) }],
        },
      }),
    );
    expect((await loadDemoDeployment()).status).toBe("ok");
  });

  it("refuses a payment window outside the day", async () => {
    serve(JSON.stringify({ ...real, rules: [...real.rules, { kind: "hours", fromHour: 12, toHour: 24 }] }));
    expect((await loadDemoDeployment()).status).toBe("invalid");
  });

  it("refuses a record for another network", async () => {
    serve(JSON.stringify({ ...real, network: "mainnet" }));
    expect((await loadDemoDeployment()).status).toBe("invalid");
  });

  it("refuses a record whose owners list is empty", async () => {
    serve(JSON.stringify({ ...real, deployment: { ...real.deployment, owners: [] } }));
    expect((await loadDemoDeployment()).status).toBe("invalid");
  });

  it("treats an HTML fallback page or a 404 as no deployment, not as an error", async () => {
    serve("<!doctype html>", "text/html");
    expect((await loadDemoDeployment()).status).toBe("missing");
    serve("not found", "text/plain", 404);
    expect((await loadDemoDeployment()).status).toBe("missing");
  });

  it("reports broken JSON as invalid", async () => {
    serve("{ not json");
    expect((await loadDemoDeployment()).status).toBe("invalid");
  });
});
