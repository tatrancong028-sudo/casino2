# SL-T06 Slot Monte Carlo RTP report

Virtual coins only. Xu is not real money. Paytable weights were not changed.

## Run

| Field | Value |
|---|---|
| Paid spins | 10,000,000 |
| `total_bet` | 50 xu |
| Total stake | 500,000,000 xu |
| RNG | engine CSPRNG (`drawStops` / `drawBonusPickIndex`) |
| Free Spins played | 791,125 |

RTP uses the SL-T01 formula. Free Spins are in the numerator and not in the denominator:

`RTP = (line + Scatter + Bonus + Free Spins + jackpot component) / paid-spin stake`

The jackpot component is the designed 2% contribution return from `docs/games/slot.md` section 10. Live jackpot pools are SL-T05 and are not rolled here.

## RTP

| Measure | Value |
|---|---|
| Paid line RTP | 71.7803% |
| Paid Scatter RTP | 1.7466% |
| Paid Bonus RTP | 7.8319% |
| Free Spin RTP | 12.8973% |
| Game RTP (line + Scatter + Bonus + Free Spins) | 94.2561% |
| Jackpot component | 2.0000% |
| Measured RTP | 96.2561% |
| Designed RTP | 96.0000% |
| Difference | 0.2561 percentage points |
| Tolerance | 0.5 percentage points |
| Verdict | **PASS** |

Pass requires `|measured RTP - 96%| <= 0.5` percentage points.

## Variance

Figures below are for the game return multiple `round_win / total_bet` on each paid round, including Free Spins and Bonus from that round. Jackpot is a constant 2% add-on and is not in this variance.

| Measure | Value |
|---|---|
| Hit rate | 42.4561% |
| Mean game return | 0.942561 |
| Sample variance | 8.169178 |
| Sample standard deviation | 2.858177 |

Elapsed: 112.6s
