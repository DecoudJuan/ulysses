// Start an installed copy of the package like an MCP client would and list its
// tools. Proves the tarball is self-contained: no repository, no .env.
//
//   node smoke.mjs <path to node_modules/ulysses-wallet/dist/bin.js> <HOME with .ulysses/>
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const [bin, home] = process.argv.slice(2);
const client = new Client({ name: "ulysses-pack-smoke", version: "0.0.0" });
await client.connect(
  new StdioClientTransport({
    command: process.execPath,
    args: [bin, "mcp"],
    env: { ...process.env, HOME: home, USERPROFILE: home },
    stderr: "inherit",
  }),
);
const { tools } = await client.listTools();
for (const t of tools) {
  const a = t.annotations ?? {};
  console.log(`${t.name.padEnd(24)} ${a.readOnlyHint ? "read-only" : "writes   "}  ${t.description.slice(0, 70)}`);
}
await client.close();
if (tools.length !== 8) process.exit(1);
