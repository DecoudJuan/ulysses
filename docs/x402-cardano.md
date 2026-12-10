# x402 on Cardano: a proposal, and how Ulysses uses it

[x402](https://x402.org) is a way to charge for an HTTP resource with HTTP itself: the server answers
`402 Payment Required` with what it accepts, the client pays and asks again. It was designed around EVM and
Solana signatures. This document says how the same exchange works on Cardano, as implemented in this
repository: the paying side in [`off-chain/src/ulysses/x402.ts`](../off-chain/src/ulysses/x402.ts), the wire format
in [`x402-wire.ts`](../off-chain/src/ulysses/x402-wire.ts) and a resource server in
[`services/`](../services/) (a Cloudflare Worker with three demo services).

It follows protocol **version 2** (headers `PAYMENT-REQUIRED`, `PAYMENT-SIGNATURE`, `PAYMENT-RESPONSE`, CAIP-2
network ids). It is a proposal: there is no Cardano scheme in the x402 specification yet.

## The exchange

```
client                                   resource server                    Cardano
  | GET /x402/clima?city=Rosario               |                               |
  |------------------------------------------->|                               |
  | 402  PAYMENT-REQUIRED: base64(PaymentRequired)                             |
  |<-------------------------------------------|                               |
  |  build a transaction that pays payTo        |                               |
  |  `amount`, sign it                          |                               |
  | GET ...  PAYMENT-SIGNATURE: base64(PaymentPayload)                         |
  |------------------------------------------->|  read the outputs from the    |
  |                                            |  bytes; submit                |
  |                                            |------------------------------>|
  |                                            |  accepted (or refused)        |
  |                                            |<------------------------------|
  | 200  PAYMENT-RESPONSE: base64(SettlementResponse)  + the resource          |
  |<-------------------------------------------|                               |
```

### `PaymentRequired` (402 answer; also sent as the JSON body)

```json
{
  "x402Version": 2,
  "resource": { "url": "https://…/x402/clima", "description": "Weather for a city", "mimeType": "application/json" },
  "accepts": [
    {
      "scheme": "exact",
      "network": "cip34:0-1",
      "amount": "1000000",
      "asset": "lovelace",
      "payTo": "addr_test1qp8lathm…",
      "maxTimeoutSeconds": 120,
      "extra": { "settlement": "mempool" }
    }
  ]
}
```

- `network` is a CAIP-2 id. For Cardano that is the CIP-34 form, network id and protocol magic:
  `cip34:1-764824073` (mainnet), `cip34:0-1` (preprod), `cip34:0-2` (preview).
- `asset` is `lovelace` for ADA. A native token would be its `policyId + assetName` in hex (not implemented here:
  Ulysses budgets are in ADA).
- `amount` is in the asset's smallest unit. An ADA payment cannot be below what an output must carry (about 1 ADA).
- `extra.settlement` says when the server serves: `mempool` (as soon as the network accepts the transaction) or
  `block` (once it is in a block).

### `PaymentPayload` (`PAYMENT-SIGNATURE`)

```json
{
  "x402Version": 2,
  "resource": { "url": "https://…/x402/clima" },
  "accepted": { "scheme": "exact", "network": "cip34:0-1", "amount": "1000000", "asset": "lovelace", "payTo": "addr_test1qp8lathm…" },
  "payload": { "transaction": "84a8…" }
}
```

`payload.transaction` is a complete signed Cardano transaction in CBOR hex. This is the one real difference
from the EVM scheme, where the payload is a signed authorization that a facilitator turns into a transaction.
On Cardano the payer has to build the transaction anyway (inputs, change, fee, and for a script wallet the
scripts and their redeemers), so the natural thing to hand over is the transaction itself. The server can add
nothing to it and change nothing in it: any change breaks the signatures.

### `SettlementResponse` (`PAYMENT-RESPONSE`)

```json
{ "success": true, "transaction": "<transaction hash>", "network": "cip34:0-1", "payer": "<key hash of a signer>" }
```

## What the resource server checks

1. The header decodes and `payload.transaction` is a Cardano transaction.
2. Reading the outputs **from the bytes**: the outputs to `payTo` that carry no datum add up to at least
   `amount`. (An output with a datum may be spendable by somebody else's script; it does not count.)
3. The transaction hash, computed from the body bytes, was not used before.
4. It submits the transaction. Only an acceptance by the network counts as paid; any error is answered with
   `402` again.
5. For `settlement: block`, it waits until the transaction is in a block before serving.

The server does not need a wallet, a key or a facilitator. It needs a way to submit a transaction and, for
`block` settlement, to ask whether one is confirmed. The demo Worker uses Koios for both, without an API key.

## Single use, without a database of nonces

A Cardano transaction spends specific inputs, so the network accepts it once: a second submission of the same
bytes is refused because its inputs are gone. That is what makes a payment single use here, not a counter kept
by the server. The Worker also remembers used hashes in KV, which only saves a round trip for an honest retry;
KV is eventually consistent and is not what the guarantee rests on.

What is left open with `mempool` settlement: a payer who also controls the inputs could race the transaction
with a conflicting one before a block includes it, and get a resource for free. With a Ulysses wallet the payer
cannot do that to the wallet's input alone (spending it needs the same rules), but it can with the fee input
of the agent key. So `mempool` is for cheap resources, and anything worth stealing uses `block`. In the demo,
clima-api (1 tADA) and datos-api (2 tADA) serve at `mempool` and gpu-api (15 tADA) waits for the block.

## Paying with a Ulysses wallet

x402 leaves budgets out of scope on purpose. Ulysses is one answer for the paying side: the transaction in
`PAYMENT-SIGNATURE` is a Ulysses payment, built by `buildPay`, so it exists only if the wallet's rules allow it.

`fetchPaid(url, options)`:

1. `GET` the URL, without following redirects, with a timeout and a size cap.
2. On `402`, pick the offer for this network (`exact`, `lovelace`).
3. Refuse it, before signing anything, if the price is above the caller's `maxLovelace`, if the caller's
   `review` objects (the MCP server checks that `payTo` is the address registered for that service), or if
   the wallet's rules would refuse it (`precheckPayment`: frozen, not a merchant, over the budget, needs an
   owner's approval).
4. Build and sign the payment as the agent, send it in `PAYMENT-SIGNATURE`, once.
5. Return the answer with what happened: `free`, `paid`, `refused` (nothing was signed) or `unsettled` (the
   payment was handed over and the server did not deliver: it may still be charged).

The price a server asks is bounded three times: by `max_ada` of the call, by the merchant list (the address must
be one the owner allowed) and by the period's budget, the last two on chain. A big price (above the wallet's
approval threshold) is not paid by `ulysses_fetch` at all: the agent asks the owner with
`ulysses_request_approval`.

`fetchPaid` is browser-safe, so the web app can use it against the same services.

## Try it

```sh
just -f services/Justfile dev                       # the Worker on http://localhost:8787
curl -i http://localhost:8787/x402/clima            # 402, with PAYMENT-REQUIRED
ULYSSES_SERVICES_URL=http://localhost:8787 just -f off-chain/Justfile mcp-smoke   # pays it through the MCP server
```

`mcp.integration.test.ts` runs the whole exchange against a devnet, with the Worker's real handler.

## Open questions for a standard

- The id of native tokens in `asset` (hex unit, or a CIP-14 fingerprint).
- Whether `payload` should allow a partially signed transaction that the server completes (a co-signed
  sponsored fee), which the EVM scheme gets from its facilitator.
- A header for "sent, not in a block yet" instead of answering `402` again while a `block` settlement waits.
- Datum conventions for paying a script merchant. Here a datum-carrying output does not count as payment.
