# Rarebox harness: what it proves

**Recommendation:** Keep the existing fixture suite and Chromium smoke. Make a green check mean the browser actually ran and rendered the intended view. Add a few fixture-backed user journeys before expanding the matrix or changing test frameworks.

## Findings

| Evidence | Meaning |
|---|---|
| With `CI=true` and an executable that exits without starting Chrome, the old browser smoke returned 0 after printing “skipping.” | The CI check could be green without testing a page. The smoke entry point now fails when Chrome is missing or cannot launch. The fast suite checks both cases without requiring Chrome. |
| A local build routed `/trade` to the real Not Found view while retaining its route metadata. The old browser smoke reported “Trade Analyzer” and passed; the new check failed on the missing view. | The title and shell were not evidence of the route body. Each smoke route now checks a visible element in its own view. One Piece and Yu-Gi-Oh! also check their game name because they share a view. |
| PR #74 moved the price builder into a publication helper. An old assertion still expected the builder name in YAML. | Source-text checks catch useful wiring rules, but can reject behavior-preserving changes. Keep the local Git publication tests added by #74; test behavior before tightening patterns. |

No app, workflow schedule, data asset, or live feed changes are needed for these fixes.

## Test boundaries

- **Fast fixture suite** · provider shapes and fallback, exact printing and market-price selection, archive routing and dates, backup/restore shape and error paths, deck imports, sealed helpers, and several source checks. It does not exercise the camera or establish that third-party APIs work or that today's data reached production.
- **Built Chromium** · correct view contents at desktop and narrow-mobile widths; explicit missing-shelf state, shelf-to-shelf navigation, and a fixture-driven master-set gallery. Some other routes still make normal background network requests. The test does not wait for them or claim to verify live results.
- **Publication fixture** · the real publication helper, stubbed builders, and a temporary Git remote exercise contention, required/optional errors, and no-op. This does not hit vendors or verify Vercel delivery.
- **Standalone checks** · binder, table ranking, search, booth, and P2P scripts already exist, but are not all wired into required CI. Keep the optional network cases separate from offline fixtures. The diff tripwire is advisory, not a pass/fail substitute.

## Next, in priority order

1. **Collector and prices:** use one fixed catalog, latest quote, and recorded history fixture to search for a chase printing, add it, reload its shelf, and verify price, finish, and chart. Add an offline case that retains the last valid value without substituting another printing.
2. **Backup and restore:** drive the Settings export and import controls in an isolated browser profile. Confirm restored items persist after reload and a malformed file leaves the existing shelf untouched. The current fixture tests are valuable, but they are not that browser flow.
3. **Vendor:** wire the offline binder and table ranking tests into the fast suite. Then verify one sale and undo in the built app, including quantity and totals after reload. Run booth handoff and cross-device/WebRTC separately once local fixtures and browser setup are stable.
4. **Live data:** use a low-rate, read-only scheduled check of the served files, source date, and a known exact key after publication. Report it separately from PR CI so upstream outages are visible without making unrelated changes flaky.

On the initial local baseline: the fast suite took about 3 seconds and the built Chromium smoke about 5 seconds, excluding install/build. Those are local timings, not CI targets. Prioritize a few fixture-backed workflows over adding a larger browser matrix.
