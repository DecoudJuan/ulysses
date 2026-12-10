/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { nodePolyfills } from 'vite-plugin-node-polyfills'
import { ulyssesAgentDevPlugin } from './vite.agentPlugin.js'
import { ulyssesChainProxyDevPlugin } from './vite.chainProxyPlugin.js'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // Empty prefix: also loads LLM_API_KEY/LLM_MODEL, which deliberately have
  // no VITE_ prefix so Vite's client-env exposure never picks them up.
  const env = loadEnv(mode, process.cwd(), '')

  return {
    // ulysses-off-chain is a symlinked local package (file:../off-chain) with
    // its own node_modules; without this, Vite resolves some of its deps
    // (e.g. buffer, pulled in by @meshsdk/core-cst) against *that* tree
    // instead of frontend's, and ends up with two inconsistent resolutions
    // of the same bare specifier, which breaks the production build.
    resolve: {
      preserveSymlinks: true,
    },
    // Vite only exposes VITE_-prefixed env vars to client code by default.
    // AGENT_MNEMONIC is the one deliberate exception (demo-only convenience,
    // see src/wallet/useAgentKey.ts) — LLM_API_KEY and KOIOS_API_KEY stay
    // server-side because they aren't listed here.
    envPrefix: ['VITE_', 'AGENT_MNEMONIC'],
    plugins: [
      react(),
      // @meshsdk/core's bundled deps reach for Node's `global`, `process`
      // and `Buffer` at module load, which don't exist in a browser;
      // without this the app throws "global/process is not defined"
      // before anything renders.
      nodePolyfills({
        globals: { Buffer: true, global: true, process: true },
      }),
      ulyssesAgentDevPlugin({ LLM_API_KEY: env.LLM_API_KEY ?? '', LLM_MODEL: env.LLM_MODEL ?? '' }),
      ulyssesChainProxyDevPlugin({ KOIOS_API_KEY: env.KOIOS_API_KEY ?? '' }),
    ],
    test: {
      environment: 'jsdom',
    },
  }
})
