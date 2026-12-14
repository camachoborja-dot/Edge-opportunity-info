# EDGE Life 4.7 — dated Radar preview

This standalone review opens with the 56-record research Radar and keeps the
original nine-card photo deck in a separate tab. The original eleven embedded
photographs and nine card records are preserved byte for byte. The Radar does
not load new photographs, fetch a feed, write to a database, or publish records.

## Rebuild

From the repository, run:

```bash
python3 scripts/build-edge-preview-4.7.py --base /absolute/path/EDGE_Life_4_6.html
```

The default data source is `review/edge-research-2026-12-13.json`. Override it
with `--data`; override the output with `--output`. The default output is
`../EDGE_Life_4_7.html`. Always use the unmodified 4.6 base as input. The builder
checks the original card/photo counts, duplicate research IDs and required
snapshot day, then embeds the current temporal helper, dataset, shell, CSS and
JavaScript. No network or package installation is needed to rebuild.

## Review behavior

The date filters use `EdgeHorizons` with `asOfLocal` and `timezone` from the
dataset, not the host clock. Wide service windows may match several horizons
but remain one finding. The independent “Plazos en próximos 30 días” filter
uses explicit purchase/registration openings or deadlines; it is not a list
of all currently purchasable items. Undated usage remains undated even when
the purchase campaign has a deadline.

Grouped functions preserve their own date, city, venue, time, price and source
URL. An applicable city/horizon filter selects a matching occurrence first.
Physical events build dated lodging searches and a same-city agenda for the
chosen trip window. Digital courses do not expose lodging. Hotel campaigns
require the user to choose dates; multi-destination campaigns require the
provider to resolve the property first. Seasons require a chosen visit day.
The Tlahuilli Dec24 exclusion and its noncontiguous windows are enforced.
Conditional passes display “Desde la compra” and never present the derived
classification day as a source-published service start.

Saved choices are held only in the page session. Direct links open providers;
no booking, registration or purchase is submitted by the preview.

## Validation for this build

The standalone file passed 14 isolated functional checks against the actual
Radar code, all three executable inline scripts parsed successfully, and the
embedded research JSON parsed successfully. The checks cover date-filter click
handlers, overlapping horizon counts, action/service separation, tour-specific
URLs, free versus paid functions, lodging dates, season exclusions, digital
courses, price-step aliases, source links and unchanged legacy card/photo data.

The test harness and machine-readable result are at
`../audit_integration/preview47-functional-check.cjs` and
`../audit_integration/preview47-qa-results.json`.

Visual/browser QA could not be completed: the prior Chromium wrapper exists
but its binary is absent, and the normal Playwright browser download returned
403 “Site Unavailable”. No screenshot or visual pass is claimed. No access
restriction was bypassed. A real browser pass should be completed when the
authorized renderer is available.
