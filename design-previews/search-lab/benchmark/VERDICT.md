# Independent search simulator verdict

Frozen candidate: standalone HTML SHA-256 `6be61fffc946701bc1126086f6794b854e184378966efff700c700a05c6f2b07`. Compared with the actual PR #94 UI running locally with recorded public-provider responses. This is **not a production replacement recommendation**.

The same results held in Chromium at 390 and 1,280 px. Of 18 positive queries, PR #94 placed 10 correct results first and passed 9 strict checks. The simulator placed 11 first and passed 11 strict checks. "Strict" verifies the exact variant, target set membership and the expected order when multiple products are relevant. Both passed the two safety controls: no false exact match for a card name/number collision and no cross-language substitution for unsupported Japanese One Piece intent.

| Outcome | Query outcomes |
| --- | --- |
| Lab improves (4) | Finds the exact Phantasmal Flames ETB case by barcode; ranks the regular Lorcana Trove above its case while returning both; finds exact foil The One Ring LTR #246; handles typed Moonbreon PSA10 with the exact grader and grade. |
| PR #94 remains better (2) | YGO Rarity Collection 5 Retail Exclusive Mini box and the unpriced Riftbound Viktor Champion Deck Display. Both correct product rows are in the lab catalog, so these are retrieval regressions, not missing products. |
| Both pass (9) | Dark Phantasma Japanese box, Mega Gardevoir #187, Japanese Sylveon #212, Wanted Poster Shanks, Maleficent #113, BGS 9.5 Rayquaza, CGC 10 Japanese Gengar, and the two controls. Slab checks show printing and grade, not verified slab prices. |
| Both miss (5) | Misspelled Royal Blood box case, Japanese FINAL FANTASY Basic Booster Display, split-name Riftbound Proving Grounds case, Dark Paladin Starlight with split set code, and Jinx Showcase. The desired item can exist in the source despite the empty UI. Jinx also illustrates provider metadata conventions: the lab row says Alternate Art while the independently archived set labels this printing Showcase. |

### Timings

After the lab index was ready, the median for the **seven positive queries that both UIs answered strictly correctly** was 14.1 ms in the lab vs. 710.1 ms in the PR #94 localhost replay at 390 px, and 12.0 ms vs. 716.3 ms at 1,280 px. Inputs were typed and timed from Enter to the DOM result. This is one paired set of queries with an already-ready local lab index and different data paths. The self-contained lab took roughly two seconds to initialize on this machine. There was no matched PR #94 navigation/startup metric, so these numbers are not a cold-start or production performance improvement claim. Neither live network speed nor iPhone Safari was measured.

### Evidence and follow-up

- Raw baseline and runner: `baseline-results.json`, `measure-pr94.py`.
- Candidate runner and result: `measure-candidate.py`, `candidate-final-warm.json`; exact-identity output: `comparison-warm.json`; frozen benchmark rubric: `holdout.jsonl`.
- Repeat with full comparable provider coverage and matched cold/warm device and network conditions before making a performance claim. Fix both sealed regressions and improve the five shared misses without training on this holdout; validate on new unseen examples. No release or application change was made by the independent gate.
