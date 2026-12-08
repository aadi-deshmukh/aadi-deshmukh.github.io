# Honours & Recognitions Pipeline (`honours/`)

Add new trophies, athletic wins, distinctions, or keynotes without editing HTML or JavaScript:

1. Create a folder `honours/<slug>/`.
2. Add `meta.json` with your entry metadata:
   - `title`, `category`, `sublabel`, `status`, `year` (year-only, e.g. `"2026"`), `sortDate` (e.g. `"2026-07"`), `venue`
   - `motif`: one of `"oxford-mphys-scroll"`, `"ukqhack26-trophy"`, `"osis-panel-crest"`, `"fives-efa-trophy"`, `"oxford-summit-emblem"`, `"oups-president-crest"`, `"fives-u18-trophy"`, `"chalice-prism"`, `"laurel-gimbal"`, `"keynote-spire"`, `"shield-monolith"`
   - `summary`, `abstract`, `abstractLabel`, `highlightsLabel`, `highlights`, `tags`
   - Optional `externalUrl` + `ctaLabel`, or `externalLinks` (`label`, `shortLabel`, `url`) + `externalLinksLabel`
3. Optional reference trophy photos may be placed locally as `honours/<slug>/trophy_reference.<ext>` (`.png`, `.jpg`, `.jpeg`, `.webp`, `.heic`). `scripts/sync_works.py` catalogs local references without exposing raw photos directly in `content.json` or the 3D sanctuary, rendering only the stylised optical-glass, sapphire, iridescent-pearl, and brushed-gold 3D award body (omitting external display stands/easels and levitating cleanly above a grounded shelf shadow) on the right shelf.
4. Run `python3 scripts/sync_works.py` to normalize year-only dates, sort chronologically newest-first, and update `content.json`.
