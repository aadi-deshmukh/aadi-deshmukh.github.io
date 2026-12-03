# Implementation Plan — Phase 1 Evolution

## 1. Stages
- **Stage 0 — Audit & Baseline:** Inspect git status, existing static files, and `reference_images/`. Create `docs/` specification files (`DESIGN_DIRECTION.md`, `EXPERIENCE_ARCHITECTURE.md`, `IMPLEMENTATION_PLAN.md`). Generate transparent star icon and responsive portrait assets into `assets/` without modifying `reference_images/`.
- **Stage 1 — Design System & Visual Foundation:** Create `styles/tokens.css` defining all palette, typography, spacing, shadow, radius, and motion tokens.
- **Stage 2 — Content, Continuum Engine & Experience:**
  - Evolve `content.json` preserving all existing entries while adding structured `hero`, `landscape`, `writing`, and `about` data.
  - Build `js/continuum.js` for the continuous scroll-evolving aerodynamic/quantum sculptural visual.
  - Refine `js/attractor.js` palette, intersection-based offscreen pause, and integration inside Stage C.
  - Rebuild `index.html`, `styles/main.css`, and `js/app.js` with full semantic structure, scrollspy, smooth drawers, tag filters, `Cmd+K` palette, and scraper-safe contact handling.
  - Create `article.html`, `styles/article.css`, and `js/article.js` for dedicated long-form reading pages.
- **Stage 3 — Interaction & Responsive Refinement:** Tune mobile (`390px`), tablet (`768px`), and desktop (`1440px`) layouts, touch target dimensions (`>= 44px`), keyboard navigation, focus states, and `prefers-reduced-motion` fallbacks. Update `README.md`.
- **Stage 4 — Validation & Polish:** Run static JSON checks, email obfuscation checks (`@` / `mailto:` grep), and live Chrome multi-viewport visual + functional tests over local HTTP server. Fix any defects found and re-verify.

## 2. Files Created & Modified
- **Created:** `docs/DESIGN_DIRECTION.md`, `docs/EXPERIENCE_ARCHITECTURE.md`, `docs/IMPLEMENTATION_PLAN.md`, `assets/star-mark.webp`, `assets/star-mark.png`, `assets/favicon-star.png`, `assets/portrait-800.webp`, `assets/portrait-800.jpg`, `assets/portrait-480.webp`, `assets/portrait-480.jpg`, `styles/tokens.css`, `js/continuum.js`, `article.html`, `styles/article.css`, `js/article.js`.
- **Modified:** `content.json`, `index.html`, `styles/main.css`, `js/attractor.js`, `js/app.js`, `README.md`.
- **Untouched:** `reference_images/*`, `AGENTS.md`.

## 3. Technical Decisions & Dependencies
- **Zero build step / zero frameworks:** Preserves direct GitHub Pages deployment (`index.html`, `article.html`, static CSS/JS/JSON/assets).
- **Canvas 2D over WebGL:** Chosen for `js/continuum.js` and `js/attractor.js` to achieve crisp subpixel hairline streamlines, luminous gradient ribbons, low battery/GPU impact, instant first paint, and effortless `prefers-reduced-motion` static fallback without external shaders or bundles.
- **Google Fonts:** `Newsreader`, `Inter`, and `JetBrains Mono` loaded with `display=swap` and graceful system fallbacks.
- **Asset Optimization:** Pillow-processed WebP + PNG/JPG fallbacks keep total payload light while maintaining sharp Retina rendering.

## 4. Validation Requirements
1. Valid JSON in `content.json`.
2. Zero literal `@` email addresses or `mailto:` links in HTML/JS/JSON source.
3. Zero console errors, zero 404s, zero horizontal overflow across `1440×900`, `768×1024`, and `390×844`.
4. All interactive flows verified in Chrome: navigation scrollspy, research tag filters + abstract drawers, dynamical systems `Attractor`/`Wave Field`/`Pause` controls, `Cmd+K` palette, email copy button (`Copied` state), and `article.html?slug=dynamical-ai-safety` reading progress + math/figure rendering.
