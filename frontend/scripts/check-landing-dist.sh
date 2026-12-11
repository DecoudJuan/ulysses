#!/usr/bin/env bash
# The public site must carry no secret at all: not the LLM key, and not the
# demo agent key (that one is only meant for the gated demo build).
set -euo pipefail
out=dist-landing
if [ -f .env.local ]; then
  for name in LLM_API_KEY AGENT_MNEMONIC; do
    value=$(grep -E "^${name}=" .env.local | cut -d= -f2- || true)
    # One word of a mnemonic is common English; check the first three together.
    [ "$name" = AGENT_MNEMONIC ] && value=$(echo "$value" | awk "{print \$1\" \"\$2\" \"\$3}")
    if [ -n "${value// /}" ] && grep -r -F -l "$value" "$out" >/dev/null 2>&1; then
      echo "$name found in $out: the public site must not carry it." >&2
      exit 1
    fi
  done
fi
echo "landing: no secrets in $out"
