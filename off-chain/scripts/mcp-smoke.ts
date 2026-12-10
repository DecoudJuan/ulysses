/**
 * Smoke test of the Leash MCP server against the deployed wallet: starts it over
 * stdio like Claude Desktop would, lists the tools, reads the status, pays
 * clima-api 1 tADA and tries an unlisted address (refused by the chain rules).
 *
 *   npx tsx scripts/mcp-smoke.ts
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const client = new Client({ name: "leash-smoke", version: "0.0.0" });
await client.connect(new StdioClientTransport({ command: "npx", args: ["tsx", "src/mcp.ts"], stderr: "inherit" }));

const show = (r: unknown) =>
  ((r as { content: { text: string }[] }).content ?? []).map((c) => c.text).join("\n");

console.log("Tools:", (await client.listTools()).tools.map((t) => t.name).join(", "));
console.log("\n> leash_status\n" + show(await client.callTool({ name: "leash_status", arguments: {} })));
console.log("\n> leash_pay clima-api 1\n" + show(await client.callTool({ name: "leash_pay", arguments: { merchant: "clima-api", ada: 1 } })));
const outsider = process.argv[2] ?? "addr_test1qzkssgdmmp9n63tp2f8mrs9kwzmw0q2fwg90xrhxacpurc3ghs4nt57y3r23kwx8hkkwlhumhucls5vw8hahxvmq0w5sgu2q9k";
console.log("\n> leash_pay <unlisted address> 1\n" + show(await client.callTool({ name: "leash_pay", arguments: { merchant: outsider, ada: 1 } })));
await client.close();
