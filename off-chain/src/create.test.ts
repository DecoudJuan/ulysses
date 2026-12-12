import { readFileSync } from "node:fs";

import { bech32 } from "bech32";
import { describe, expect, it } from "vitest";

import {
  CreateArgsError,
  enterpriseAddressOf,
  fundingNeeded,
  initialRules,
  ownerKeyHashOf,
  parseCreateArgs,
  parseTestnetAddress,
} from "./create.js";
import { DAY_MS } from "./ulysses/scripts.js";

// A key/key base address on preprod (the demo's clima-api merchant).
const LACE =
  "addr_test1qp8lathmmah0zjjyyrtapqeqzlatml4p5ywxqxkz6kke4klcprsrl7ddj6sgx2mjue69v9hgkax3zurp5jrfwhd32sjqc8ak0q";
const OTHER =
  "addr_test1qqjdwfhmac78p5cza7qta6c09xsssmmyxwsvz3jyc7we2awfuqtarfk7q6dmmdmaxhy7dz9x2e7re9erpp9g3s3gup3qcan7lt";
const record = JSON.parse(readFileSync(new URL("../../deployments/preprod.json", import.meta.url), "utf8"));
// A script address: the demo wallet itself.
const SCRIPT_ADDRESS: string = record.scripts.walletAddress;

/** The same address bytes, re-encoded for mainnet. */
function mainnetOf(address: string): string {
  const bytes = bech32.fromWords(bech32.decode(address, 200).words);
  bytes[0] = (bytes[0]! & 0xf0) | 1;
  return bech32.encode("addr", bech32.toWords(bytes), 200);
}

const parse = (...argv: string[]) => parseCreateArgs(argv);
const fails = (argv: string[], match: RegExp) => {
  expect(() => parseCreateArgs(argv)).toThrow(CreateArgsError);
  expect(() => parseCreateArgs(argv)).toThrow(match);
};

describe("addresses", () => {
  it("reads the payment key hash of a preprod key address", () => {
    expect(ownerKeyHashOf(LACE)).toMatch(/^[0-9a-f]{56}$/);
    expect(parseTestnetAddress(LACE)?.type).toBe(0);
  });

  it("refuses script, mainnet and malformed addresses as owner", () => {
    expect(parseTestnetAddress(SCRIPT_ADDRESS)).not.toBeNull();
    expect(ownerKeyHashOf(SCRIPT_ADDRESS)).toBeNull();
    expect(ownerKeyHashOf(mainnetOf(LACE))).toBeNull();
    expect(ownerKeyHashOf(LACE.slice(0, -1) + (LACE.endsWith("q") ? "p" : "q"))).toBeNull();
    expect(ownerKeyHashOf("not an address")).toBeNull();
    expect(ownerKeyHashOf("addr_test1" + "q".repeat(300))).toBeNull();
  });
});

describe("parseCreateArgs", () => {
  it("needs --owner and fills sensible defaults", () => {
    fails([], /--owner/);
    const opts = parse("--owner", LACE);
    expect(opts).toMatchObject({ owner: LACE, capAda: 20, approvalAda: 10, depositAda: 20, merchants: {} });
    expect(opts.ownerKeyHash).toBe(ownerKeyHashOf(LACE));
  });

  it("takes --flag value and --flag=value", () => {
    const opts = parse(`--owner=${LACE}`, "--cap", "40", "--approval=off", "--deposit", "0");
    expect(opts).toMatchObject({ capAda: 40, approvalAda: null, depositAda: 0 });
  });

  it("refuses an owner that is not a preprod key address", () => {
    fails(["--owner", SCRIPT_ADDRESS], /preprod/);
    fails(["--owner", mainnetOf(LACE)], /preprod/);
  });

  it("keeps the cap and the approval inside the factory menus", () => {
    fails(["--owner", LACE, "--cap", "15"], /--cap/);
    fails(["--owner", LACE, "--cap", "2.5"], /entero/);
    fails(["--owner", LACE, "--approval", "7"], /--approval/);
    fails(["--owner", LACE, "--deposit", "5000"], /--deposit/);
    fails(["--owner", LACE, "--deposit", "-1"], /--deposit/);
  });

  it("parses merchants as name=address pairs", () => {
    const opts = parse("--owner", LACE, "--merchants", `clima-api=${LACE}, datos=${OTHER}`);
    expect(opts.merchants).toEqual({ "clima-api": LACE, datos: OTHER });
    fails(["--owner", LACE, "--merchants", `clima=${LACE},datos=${LACE}`], /ya está|listed already/);
    fails(["--owner", LACE, "--merchants", `clima=${LACE},clima=${OTHER}`], /dos veces|twice/);
    fails(["--owner", LACE, "--merchants", `bad name=${LACE}`], /nombre=dirección/);
    fails(["--owner", LACE, "--merchants", `clima=${mainnetOf(LACE)}`], /preprod/);
    fails(["--owner", LACE, "--merchants", "clima"], /nombre=dirección/);
  });

  it("refuses unknown, repeated and empty options", () => {
    fails(["--owner", LACE, "--mnemonic", "x"], /desconocida|Unknown/);
    fails(["--owner", LACE, "--owner", LACE], /dos veces|twice/);
    fails(["--owner"], /Falta el valor|needs a value/);
    fails(["--owner", "--cap", "20"], /Falta el valor|needs a value/);
    fails(["stray"], /stray/);
  });
});

