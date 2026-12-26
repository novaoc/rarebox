# Deck sharing — implementation handoff

Status: proposal only. This draft PR supplies the product specification; it is not the implementation. A separate agent will continue the work on this branch when assigned by the maintainer. Do not merge or deploy the proposal as a finished feature.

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

A valid deck URL must be sufficient to reconstruct the deck independently, including after clearing local storage. Use existing compressed/base64url patterns, bounded compressed and decompressed length, validated schema/version and allowlisted games, card count/quantity/string limits, safe decoding and escaping, no executable HTML or untrusted external image URLs. Fail clearly on malformed/oversized/unsupported links; never mutate data on failed or partial decoding. Establish a tested URL length budget for real decks (including long custom/format-specific lists). If an optional existing shortener is appropriate for long URLs, keep the full canonical self-contained Rarebox link available and the offline path intact; disclose any third-party transmission and don't automatically send data to a third-party service. Do not introduce a central deck database, mandatory backend storage, authentication, tracking, or URL logging of deck contents.

Game support: use all TCGs already supported correctly by Deck Builder; trace the live registry and report any mismatch rather than invent support. Include lawful custom and competitive/meta decks, not only Pokémon. Display incomplete lists with clear limitations. Do not enforce official deck legality on a casual/custom deck unless the existing editor explicitly does so; format validation can be informative.

## Social preview (critical acceptance criterion)

Each shared deck URL must have a real, per-deck Open Graph preview when pasted to Discord, Slack or similar, e.g.:
- title: `Dragapult ex — Rarebox Deck Builder`
- description: `Pokémon TCG · 60 cards · View, price, edit and share this deck on Rarebox.`
- image: Rarebox-branded static fallback, or a safe deterministic preview using the main cards if feasible; dynamic unique title and description required. Do not promise live prices in cached previews.

**HTML must be available to crawlers before client JavaScript.** Current router afterEach changes OG tags in the browser, which is not sufficient for Discord. Current booth URL fragments are not transmitted to a server. Design a crawler-readable path/query or equivalent first-party stateless endpoint carrying the encoded public deck so Vercel can safely return escaped OG/title/description and the existing SPA can load the same URL. No deck-storage backend is needed. Document the URL design, privacy/referrer implications, length limits, cache strategy, and why the implementation works for unfurl bots; ensure unknown or malformed payloads don't reflect harmful strings or generate arbitrary remote fetches. Do not expose private collection data. Avoid search-index pollution from arbitrary generated URLs (noindex where appropriate while supporting previews). Test raw returned HTML without JS, via Discord-style user agents and actual preview if possible; two different decks should produce different titles/descriptions. Do not merely set browser document.title.

## Acceptance and verification

- Round-trip exact deck from custom editor, from meta deck, across every supported TCG and typical formats; exercise punctuation/Unicode deck names, duplicate card quantities, identical names across printings and JP/EN, zero-price and unpriced/source-only cards, incomplete and large lists. JSON schema validation/fuzz and decompression bounds. No silent price substitution or loss of entries.
- Cold browser at direct share link: no global popup, only selected game's data requests/download, visible list and price state with resilient loading. Navigate home afterward: landing and ordinary setup still present for new user; choose extra games normally. Test existing collector/vendor data preserved. Refresh, back/forward, expired/unavailable price source, offline warmed cache, and no forced accounts.
- Clean responsive full list and editable copy, full deck cost (quantity multiplied by exact current price; distinct from user's cost to acquire missing cards; label unknowns and coverage). Edit, save if desired, reshare, open new link in clean profile; original share unchanged.
- Social preview: verify server HTML title, og:title, og:description, canonical URL/og:url and safe image for two distinct deck names, malformed malicious titles, URL length, redirects, no reliance on client JS. Confirm actual Discord unfurl if accessible; report limitations. Verify existing booth direct long links, online short links, multi-frame QR and encrypted remote display still behave unchanged.
- Add targeted evals for codec, pricing/identity, first-run routing and OG endpoint. Run required `npm run eval:harness`, `npm run eval:danger`, `npm run build` and `npm run smoke:browser`; test actual preview app on desktop/mobile with fresh local data and representative decks, not just synthetic unit tests. Report evidence, any untested native Safari and external unfurl behavior, and do not merge without maintainers' instruction.

## Out of scope

Battle simulator integration/training, deck discovery/community feed, persistent public deck hosting, accounts, rankings, social analytics, redesign of landing page, modifying private collections, and changing vendor transport semantics. Future simulator compatibility is an architectural opportunity but not part of this PR. Keep scope focused on deck sharing.

Read `AGENTS.md` and the engineering playbook first. This spec is the baseline from the maintainer's request; inspect current source and existing conventions before implementation. Work through reversible blockers yourself, test through the actual user-facing entry point, and state what you could not verify.
