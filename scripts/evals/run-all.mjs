import { spawnSync } from 'node:child_process'

const evals = [
  'scripts/evals/security-runtime.mjs',
  'scripts/smoke/browser-startup-test.mjs',
  ['python3', 'scripts/evals/meta-deck-resolver.py'],
  'scripts/evals/limitless-meta.mjs',
  'scripts/evals/meta-deck-import.mjs',
  'scripts/evals/deck-share.mjs',
  'scripts/evals/deck-share-benchmark.mjs',
  'scripts/evals/deck-templates.mjs',
  'scripts/simulator/simulator.test.mjs',
  'scripts/evals/camera-lifecycle.mjs',
  ['python3', 'scripts/test_build_en_prices.py'],
  ['python3', 'scripts/test_build_name_index.py'],
  ['python3', 'scripts/test_build_jp_index.py'],
  ['python3', 'scripts/test_refresh_data_assets.py'],
  ['python3', 'scripts/test_build_op_jp_prices.py'],
  ['python3', 'scripts/test_op_jp_card_image.py'],
  'scripts/evals/provider-shape.mjs',
  'scripts/evals/provider-normalization.mjs',
  'scripts/evals/sealed-filter.mjs',
  'scripts/evals/search-fallback.mjs',
  'src/lib/search-engine/catalog.test.mjs',
  'src/lib/search-engine/literal-ids.test.mjs',
  'scripts/evals/pokemon-search-rollout.mjs',
  'scripts/evals/jp-gengar-coverage.mjs',
  'scripts/evals/jp-reviewed-promos.mjs',
  'scripts/evals/jp-printing-ambiguity.mjs',
  'scripts/evals/printed-catalog.mjs',
  'scripts/evals/riftbound-printings.mjs',
  'scripts/evals/price-parser.mjs',
  ['python3', 'scripts/test_exact_market.py'],
  ['python3', 'scripts/test_build_ygo_prices.py'],
  'scripts/evals/exact-raw-quotes.mjs',
  'scripts/evals/en-prices-fallback.mjs',
  'scripts/evals/route-safety.mjs',
  'scripts/evals/workspace.mjs',
  'scripts/evals/trade-comparison.mjs',
  'scripts/evals/portfolio-history.mjs',
  'scripts/evals/sealed-history.mjs',
  'scripts/evals/sealed-identity.mjs',
  'scripts/evals/sealed-latest.mjs',
  'scripts/evals/sealed-history-recovered.mjs',
  'scripts/evals/one-piece-search.mjs',
  'scripts/evals/sealed-search-query.mjs',
  'scripts/evals/booth-inventory.mjs',
  'scripts/evals/booth-excel.mjs',
  'scripts/evals/spreadsheet-import.mjs',
  'scripts/evals/slab-guide.mjs',
  'scripts/evals/slab-direct.mjs',
  'scripts/evals/slab-search.mjs',
  'scripts/evals/slab-set-title-aliases.mjs',
  'scripts/evals/shelf-link.mjs',
  'scripts/evals/master-set-compact-mode.mjs',
  'scripts/evals/backup-roundtrip.mjs',
  'scripts/evals/device-transfer.mjs',
  'scripts/evals/storage-startup.mjs',
  'scripts/evals/riftbound-graded.mjs',
  'scripts/evals/pricecharting-full-grades.mjs',
  'scripts/evals/sealed-sku-scoring.mjs',
  'scripts/evals/sealed-valuation.mjs',
  'scripts/evals/jp-secret-heal.mjs',
  'scripts/evals/en-extras.mjs',
  'scripts/evals/dataset-fallback.mjs',
  'scripts/evals/recorded-price-chart.mjs',
  'scripts/evals/printing-routing.mjs',
  'scripts/evals/printing-search.mjs',
  'scripts/evals/english-pokemon-catalog.mjs',
  'scripts/evals/retired-pokemon-api.mjs',
  ['python3', 'scripts/evals/pricecharting_full_grades.py'],
]

let failed = false
for (const file of evals) {
  const [command, path] = Array.isArray(file) ? file : [process.execPath, file]
  console.log(`\n=== ${path} ===`)
  const result = spawnSync(command, [path], { stdio: 'inherit' })
  if (result.status !== 0) failed = true
}

if (failed) {
  console.error('\nRarebox harness evals failed')
  process.exit(1)
}

console.log('\nAll Rarebox harness evals passed')
