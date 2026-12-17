# Independent Search Lab comparison

**Recommendation: keep PR #94 as the app default.** The clean-sheet prototype improved exact retrieval on this holdout, but it still misses supported lookups that PR #94 finds. The prototype is a review tool, not a rollout candidate.

## Result

The independent reviewer used 20 held-out queries (18 positives, two negative/coverage controls). Both layouts produced the same relevance scores. The baseline is PR #94 at `64944d09ded84e82481c6bae0b7e2d24d816a81d`, and the candidate HTML is `6be61fffc946701bc1126086f6794b854e184378966efff700c700a05c6f2b07`.

| Measure | PR #94 | Search Lab |
| --- | ---: | ---: |
| Correct identity first, out of 18 positives | 10 | 11 |
| Strict positive pass, including required labels/format | 9 | 11 |
| Negative/coverage controls passing | 2 / 2 | 2 / 2 |
| Median Enter-to-settled, 390px, seven shared strict passes | 710 ms | 14 ms |
| Median Enter-to-settled, 1280px, seven shared strict passes | 716 ms | 12 ms |

Four strict wins, two losses, nine cases that both passed (including the two controls), and five that both missed. Gains included exact barcode lookup, ranking the individual Illumineer’s Trove ahead of the case, and the Ring’s exact foil identity. The Lab also found Moonbreon with a typed PSA 10 grade. Both engines identified the Rayquaza and Gengar lookup destinations without claiming a grade quote. PR #94 did better on the retail Mini Box wording and the Origins Viktor Champion Deck Display. Both missed some longer sealed synonyms and specific card rarity/printing phrases.

The candidate starts with a loaded index and the baseline uses provider-response replay; the table is **not a live end-to-end speedup**. Cold candidate index initialization was about 1.9–2.2 s in two primary warm-run setup samples, separate from the table. Do not count unpriced grade destinations as verified slab listings or infer market data from the relevance test.

## Next experiment

Prebuild a compact index, load the smallest relevant sections in a Worker, and retrieve prices after resolving identities. An architecture-only simulated mobile experiment found a prebuilt Riftbound sealed section much faster to first result than loading/building the full runtime index. That small-core microbench did **not** implement the full prototype’s matching behavior; it identifies what to test next, not a deployable replacement.

The repository includes the scoring logic, frozen queries and fixture hashes. The full data and provider responses come from published catalogs or named replay sources, not user holdings. A portable full-catalog HTML build accompanied the comparison. The small bundled sample exists so reviewers can try the UI without setting up data refreshes.
