import { describe, expect, it } from "vitest";
import { systemPromptFor } from "./agentRoute";

describe("agent language", () => {
  it("answers in Spanish by default and for unknown values", () => {
    for (const v of [undefined, "es", "fr", 3, null]) expect(systemPromptFor(v)).not.toContain("Always answer in English");
  });
  it("adds the English rule only for en", () => {
    expect(systemPromptFor("en")).toContain("Always answer in English");
  });
});
