// @vitest-environment node
import { describe, expect, it } from "vitest";
import { MeshWallet } from "@meshsdk/core";
import { agentKeyHashOf, agentKeyStorageKey, checkAgentKeyFile, KEY_ERRORS, parseAgentKeyFile } from "./agentKeyFile";

// A key brewed for the test, never a real one. Written the way the CLI writes it.
const words = MeshWallet.brew() as string[];
const file = words.join(" ") + "\n";

describe("parseAgentKeyFile", () => {
  it("reads the phrase the CLI writes", () => {
    expect(parseAgentKeyFile(file)).toEqual({ ok: true, words });
  });

  it("tolerates a BOM and Windows line ends", () => {
    expect(parseAgentKeyFile("﻿" + words.join(" ") + "\r\n")).toEqual({ ok: true, words });
  });

  it("refuses an empty file", () => {
    expect(parseAgentKeyFile("  \n")).toEqual({ ok: false, error: KEY_ERRORS.empty });
  });

  it("recognizes config.json picked by mistake", () => {
    expect(parseAgentKeyFile('{ "network": "preprod" }')).toEqual({ ok: false, error: KEY_ERRORS.config });
  });

  it("refuses text that is not a recovery phrase", () => {
    expect(parseAgentKeyFile("hola que tal")).toEqual({ ok: false, error: KEY_ERRORS.notPhrase });
    expect(parseAgentKeyFile(words.slice(0, 13).join(" "))).toEqual({ ok: false, error: KEY_ERRORS.notPhrase });
    expect(parseAgentKeyFile(words.map((w) => w.toUpperCase()).join(" "))).toEqual({ ok: false, error: KEY_ERRORS.notPhrase });
  });
});

describe("checkAgentKeyFile", () => {
  it("accepts the key whose hash the wallet lists", async () => {
    const hash = await agentKeyHashOf(words);
    expect(hash).toMatch(/^[0-9a-f]{56}$/);
    expect(await checkAgentKeyFile(file, [hash])).toEqual({ ok: true, words, keyHash: hash });
  });

  it("refuses a valid key of another agent", async () => {
    const other = await agentKeyHashOf(MeshWallet.brew() as string[]);
    expect(await checkAgentKeyFile(file, [other])).toEqual({ ok: false, error: KEY_ERRORS.mismatch });
  });

  it("refuses when the wallet lists no agent", async () => {
    expect(await checkAgentKeyFile(file, [])).toEqual({ ok: false, error: KEY_ERRORS.mismatch });
  });

  it("does not derive anything from a file that does not parse", async () => {
    let called = false;
    const derive = async () => {
      called = true;
      return "x";
    };
    expect(await checkAgentKeyFile("{}", ["x"], derive)).toEqual({ ok: false, error: KEY_ERRORS.config });
    expect(called).toBe(false);
  });

  it("turns a derivation failure into a plain error", async () => {
    const derive = async () => {
      throw new Error("bad checksum");
    };
    expect(await checkAgentKeyFile(file, ["x"], derive)).toEqual({ ok: false, error: KEY_ERRORS.notPhrase });
  });
});

describe("agentKeyStorageKey", () => {
  it("keys the storage by wallet address", () => {
    expect(agentKeyStorageKey("addr_test1abc")).toBe("ulysses.agentKey.addr_test1abc");
  });
});
