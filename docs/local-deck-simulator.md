# Simulate vs Meta

Open a Pokémon deck, then choose **Simulate vs Meta** beside **Share deck**. This works in the builder, in a saved deck and in both kinds of shared draft. Try the bundled list at `/d/a1`. An empty saved deck also offers an explicit action to add all 60 cards of that list. It keeps the original source IDs of the nine Energy copies that lack catalog entries.

Choose a supported opponent. The dialog checks the saved simulation files on your device. On first use, **Download & continue** asks for about 15.55 MB before compression. **Not now** closes without downloading anything. You can cancel a transfer or retry it. When ready, choose 4, 20 or 100 games and press **Run**. No account, model selection or file upload is involved.

Visiting Rarebox or a deck loads no model, simulation worker or WASM for this feature. Opening the dialog loads a small interface and list data. The package is fetched only with consent. Cache Storage holds the verified files on this origin. Later visits recheck the lengths and SHA-256 hashes with the simulator open. A valid cache works offline without a model request. Missing, updated or damaged resources trigger a fresh prompt for the affected bytes only. If storage is unavailable, the current dialog can still play after downloading. The browser may clear offline files under storage pressure. Opening a source link is an explicit visit to Limitless.

## Coverage

These are pinned full English Standard lists from the [3 December 2026 Las Vegas Regional](https://limitlesstcg.com/tournaments/587). The opponent selector includes the exact Dragapult ex lists
[30015](https://limitlesstcg.com/decks/list/30015),
[29678](https://limitlesstcg.com/decks/list/29678),
[30163](https://limitlesstcg.com/decks/list/30163),
[30006](https://limitlesstcg.com/decks/list/30006),
[30911](https://limitlesstcg.com/decks/list/30911),
[29519](https://limitlesstcg.com/decks/list/29519),
[30795](https://limitlesstcg.com/decks/list/30795),
[31361](https://limitlesstcg.com/decks/list/31361) and
[32050](https://limitlesstcg.com/decks/list/32050).
Two additional player decks are supported. Each removes one POR-71 from 30015 and adds one MEE-13 or one MEE-10. This is a historical snapshot, with no live rotation check or general legality guarantee.

[Mega Rayquaza ex 32032](https://limitlesstcg.com/decks/list/32032) is available for inspection only. Its 16 uncovered printings include separate pairs of DLR-94 and DLR-95. The dialog identifies missing rules, unverified identities and unregistered count changes. Search results, partial cores, lookalikes and alternate languages do not grant compatibility. List recognition ignores row order and groups split rows for comparison only. The exact printing rows remain in the deck and export.

## Versioned default policy

The public deployment includes the authorized v12 inference export for these 29 printings and 18 attacks. The graph is a static resource. Its card lookup rows follow the engine’s one-based registry order, and attack rows follow the ordered move slots of those cards. Row zero is padding. The compact export retains the learned values of the corresponding rows. The app’s [feature and guard vocabulary](../src/features/simulator/vocabulary.js) describes those slots from the rules, including Energy channels and base damage features. No external engine, third-party card database, artwork, training data or checkpoint is needed. The application code license does not grant additional rights to the model or third-party marks.

[default-policy.json](../src/features/simulator/default-policy.json) pins the model ID and SHA-256 of the manifest under `public/simulation/`. The manifest pins the ONNX length and hash plus the separate engine hash, registry, feature schema, vocabulary and action adapter. The [contract](../src/features/simulator/package.js) specifies the 11 inputs and both outputs with dynamic batch B and option count M. A checksum verifies the reviewed bytes, not a model’s skill.

The build emits the dedicated module worker, the rules WASM and the single-threaded ONNX Runtime Web CPU WASM into `/simulation/`. Their byte lengths, hashes and same-origin paths are compiled into the dialog. This directory is excluded from shell precaching. The installer reads actual response chunks, verifies all files before writing them, and starts a worker from verified bytes only. Inference requires no network calls. The cache is scoped to the simulation and stores no decks, decisions or replays.

### Replacing the default

1. Review redistribution rights for the new inference-only graph and confirm its embedding order, masks, input contract and guard. Keep source weights and export tools outside the app.
2. For a compatible graph, stage the next release outside the checkout.

```sh
node scripts/simulator/package.mjs candidate /local/deploy.onnx /local/new-release
```

3. Replace the old policy pair under `public/simulation/` with the staged manifest and ONNX. Replace `src/features/simulator/default-policy.json` with the staged pointer. Update the exact filename exception in `.gitignore`. Never add a wildcard for model files.
4. Run the checks below. Use a fresh and an upgraded browser cache. Verify that the new hash prompts for consent, old results replay, and full games on both seats complete before release.

A compatible v13, v15 or v17 can use this process without changing UI or rules code. New effects still require rules and registry support. Other graph shapes, features, vocabulary orders or guards require adapter review. The following printing equivalences are already reflected in the learned deployment rows. They do not change the deck.

| Original print | Policy-equivalent print |
| --- | --- |
| ASC-16, ASC-142, ASC-196 | PRE-4, SFA-38, SFA-61 respectively |
| MEG-114, MEG-131 | PAL-172, SVI-196 |
| POR-71, POR-76 | SVI-168, SVI-176 |
| MEE-13, MEE-10, MEE-15 | SVE-5, SVE-2, SVE-7 |

New card effects require verified rules and registry coverage. A changed vocabulary, feature layout or guard requires an explicit adapter review. Changing a version string cannot supply either. Pin new exact list digests and verify legal menus, masks, replay, negative cases and real games before expanding the allowlist.

## Reproduction and tests

The worker uses single-threaded ONNX Runtime Web on the CPU and the import-free Blood kernel. For every seed the decks swap seats and both seats get to choose who starts. The actual first player is recorded. Each model sees ordered legal options. Forced selections skip inference. A guard veto triggers a new selection over the remaining options, mapped back to the original indices. An unresolved multi-choice tie or runtime failure stops the batch. The kernel validates each step. Every game is replayed before reporting. A draw, 1,200-decision cap, error and cancellation are distinct. Results are descriptive, with no estimate of tournament odds.

**Export replay JSON** saves printing rows, version and hash metadata, seeds, seat order, decisions, event highlights, terminal fingerprints and timings. It excludes the profile and weights. Treat it as a disclosure of both deck lists. The verifier replays the decisions and checks the states and outcomes locally. It does not attest which model produced them.

```sh
npm ci
npm run build
node --test scripts/simulator/simulator.test.mjs
node scripts/simulator/replay.mjs /local/replay.json
export PUPPETEER_EXECUTABLE_PATH=/path/to/chromium
node scripts/simulator/browser.mjs
```

The browser check exercises consent, download cancellation, retries, supported and blocked decks, visibility, cached model repair, automatic inference, share links, batch cancellation and an offline reload with the preview listener stopped. Historical version 1 replays remain verifiable using the same rules kernel.

The [independently authored rules source](../scripts/simulator/kernel/main.blood) uses one-based slots from [registry.js](../src/features/simulator/registry.js). State words 0–31 are global, 32–991 are two player records, 1000–1499 hold the legal menu and 1500 onward hold the chosen indices. Reproduce the checked-in WASM with Blood 0.0.24 and LLVM 19.1.7.

```sh
cd scripts/simulator/kernel
blood check
blood test
blood build kernel.root --emit cdylib --target wasm32-unknown-unknown -o /tmp/rules.wasm
cmp /tmp/rules.wasm ../../../src/features/simulator/rules.wasm
```

See the [Blood license](../scripts/simulator/LICENSE-Blood.txt), [ONNX Runtime license](../public/onnxruntime-license.txt) and [upstream dependency notices](https://github.com/microsoft/onnxruntime/blob/v1.22.0/ThirdPartyNotices.txt). The app builds its browser runtime assets from the locked npm dependency. No card artwork, tournament pages or model assets are copied into this feature.
