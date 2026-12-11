# Payment cost per number of clauses

Every payment runs every rule in the wallet (rules compose with AND), so each
clause adds execution units and fee. Measured on a Yaci devnet on 2026-12-10
with `ULYSSES_MEASURE_COSTS=1 npx vitest run src/ulysses/ulysses.costs.integration.test.ts`
(from `off-chain/`, with a devnet running). Each row is a real 1 tADA payment;
the three base clauses are the cap, the merchant list and the protocol fee.

Limits per transaction on mainnet and preprod: 14,000,000 memory units and
10,000,000,000 CPU steps.

| clauses | memory | cpu steps | % of max memory | % of max cpu | tx size (bytes) | fee (tADA) |
|---|---|---|---|---|---|---|
| 3 | 2,192,304 | 769,415,566 | 15.7 % | 7.7 % | 1078 | 0.617 |
| 4 | 2,761,404 | 957,363,680 | 19.7 % | 9.6 % | 1212 | 0.709 |
| 5 | 3,449,790 | 1,196,894,431 | 24.6 % | 12.0 % | 1329 | 0.812 |
| 6 | 4,093,058 | 1,405,877,095 | 29.2 % | 14.1 % | 1463 | 0.909 |
| 7 | 4,935,537 | 1,712,727,729 | 35.3 % | 17.1 % | 1581 | 1.034 |
| 8 | 5,764,382 | 1,995,842,420 | 41.2 % | 20.0 % | 1698 | 1.163 |
| 9 | 6,729,908 | 2,345,927,322 | 48.1 % | 23.5 % | 1815 | 1.304 |
| 10 | 7,663,760 | 2,661,731,527 | 54.7 % | 26.6 % | 1932 | 1.442 |
| 11 | 8,755,457 | 3,056,405,387 | 62.5 % | 30.6 % | 2049 | 1.594 |
| 12 | 9,767,201 | 3,394,694,832 | 69.8 % | 33.9 % | 2166 | 1.738 |
| 13 | 10,858,162 | 3,772,298,432 | 77.6 % | 37.7 % | 2283 | 1.889 |
| 14 | 11,993,360 | 4,164,119,513 | 85.7 % | 41.6 % | 2400 | 2.043 |
| 15 | 13,172,795 | 4,570,158,075 | 94.1 % | 45.7 % | 2517 | 2.202 |
| 16 | 14,396,467 | 4,990,414,118 | 102.8 % | 49.9 % | 2634 | 2.374 |
| 17 | 15,691,491 | 5,435,091,916 | 112.1 % | 54.4 % | 2751 | 2.553 |

The devnet allows more memory than mainnet, which is why 16 and 17 still went
through there. Memory is the binding limit and grows slightly faster than
linearly: each rule decodes the wallet datum and scans the inputs and outputs.

**Decisions**

- At most 15 clauses fit on mainnet and preprod. The off-chain builders refuse
  more than `MAX_CLAUSES = 12` (about 70 % of the memory limit), so a payment
  never stops fitting because the wallet grew (attack A21).
- A typical wallet (cap, merchants, fee, approval) pays about 0.7 tADA of
  network fee per payment, paid by the agent key.
- The demo wallet adds the per-payment cap and the per-merchant caps (six
  clauses): about 0.9 tADA per payment by the table above. `merchant_cap`
  reads a few merchants and its state, so it costs a little more than a
  stateless rule; measure again with the command above after a redeploy.
- Next optimization if more clauses are needed: rules that read the wallet
  datum once (a combined rule) instead of one withdraw-0 per clause.
