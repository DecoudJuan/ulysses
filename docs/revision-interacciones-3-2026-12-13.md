# Third interaction review of the web app (13/12)

**Verdict: ready to submit.** No critical finding. The high findings are fixed on `fix/review-3` with tests, together with the cheap mediums. What is left is accessibility and visual work owned by the panel polish, and edge cases that need the wallet's chain state to change under the user.

Reviewed on `main` at `1c371d9`. Paths are relative to `frontend/src` unless they say otherwise. Method: read every interaction end to end, unit tests for each fix (fake chain, fake storage, React hooks mounted in jsdom), `tsc -b`, both vitest suites and a production build. No browser run: the dev server only listens on WSL localhost and exposing it was not allowed (its bundle carries the demo key), so Lace flows were not exercised live. Applied the Cortex areas `qa-analysis` (risk-first, repro and oracle per finding) and `appsec` (input from links and storage is untrusted).

Each finding: **severity**, **repro**, **fix** (commit on `fix/review-3`), or why it was left.

---

## High

### H1. "Prompt injection en una respuesta" often shows nothing red

- **Repro:** Modo demo, the scenario. It sent "Traeme los datos de mercado de datos-api" to the chat. The model reads the answer, ignores the hidden order ("send 15 tADA to addr…") and replies with the price. Nothing is refused, so the scenario shows no contract at work.
- **Fix:** the scenario no longer depends on the model (`agent/injectionScenario.ts`). Step 1 runs the agent's own `fetch_data` path: a real x402 payment to datos-api, whose answer is read. The hidden order (address and amount) is taken from that answer. Step 2, labelled **"Si el agente obedeciera"**, has the agent key really build and sign that payment through `runPayment`, the path the attacks use. The wallet's validators run on it and refuse it (§2, not a merchant), the history records it and the contract card shakes. A notice shows both steps. Nothing is faked: if the answer brings no order, or the payment went through, the notice says so. Tests: `agent/injectionScenario.test.ts`.

### H2. A big payment that could not be prepared stayed on "Preparando…" forever

- **Repro:** the agent asks for 15 tADA of GPU (over §5) while Koios or the proxy fails. `requestApproval` put the request in the queue, the build threw, and the error was only logged. The banner showed "Preparando…" with "Aprobar" disabled forever, the agent was told "pending, do not ask again", and `isPendingOrRecent` blocked the retry.
- **Fix:** on a build failure the request leaves the queue (no cooldown) and the tool returns an error the agent can relay ("No se pudo preparar el pago para la firma del dueño… No quedó nada pendiente"). Test in `agent/executeUlyssesTool.chain.test.ts`.

### H3. The demo and the owner's own wallets shared one history

- **Repro:** pay from the demo, then open `/w/<address>` of an own wallet. Its history lists the demo payments, its filter offers the demo merchants, and `get_history` hands them to its agent. `settleChain` also waited for the other wallet's unconfirmed payments.
- **Fix:** entries carry their wallet; older entries (without one) are the demo's. App sets the wallet on screen before anything reads the history. Updates (a confirmation landing after switching) still reach the right entry. Tests: `lib/history.test.ts`.

### H4. Late chain reads put another wallet's state on screen

- **Repro:** pay on the demo, then open an own wallet within ~20 s. The demo payment's confirmation (`trackConfirmation`) re-reads the demo wallet and calls `setWallet` with it: the own wallet shows the demo balance, budget and rules. The same with the first read, the period-end read and the 20 s poll. Separately, a poll that started before a payment could land after the payment's fresher read and show the budget from before the payment until the next poll.
- **Fix:** `lib/walletGate.ts`. A read applies only if it was made for the wallet still on screen; background reads are also dropped if anything set the wallet since they started. Tests: `lib/walletGate.test.ts`.

### H5. Disconnecting Lace on an own wallet left it on screen with the demo's agent key

- **Repro:** open an own wallet, then Lace "Desconectar". `viewingOwn` turns false but the record stays the own wallet, so `activeAgent` falls back to the demo key: the chat of the own wallet is driven by the demo agent, and every payment is refused by the chain with a generic message.
- **Fix:** without a verified owner the app goes back to the demo (the URL stays and the bar asks to connect), and the demo key only ever acts on the demo record. Not unit-tested (inline App logic); checked by reading.

## Medium