describe("--agent", () => {
  const otherHash = ownerKeyHashOf(OTHER)!;

  it("is optional: without it the CLI makes the agent key", () => {
    expect(parse("--owner", LACE).agent).toBeNull();
  });

  it("takes the agent's preprod key address, the float goes there", () => {
    expect(parse("--owner", LACE, "--agent", OTHER).agent).toEqual({ keyHash: otherHash, address: OTHER });
  });

  it("takes a bare 56-hex key hash, the float goes to its enterprise address", () => {
    const agent = parse("--owner", LACE, `--agent=${otherHash.toUpperCase()}`).agent!;
    expect(agent.keyHash).toBe(otherHash);
    expect(agent.address).toBe(enterpriseAddressOf(otherHash));
    expect(parseTestnetAddress(agent.address)).toEqual({ type: 6, paymentHash: otherHash });
  });

  it("refuses anything else, and the owner's own key", () => {
    fails(["--owner", LACE, "--agent", "abc123"], /--agent/);
    fails(["--owner", LACE, "--agent", otherHash + "00"], /--agent/);
    fails(["--owner", LACE, "--agent", SCRIPT_ADDRESS], /--agent/);
    fails(["--owner", LACE, "--agent", mainnetOf(OTHER)], /--agent/);
    fails(["--owner", LACE, "--agent", LACE], /misma llave|same key/);
    fails(["--owner", LACE, "--agent", ownerKeyHashOf(LACE)!], /misma llave|same key/);
  });
});

describe("initialRules and fundingNeeded", () => {
  const opts = parse("--owner", LACE, "--merchants", `clima=${OTHER}`);

  it("builds the rules from the options", () => {
    expect(initialRules(opts, true)).toEqual([
      { kind: "cap", ada: 20 },
      { kind: "merchants", merchants: [OTHER] },
      { kind: "bigPayment", thresholdAda: 10 },
      { kind: "fee" },
    ]);
    expect(initialRules(parse("--owner", LACE, "--approval", "off"), false)).toEqual([{ kind: "cap", ada: 20 }]);
  });

  it("estimates a few hundred tADA, most of it reference scripts", () => {
    const keyHash = ownerKeyHashOf(LACE)!;
    const config = {
      owners: [keyHash, keyHash],
      ownerThreshold: 1,
      agentKeyHash: keyHash,
      recoveryAddress: LACE,
      capMenuAda: [5, 10, 20, 40, 80],
      intervalMs: DAY_MS,
      applyDelayMs: 60_000,
      protocol: record.deployment.protocol,
    };
    const need = fundingNeeded(config, initialRules(opts, true), opts.depositAda);
    expect(need.lovelace % 1_000_000n).toBe(0n);
    expect(need.referenceScripts).toBeGreaterThan(100_000_000n);
    expect(need.lovelace).toBeGreaterThan(need.referenceScripts + 20_000_000n);
    expect(need.lovelace).toBeLessThan(1_000_000_000n);
    expect(need.transactions).toBeGreaterThan(5);
  });
});
