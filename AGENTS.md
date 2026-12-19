# Rarebox Agent Harness

This repo is Rarebox: a free, open-source, privacy-first multi-TCG collection tracker.

These instructions apply to all coding agents working in this repository.

## Mission

Improve Rarebox without weakening its core promise:

- local-first collection data
- no account required
- user-owned import/export/backup
- offline-capable flows where practical
- fast first render; background loading over blocking screens
- respectful API usage with caching, batching, retries, and graceful fallback
- Tactile UI that feels physical, clear, and collector-native

## Required First Moves

Before editing:

1. Run `git status --short` and note existing user changes.
2. Read the relevant files. Do not infer component/store/service shapes from memory.
3. Trace definitions and usages for the symbols you touch.
4. For third-party APIs, inspect the existing service wrapper first.
5. If the task changes architecture, data persistence, API behavior, or imports, write down the acceptance criteria before coding.

Do not modify unrelated files. Do not remove features without explicit direction.

## Canonical References

- Product/design docs: https://github.com/novaoc/rarebox-docs
- Tactile design source: https://docs.rarebox.io/design/tactile
- Engineering playbook: https://github.com/novaoc/engineering-playbook
- Main repo: https://github.com/novaoc/rarebox

When docs and code disagree, inspect the live code and report the mismatch. Do not blindly follow stale docs.

## Commands

Project stack: Vue 3 + Vite + Pinia + Dexie/IndexedDB.

Use:

```bash
npm install
npm run eval:harness
npm run eval:danger
npm run build
npm run smoke:browser
npm run dev
```

`npm run build` runs `scripts/sync-ocr-assets.mjs` via `prebuild`, then Vite build.

Run the narrowest meaningful verification for the task, but always run `npm run eval:harness`, `npm run eval:danger`, and `npm run build` before claiming a code change is done unless a blocker is explicitly reported. Run `npm run smoke:browser` for route, layout, app-shell, or user-flow changes.

For ambiguous or risky work, start from the templates in `docs/harness/templates/`.

## Search acceptance

Search is a primary workflow in Binder, Booth, and Trade. Test by typing into the app, not just by calling a provider. Include Cards, Sealed, and Slabs; a narrow query and broad browse; a nickname, common misnomer, or punctuation variant; and exact set, language, product format, finish, or grade where relevant. Cover supported games, phone and desktop layouts, and a warmed offline session when changing the local indexes.

Search aliases affect discovery only. Never attach a different printing’s, language’s, box/case’s, or grade’s price to a result. If a requested identity or quote is unavailable, show that limitation; do not replace it with a vaguely similar priced result. Keep the user’s chosen category unless they ask to switch.

## Architecture Rules

### State and Persistence

- Pinia is the source of truth. Components read store state and call store actions.
- Components must not directly write IndexedDB.
- Do not assign Pinia refs/properties from outside the store for bulk mutations. Add a store method that mutates internal refs and persists.
- Persistent store actions must call `persist()` or `persistNow()` as appropriate.
- High-risk areas: `src/stores/portfolio.js`, `src/db.js`, `src/utils/backup.js`, `src/utils/collectrImport.js`, snapshot logic, import/restore/reset paths.
- Existing user data compatibility matters more than implementation elegance.

### Search and Card Database

- Never block search/browse behind card database preload. The app must remain usable while background loading runs.
- Cache-first is good; cache-only is not acceptable unless a live fallback exists or the UX explicitly says offline-only.
- In-memory search indexes should be built once and queried synchronously; do not load huge IndexedDB tables on every keystroke.
- Multi-TCG cards normalize to:
  `{ id, name, number, set, image, price, rarity, game }`.
- If a search function exists, ensure it is registered in the provider/search registry. Watch for ALL_PROVIDERS drift during merges.

### External APIs

Respect public APIs. Do not create tight loops or unbounded concurrency.

Default expectations:

- cache repeated requests
- cap concurrency to roughly 3-5 unless an existing subsystem documents otherwise
- use timeouts
- retry transient 429/5xx/network failures with small backoff
- cache 404/miss results where appropriate
- degrade gracefully with stale data or clear user-facing status

Important integrations:

- English Pokemon: Rarebox Data catalog and bundled name/variant-price assets generated from TCGCSV. The retired Pokémon TCG JSON API must not be called, including on error; use cached exact catalog data or show unavailability. Static artwork URLs and static compatibility metadata remain separate.
- Japanese Pokemon: tcgdex/Pokellector mappings; `_lang` must be preserved top-level and in cardData where expected.
- MTG: Scryfall.
- Yu-Gi-Oh: YGOPRODeck; set-specific prices often live in `card_sets[].set_price`.
- Lorcana: Lorcast.
- One Piece: optcgapi (English). Japanese sets use a pre-built static index (`op-jp-index.json`) because the official card list does not send CORS headers. Always preserve `_lang: 'ja'` on sets and cards.
- Riftbound: riftcodex card data; PriceCharting variant-aware prices.
- PriceCharting: parse prices carefully; `$0` is a valid price, not null.
- Limitless: public tournament API for client-side Pokémon/Lorcana played lists. Respect provider quotas and 429 cooldowns, cache locally, never add a proxy or rotate IPs/keys to evade limits. Historical static core lists are a labeled fallback, not current meta rankings. Verify full lists and exact printing identity; retain unresolved source entries without prices.

### Historical Prices and Charts (Required Release Gate)

Applies to every price chart, shelf and collection value chart, graded or sealed history, and market index. Do not approve a chart redesign or pricing change on a visual check alone.

