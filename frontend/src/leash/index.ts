// Single switch point: once off-chain/src/leash/index.ts ships, replace the
// line below with `export * from "leash-off-chain"` (or whatever Juan names
// the package import) and delete mock.ts. Nothing else in the frontend
// should import mock.ts or types.ts directly.
export * from "./mock";
export * from "./types";
export { mockLeash as leash } from "./mock";
