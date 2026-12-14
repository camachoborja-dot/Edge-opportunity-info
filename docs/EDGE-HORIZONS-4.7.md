# EDGE: service horizons and decision windows

`public/edge-horizons.js` is the shared, dependency-free browser/CommonJS implementation. It classifies dates; it does not verify source evidence, inventory, image rights, prices or publication approval. Those existing gates remain the caller's responsibility.

## Two independent clocks

| Service horizon | Inclusive local calendar days until an available service date |
| --- | --- |
| `short` / Corto plazo | 0–30 |
| `medium` / Medio plazo | 31–90 |
| `long` / Largo plazo | 91 or more, including confirmed dates beyond a year |
| `evergreen` / Permanente | Explicitly marked permanent, without a dated service interval |
| `undated` / Sin fecha confirmada | No confirmed service date; never guessed to be long term |

The default clock is `America/Mexico_City`. An explicit `timeZone` overrides source metadata. Date-only service intervals are inclusive through their final local day. An interval currently in progress begins its remaining horizon today, preserving the original start and end. A broad stay window can overlap all three dated horizons. A discrete tour schedule preserves gaps between performances.

`actionWindow` is independent from the service horizon. For example, a 25 April 2027 race with a discounted registration tier ending 31 December 2026 has a long service horizon and a short decision window on 13 December. `actNow` means an explicit opening/closing milestone is within 0–30 days; it is not proof of a discount or available stock. A window that already closed cannot produce that flag. The future experience remains dated even after a particular presale closes.

## Accepted fields

- Service date precedence: flat `serviceStartsOn`/`serviceEndsOn`; equivalent fields inside `editorial.contextFeatures`; `editorial.contextFeatures.startsOn`/`endsOn`; flat `startsOn`/`endsOn`; scanner `eventDate`.
- If the end is omitted, a valid start is a single-day service. An end without a start, an impossible date or a reversed range is invalid. Invalid explicit dates do not fall back to a less precise field.
- `editorial.anticipationFeatures.milestoneOn` is a fallback only when `kind === 'event'`. A `presale` milestone never becomes a trip date.
- `occurrences`, `performances` or `eventDates`: use a nonempty array of date strings or dated objects to represent a discrete schedule. Deduplication uses dates, time, city and venue; a repeated identifier or URL does not multiply a performance. Past performances drop from the active schedule. Different times or venues on the same day remain distinct.
- Permanent requires explicit `permanent: true`, `evergreen: true`, or `dateStatus: 'permanent'|'evergreen'`. A recommendation with no dates is merely undated.
- A source explicitly stating use starts at purchase may supply `serviceStartsWithPurchase: true` plus a confirmed `serviceEndsOn`, with no fixed start. The helper computes the conditional interval **if purchased today** for filtering, returns `derivedStart: true` and `startRule: 'purchase'`, and leaves the input untouched. The UI must label the start **Desde la compra** rather than displaying the computed day as a published source date. The derived start must not be staged as `contextFeatures.startsOn`. A provider merely stating an ending date without the purchase rule does not qualify for this inference.
- Action precedence: `actionWindow`, alias `bookingWindow`, dated `editorial.anticipationFeatures`, flat `actionDeadlineOn`. Window fields are `opensOn`/`closesOn` (local dates), or `opensAt`/`closesAt` (ISO timestamps with an offset or `Z`). If both are provided they must agree in the selected timezone. Source publication `date` and legacy editorial `deadlineDate` are intentionally ignored.
- Explicit cancelled, postponed, rescheduled, sold-out or off-sale statuses exclude an item/performance from eligible discovery. An unknown inventory state is not treated as confirmed stock or as sold out.

The current staging SQL preserves only its existing context/anticipation keys. New `actionWindow` or `occurrences` keys are not an implicit database migration; store unsupported detail in the research sidecar/evidence and map supported dates deliberately. Do not claim the new helper changed the database schema.

## API

```js
const H = require('./public/edge-horizons.js');
const view = H.describe(item, { now: Date.now(), timeZone: 'America/Mexico_City' });
H.matches(item, 'short', options);
H.matches(item, 'act_now', options);
H.counts(items, options);
```

`describe` returns `horizon` for the nearest remaining service date and `horizons` for every bucket actually covered. It also returns `label`, `rangeLabel`, `today`, `nextOn`, the next occurrence's `startsOn`/`endsOn`, `lastOn`, `daysUntil`, `ongoing`, `derivedStart`, `startRule`, `spans`, normalized `occurrences`, `occurrenceCount`, `pastOccurrenceCount`, `eligible`, `action`, `actNow`, and validation `issues`.

The next occurrence's interval must be used for ticket/trip links. `lastOn` describes the final performance/availability and is not evidence of a continuous service between tour dates. Where `spans` is true, show the relevant date range or all covered horizon labels to avoid labelling a multi-month offer as exclusively short term.

`matches` accepts `all`, `short`, `medium`, `long`, `evergreen`, `undated`, and `act_now`. Past or invalid services and explicit unavailable statuses do not match. `counts` deduplicates by editorial `id`, then `canonicalUrl`, then `url`; an occurrence list still counts as one opportunity. Each filter count matches its actual membership, so broad windows may contribute to several horizon counts while total counts once. The sum of horizon counts need not equal total.

`now` can be a timestamp, milliseconds, a Date, or an explicit `YYYY-MM-DD` snapshot day. Date-only snapshots have no intraday precision: an access window with an exact timestamp on that day returns `action.state === 'check_time'`. For current-state decisions use an actual instant. Invalid clocks/timezones fail closed.

## Validation

`node --test tests/edge-horizons.test.cjs` covers calendar boundaries, Mexico City versus UTC, long experience/short deadline separation, broad service intervals, discrete schedules, permanent versus undated entries, invalid/leap dates, exact sale cutoffs, unavailable records and browser execution. No network calls or dependencies are required.

