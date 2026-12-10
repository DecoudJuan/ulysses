#!/usr/bin/env bash
# Fails the build if the LLM API key value ends up in the client bundle.
# LLM_API_KEY must stay server-side (Vite dev proxy / Cloudflare Function);
# Vite only inlines VITE_-prefixed vars, so this should never match, but we
# check the built output directly rather than trust that by assumption.
set -euo pipefail

if [ -f .env.local ]; then
  key=$(grep -E '^LLM_API_KEY=' .env.local | cut -d= -f2- || true)
  if [ -n "${key:-}" ] && grep -r --include="*.js" -F -l "$key" dist/ >/dev/null 2>&1; then
    echo "LLM_API_KEY value found in dist/ — it must never reach the client bundle." >&2
    exit 1
  fi
fi

if grep -r --include="*.js" -l "LLM_API_KEY" dist/ >/dev/null 2>&1; then
  echo "The string LLM_API_KEY appears in dist/ — check nothing references it client-side." >&2
  exit 1
fi
