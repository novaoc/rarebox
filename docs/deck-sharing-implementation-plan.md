# Deck sharing — implementation handoff

The draft now includes an implementation. Keep it open for review and deployment checks. The [implementation notes](#implementation-notes) describe the wire format and how to verify it.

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

## Implementation notes

### Portable links

`https://rarebox.io/decks/share?d=<token>` carries the whole snapshot in one query parameter. The static route takes precedence over local deck IDs and fits the existing service worker navigation allowlist. A fragment would keep the deck off the HTTP request and prevent link previews. This feature therefore uses the booth gzip and base64url approach with a separate public payload. Booth fragments, QR frames, short links and encrypted pairing stay unchanged.

The version 1 wire representation is a UTF-8 JSON array.

```text
[1, game, title, format, listKind, rows]
[quantity, cardId, name, setCode, number, setName, language, finish, rarity, productId, sourceOnly]
```

The row retains the provider's printing ID, including variant suffixes. Language defaults to English. Empty trailing strings are omitted and a final `1` marks a source-only row. The decoder rejects unknown versions, games and invalid fields before exposing any rows. It preserves list order and the core, sample, event or unverified label. Only explicit sharing builds a URL. No deck ID, shelf data, prices, artwork URLs or source-account details are serialized.

The maximum token has 7,800 base64url characters or 5,850 compressed bytes. Decoding stops at 96 KiB of JSON. A deck can contain 1–250 rows, 1–999 copies per row and up to 2,000 total copies. These are transport limits. The editor does not check event legality. The Node 22 regression fixtures measured 811 characters for the published 60-card played list and 5,147 for a synthetic 100-printing Commander deck. Large links can exceed chat message limits. The share dialog warns above 2,000 characters. The full link remains available to copy or share, including offline.

### Optional short links

**Shorten for socials** uses the da.gd service from Booth’s directory feature only after an explicit click. The dialog explains that da.gd receives the entire public URL and opening a short link needs internet access. The request sends the existing URL unchanged as a single encoded parameter. Rarebox then asks da.gd to expand the code and requires an exact match with the original URL before displaying the short link. No second serialization, card filtering, or price snapshot is involved. A successful redirect opens the same deck, including quantities, printings and unmatched cards. Prices can refresh when the recipient opens it.

Closing the dialog or going offline cancels a pending request. Reconnecting never submits it. A failed or invalid response leaves the full link usable. Each new share starts with the full URL only. The short link depends on the provider and some chat clients may skip previews for redirects. Use the full Rarebox link for a direct preview.

The browser smoke test intercepts da.gd, compares the destination to the full URL, follows a redirect in a clean profile, and checks the restored deck. It also verifies offline behavior, retry, and copying without sending any test deck to a third party.

### Privacy and preview

Anyone who receives the link can read the name and list. The browser, chat provider, preview crawler and first-party hosting infrastructure can see the URL and may retain it in history or access logs. Keep personal information out of deck titles. The application does not log the payload or store a server copy. A public snapshot has no central revocation mechanism.

The first Vercel rewrite sends this path to `api/deck-share.js`. The function includes the built `dist/index.html` using [Vercel function configuration](https://vercel.com/docs/project-configuration/vercel-json#functions). It decodes locally and inserts escaped title, description, canonical URL, Open Graph and Twitter fields into that shell before serving it to every user agent. It uses a fixed 512×512 Rarebox icon. Malformed links get generic HTML and HTTP 400. Responses set `noindex`, `no-referrer` and `private, no-store`. Social networks can independently cache previews. No prices appear in preview metadata.

### First visit and quotes

The public route defers collection startup and the cross-game background refresh. A valid snapshot opens an in-memory Pinia draft. Only `Save to My Decks` appends a fresh local ID. Editing and re-sharing leave the incoming URL unchanged. Normal home navigation restores the existing role routing and setup flow. The per-game loader uses the normal IndexedDB catalog cache without setting game preferences or the global setup flag. The service worker can serve its generic installed shell offline and the browser still decodes the same query.

The game allowlist matches all six active entries in `TCGS`. The existing loader has one representative Magic printing per oracle card and one initial Yu-Gi-Oh! set per passcode. A missing or different printing may need a separate provider lookup. Japanese Pokémon and One Piece use their game's additional catalogs. Unconfirmed releases, source-only entries, expired quotes and guide-only values remain unpriced. The subtotal counts every priced copy, including zero-dollar quotes, independently of shelf ownership. A saved local deck retains the separate estimate to finish it.

### Verification

Run `npm run eval:harness`, `npm run eval:danger`, `npm run build` and `npm run smoke:browser` with the project Node version and `PUPPETEER_EXECUTABLE_PATH`. The browser command includes `scripts/smoke/deck-share-smoke.mjs`. It exercises the built Vite preview with the same HTTP handler, controlled provider feeds, isolated profiles and an offline reload. Additional regression checks are `node scripts/smoke/deck-builder-smoke.mjs`, `node scripts/smoke/booth-offline-smoke.mjs` and `node scripts/test_remote_protocol.mjs`.

Before release, use two public test decks on the deployed preview. Request both URLs directly with a Discordbot user agent and check the raw tags, HTTP status and built script references. Verify an actual unfurl in an approved channel and native share on iOS Safari. Local browser emulation cannot verify those integrations.
