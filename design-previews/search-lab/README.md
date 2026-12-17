# Rarebox Search Lab

A clean-sheet, offline-first search experiment. Nothing here is imported by the live app. PR #94 is the comparison baseline, not a dependency of the new engine.

## Try it

Build a small playable demo using Python 3 and open the resulting HTML in a modern browser:

```sh
cd design-previews/search-lab
python3 pack.py --catalog sample-catalog.json
```

The full test snapshot additionally includes Rarebox’s checked-in public card and sealed catalogs, plus replay fixtures for richer printing records. To assemble it, run `python3 build-data.py --public ../../public --fixtures <fixture-directory>`, then `python3 pack.py`. The optional fixture directory is the replay data for the benchmark, not a user portfolio; without it, public checked-in rows are used and raw Magic coverage is absent. The packaged full demo provided with this PR has the documented test coverage and does not query remote APIs. The code does not collect telemetry or access shelves.

Queries to try: `Riftbound`, `Origins booster box`, `Riftbound worlds signed bundle`, `Mega Evolution booster box`, `Terastal Festival JP`, `Moonbreon PSA 10`, and `BEWD BLMM-EN001 Starlight`.

## Design

- The Worker builds one inverted catalog index for cards, sealed products and illustrative slab records. Optional facets are applied before ranking. Most result requests score only eligible rows and keep a bounded top set.
- Structured identity is exact: set and collector number, SKU/UPC, language, rarity, individual decks versus deck displays, box versus case, and grader and grade. Human names can use curated aliases and bounded typo recovery; fuzzy search cannot resolve a different identifier.
- The catalog builder preserves explicit product-language labels and publisher printing codes. The same word may identify different fields in different games: the “5” in “Rarity Collection 5” is part of the product name, while the spaces in `BLMM EN008` do not change the printing.
- An exact card without a verified grade listing can produce a clearly labeled lookup destination, not a generated slab listing or price.
- The prototype shows only dated sealed guide quotes from its input. It is not a replacement market feed or full graded database.

```sh
node engine.test.mjs
python3 test-catalog.py
python3 qa-identity.py --html 'Rarebox Search Lab.html' --chrome /path/to/chromium
```

The full-corpus identity tests need the full snapshot, not the bundled sample. `measure-pr94.py` requires the immutable PR #94 build, the held-out query file and the public replay fixtures. See the [comparison report](COMPARISON.md) for the exact test scope and limits.

### Catalog provenance

- Sealed SKUs, guide timestamps, and UPCs are read from the corresponding checked-in `public/sealed-index` files. Product-title language labels take precedence over the generic English default when the feed mixes languages.
- Exact card variants use the supplied public fixtures. For Riftbound, the published collector group number and exact printed number are separate: a bare number may cover several variants, but a star or letter in the typed number is exact.
- An explicit set alias is distinct from a partial match: Pokémon 151 (`sv3pt5`) can be searched as `SV3.5` without matching `sv3` (Obsidian Flames). Sealed supplements can use a verified parent set name without changing the product's own SKU.
