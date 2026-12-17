# Recovered sealed history slices

The published release is built from the existing `public/sealed-history` files
and the verified-partial normalized archive (not the multi-gigabyte source
cache). The frozen input hashes are listed in
`scripts/sealed-history-verified-partial.sha256`. Reproduce from those same
local normalized inputs:

```sh
python3 scripts/build_sealed_history_shards.py \
  --recovered /path/to/verified-partial \
  --checksums scripts/sealed-history-verified-partial.sha256
```

This command does not retrieve provider data. The normalized release contains
126 of 1,043 requested UTC dates, with all 35 days recorded from November 12
through December 16, 2026. Historical coverage outside that period is sparse
and varies by game, language, and product. The builder verifies each sealed
identity and the per-date market/median quote counts against the frozen source
manifest. No price is filled for absent dates, assumed zero, or borrowed from
another product. The published older price is kept if a recovered observation
overlaps its UTC date.

The small public manifest maps each exact game/language namespace to hashed
slices. A SKU is assigned by its decimal ID modulo the namespace's slice
count. Each request fetches a shared slice, not an individual SKU. The slice
has separate older and recovered date indexes and per-SKU price pairs
`[dateIndex, positiveUsdCents, ...]`. Each row may add a third array of
recovered date indexes that used listed-median fallback. JSON slice contents
are deterministically gzipped (`mtime=0`) and encoded into JSON envelopes
under 95,000 bytes. The browser verifies the envelope digest before bounded
decompression. On a failed, missing, invalid, or unsupported release, the app
uses the existing older archive and independently stamped latest guide. It
never sends a provider-domain request to restore these observations.

To extend the release, produce a new verified normalized snapshot using the
same input schema and generate its SHA-256 list. Publish its new versioned
directory with the matching manifest. Do not commit the raw provider cache.
