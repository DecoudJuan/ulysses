/// <reference types="vite/client" />

interface ImportMetaEnv {
  // Demo-only convenience; see src/wallet/useAgentKey.ts and vite.config.ts.
  readonly AGENT_MNEMONIC?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
