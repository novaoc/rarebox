# Search findability checks

A card, sealed product, or grade is **found** only if Rarebox returns the requested identity. A similar name, another finish or language, the case instead of a box, or an ungraded quote does not pass. A clearly unpriced exact result is still findable.

## Audit method

1. Pin the deployed app revision, the published catalog and the price archive. Enumerate each active game and supported language separately. Treat quote-only and archive-only records as distinct coverage gaps, not proof of a searchable item.
2. Run bulk exact queries locally against the production adapters using public snapshots or fixed provider replay. Keep the supplied source identity separate from the index being checked. Compare exact SKU/native ID where independently known; set-plus-number alone does not prove an exact variant. Preserve all legitimate matches to a shared UPC or collector code.
3. Independently type a frozen, stratified holdout into the actual app at phone and desktop widths. Include whole product titles, unusual numbers and punctuation, explicit/implicit set and locale, real grade handoffs, and false-match controls. Compare to the same holdout after repairs.
4. Report not found, wrong identity, ambiguous, unavailable quote, and unverified source/replay separately. A local replay is not a live latency or source-availability guarantee. Check selected cases again in preview, across provider failure/normal modes and warmed offline.
5. Do not trigger one live request per card. Use the public bulk feeds or authorized deterministic fixtures. Never include private shelf contents. A small graded crosswalk or current quote response is not a catalog of every graded slab.

Run `npm run eval:harness` with supported Node and the browser search checks in the GitHub harness workflow. The checkout's English/Japanese catalogues, price feed and graded guide have different coverage; do not combine them into a single pass rate.
