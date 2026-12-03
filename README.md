# Aaditya Deshmukh — Personal Site (`aadi-deshmukh.github.io`)

A zero-backend, static GitHub Pages personal intellectual website built with vanilla HTML, CSS, and JavaScript.

## Structure
- **`content.json`** — Single source of truth for profile metadata, hero copy, research entries, projects, writing notes, and background ledger.
- **`index.html`** — Main homepage experience (`Home`, `Intellectual Landscape`, `Research & Dynamical Systems`, `Projects`, `Writing Shelf`, `About & Identity`, and scraper-safe footer).
- **`article.html`** — Dedicated long-form reading view (`article.html?slug=<slug>`) with reading progress, display math blocks, and figures.
- **`styles/tokens.css` & `styles/main.css` & `styles/article.css`** — Design token system and editorial layout styling.
- **`js/continuum.js` & `js/attractor.js` & `js/app.js` & `js/article.js`** — Dual-layer sculptural continuum canvas, interactive state-space/wave-field figure, and dynamic content rendering.
- **`assets/`** — Web-optimized transparent CAD star mark and responsive portrait assets.
- **`docs/`** — Design direction, experience architecture, and implementation plan.

## Preview Locally
```bash
python3 -m http.server 8000
```
Open `http://localhost:8000/` in a browser.
