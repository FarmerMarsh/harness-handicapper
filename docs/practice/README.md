# Practice set for the record sheet

Made-up tracks, horses and prices, written by the site's own export code (Version 117). Use it in the test record only, then clear it out.

`expected.json` has the right answers after every step: rows added and changed, how many bets have each status, cost, returned, net, units, and the win-only comparison. The totals were checked by a second import written separately from the guide.

## The steps, in order

| Step | Import | What it tests | Bets | Net | Net units |
|---|---|---|---|---|---|
| 1 | `step-1-picks` | 19 new bets at three tracks, all Pending | 0 graded | $0.00 | 0 |
| 2 | `step-2-some-results` | Half the night is in. Two bets have a finish but no payouts, so they are Not counted | 5 graded | $153.60 | 25.6 |
| 3 | `step-3-results` | Everything else, with one bet added, one resized, two removed, refunds, and missing prices | 14 graded | $150.57 | 25.09 |
| 4 | `step-4-late-prices` | Missing prices turn up. A Not counted bet becomes Cashed and a cost goes from 8 to 12 | 15 graded | $162.37 | 27.06 |
| 5 | `step-4-late-prices` again | Nothing is added and nothing changes | 15 graded | $162.37 | 27.06 |
| 6 | `step-6-one-track-only` | Two tracks were left unticked. Four bet IDs are missing: leave them alone and list them | 15 graded | $162.37 | 27.06 |
| 7 | `step-1-picks` again | An old file opened by mistake. Its `exported_at` is earlier than the last one, so refuse the whole file | 15 graded | $162.37 | 27.06 |
| 8 | no file | Marshall says race 8 at Practice Raceway was cancelled. Mark its bet and its every-race row Refunded, with zeros | 15 graded | $162.37 | 27.06 |
| 9 | `step-9-later-export` | Race 8 still says Pending in the file, and stays Refunded in the sheet | 15 graded | $162.37 | 27.06 |

After step 9 there are 20 bet rows: 11 Cashed, 4 Lost, 3 Refunded, 2 Removed. None were ever added twice.

The site's step 3 `.md` file shows 25.1 net units, and the rows add up to 25.09. That is rounding, not a mistake.

Win only against across the board, after step 4: 5 bets, $51.00 bet. Across the board lost $0.80. Win only made $22.20.

## Rows worth a look

| Bet ID ends in | Why |
|---|---|
| `PRACTICE-R1-BEST-1` | The note is `9-2`. It must stay text and not turn into a date |
| `PRACTICE-R2-SHOW-1` | The note starts with `=`. It must not turn into a formula |
| `PRACTICE-R2-ATB-1` | Cashed, but it lost $3.80. Count it as cashed, not as a profit |
| `PRACTICE-R3-WIN-1` | Scratched, so refunded |
| `PRACTICE-R3-TRIKEY-1` | One horse underneath scratched. Cost drops from $6 to $2 and the bet still cashes |
| `PRACTICE-R4-BEST-1` | A second best bet at the track, so it is not the Pick of the Day. No show price until step 4 |
| `PRACTICE-R5-WIN-1` | A coupled entry. He bet #1 and #1A won, so it cashes |
| `PRACTICE-R5-DOUBLE-1` | His only horse in the second race scratched, so the double is refunded |
| `PRACTICE-R6-PLACE-1` | Removed after the picks file. An old picks file must not bring it back |
| `PRACTICE-R6-SUPERKEY-1` | Added after the picks file, so `called_at` stays blank. Every other bet shows 2027-01-02 10:15 |
| `PRACTICE-R7-ATB-1` | Resized from $2 to $3 after the picks file |
| `EXAMPLE-R2-WIN-1` | A dead heat for first |
| `INVENTED-R1-EXBOX-1` | The only bet at its track, and it was removed. The row is still in the file |

After any step, the `video` column must be exactly as it was. Type something in it on one row before you start.
