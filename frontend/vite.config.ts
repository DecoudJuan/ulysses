/// <reference types="vitest/config" />
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'
import { nodePolyfills } from 'vite-plugin-node-polyfills'
import { ulyssesAgentDevPlugin } from './vite.agentPlugin.js'
import { ulyssesChainProxyDevPlugin } from './vite.chainProxyPlugin.js'

const SITE = 'https://ulysses-wallet.pages.dev'
const DESCRIPTION =
  'Ulysses is a wallet for AI agents on Cardano: the agent pays on its own and an on-chain contract sets its limits. Spending caps, allowed merchants and your signature for large payments.'

const LANDING_HEAD = `<title>Ulysses · The contract your agent cannot break</title>
    <meta name="description" content="${DESCRIPTION}" />
    <link rel="canonical" href="${SITE}/" />
    <meta name="theme-color" content="#031a28" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Ulysses" />
    <meta property="og:locale" content="en_US" />
    <meta property="og:locale:alternate" content="es_AR" />
    <meta property="og:url" content="${SITE}/" />
    <meta property="og:title" content="Ulysses · Your agent pays on its own. The contract sets the limits." />
    <meta property="og:description" content="${DESCRIPTION}" />
    <meta property="og:image" content="${SITE}/landing/hero.jpg" />
    <meta property="og:image:width" content="1344" />
    <meta property="og:image:height" content="756" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="Ulysses · The contract your agent cannot break" />
    <meta name="twitter:description" content="${DESCRIPTION}" />
    <meta name="twitter:image" content="${SITE}/landing/hero.jpg" />
    <script type="application/ld+json">${JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: 'Ulysses',
      applicationCategory: 'FinanceApplication',
      operatingSystem: 'Web',
      description: DESCRIPTION,
      url: `${SITE}/`,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    })}</script>`

const LANDING_HEAD_STYLE = `<style>html,body{background:#06121c}body::before,body::after{display:none!important}</style>`

/** The legal and technical pages: each gets its own HTML with its own title and canonical. */
const LEGAL_PAGES: Record<string, { title: string; description: string }> = {
  privacidad: { title: 'Privacy policy', description: 'What data the Ulysses demo and site keep, where, and for how long.' },
  terminos: { title: 'Terms of use', description: 'The terms for using the Ulysses site and its test-network demo.' },
  cookies: { title: 'Cookies and local storage', description: 'What the Ulysses site and demo store in your browser, and why.' },
  technical: { title: 'Technical details', description: 'How Ulysses works: the on-chain wallet contract, its clauses, the agent key and the MCP server.' },
}

/** The landing head rewritten for one legal page: title, description, canonical and Open Graph point at it. */
export function legalHtml(html: string, slug: string): string {
  const page = LEGAL_PAGES[slug]
  const url = `${SITE}/${slug}`
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
  return html
    .replace(/<title>[^<]*<\/title>/, `<title>${esc(page.title)} · Ulysses</title>`)
    .replace(/<meta name="description" content="[^"]*" \/>/, `<meta name="description" content="${esc(page.description)}" />`)
    .replace(/<link rel="canonical" href="[^"]*" \/>/, `<link rel="canonical" href="${url}" />`)
    .replace(/<meta property="og:url" content="[^"]*" \/>/, `<meta property="og:url" content="${url}" />`)
    .replace(/<meta property="og:title" content="[^"]*" \/>/, `<meta property="og:title" content="${esc(page.title)} · Ulysses" />`)
    .replace(/<meta property="og:description" content="[^"]*" \/>/, `<meta property="og:description" content="${esc(page.description)}" />`)
    .replace(/<meta name="twitter:title" content="[^"]*" \/>/, `<meta name="twitter:title" content="${esc(page.title)} · Ulysses" />`)
    .replace(/<meta name="twitter:description" content="[^"]*" \/>/, `<meta name="twitter:description" content="${esc(page.description)}" />`)
    .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/, '')
}

const DEMO_HEAD = `<title>Ulysses · demo</title>
    <meta name="robots" content="noindex, nofollow" />`

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // Empty prefix: also loads LLM_API_KEY/LLM_MODEL, which deliberately have
  // no VITE_ prefix so Vite's client-env exposure never picks them up.
  const env = loadEnv(mode, process.cwd(), '')
  // `--mode landing` builds the public site: the landing and the legal pages,
  // without the demo agent key and without the access gate (deployed apart).
  const landing = mode === 'landing'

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
    envPrefix: landing ? ['VITE_'] : ['VITE_', 'AGENT_MNEMONIC'],
    build: { outDir: landing ? 'dist-landing' : 'dist' },
    server: { fs: { allow: ['..'] } },
    plugins: [
      react(),
      {
        name: 'ulysses-head',
        transformIndexHtml(html: string) {
          // index.html ships `lang="en"` for both builds; lib/lang.ts sets the
          // real one on <html> at runtime (?lang=, then the saved choice,
          // then English), so nothing is rewritten here.
          return html
            .replace('<title>Ulysses</title>', landing ? LANDING_HEAD + LANDING_HEAD_STYLE : DEMO_HEAD)
        },
        // Pages serves /privacidad from privacidad.html: each legal page gets
        // its own head instead of declaring itself a copy of the home.
        writeBundle(options) {
          if (!landing || !options.dir) return
          const html = readFileSync(join(options.dir, 'index.html'), 'utf8')
          for (const slug of Object.keys(LEGAL_PAGES)) writeFileSync(join(options.dir, `${slug}.html`), legalHtml(html, slug))
        },
      },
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
