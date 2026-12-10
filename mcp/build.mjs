// Build the npm package: one file with the Ulysses code (off-chain/src), its
// dependencies left as real, exactly pinned dependencies, plus the record of
// the demo wallet so the server works with no configuration.
import { execFileSync } from "node:child_process";
import { chmodSync, cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

// The validators' compiled code, bundled as a module (off-chain's own step).
execFileSync("node", ["scripts/bundle-blueprint.mjs"], { cwd: join(root, "off-chain"), stdio: "inherit" });

rmSync(join(here, "dist"), { recursive: true, force: true });
await build({
  entryPoints: [join(root, "off-chain/src/bin.ts")],
  outfile: join(here, "dist/bin.js"),
  bundle: true,
  packages: "external",
  platform: "node",
  format: "esm",
  target: "node22",
  legalComments: "none",
});
chmodSync(join(here, "dist/bin.js"), 0o755);

mkdirSync(join(here, "dist/deployments"), { recursive: true });
cpSync(join(root, "deployments/preprod.json"), join(here, "dist/deployments/preprod.json"));
if (existsSync(join(root, "LICENSE"))) cpSync(join(root, "LICENSE"), join(here, "LICENSE"));
console.log("Built mcp/dist/bin.js");
