# Experience Architecture — Aaditya Deshmukh Personal Website

## 1. Information Architecture
The site uses a cohesive multi-section homepage paired with dedicated standalone reading pages, all driven dynamically from a single source of truth (`content.json`):
- **`#home` (Hero):** Immediate atmospheric introduction, identity anchor (CAD star + portrait), core thesis, primary `Explore` CTA, and scroll cue.
- **Transition Bridge (Stage A):** Sculptural release from the hero into the site's intellectual thesis (`overview.headline`) anchored by a quiet star emblem.
- **`#landscape` (Stage B — Intellectual Landscape):** Asymmetric 12-column exhibition arrangement introducing the four primary destinations (`I. Research`, `II. Projects`, `III. Ideas & Writing`, `IV. Background & Identity`) without uniform cards.
- **`#research` & `#projects` (Stage C):**
  - *Research:* Clean two-column research pillars band (`Dynamical & Spectral Interpretability`, `Multi-Agent Control & Auditing`) above a tag-filterable monograph ledger with expandable abstract drawers, framed against the subtle interactive ethereal glass continuum background (`js/continuum.js`) rather than a standalone physics widget.
  - *Projects:* Staggered architectural dossier plates highlighting engineering context, technical stack, and outcomes.
- **`#writing` (Stage D — Ideas & Writing):** Publication-inspired bookshelf/folio presentation showing honest current notes (`Working Note`, `In Progress`) and linking readable pieces directly to `article.html?slug=<slug>`.
- **`#about` (Stage E — Background & Identity):** Concise personal orientation, CAD star geometric compass frame (`Oxford · Amsterdam · London`), and structured domain ledger (`AI Safety`, `Quant Finance`, `Quantum`, `Education`).
- **Footer:** Scraper-safe obfuscated email display + JS-only copy button, external profile links (`GitHub`, `LinkedIn`, `LessWrong`), and colophon.

## 2. Navigation & Deep Linking
- **Top Navigation Bar:** Sticky header (transparent over the hero atmosphere, transitioning to frosted ivory on scroll) with the prominent golden CAD star signature linking to `#home`, centered navigation (`Home`, `Research`, `Projects`, `Writing`, `About`) with an animated champagne-gold underline synced by `IntersectionObserver` scrollspy.
- **Deep Linking & Backward Compatibility:** Supports `#home`, `#research`, `#projects`, `#writing`, `#about`, as well as legacy hashes `#overview` (scrolls to `#home` / `#landscape`) and `#background` (scrolls to `#about`).

## 3. Single Source of Truth (`content.json`)
All copy, metadata, links, and article content live in `content.json`:
- `profile`: Identity, status, location, `emailParts` (never containing `@`), external `links`.
- `hero`: Eyebrow, two-part headline (`headlineMain`, `headlineAccent`), lead paragraph, CTA/scroll labels, portrait alt/caption.
- `overview`: Editorial thesis headline, biographical paragraphs, and `pillars` (`01`, `02`).
- `landscape`: Array of the 4 exhibition destinations (`index`, `id`, `title`, `kicker`, `summary`, `cta`, `target`).
- `research`: Filterable research entries with `date`, `venue`, `status`, `title`, `summary`, `abstract`, `tags`, `links`.
- `projects`: Engineering entries with `year`, `category`, `title`, `summary`, `tags`, `links`.
- `writing`: Publication entries with `slug`, `type`, `status`, `date`, `readTime`, `spineTone`, `title`, `subtitle`, `excerpt`, `tags`, `readable`, and structured `body` blocks (`paragraph`, `heading`, `math`, `figure`, `callout`) for `article.html`.
- `about`: Personal narrative kicker, headline, geographic coordinates, and intellectual orientations.
- `background`: Structured ledger items (`domain`, `role`, `detail`, `notes`).

## 4. Dedicated Reading Page (`article.html`)
- Accessed via `article.html?slug=<slug>` (defaults to the first readable entry).
- Provides a top reading-progress bar, quiet return navigation (`← Back to Writing`), long-form serif reading measure (`64ch`), crisp display math blocks, figure frames, tags, and the shared scraper-safe footer.
- Zero build step required—ready for future essays, whitepapers, and interactive figures simply by adding entries to `content.json`.
