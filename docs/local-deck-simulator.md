# Simulate vs Meta

Open a Pokémon deck, then choose **Simulate vs Meta** beside **Share deck**. This works in the builder, in a saved deck and in both kinds of shared draft. Try the bundled list at `/d/a1`. An empty saved deck also offers an explicit action to add all 60 cards of that list. It keeps the original source IDs of the nine Energy copies that lack catalog entries.

Choose an opponent, open a trusted local `.rbpolicy` package and select 4, 20 or 100 games. There is no bundled model or model download. The app can open two files at a time. Use the model selector to switch, or **Remove** to release a file. If v12 is open, reopening the dialog defaults to it. File access is tab-local and ends on reload. The package is never written to a deck, share, backup, service worker cache or database.

First use needs the app's own static runtime assets, about 11 MB before compression. The normal Rarebox service worker caches them on demand. For offline use, finish a run online, reload a previously opened deck, and reopen the local file. Browser cache eviction can require another online load. Simulation adds no server, analytics, remote execution or API. Opening a source link is an explicit visit to Limitless.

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

## Local package contract

Use only a package from a model provider you trust. Hashes detect corruption and incompatible profiles. They do not authenticate the provider or guarantee model quality. Only use a model and vocabulary you are authorized to run. The repository contains neither. Keep all inputs and outputs outside the checkout, including the public directory.

An authorized exporter with an existing matching profile can wrap a self-contained ONNX graph offline. Use Node from the app's supported range.

```sh
node scripts/simulator/package.mjs v12 /local/profile.json /local/model.onnx /local/model.rbpolicy
node scripts/simulator/package.mjs candidate /local/profile.json /local/next.onnx /local/next.rbpolicy
```

Open the two packages in the same dialog. A future policy version can change weights and model ID with no UI or engine changes when these contracts still hold.

| Boundary | Required by this build |
| --- | --- |
| File | ASCII RBP1, little-endian uint32 header length, UTF-8 JSON header up to 64 KiB, then exactly one ONNX graph up to 32 MiB |
| Identity | packageVersion 1, modelId, modelBytes, modelSha256 over the graph bytes |
| Rules | engine blood-vegas/1, rulesSha256 over the compiled kernel, registry vegas-20261203/1 |
| Policy | adapter greedy-guard/1, features board18-options68/1, vocabularySha256 over UTF-8 JSON.stringify(profile) |
| Profile | Ordered keys in Blood slot order, aligned ids, db keyed by policy ID with ordered attacks and feature attributes, draw list for the guard. Preserve exporter field order and types. |

The complete contract and tensor names, types and dimensions are in [package.js](../src/features/simulator/package.js). The graph must expose 11 inputs, dynamic batch B and option count M, float32 logits[B,M] and value[B]. The worker checks metadata before play and revalidates the package. The profile digest pins every card ID, attack ID, feature attribute and guard ID. No name matching or attack guessing is permitted. The following printing equivalences apply only inside this version of the policy adapter.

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
RB_POLICY=/local/model.rbpolicy RB_ALTERNATIVE=/local/next.rbpolicy node scripts/simulator/browser.mjs
```

Without a package the browser test covers entry points and rejection paths. With a package it also plays and replays games, checks cancellation, stops the local preview and reloads offline. A second package exercises a live swap. There is no model fixture in CI.

The [independently authored rules source](../scripts/simulator/kernel/main.blood) uses one-based slots from [registry.js](../src/features/simulator/registry.js). State words 0–31 are global, 32–991 are two player records, 1000–1499 hold the legal menu and 1500 onward hold the chosen indices. Reproduce the checked-in WASM with Blood 0.0.24 and LLVM 19.1.7.

```sh
cd scripts/simulator/kernel
blood check
blood test
blood build kernel.root --emit cdylib --target wasm32-unknown-unknown -o /tmp/rules.wasm
cmp /tmp/rules.wasm ../../../src/features/simulator/rules.wasm
```

See the [Blood license](../scripts/simulator/LICENSE-Blood.txt), [ONNX Runtime license](../public/onnxruntime-license.txt) and [upstream dependency notices](https://github.com/microsoft/onnxruntime/blob/v1.22.0/ThirdPartyNotices.txt). The app builds its browser runtime assets from the locked npm dependency. No card artwork, tournament pages or model assets are copied into this feature.
