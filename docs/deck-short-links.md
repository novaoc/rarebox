# Stateless deck links

Rarebox can shorten a deck that matches a published list, including many small edits. The share dialog chooses the shorter URL and offers **Use full link** whenever a template fits. Other decks get the smaller of the [portable v1/v2 encodings](deck-sharing-implementation-plan.md#portable-links). Sharing computes both locally. No upload, link database, new backend, new hosting, account, analytics, tracking or external shortener is involved.

## What a link means

- `/d/a1` opens the published 60-card Dragapult ex event list. `/d/a7` opens its separately published 39-card core. Neither link means “whatever is ranked first today”.
- `a` selects immutable release A. The next character names a specific public v2 snapshot in [deckTemplatesA.json](../src/data/deckTemplatesA.json). The remaining path, if present, encodes ordered edits. The ID alone resolves through static data shipped in the app. No per-user mapping exists. Anyone with a link can read it.
- The existing `api/deck-share.js` function handles GET and HEAD. It returns the same built shell, escaped deck title, count, description, canonical URL and Rarebox icon to browsers and preview crawlers. No redirect or second lookup. The application reads the same URL and opens a private draft. On a short URL, only the path selects the deck. Query parameters cannot override it. Invalid paths return HTTP 400. HTML uses `private, no-store`, `noindex` and `no-referrer`. A browser, chat service or hosting provider may retain the URL. Keep personal details out of names.
- The only game index required for a cold short visit is the matching, checksum-pinned v2 printing dictionary. A warmed installation can open a short link offline using the normal cached shell and dictionary. The deck is reconstructed from the URL each time. Saving and editing do not change a published list. Opening the home page still runs normal setup. Booth, vendor codes and QR transports have independent formats.

## Measurements

Run `node scripts/evals/deck-share-benchmark.mjs` and `node scripts/evals/deck-templates.mjs` on Node 22.23.4. See the [original public lists, choices of printing and older encoding comparisons](deck-sharing-implementation-plan.md#implementation-notes). Full lengths include `https://rarebox.io` (18 characters). Each exact link is **23 characters total, 5 after the domain**. In the edited columns, the first number is the ordinary portable URL length and the second is the selected URL length. Parentheses give the selected path length, including the initial slash.

| Public list | Copies | v1 | v2 | Exact path | One replacement | Two replacements | One copy moved to a new printing |
| --- | ---: | ---: | ---: | --- | --- | --- | --- |
| Dragapult ex, Las Vegas | 60 | 811 | 324 | `/d/a1` | 327 → 28 (10) | 325 → 31 (13) | 329 → 30 (12) |
| First Flight, Commander | 100 | 4,128 | 237 | `/d/a2` | 237 → 28 (10) | 243 → 33 (15) | 237 → 31 (13) |
| Amber / Amethyst | 60 | 1,885 | 184 | `/d/a3` | 184 → 27 (9) | 183 → 30 (12) | 191 → 30 (12) |
| Iclaf’s Sabo, OP17 | 51 | 799 | 296 | `/d/a4` | 295 → 27 (9) | 291 → 30 (12) | 300 → 30 (12) |
| Jinx, Champion Deck | 56 | 948 | 171 | `/d/a5` | 169 → 27 (9) | 169 → 30 (12) | 169 → 30 (12) |
| Starter Deck Yugi | 50 | 1,579 | 351 | `/d/a6` | 351 → 28 (10) | 352 → 32 (14) | 352 → 31 (13) |

The two event decks are Dragapult and Sabo. First Flight includes the commander. Each replacement uses a specific unused printing in the second row’s set, retaining the replaced row’s quantity. The last case drops one copy and appends a new singleton. The tests exercise transport integrity, without assessing tournament legality. All 18 edited examples fit the 15-character goal. These selected cases cannot predict the share of real users’ decks that will match.

Nine Pokémon cores come from the [previously published static list](https://github.com/novaoc/rarebox/blob/71a0db22e2f48a506082c57c79044c9863b3c3c5/public/meta-decks/pokemon.json). Each also shrinks to 23 characters. They retain their **core only** label and actual count.

| Code | Name | Copies | Portable length |
| --- | --- | ---: | ---: |
| a7 | Dragapult ex | 39 | 141 |
| a8 | Gardevoir ex | 42 | 179 |
| a9 | Charizard ex | 17 | 123 |
| aa | Lugia Archeops | 28 | 135 |
| ab | Gholdengo ex | 31 | 133 |
| ac | Lost Zone Box | 25 | 128 |
| ad | Arceus VSTAR | 25 | 124 |
| ae | Raging Bolt ex | 24 | 135 |
| af | Mew Genesect Fusion Strike | 37 | 159 |

### Limits and counterexamples

| Change | Portable | Selected total | After domain |
| --- | ---: | ---: | ---: |
| Dreepy quantity from 4 to 3 | 324 | 27 | 9 |
| Exchange first two Dragapult rows | 324 | 29 | 11 |
| Reverse holo finish | 324 | 31 | 13 |
| Japanese language marker | 368 | 87 | 69 |
| Unresolved source-only printing | 365 | 99 | 81 |
| Unknown custom row | 353 | 56 | 38 |
| Same Yu-Gi-Oh! passcode, changed number and rarity | 405 | 170 | 152 |
| Long literal | 364 | 364 | 346 |
| Custom title | 293 | 293 | 275 |
| 100 synthetic unknown Commander printings | 5,147 | 5,147 | 5,129 |

Reversing every row exceeds the edit budget on all six lists. In table order the portable totals remain 324, 227, 183, 296, 171 and 351 characters (paths and queries of 306, 209, 165, 278, 153 and 333). A 15-character path has room for only 12 URL-safe characters after `/d/`, at most 72 bits. Arbitrary card identities and titles cannot all fit. The UI warns above 2,000 characters. A 7,800-character portable token caps the production URL at 7,833. The oversized high-entropy fixture fails explicitly instead of truncating.

### Transfer and performance

The compact release JSON is 2,894 bytes, 2,043 bytes gzipped, bundled in the existing deck code. No extra HTTP request. The local Vite deck chunk grew from 6.26 to 9.80 kB gzipped including the codec. Only the selected template is expanded. The existing compressed printing files cost 232,073 bytes for Pokémon, 3,948,866 for Magic, 119,066 for Lorcana, 55,548 for One Piece, 24,141 for Riftbound and 793,220 for Yu-Gi-Oh! on a cold load. They are the same assets used by portable v2. Magic has the largest first-visit cost. Prices, images and live catalogs remain separate. No new paid resources are required. Existing hosting still serves the application and dynamic preview HTML.

## Wire format and maintenance

1. Pack and validate the public fields with the existing portable codec. Require the same game, title, format and list kind. Compare complete ordered rows including quantity, provider ID, name, set code, number, label, language, finish, rarity, product and source status. An unchanged list needs no delta.
2. Align ordered rows with one-row lookahead. Reference positions in the original template. A three-bit value gives the number of edits minus one. Each edit stores its position using the width of the original row count plus an end position. A two-bit opcode selects quantity (zero deletes), replace with inherited quantity, insert a singleton or an extended row. The common replacement uses the minimum bits to address the game’s frozen v2 dictionary and fixed printing flags. Extended rows can copy a template row, give an exact printing with explicit flags and quantity, or carry a bounded UTF-8 literal. A passcode or collector number alone never selects a variant.
3. Pack into URL-safe six-bit characters, padding the final character with zero bits. The decoder rejects malformed, overlapping, out-of-range, truncated and trailing records. Apply the normal game, field, row, copy and size limits after expansion. This is a public encoding with no claim of authenticity. Before sharing, reapply the edits and compare the full ordered result. Limit to eight edits, 110 bytes per literal and 160 suffix characters. Fall back if identity cannot be preserved, the portable form is shorter or the printing dictionary is unavailable.
4. Never replace a published template, its flag meanings, or an existing printing dictionary. The regression suite pins the release digest and original public fixtures. Add new reviewed releases under a fresh version with independent fixtures and retain old decoders. Never ingest private decks or use ranks from a daily refresh. For browser coverage run `npm run build` followed by `node scripts/smoke/deck-share-smoke.mjs` with `PUPPETEER_EXECUTABLE_PATH` set.
