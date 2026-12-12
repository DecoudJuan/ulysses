#!/usr/bin/env node
/**
 * The `ulysses-wallet` command (npm): the MCP server of a Ulysses wallet.
 *
 *   npx ulysses-wallet init            create ~/.ulysses/config.json and an agent key
 *   npx ulysses-wallet create --owner <addr_test1...> [--cap N] [--approval N|off]
 *                     [--merchants name=addr,...] [--deposit N]
 *                                      create your own wallet, owned by your Lace (see src/create.ts)
 *   npx ulysses-wallet mcp             run the MCP server over stdio (the default)
 *   npx ulysses-wallet --config <path> ...
 *
 * It only ever holds the agent key. See src/config.ts for the config file.
 */
import { MeshWallet } from "@meshsdk/core";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";

import { initConfig, loadRuntime } from "./config.js";
import { CreateArgsError, runCreate } from "./create.js";
import { createUlyssesServer, SERVER_VERSION } from "./mcp.js";
import { createProvider, walletFromMnemonic } from "./node.js";

async function init() {
  const brewed = MeshWallet.brew();
  const fresh = Array.isArray(brewed) ? brewed : String(brewed).split(" ");
  const { config, keyFile, created } = initConfig(fresh);
  const rt = await loadRuntime(["--config", config]);
  const agent = await walletFromMnemonic(rt.agentWords, createProvider(rt.env.provider), rt.env.networkId);
  console.log(created ? `Agent key created: ${keyFile}` : `Agent key kept: ${keyFile}`);
  console.log(`Config:            ${config}`);
  console.log(`Agent address:     ${agent.address}`);
  console.log(`Agent key hash:    ${agent.keyHash}`);
  console.log("");
  console.log("Next:");
  console.log("  1. In the Ulysses app, the owner creates a wallet (or rotates its agent) with that agent address.");
  console.log('  2. Put the deployment record of that wallet in the config file ("deployment": "<path>").');
  console.log("  3. Send the agent address a few ADA: it pays the fees. Keep it small, it has no rules of its own.");
  console.log(`  4. Add the server to your MCP client: { "command": "npx", "args": ["-y", "ulysses-wallet@${SERVER_VERSION}"] }`);
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--version")) return console.log(SERVER_VERSION);
  const command = args.find((a, i) => !a.startsWith("--") && args[i - 1] !== "--config") ?? "mcp";
  if (command === "init") return init();
  if (command === "create") {
    try {
      return await runCreate(args.slice(args.indexOf("create") + 1));
    } catch (err) {
      if (!(err instanceof CreateArgsError)) throw err;
      console.error(err.message);
      console.error("");
      console.error("Usage: ulysses-wallet create --owner <addr_test1...> [--cap 5|10|20|40|80] [--approval 5|10|20|50|off]");
      console.error("                             [--merchants name=addr_test1...,name=addr_test1...] [--deposit <tADA>]");
      process.exit(2);
    }
  }
  if (command !== "mcp") {
    console.error("Usage: ulysses-wallet [init | create | mcp] [--config <path>]");
    process.exit(2);
  }
  const rt = await loadRuntime(args);
  const { server, agentAddress, walletAddress } = await createUlyssesServer(rt);
  await server.connect(new StdioServerTransport());
  console.error(`ulysses MCP server ${SERVER_VERSION} ready (${rt.env.network}, settings from ${rt.source})`);
  console.error(`  wallet ${walletAddress}`);
  console.error(`  agent  ${agentAddress}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
