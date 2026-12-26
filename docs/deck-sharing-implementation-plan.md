# Deck sharing — implementation handoff

The draft now includes an implementation. Keep it open for review and deployment checks. The [implementation notes](#implementation-notes) describe the wire format and how to verify it.

The follow-up adds [optional first-party short links](deck-short-links.md) for decks alone. The portable format below remains the default and fallback. Only a local preview can currently store an immutable snapshot. Public creation needs approval for the binding and limits.

## Goal

Make every custom or meta deck built in Rarebox shareable by a self-contained Rarebox URL. Someone who has never used Rarebox should be able to open the shared deck immediately, see all its cards and current cost, edit a personal copy, and share that new version. This is meant to make Rarebox useful as a deck-building and sharing tool in its own right, rather than making someone create a collection first.

## User experience

1. Add a prominent **Share deck** action to the existing Deck Builder (and a suitable action for meta decks once a full list is resolved). Copy a custom URL or use the existing native-share pattern where supported. Reuse the booth sharing UI patterns where appropriate. The link contains the complete portable deck, not a reference to a user's local ID.
2. Open a link directly in a clean deck/editor experience (mobile and desktop). Display the user-selected deck name, game, full list with card art, exact printings and quantities, total count, current estimated cost to build the full list, and price coverage/unknown items. Use the existing Rarebox Deck Builder visual language and controls, not a separate unrelated editor. A shared deck is a snapshot; prices refresh from Rarebox's existing exact-card providers.
3. From this shared view, allow edits (name, quantities, add/remove cards, etc.) and sharing the resulting deck as another self-contained link, without requiring sign-in, account, collection creation, or altering the sender's original. Provide a clear save/duplicate-to-my-decks flow; opening/reloading a shared link must not silently create duplicates or overwrite local decks. The originating URL stays immutable, and a new share represents the edited contents.
4. First-time visitor: decode and validate the link **before** deciding onboarding. Download/cache ONLY the TCG indicated by the deck using the existing game database loader and cache machinery; show inline loading/progress and usable card list metadata early. Do not show the global choose-TCG popup, create a shelf, choose a role, seed a collection, or mark onboarding completed just because someone opened a shared deck. If data fails, still show safe decoded card identities, quantities and unpriced status, with a retry. Do not download unrelated games.
5. If the visitor later navigates to Rarebox's normal homepage, and has not made a collection or otherwise completed its normal setup, show the existing landing page and ordinary game-selection/onboarding flow. Preserve any already downloaded game so it needn't be downloaded twice; let the user choose the remaining games at that point. Existing users' saved decks, shelves, role, game preferences, and onboarding state must remain untouched by visiting a share. Do not force onboarding on a previously configured user.
6. Share links should read as Rarebox URLs (suggestion `https://rarebox.io/decks/share/<encoded-deck>`; exact routing/encoding to be designed and tested). Opening a copied link, Discord preview, refresh, back/forward and paste into a fresh browser must work.

## Reuse, don't reinvent

Current main has:
- `src/utils/booth.js`: `encodeBoothBytes` uses gzip on packed JSON, `boothShareUrl` turns bytes into a base64url self-contained `/booth#b=...` link, with payload limits. It also has existing separate shortening/resolution paths.
- `src/utils/qrTransfer.js`: shared compression/transport helpers. Inspect these and existing size checks.
- `src/components/BoothShareModal.vue`, `BoothShareListModal.vue`, `BoothLiveQr.vue`: existing share/copy and optional online short-link interactions. `scripts/smoke/booth-offline-smoke.mjs` covers existing offline and short-link behavior.
- `src/router/index.js`: `/decks`, `/decks/meta`, `/decks/:id` existing routes, client-side document/OG mutation. Prefer a dedicated static share route that cannot be mistaken for a local ID; do not break existing explicit-link navigation.
- `src/stores/decks.js`: localStorage `rarebox_decks`, CRUD, card identity, quantities, price/ownership stats; `src/views/DeckBuilderView.vue`, `src/views/DeckListView.vue`, `src/views/MetaDecksView.vue`. Use store-managed draft/import actions rather than direct mutations.
- `src/App.vue`, `CardDatabaseLoader`, `useWorkspace`: current first-run/landing and database behavior. Trace the actual loader and supported games before coding.
- `vercel.json`: existing Vite SPA rewrite, API routing. Keep old behavior, assets and offline/service-worker behavior intact.

Reuse the **portable payload and link-sharing approach** from vendors, not booth ledger fields or the encrypted remote-display relay. Keep existing vendor QR links, shortener consent, offline transfers, encrypted pairing keys and all vendor workflows backwards compatible. Refactor only generic safe transport helpers when justified.

## Data contract & privacy

Use a versioned, compact, deterministic schema for a deck snapshot: version, exact game/format when available, deck title, and entries with canonical printing/product identity and integer quantity. Preserve source-only identities such as unresolved meta card names, set/collector number and language rather than silently dropping or substituting them. Preserve exact variant/finish/language if the existing deck system supports them; do not silently merge different printings. Include only the safe minimal display metadata needed for an unresolved or offline entry. Don't encode account/session IDs, collection ownership, inventory, internal local IDs, wallet details, cost basis, personal information, or private metadata. Encode a share only on explicit user action; make clear that anyone with the link can read it.

A valid deck URL must be sufficient to reconstruct the deck independently, including after clearing local storage. Use existing compressed/base64url patterns, bounded compressed and decompressed length, validated schema/version and allowlisted games, card count/quantity/string limits, safe decoding and escaping, no executable HTML or untrusted external image URLs. Fail clearly on malformed/oversized/unsupported links; never mutate data on failed or partial decoding. Establish a tested URL length budget for real decks (including long custom/format-specific lists). Share direct Rarebox URLs only. Do not send deck links to a shortener. Portable links must work without any deck storage. Only an explicit short-link request may store a validated public snapshot. Keep authentication, tracking and application logging of deck contents out of both flows.

Game support: use all TCGs already supported correctly by Deck Builder; trace the live registry and report any mismatch rather than invent support. Include lawful custom and competitive/meta decks, not only Pokémon. Display incomplete lists with clear limitations. Do not enforce official deck legality on a casual/custom deck unless the existing editor explicitly does so; format validation can be informative.

## Social preview (critical acceptance criterion)

Each shared deck URL must have a real, per-deck Open Graph preview when pasted to Discord, Slack or similar, e.g.:
- title: `Dragapult ex — Rarebox Deck Builder`
- description: `Pokémon TCG · 60 cards · View, price, edit and share this deck on Rarebox.`
- image: Rarebox-branded static fallback, or a safe deterministic preview using the main cards if feasible; dynamic unique title and description required. Do not promise live prices in cached previews.

**HTML must be available to crawlers before client JavaScript.** Current router afterEach changes OG tags in the browser, which is not sufficient for Discord. Current booth URL fragments are not transmitted to a server. Design a crawler-readable path/query or equivalent first-party stateless endpoint carrying the encoded public deck so Vercel can safely return escaped OG/title/description and the existing SPA can load the same URL. The portable path needs no store. The short path resolves its code before rendering the same preview. Document the URL design, privacy/referrer implications, length limits, cache strategy, and why the implementation works for unfurl bots; ensure unknown or malformed payloads don't reflect harmful strings or generate arbitrary remote fetches. Do not expose private collection data. Avoid search-index pollution from arbitrary generated URLs (noindex where appropriate while supporting previews). Test raw returned HTML without JS, via Discord-style user agents and actual preview if possible; two different decks should produce different titles/descriptions. Do not merely set browser document.title.

## Acceptance and verification

- Round-trip exact deck from custom editor, from meta deck, across every supported TCG and typical formats; exercise punctuation/Unicode deck names, duplicate card quantities, identical names across printings and JP/EN, zero-price and unpriced/source-only cards, incomplete and large lists. JSON schema validation/fuzz and decompression bounds. No silent price substitution or loss of entries.
- Cold browser at direct share link: no global popup, only selected game's data requests/download, visible list and price state with resilient loading. Navigate home afterward: landing and ordinary setup still present for new user; choose extra games normally. Test existing collector/vendor data preserved. Refresh, back/forward, expired/unavailable price source, offline warmed cache, and no forced accounts.
- Clean responsive full list and editable copy, full deck cost (quantity multiplied by exact current price; distinct from user's cost to acquire missing cards; label unknowns and coverage). Edit, save if desired, reshare, open new link in clean profile; original share unchanged.
- Social preview: verify server HTML title, og:title, og:description, canonical URL/og:url and safe image for two distinct deck names, malformed malicious titles, URL length, redirects, no reliance on client JS. Confirm actual Discord unfurl if accessible; report limitations. Verify existing booth direct long links, online short links, multi-frame QR and encrypted remote display still behave unchanged.
- Add targeted evals for codec, pricing/identity, first-run routing and OG endpoint. Run required `npm run eval:harness`, `npm run eval:danger`, `npm run build` and `npm run smoke:browser`; test actual preview app on desktop/mobile with fresh local data and representative decks, not just synthetic unit tests. Report evidence, any untested native Safari and external unfurl behavior, and do not merge without maintainers' instruction.

## Out of scope

Battle simulator integration/training, deck discovery/community feed, mutable public deck hosting, accounts, rankings, social analytics, redesign of landing page, modifying private collections, and changing vendor transport semantics. Future simulator compatibility is an architectural opportunity but not part of this PR. Keep scope focused on deck sharing.

Read `AGENTS.md` and the engineering playbook first. This spec is the baseline from the maintainer's request; inspect current source and existing conventions before implementation. Work through reversible blockers yourself, test through the actual user-facing entry point, and state what you could not verify.

## Implementation notes

### Portable links

`https://rarebox.io/decks/share?d=<token>` carries the deck in one query parameter. The static route takes precedence over local IDs and fits the service worker navigation allowlist. The query reaches the preview function before JavaScript. The app never sends the link to a shortener. Booth fragments, QR frames, existing Booth short links and encrypted pairing are unchanged.

The encoder compares two representations and uses the smaller compressed payload. Both are unpadded base64url. Legacy links work without a dictionary. Any deck can use the legacy representation when a dictionary is unavailable, subject to the same URL limit.

#### Version 1

The original gzip payload contains a UTF-8 JSON array.

```text
[1, game, title, format, listKind, rows]
[quantity, cardId, name, setCode, number, setName, language, finish, rarity, productId, sourceOnly]
```

English is the default language. A final `1` marks a source-only row. Trailing empty values are omitted.

#### Version 2

The zlib stream contains a version byte, game and list-kind bytes, length-prefixed UTF-8 title and format, and a row count. Numbers use unsigned base-128 varints. A zero row tag introduces a length-prefixed literal v1 row. Other tags combine a zigzag delta from the previous printing index with the quantity. Quantities of eight or more use an additional varint. A flags byte preserves the set label, presence of rarity and product ID, optional literal product ID and finish. The wire constants in `src/utils/deckBinary.js` are frozen.

A reference is eligible only when there is one matching printing in the selected game with the exact ID, name, set code, number and compatible rarity and product. Different labels and absent optional fields survive. Foreign-language rows, source-only entries, unsupported finishes and ambiguous or unknown identities stay literal. The decoder validates the reconstructed v1 schema before exposing any rows. Limits are 7,800 token characters, 96 KiB unpacked, 1–250 entries, 1–999 copies per entry and 2,000 copies in total. These are transport limits, independent of tournament legality.

The six `public/deck-v2/*.gz` files are immutable, price-free public printing facts. They contain no decks, quantities, users or links. An index never refers to the position of a card in a changing API response. Its SHA-256 digest pins the decompressed bytes. The browser fetches only the selected game from the same origin and caches it for offline use. A cold device needs the application and the corresponding dictionary to read a v2 link. A missing or corrupted index produces a retry prompt. It cannot substitute another edition. Keep every published index available for old links. Publish a new wire version to change the table order or meaning.

The index files total 5.17 MB compressed. The per-game transfer ranges from 24 KB for Riftbound to 3.95 MB for Magic. Pokémon costs 232 KB. The Vercel function reads the same packaged files locally. To reproduce the tables, use Node 22 and `node scripts/build-deck-dictionary.mjs <rarebox-data-git-clone>` with [Rarebox Data revision 50c7d44](https://github.com/novaoc/rarebox-data/tree/50c7d4424454a5af962be57c8ddf3576d6724499) and [Rarebox revision 71a0db2](https://github.com/novaoc/rarebox/tree/71a0db22e2f48a506082c57c79044c9863b3c3c5) available locally. This one-time generator is independent of deployment and the daily refresh.

### URL benchmarks

Run `node scripts/evals/deck-share-benchmark.mjs` on Node 22.23.4. Lengths include `https://rarebox.io/decks/share?d=`. Each case opens an independently specified v1 deck, verifies the v2 snapshot field by field, re-encodes it and checks the server preview. The stripped-ID estimate omits names and labels where possible, so it loses offline display and some set disambiguation. The inline binary experiment packs UUIDs and lengths but keeps printable names. The v2 column uses compressed binary references plus inline exceptions. The benchmark also checks the [short path and stored byte sizes](deck-short-links.md#measurements).

| Game and public list | Rows / copies | v1 gzip JSON | Stripped IDs | Inline binary | v2 |
| --- | ---: | ---: | ---: | ---: | ---: |
| [Pokémon · Dragapult ex](https://www.limitlesstcg.com/decks/list/30015) | 25 / 60 | 811 | 495 | 848 | 324 |
| [Magic · First Flight](https://magic.wizards.com/en/news/announcements/starter-commander-decks-decklists-2022-10-20) | 78 / 100 | 4,128 | 2,837 | 3,768 | 237 |
| [Lorcana · Amber / Amethyst](https://lorcanaplayer.com/product/the-first-chapter-amber-amethyst-starter-deck/) | 29 / 60 | 1,885 | 1,141 | 1,831 | 184 |
| [One Piece · Iclaf’s Sabo](https://onepiecedecklists.com/decklists/sabo/48th-iclaf-op17-chinoizecup-97-monday.html) | 17 / 51 | 799 | 389 | 819 | 296 |
| [Riftbound · Jinx](https://riftwatch.gg/sets/starter-decks/jinx-champion-deck/) | 24 / 56 | 948 | 563 | 975 | 171 |
| [Yu-Gi-Oh! · Starter Deck Yugi](https://yugipedia.com/wiki/Starter_Deck%3A_Yugi) | 50 / 50 | 1,579 | 792 | 1,647 | 351 |

The fixtures use [MTGJSON’s First Flight](https://mtgjson.com/api/v5/decks/FirstFlight_SCD.json) Scryfall IDs, Lorcast Chapter 1 IDs, the original Origins printings for Jinx including runes and battlefields, the listed One Piece numbers with base printings, and North American SDY numbers. Where a list specifies a card without an art or finish, the fixture fixes that choice explicitly. The Pokémon list keeps nine unmatched Energy copies. A separate 100-row synthetic deck made entirely of unknown cards still takes 5,147 characters. The dialog warns above 2,000 characters because some chats may truncate long links.

### Privacy and preview

Anyone who receives the link can read the name and list. The browser, chat provider, preview crawler and first-party hosting infrastructure can see the URL and may retain it in history or access logs. Keep personal information out of deck titles. The application does not log the payload or store a server copy. A public snapshot has no central revocation mechanism.

The first Vercel rewrite sends this path to `api/deck-share.js`. The function includes the built `dist/index.html` and the v2 tables using [Vercel function configuration](https://vercel.com/docs/project-configuration/vercel-json#functions). It decodes locally and inserts escaped title, description, canonical URL, Open Graph and Twitter fields into that shell before serving it to every user agent. It uses a fixed 512×512 Rarebox icon. Malformed links get generic HTML and HTTP 400. Responses set `noindex`, `no-referrer` and `private, no-store`. Social networks can independently cache previews. No prices appear in preview metadata.

### First visit and quotes

The public route defers collection startup and the cross-game background refresh. A valid snapshot opens an in-memory Pinia draft. Only `Save to My Decks` appends a fresh local ID. Editing and re-sharing leave the incoming URL unchanged. Normal home navigation restores the existing role routing and setup flow. The per-game loader uses the normal IndexedDB catalog cache without setting game preferences or the global setup flag. The service worker can serve its generic installed shell offline and the browser still decodes the same query.

If the live English Pokémon manifest or a set request fails, the previous preloader could restart the whole download twice. The name-only fallback had no artwork. A shared visit can now display verified names and artwork references from the 20,776-card printing index while the normal catalog loads. If the live catalog fails, the editor reports the fallback and avoids the repeated full download. The snapshot never overwrites a current catalog or marks it fresh. Artwork still depends on its image host and falls back to a labeled sleeve on failure. Prices require separate fresh, exact quotes.

The game allowlist matches all six active entries in `TCGS`. The existing loader has one representative Magic printing per oracle card and one initial Yu-Gi-Oh! set per passcode. A missing or different printing may need a separate provider lookup. Japanese Pokémon and One Piece use their game's additional catalogs. Unconfirmed releases, source-only entries, expired quotes and guide-only values remain unpriced. The subtotal counts every priced copy, including zero-dollar quotes, independently of shelf ownership. A saved local deck retains the separate estimate to finish it.

### Verification

Run `npm run eval:harness`, `npm run eval:danger`, `npm run build` and `npm run smoke:browser` with the project Node version and `PUPPETEER_EXECUTABLE_PATH`. The browser command includes `scripts/smoke/deck-share-smoke.mjs`. It exercises the built Vite preview with the same HTTP handler, controlled provider feeds, isolated profiles and an offline reload. Additional regression checks are `node scripts/smoke/deck-builder-smoke.mjs`, `node scripts/smoke/booth-offline-smoke.mjs` and `node scripts/test_remote_protocol.mjs`.

Before release, use two public test decks on the deployed preview. Request both URLs directly with a Discordbot user agent and check the raw tags, HTTP status and built script references. Verify an actual unfurl in an approved channel and native share on iOS Safari. Local browser emulation cannot verify those integrations.
