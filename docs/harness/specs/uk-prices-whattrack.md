# Optional UK prices from WhatTrack

## TCG / provider

Game: raw Pokémon cards, English and Japanese.

Data source: `https://api.whattrack.io/v2`, prices in pounds from UK sales, or an estimate where there are none. Each price says which.

CORS/browser-direct status: the API answers `https://rarebox.io` directly. No proxy and no Rarebox server is involved. Another origin, such as a preview deployment or localhost, is refused by the browser and shows "could not be reached".

Auth/key required? Yes, each collector's own free key. It cannot be avoided, because limits are counted per key. A key shipped with the app would be public and shared by everyone. Without a key the feature is off and makes no request.

## Data coverage

- Used endpoints: `/usage` (checks a key, not counted) and `/cards`.
- Not used: images, sealed products, graded prices, other games. This is not a catalog provider and is not registered in `providers.js`.

## Matching

No price is better than another printing's price.

- English set: exact set name from the Rarebox set list, with five named exceptions by set id. Japanese set: the set code.
- Card: number and name must both fit, and exactly one card may remain. Marked special prints under the same number are left out.
- Shelf copy: only the finish of its saved variant. Shadowless, Master Ball and other patterns get no price.

## API behavior

- Expected requests: usually one per opened card, two when set and number find more than 50 cards. A lettered number (`BW04`) can need the same again in its short form.
- Cache: 12 hours, in the existing IndexedDB `state` table under `uk:`. No schema change. Simultaneous lookups of one card share a request.
- Free plan: 10 requests a minute, 100 a day, prices a day old. After a 429 nothing is asked until `Retry-After` has passed.
- Timeout: 10 seconds, no automatic retry. A failure is shown in the box and is not cached.

## Privacy and user data

- Sent when a card is opened: set, number and language, and the name if those are not enough. Never quantities, purchase prices or shelf contents.
- The key is stored in `localStorage`. Backups and device transfer do not contain it. "Reset Everything" and "Remove key" delete it.
- Display only: no effect on shelf values, price history, alerts, snapshots, sorting or exports. Pounds are not converted.

## User experience

- Settings → Price Data Sources → UK Prices (optional). The key is checked before it is saved.
- The box sits below the price history, in search details and on a shelf card. A card that is not covered shows no box.
- WhatTrack's free plan asks for the "Prices by WhatTrack" link.

## Harness

- [x] `scripts/evals/uk-prices.mjs`, in `eval:harness`
- [x] No route, provider, search or preload change
