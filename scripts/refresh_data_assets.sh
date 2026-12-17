#!/usr/bin/env bash
# Run only in the app refresh workflow (or against a local test remote).
set -euo pipefail

assets=(
  public/riftbound-prices.json public/jp-prices.json public/en-prices.json
  public/en-extras.json public/jp-index.json public/op-prices.json
  public/ygo-prices.json public/name-index.json public/riftbound-printings.json scripts/data/ygo_products.json
  public/sealed-index public/meta-decks
)

root=$(git rev-parse --show-toplevel)
cd "$root"
scratch=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/rarebox-refresh.XXXXXXXX")
worktree="$scratch/app"
cleanup() {
  if [[ -d "$worktree" ]]; then
    git -C "$root" worktree remove --force "$worktree"
  fi
  rmdir "$scratch"
}
trap cleanup EXIT

fetch_main() {
  git fetch --no-tags --depth=1 origin refs/heads/main >&2 &&
  git rev-parse FETCH_HEAD
}

build() {
  local builder="$1" status=0
  echo "::group::$builder"
  python3 "scripts/$builder.py" || status=$?
  echo "::endgroup::"
  return "$status"
}

build_optional() {
  local builder="$1"
  shift
  if ! build "$builder"; then
    # This detached attempt is disposable. Restore and discard partial
    # output only under this builder's declared publish paths.
    git restore -- "$@"
    git clean -fd -- "$@"
    echo "::warning::$builder did not refresh; keeping its last good asset."
  fi
}

report_english() {
  if [[ "$1" != 0 ]]; then
    echo "::error::English Pokémon prices did not refresh; the last good file was retained."
    return 1
  fi
}

for attempt in 1 2 3; do
  base=$(fetch_main)
  git worktree add --detach "$worktree" "$base"
  cd "$worktree"
  echo "Refresh attempt $attempt: building latest main at $base"

  build build_riftbound_prices
  build build_jp_prices
  en_failed=0
  if ! build build_en_prices; then
    git restore -- public/en-prices.json
    en_failed=1
  fi
  build_optional build_en_extras public/en-extras.json
  build_optional build_jp_index public/jp-index.json
  build build_op_prices
  # JP One Piece remains paused. It must not be replaced by a stale guide.
  build build_ygo_prices
  build_optional build_name_index public/name-index.json
  build_optional build_riftbound_printings public/riftbound-printings.json
  build build_sealed_index
  build_optional build_meta_decks public/meta-decks

  git add -- "${assets[@]}"
  if git diff --cached --quiet; then
    remote=$(fetch_main)
    if [[ "$remote" == "$base" ]]; then
      echo "No data changes."
      report_english "$en_failed"
      exit 0
    fi
  else
    git -c user.name='github-actions[bot]' \
      -c user.email='41898282+github-actions[bot]@users.noreply.github.com' \
      commit -m "chore: refresh price & meta-deck data assets"
    if git push origin HEAD:refs/heads/main; then
      report_english "$en_failed"
      exit 0
    fi
    remote=$(fetch_main)
    if [[ "$remote" == "$base" ]]; then
      echo "::error::Publishing failed without a concurrent change to main."
      exit 1
    fi
  fi

  echo "::warning::main advanced during refresh; discarding generated files and rebuilding from new main."
  cd "$root"
  git worktree remove --force "$worktree"
done

echo "::error::main advanced during all 3 refresh attempts; nothing was force-pushed."
exit 1