1. **Inventory the inputs before editing.** Start with the published [Rarebox price-history archive](https://github.com/novaoc/rarebox-price-history), which holds applicable history back to 2024, then check verified older legacy series, the published sealed-history sources, and saved shelf snapshots where relevant. Trace the exact reader and eligible coverage by game, language, product or printing, finish, and grading company/grade. Distinguish "we missed the available source" from "this exact item has no dated record." Do not assume every category or newly released product has 2024 data.
2. **Load and reconcile full eligible history before slicing the chart.** "All" starts at the oldest verified comparable observation and includes the newest verified comparable observation. Shorter ranges are views, not input filters. Do not impose a new hard-coded start date, arbitrarily drop years, depend on when a person first opened the app, or substitute the current quote for history. Align timestamps and currency, de-duplicate overlaps with documented precedence, and keep exact SKU/variant/language/grade identity. A dated live quote can extend history; it cannot become a past observation.
3. **Do not conceal gaps or mix different metrics.** Historical market guides, sold transactions, manual cost, and saved shelf estimates are not interchangeable. Use real timestamps; any visual bridge across missing dates must be labeled and must not create a daily observation or unsupported return. Explain coverage loss and distinguish partial from full coverage. Never silently shrink the represented holdings, fall back to an unrelated grade, or label raw-only or sparse series as whole-market coverage.
4. **For market indexes, document the earliest defensible base.** Use a consistent, identifiable basket with published coverage rules. A later base is allowed only with reproducible evidence that earlier dates fail its eligibility or coverage rule; check earlier eligible history first. Explain how constituent changes, coarser buckets, and missing periods affect the view. Do not make a broad market claim from a narrow sample.
5. **Prove the actual chart and retain a regression test.** For an affected path, compare source versus rendered earliest/latest dates, point count, and endpoint values using an exact known item or basket. Include at least one known 2024 record when that path has one plus a recent point; test "All", a shorter range, a source overlap, and a missing-coverage case. Where applicable test raw EN/JP, sealed, slabs with explicit grade, and a mixed collection. Show the evidence in the PR. A green build or an empty placeholder is not proof of full history.

### Security and Input Handling

Treat all external input as hostile:

- Clamp payload sizes before parsing/decompressing.
- Clamp item counts, string lengths, numeric ranges, and enum values.
- Strip `__proto__`, `constructor`, and `prototype` from imported objects.
- Validate message/type prefixes before feeding browser APIs.
- Never expose secrets in code, logs, docs, screenshots, or commit messages.

This applies especially to backup/restore, QR/local transfer, importers, scanner/OCR paths, and any data crossing a third-party relay.

## Tactile Design Rules

Rarebox uses Tactile. Follow it.

- Use tokens from `src/assets/main.css`; do not hardcode hex colors in components.
- Cream paper, white cards, near-black ink.
- 2px ink borders, hard offset shadows, no blurred shadows, no glass, no glows.
- Interactive elements press: shadow compresses and the element translates by 1px.
- Accent fills carry ink/dark text unless an existing token says otherwise.
- Fun is rationed: one sticker/rotation moment per screen; normal controls stay calm.
- Card images sit inside framed mats; raw scans should not float naked on the page.
- Touch targets must be at least 44px.
- Mobile must work down to 280px width; avoid horizontal scroll.
- Respect `:focus-visible` and `prefers-reduced-motion`.
- User-facing copy says “shelves”, not “portfolios”. Code identifiers may keep legacy `portfolio` naming.

## Engineering Playbook

Use this loop:

1. Reproduce or characterize before fixing.
2. Instrument and isolate the root cause.
3. Research consequential choices and probe the load-bearing claims yourself.
4. Make a small reversible change.
5. Verify on the real artifact, not a proxy.
6. Re-read the diff adversarially.
7. Report verified facts, inferred facts, and gaps.
8. Persist durable lessons in docs, AGENTS.md, or skills.

Principles:

- Be your own harshest skeptic.
- Measure claims with numbers where possible.
- Distrust surprising tool output; rule out stale builds, caches, rate limits, and test artifacts.
- Honor the product ethos even when a shortcut is tempting.
- Design for messy real collector use, not clean demos.
- Do what was asked; defer unrelated improvements.

## Review Checklist

Before finishing a change, check:

- Did the build/test/smoke check actually run? What output proved it?
- Did this preserve existing features?
- Could this lose, corrupt, or hide user collection data?
- Does it work before background preload finishes?
- Does it degrade gracefully when an API fails or returns partial data?
- Are requests cached/batched enough to avoid looking like scraping?
- Did it introduce direct external store mutation, raw IndexedDB writes, or unbounded loops?
- Did UI changes follow Tactile tokens and mobile rules?
- Did user-facing copy use shelves instead of portfolios?
- For any chart change, did the Historical Prices gate prove the actual oldest and newest eligible records and not just that the chart renders?
- Did any docs, skills, or harness rules need updating because of the lesson learned?

## Reporting

Lead with the outcome. Then list:

- files changed
- verification run and result
- caveats or unverified areas
- suggested next step, if any

Do not claim success without real verification. If blocked, say exactly what blocked verification and what alternative was attempted.

<!-- polylane:start -->
## Investigate production with Polylane

[Polylane](https://polylane.com/?ref=github.onboarding-pr) is an AI production engineer. It monitors deploys, telemetry, provider incidents, and your infrastructure. It records suspected problems as Issues. It investigates them and proposes fixes as pull requests. It connects to this repository and serves coding agents through the [Polylane MCP server](https://mcp.polylane.com/mcp).

- For a production question about an error, spike, deploy, or missing signal, query Polylane through its MCP tools before you inspect code.
- When debugging a failure, start from the Issue Polylane recorded. It carries the evidence from its investigation.
<!-- polylane:end -->
