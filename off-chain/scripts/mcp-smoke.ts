/**
 * Smoke test of the Ulysses MCP server against the deployed wallet: starts it over
 * stdio like Claude Desktop would, lists the tools, reads the status, asks for a
 * quote, pays clima-api 1 tADA, tries an unlisted address (refused, nothing is
 * sent) and shows the history.
 *
 *   npx tsx scripts/mcp-smoke.ts [address that is not a merchant]
 *
 * With ULYSSES_SERVICES_URL set (a deployed Worker, or `just -f services/Justfile dev`)
 * it buys the weather over x402 instead of paying directly.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const client = new Client({ name: "ulysses-smoke", version: "0.0.0" });
await client.connect(
  new StdioClientTransport({
    command: "npx",
    args: ["tsx", "src/bin.ts", "mcp"],
    stderr: "inherit",
    env: process.env as Record<string, string>,
  }),
);

const call = async (name: string, args: Record<string, unknown> = {}) => {
  const r = (await client.callTool({ name, arguments: args })) as { content?: { text: string }[]; isError?: boolean };
  const text = (r.content ?? []).map((c) => c.text).join("\n");
  console.log(`\n> ${name} ${JSON.stringify(args)}${r.isError ? "  [refused]" : ""}\n${text}`);
  return text;
};

console.log("Tools:", (await client.listTools()).tools.map((t) => t.name).join(", "));
const status = await call("ulysses_status");
await call("ulysses_quote", { merchant: "clima-api", ada: 1 });
const service = /clima-api (\S+?)(,|$)/m.exec(status.split("Paid services")[1] ?? "")?.[1];
if (service) await call("ulysses_fetch", { url: `${service}?city=Rosario`, max_ada: 2 });
else await call("ulysses_pay", { merchant: "clima-api", ada: 1 });
const outsider =
  process.argv[2] ??
  "addr_test1qzkssgdmmp9n63tp2f8mrs9kwzmw0q2fwg90xrhxacpurc3ghs4nt57y3r23kwx8hkkwlhumhucls5vw8hahxvmq0w5sgu2q9k";
await call("ulysses_pay", { merchant: outsider, ada: 1 });
await call("ulysses_history", { limit: 5 });
await client.close();
