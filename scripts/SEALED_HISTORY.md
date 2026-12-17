# Sealed historical guides

The chart reads compact same-origin files from `public/sealed-history/`.
The first import used already-published `public/sealed-index/{game}.json`
from the Rarebox app Git history, not live provider requests. The source
index uses TCGplayer Market Price or Listed Median via [TCGCSV](https://tcgcsv.com).
These are historical guide quotes, not sales. A source value of `0` means
unpriced. The archive does not preserve which price field was used for each row.

The dataset uses the UTC date of the source's recorded `stamp`, never the Git
commit date. There are gaps between source snapshots. Each file includes its
own game, language, USD currency, and date dictionary (`days`, epoch days).
Each SKU maps to a flat array of [date-slot, integer USD cents] pairs. Every
pair corresponds to an actual positive quote. The builder omits zero or
missing values, conflicting positive prices for an SKU on the same day, and
identities that straddle multiple game/language catalogs. The One Piece
Japanese partition includes only explicitly Japanese products previously
published through the same TCGCSV source, not a new Japanese feed.

To regenerate from a **full** Rarebox checkout with the published commits:

```sh
python3 scripts/build_sealed_history.py --source-repo /path/to/rarebox
node scripts/evals/sealed-history.mjs
```

The default source revision is fixed for reproducibility. An authorized later
published revision can be supplied with `--source-ref` after validating coverage
and the fixture expectations. The builder never requests a network resource.
`manifest.json` records the source commit for each archive date. This is a
derived view of existing published quote data, not a new license grant.

The client loads by game/language only and matches the exact numeric product
ID in browser memory. Names, quantities, shelf IDs and SKU IDs are not sent.
No raw-card prices are used for sealed or graded products.