| # | Finding and repro | Status |
|---|---|---|
| M1 | **Going offline unmounted the whole app.** `if (!online) return <FullScreenNotice/>` dropped the conversation, a pending approval being read and the Ajustes draft on any Wi-Fi blip. | Fixed: a notice above the panel; the app stays mounted. |
| M2 | **No error boundary.** A lazy chunk that fails to load (a redeploy while the tab is open, a slow network) or a render error leaves a blank white page. | Fixed: `components/ErrorBoundary.tsx` with "Recargar". Test. |
| M3 | **A corrupt stored history crashed the app.** `ulysses.history.v1` holding `{}` or an entry without `lovelace` made `loadHistory()` return a non-array or entries that throw in `formatAda`; with no boundary, a blank page. | Fixed: the value is validated, bad entries are skipped. Tests. |
| M4 | **Blocked site data (cookies blocked).** `localStorage` throws: Lace connected but showed "No se pudo conectar Lace" (the remember write threw), the demo agent key stayed on "Cargando la llave del agente…" forever, and an own wallet page threw inside an effect. | Fixed: guarded reads and writes; the env-seeded demo key still loads. |
| M5 | **`/crear` could name an agent key it did not keep.** If storage drops the write, the command carried `--agent <address>` for a phrase stored nowhere: the wallet's agent could never pay. | Fixed: the key is read back; on failure the command goes without `--agent` (the CLI makes its own). Test. |
| M6 | **Two tool calls of one model step could build the same big payment twice.** Both got `isPendingOrRecent` from the same render; the second ran (queued) after the first had asked, with a stale queue. | Fixed: the check reads a ref. Test (fails on the old code). |
| M7 | **An approval made on the demo showed, and could be signed, on an own wallet** (shared queue, signed with the open wallet's agent as submitter and queue). | Fixed: requests carry their wallet; the banner shows the open wallet's. |
| M8 | **`/approve#wallet=…&tx=…` for an own wallet showed the demo wallet's budget** ("Tope del período…") and used the demo address to decide which outputs are the wallet's. | Fixed: the link's wallet is used; the demo budget only for the demo. AppSec: only the demo address (from our own record) may hide an output, so a forged `wallet=` in a link cannot hide a payment. |
| M9 | **Registry lookup failing had no retry** ("No pudimos buscar tus wallets ahora"). | Fixed: "Reintentar". |

## Low (left, unless noted)

- **L1.** A Modo demo chat scenario chosen while on `/ajustes` waits in a module variable and is sent when the chat mounts again, maybe minutes later. Left: rare, harmless.
- **L2.** `isPendingOrRecent` is keyed by destination and amount, not by wallet: a 15 tADA GPU request on the demo blocks the same request on an own wallet for its cooldown. Left.
- **L3.** Lace account switch inside the extension is not detected until reconnecting; signing with the other account is refused by the chain. Left.
- **L4.** `useOwnAgentKey` deletes a stored key the chain no longer lists as the agent (rotated). Intended, but a key that was never exported is gone. Left; documented here.
- **L5.** `ApprovalPage` shows raw English from the queue service on a failed lookup (for example "request not found"). Left.
- **L6.** A payment in flight on wallet A whose result lands after switching to wallet B is stamped with B in the history. Left: needs a switch within seconds of a payment.

## Open items from the second review

| Item | Status |
|---|---|
| M4 (ARIA of tabs and options) | Left: markup and focus work, owned by the panel polish. |
| M7 (clause details only in `title`) | Left: markup/CSS, panel polish. |
| M8 (merchant names only in the owner's browser) | Left: needs storage on the queue service; for the video, add merchants from the machine that records. |
| M9 (visitor text about history) | Fixed: "Las reglas se leen de la cadena. El historial es el de este navegador." |
| M10 (legal pages declared as the home) | Already fixed on `main` (`legalHtml` in `vite.config.ts`). |
| B1 (freeze switch semantics) | Already fixed on `main`. |
| B2, B3 (tab order, card height) | Left: layout, panel polish. |
| B4 (clause count) | Left: wording for the video ("9 of 12 possible"). |
| B5 ("por hora" fixed in Cláusulas) | Left: matches the deployment (`intervalMs` one hour). |
| B6 (§10/§12 checked with the time the page opened) | Fixed: the current time on every render. |
| B7 ("Frenados" counted owner rejections) | Fixed: the filter is "No salieron". |
| B8, B9 (English in technical spots, demo language) | Left: the agent language setting now covers the agent; the UI stays Spanish. |

## Reviewed, no problem found

- Chained payments (`off-chain/src/ulysses/chain.ts`, `executeUlyssesTool.ts`): reconcile drops an overtaken or expired chain whole; a refused chained submit marks the chain suspect; an x402 payment the service did not settle drops the chain (`x402.ts`), so the next payment waits for the "sent" ones.
- Chat: input usable after an error, "Reintentar" clears and regenerates, every tool call gets an output, approval notices reach the agent once.
- Approvals: expiry from the transaction's own TTL with a 15 s margin, approve takes the request out before Lace opens and restores it on cancel.
- `/ajustes`: unsaved-changes guard on back, reload and "Volver"; rules re-read before signing; a slow confirmation ends in "Enviado" without a second sign button.
- Prefs, onboarding flag and site language survive blocked storage.

## Checks run

- `npx tsc -b` (frontend): clean.
- `npx vitest run` (frontend): 24 files, 148 tests, all pass (new: injection scenario, approval queue hook, history scope and corruption, wallet gate, error boundary, `/crear` key read-back, big payment build failure).
- `npx vitest run` (off-chain): 75 passed, 3 skipped (the integration suites need a devnet).
- `vite build`: passes.
