## Independent browser acceptance

**PASS: 82/82 assertions** in Chromium at 390 × 844 and 1280 × 900. Each viewport passed the original 18 exact lookups and two controls, plus a second frozen suite of 18 exact lookups and three controls. The existing-engine PR #94 baseline passed 9 of those 18 strict lookups; every original positive now returns the first correct result at rank 1. The second suite tests transfer across all six catalog games, including language, packaging, duplicate barcodes, printing/finish differences, and exact grader/grade handoff without inventing a quote. The tests were not rewritten to pass; initial failures and their retest observations are retained.

- Standalone HTML SHA-256: `c7887fc8d303816d72fc032d8ff0c2071c3efff094f45b1764e79f7bb0b825d2`
- Independent evidence digest, SHA-256 over original + transfer score JSON bytes: `4ffaef281552e06bc2ef15bafe71a3234d241f2d2651ec339e58b63ff65551fd`

This is a local, isolated simulator test with public catalog data. No live Rarebox changes, live-provider/grade-price verification, production performance claim, or physical iPhone sign-off. The blinded transfer expectations and raw observations are not part of the PR notes.
