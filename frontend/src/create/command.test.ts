import { describe, expect, it } from "vitest";
import { buildCreateCommand, CLI_VERSION, DEFAULT_RULES } from "./command";
import { walletFromPath } from "../ulysses/registry";

const LACE =
  "addr_test1qp8lathmmah0zjjyyrtapqeqzlatml4p5ywxqxkz6kke4klcprsrl7ddj6sgx2mjue69v9hgkax3zurp5jrfwhd32sjqc8ak0q";
const SHOP =
  "addr_test1qqjdwfhmac78p5cza7qta6c09xsssmmyxwsvz3jyc7we2awfuqtarfk7q6dmmdmaxhy7dz9x2e7re9erpp9g3s3gup3qcan7lt";

describe("buildCreateCommand", () => {
  it("fills the owner and the default rules", () => {
    expect(buildCreateCommand(LACE, DEFAULT_RULES)).toBe(
      `npx -y ulysses-wallet@${CLI_VERSION} create --owner ${LACE} --cap 20 --approval 10 --deposit 20`,
    );
  });

  it("quotes the merchant list and writes off for no approval", () => {
    const cmd = buildCreateCommand(LACE, {
      capAda: 40,
      approvalAda: null,
      depositAda: 0,
      merchants: [{ name: "clima-api", address: ` ${SHOP} ` }],
    });
    expect(cmd).toContain("--cap 40 --approval off --deposit 0");
    expect(cmd).toContain(`--merchants "clima-api=${SHOP}"`);
  });

  it("passes the browser-made agent by its public address only", () => {
    expect(buildCreateCommand(LACE, DEFAULT_RULES, CLI_VERSION, SHOP)).toBe(
      `npx -y ulysses-wallet@${CLI_VERSION} create --owner ${LACE} --cap 20 --approval 10 --deposit 20 --agent ${SHOP}`,
    );
    expect(() => buildCreateCommand(LACE, DEFAULT_RULES, CLI_VERSION, `${SHOP} --x`)).toThrow();
    expect(() => buildCreateCommand(LACE, DEFAULT_RULES, CLI_VERSION, LACE)).toThrow();
  });

  it("never builds a command from something that is not plain bech32 or a plain name", () => {
    expect(() => buildCreateCommand(`${LACE}; rm -rf ~`, DEFAULT_RULES)).toThrow();
    expect(() => buildCreateCommand(LACE, { ...DEFAULT_RULES, merchants: [{ name: "a\"b", address: SHOP }] })).toThrow();
    expect(() => buildCreateCommand(LACE, { ...DEFAULT_RULES, merchants: [{ name: "a", address: "$(whoami)" }] })).toThrow();
    expect(() => buildCreateCommand(LACE, { ...DEFAULT_RULES, capAda: 15 })).toThrow();
    expect(() => buildCreateCommand(LACE, { ...DEFAULT_RULES, depositAda: 1.5 })).toThrow();
  });
});

describe("walletFromPath", () => {
  it("reads /w/<address> and nothing else", () => {
    expect(walletFromPath(`/w/${SHOP}`)).toBe(SHOP);
    expect(walletFromPath(`/w/${SHOP}/`)).toBe(SHOP);
    expect(walletFromPath("/w/addr1qxyz")).toBeNull();
    expect(walletFromPath("/ajustes")).toBeNull();
    expect(walletFromPath(`/w/${SHOP}/x`)).toBeNull();
  });
});
