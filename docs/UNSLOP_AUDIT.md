# Full-Site Unslop Redline Audit — `aadi-deshmukh.github.io`

**Audit mode:** Strictly read-only inspection (zero edits to production files, assets, or Git history).  
**Viewports audited:** Desktop (`1440×900`, DPR 2) and Mobile (`390×844`, DPR 2, touch-emulated) in headless Chrome with WebGL active (`0` console errors, `0` page errors, `0` failed requests, `0px` horizontal overflow across all 92 captures).  
**Artifacts:** 92 rendered screenshots and live DOM telemetry in [`/tmp/unslop_audit/dom_audit.json`](file:///tmp/unslop_audit/dom_audit.json).

---

## 1. Executive Summary & Unslop Calibration

### Overall Slop Rating: **Light Slop (Polish Mode)**
The underlying architecture, custom 3D optical-glass sculptures, warm alabaster & Oxford navy palette, and two-stage entrance-to-sanctuary choreography are genuinely bespoke—not a generic template. However, **four predictable polish patterns** create friction across desktop and mobile:

1. **Metadata echoing & long-form overflow on Tier-1 plinths:** `js/app.js` renders `work.abstract` (100–135 words) instead of the existing concise `work.summary` inside `#preview-abstract`, clipping text mid-sentence and mid-equation (`γ = 1 / √(1 −`) at the `56svh` plinth fold. Meanwhile, honours and `ukqhack26` echo the same year, award, and venue 2–5 times across topbar, badge, byline, tags, and opening line.
2. **Mobile (`390×844`) HUD & shelf crowding:** In `#pavilion`, the `CONTACT` pill overlaps the GitHub medallion and the Email medallion clips off the right viewport edge. In `#works`, 3-column shelf labels shrink to ~115px wide and truncate **5 of 6** research titles with ellipses (`Data-Driven Neural Architectures f...`). In `#honours`, the trophy-first dot markers (`5×5px`, `opacity: 0.42`) are near-invisible on mobile where hover does not exist.
3. **Sub-44px interactive controls & CSS micro-bugs:** `#sanctuary-back-btn` (`30px` tall), `.station-label-pill` desktop (`36px`), `#works-prev-btn` / `#works-next-btn` (`32px` desktop / `36px` mobile), `#preview-close-btn` (`36px`), `.back-link` / `#article-toc-toggle` (`38px`), `.copy-btn` (`36px`), `.article-brand-mark` (`34×34px`), and desktop TOC links (`24–25px` tall) fall below `44×44px` targets. In `article.html`, `.article-meta-row` leaves a **dangling middot (`·`)** at the end of line 1 on desktop (`2026 ·`) and at the start of line 2 on mobile (`· 2026`).
4. **Copy & editorial typography inconsistencies:** Generic entrance hero copy (`Exploring the frontiers of science, and what comes next.`), trailing periods on display headlines, uppercase wide-tracked kickers mixed unpredictably with title-case kickers, UK/US spelling drift (`modelling` vs `modeling`), a `readingTime` mismatch (`11 min read` in `works/ukqhack26` vs `7 min read` in `honours/ukqhack26-win`), and residual PDF-extraction/image-crop defects (`fig-1.png` sliced x-axis label in `mphys_thesis`, `"it can be visualise"` + mid-sentence `[19]` in `epq`).

### Unslop 5-Line Direction (Derived from Existing Sanctuary Brand)
- **Product:** An interactive research pavilion and editorial monograph reader presenting Aaditya Deshmukh's physics, scientific ML, quantum systems, and technical AI safety work.
- **Character:** Measured, archival, physically grounded.
- **World:** Sunlit Portland limestone, optical crown glass, and Oxford broadsheet typography.
- **Moments:** The live 3D optical-glass sculptures on cantilevered shelves and the KaTeX-typeset monographs in `article.html`.
- **Signature:** The 18k champagne-gold `AD` eight-pointed star anchoring both the entrance corner and the central pavilion dais.

---

## 2. Live DOM & Visual Telemetry Summary

| Surface Group | Captures Inspected | Horizontal Overflow | Runtime / Asset Errors | Sub-44px Interactive Targets | Key Visual Friction Observed |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1. Home (`#home`) | `01_home_{desktop,mobile}.png` | `0px` | `0` | `0` | Gradient-clipped italic headline with trailing period; generic copy; subtle portrait alpha fringe over bottom ribbon |
| 2. Pavilion (`#pavilion`) | `02_pavilion_{desktop,mobile}.png`, `02b_pavilion_reset_mobile.png` | `0px` | `0` | `5` desktop / `1` mobile | `CONTACT` pill overlaps GitHub medallion; mobile Email medallion clips off right edge; `← Home` pill (`30px`, `0.38` alpha) low contrast over sky |
| 3. Works — Research (`#works`) | `03_works_research_s1..s3_{desktop,mobile}.png` | `0px` | `0` | `3` | Uneven sibling placard heights (`2` vs `3` lines); `quantum_entanglement` truncates on desktop; `5/6` titles truncate on mobile; `-` hyphen in year marker |
| 4. Works — Fun (`#works`) | `04_works_fun_s1..s2_{desktop,mobile}.png` | `0px` | `0` | `3` | Fun indicator uses blue gradient + cyan glow; `Command Centre` vs `My Command Centre` title mismatch; ~300px empty band above mobile shelf |
| 5. Work & Fun Previews (`#work/*`) | `05_preview_work_*_{desktop,mobile}.png` (22 PNGs) | `0px` | `0` | `4` | Long `abstract` clips mid-sentence/equation; `HIGHLIGHTS` slices mid-line (`interactive-mechanisms`); cyan/green shadow on fun plinth; redundant `Fun Project` / `Featured` badges |
| 6. Honours & Previews (`#honours`, `#honour/*`) | `06_honours*`, `06_preview_honour_*` (17 PNGs) | `0px` | `0` | `1–2` | `5×5px` resting dots invisible on bright floor & unusable on touch mobile; cyan/purple glow on hover pill; full-width empty `Honours` bar on mobile; heavy title/badge/summary duplication |
| 7. Contact (`#contact`, `#contact/email`) | `07_contact_*_{desktop,mobile}.png` (4 PNGs) | `0px` | `0` | `1` | `Direct Correspondence` sentence case vs uppercase `DIRECT CORRESPONDENCE` on letter sheet; GitHub medallion peeks behind open envelope edge |
| 8. About (`#about`) | `08_about_{desktop,mobile,scrolled_mobile}.png` | `0px` | `0` | `1` | Desktop panel clips final 2 lines of `QUANTUM` credential below fold; `OXFORD · LONDON` + `London · ...` repeats `London`; mobile `46svh` box hides all credentials below fold |
| 9. Editorial Dossiers (`article.html`) | `09_article_*_{top,mid,bottom,toc}` (31 PNGs) | `0px` | `0` | `11–31` desktop / `3–29` mobile | Dangling middot (`·`) on line wrap; 4-hue gradient progress bar; `mphys_thesis/fig-1.png` cropped x-axis; `epq` stock vortex image + typo; `ukqhack26` duplicated coverage bar & repeated `1st Place`; TOC clips `X References` |

---

## 3. Surface-by-Surface Redline Critique (`1440×900` & `390×844`)

### Surface 1 — Home / Entrance (`#home`)
**Screenshots:** `/tmp/unslop_audit/01_home_desktop.png`, `/tmp/unslop_audit/01_home_mobile.png`  
**Files:** [`index.html`](file:///Users/aaditya/Desktop/Aaditya/aadi's_projects/aadi-deshmukh.github.io/index.html#L102-L163), [`styles/main.css`](file:///Users/aaditya/Desktop/Aaditya/aadi's_projects/aadi-deshmukh.github.io/styles/main.css#L305-L645), [`content.json`](file:///Users/aaditya/Desktop/Aaditya/aadi's_projects/aadi-deshmukh.github.io/content.json#L26-L34)

- **Gradient text & italic emphasis on hero accent (Desktop & Mobile):** `.headline-accent` applies a 5-stop metallic gold `background-clip: text` gradient (`#B6812E` → `#DFB564` → `#9F6D20`) plus `font-style: italic` (`styles/main.css:562-590`) and ends with a period (`and what comes next.`). Under Unslop craft rules, replace gradient text with solid warm bronze ink (`var(--gold-text)` `#845B1C` or `var(--ink-navy)`) and drop the trailing period.
- **Uppercase wide-tracked eyebrow (`AADITYA DESHMUKH`):** `.hero-eyebrow` uses `letter-spacing: 0.22em; text-transform: uppercase;` (`11.84px`). Sentence case (`Aaditya Deshmukh` at `0.02em–0.04em` tracking) reads with editorial confidence rather than dashboard-badge styling.
- **Vague headline & CTA (`Exploring the frontiers of science...` / `Enter →`):** The headline could belong to almost any science blog or lab landing page, and `Enter →` lacks destination clarity on first visit (though `Enter Sanctuary →` or `Enter Pavilion →` immediately explains the portal).
- **Radial color washes behind hero & portrait (`styles/main.css:314-334`, `412-422`):** Stacked multi-ellipse amber/blue radial washes behind the text and portrait soften contrast slightly on mobile. Keep the warm ivory base clean and let the 3D optical glass torus + portrait carry the visual richness.
- **Portrait matte fringe over bottom ribbon (`01_home_mobile.png`):** Along the lower-right shoulder where `portrait-full-1200.webp` crosses `#hero-foreground-canvas`, a faint `1–2px` light edge halo is visible against the dark navy foreground wave.

### Surface 2 — Pavilion Overview (`#pavilion`)
**Screenshots:** `/tmp/unslop_audit/02_pavilion_desktop.png`, `/tmp/unslop_audit/02_pavilion_mobile.png`, `/tmp/unslop_audit/02b_pavilion_reset_mobile.png`  
**Files:** [`index.html`](file:///Users/aaditya/Desktop/Aaditya/aadi's_projects/aadi-deshmukh.github.io/index.html#L168-L205), [`styles/main.css`](file:///Users/aaditya/Desktop/Aaditya/aadi's_projects/aadi-deshmukh.github.io/styles/main.css#L193-L242), [`styles/main.css`](file:///Users/aaditya/Desktop/Aaditya/aadi's_projects/aadi-deshmukh.github.io/styles/main.css#L730-L772)

- **Mobile `CONTACT` pill collision & right-edge medallion clipping (`02_pavilion_mobile.png`):** On `390×844`, `.station-label-pill[data-station="contact"]` sits directly over the GitHub ceiling medallion, and the Email envelope medallion on the right is sliced off-canvas. On desktop (`02_pavilion_desktop.png`), the `CONTACT` pill also kisses the bottom border of the GitHub medallion. Adjusting the projected anchor offset for `contact` downward slightly (or centering the label below the `in` medallion) clears all three medallions cleanly.
- **Sub-44px desktop targets & low-contrast `← Home` pill:** `.sanctuary-back-btn` renders at `64.7×30px` (`min-height: 30px`) with `background: rgba(248, 245, 238, 0.38)` and `color: rgba(16, 30, 54, 0.72)` over a bright sky gradient (`styles/main.css:193-209`). On desktop, `.station-label-pill` (`WORKS`, `ABOUT`, `HONOURS`, `CONTACT`) is `36px` tall (`min-height: 36px`), failing `44px` tap-target parity across touch laptops/tablets.
- **Uppercase tracked station pills:** `.station-label-pill` forces `text-transform: uppercase; letter-spacing: 0.1em; font-size: 11.52px` (`10.88px` mobile). Switching to sentence case (`Works`, `About`, `Honours`, `Contact`) with `0.02em` tracking improves scannability and matches the inner station headings (`Honours`, `Professional Research`, `Fun Projects`).
- **Missing touch affordance for interactive `AD` star & mobile zoom:** On mobile, the center `AD` star is draggable/spinnable and the canvas supports pinch/pan, yet `#pavilion-reset-view-btn` only appears after a gesture and there is no quiet cue that the star or shelf objects are interactive.

### Surface 3 — Works: Professional Research (`#works`)
**Screenshots:** `/tmp/unslop_audit/03_works_research_s1..s3_desktop.png`, `/tmp/unslop_audit/03_works_research_s1..s3_mobile.png`  
**Files:** [`index.html`](file:///Users/aaditya/Desktop/Aaditya/aadi's_projects/aadi-deshmukh.github.io/index.html#L207-L259), [`styles/main.css`](file:///Users/aaditya/Desktop/Aaditya/aadi's_projects/aadi-deshmukh.github.io/styles/main.css#L870-L1223), [`styles/main.css`](file:///Users/aaditya/Desktop/Aaditya/aadi's_projects/aadi-deshmukh.github.io/styles/main.css#L2368-L2420)

- **Severe mobile title truncation (`03_works_research_s1_mobile.png`, `s2_mobile.png`) & desktop truncation (`s2_desktop.png`):**
  - On `390×844`, 3 placards share the horizontal shelf (`max-width: clamp(102px, 29.5vw, 136px)`, `0.72rem` = `11.5px` clamped to 3 lines), truncating **5 out of 6** titles on Shelves 1–2 (`Data-Driven Neural Architectures f...`, `Dynamic Network Topology...`, `Transfer Matrix Simulations and Spectral...`, `Beyond Classical Physics: Investigating...`, `Trapped-Ion Confinement & Chain Shuttling...`).
  - Even on `1440×900`, Shelf 2's center placard truncates (`Beyond Classical Physics: Investigating Quantum Entanglement and Single-Photo...`), while `shortTitle` is already supported in `funWorks` and `honours` (`content.json`) but omitted from `works`.
- **Uneven sibling placard heights (`03_works_research_s1_desktop.png`, `s2_desktop.png`):** Because `.work-terrace-label` uses `width: max-content` and hugs text height, 2-line and 3-line cards on the same shelf have mismatched heights. Setting a consistent `min-height` (or concise `shortTitle` values that fit uniformly in 2 lines) aligns the shelf baseline.
- **Mobile vertical dead zone (`03_works_research_s1..s3_mobile.png`):** Between the top segmented toggle (`y ≈ 115px`) and the shelf sculptures (`y ≈ 410px`), ~295px of empty sky occupies the upper-middle third of the `390×844` screen.
- **Year marker punctuation & small stepper buttons:** `#works-year-marker` displays `2026 - 2025 · 1 / 3` using a spaced ASCII hyphen (`-`) instead of an en-dash (`2025–2026`), and `#works-prev-btn` / `#works-next-btn` measure `32×32px` on desktop and `36×36px` on mobile (`< 44px`).
- **Mid-scroll label ghosting behind sculptures:** During conveyor transitions (observed when Shelf 1 scrolls upward past Shelf 2), outgoing DOM placards remain in front/behind incoming 3D sculptures at partial opacity without immediate fade-out before crossing the shelf line.

### Surface 4 — Works: Fun Projects (`#works` → `Fun Projects`)
**Screenshots:** `/tmp/unslop_audit/04_works_fun_s1..s2_desktop.png`, `/tmp/unslop_audit/04_works_fun_s1..s2_mobile.png`  
**Files:** [`styles/main.css`](file:///Users/aaditya/Desktop/Aaditya/aadi's_projects/aadi-deshmukh.github.io/styles/main.css#L907-L913), [`content.json`](file:///Users/aaditya/Desktop/Aaditya/aadi's_projects/aadi-deshmukh.github.io/content.json#L618-L786)

- **Multi-hue gradient & cyan shadow on Fun tab (`styles/main.css:907-913`):** `.works-mode-toggle[data-active-mode="fun"] .works-mode-pill-indicator` switches from flat `var(--ink-navy)` to `linear-gradient(135deg, #0C2852 0%, #114072 100%)` with a cyan drop-shadow (`rgba(14, 165, 233, 0.45)`). Using the same solid `var(--ink-navy)` indicator for both tabs keeps the segmented control crisp and restrained.
- **Placard vs preview title mismatch (`Command Centre` vs `My Command Centre`):** Shelf 1 renders `Command Centre` while the Tier-1 preview opens `My Command Centre`. Dropping `My ` in `title` as well aligns both cleanly.
- **Tab framing (`Professional Research` vs `Fun Projects`):** Compared to the rest of the site's authoritative tone, `Fun Projects` reads slightly casual next to `Professional Research` (e.g., `Research` vs `Engineering & Builds` or `Research & Dossiers` vs `Personal Builds`—optional depending on personal voice preference).

### Surface 5 — Tier-1 Work & Fun Project Previews (`#work/<slug>`)
**Screenshots:** `/tmp/unslop_audit/05_preview_work_*_{desktop,mobile}.png` (all 11 slugs on both viewports)  
**Files:** [`index.html`](file:///Users/aaditya/Desktop/Aaditya/aadi's_projects/aadi-deshmukh.github.io/index.html#L344-L408), [`styles/main.css`](file:///Users/aaditya/Desktop/Aaditya/aadi's_projects/aadi-deshmukh.github.io/styles/main.css#L1766-L2119), [`js/app.js`](file:///Users/aaditya/Desktop/Aaditya/aadi's_projects/aadi-deshmukh.github.io/js/app.js#L839-L1023)

- **Critical: Long `abstract` overflows & clips mid-sentence/mid-formula inside plinth (`05_preview_work_epq_desktop.png`, `05_preview_work_mphys_thesis_desktop.png`, `05_preview_work_ukqhack26_mobile.png`, `05_preview_work_universal-quantum_desktop.png`, `05_preview_work_interactive-mechanisms_desktop.png`):**
  - `js/app.js:907` prefers `work.abstract` over `work.summary`. Because `.work-preview-card` is capped at `max-height: min(56svh, 520px)` (`58svh` mobile), `epq` clips mid-equation (`γ = 1 / √(1 −`), `mphys_thesis` clips mid-sentence, `universal-quantum` clips `KEY CONTRIBUTIONS` off the bottom, and `interactive-mechanisms` slices the first bullet of `HIGHLIGHTS` horizontally in half right through the letters.
  - Using `work.summary` (2–3 crisp sentences already written in `content.json`) for Tier-1 previews—and adding a subtle bottom scroll-fade only when `.preview-scroll-area` actually overflows—eliminates clipped text and reveals the `KEY CONTRIBUTIONS` / tags cleanly.
- **Cyan/emerald colored glow on Fun Project plinth (`styles/main.css:1826-1843`, `05_preview_work_interactive-mechanisms_desktop.png`):** `.work-preview-card--fun` wraps the plinth in `rgba(14, 165, 233, 0.24)` + `rgba(26, 230, 155, 0.16)` colored box-shadows and a 3-color cyan/gold/emerald `.plinth-cap-sheen`. Keep the warm alabaster & gold-hairline plinth consistent with Research cards.
- **Template-style status badges (`Featured`, `Fun Project`):**
  - `mphys_thesis` renders a `Featured` pill above the title (`05_preview_work_mphys_thesis_desktop.png`), and all 4 `funWorks` render a `Fun Project` pill above their titles (`05_preview_work_interactive-mechanisms_desktop.png`) even though the user opened them from the `Fun Projects` tab. Remove `Featured` and `Fun Project` status pills; keep `#preview-status-badge` solely for meaningful distinctions such as `1st Place · 2026 UK Quantum Hackathon`.
- **Two-row wrapped footer CTAs on `390×844` (`05_preview_work_ukqhack26_mobile.png`):** When `Read Full →`, `NQCC Feature ↗`, and `Highlight Film ↗` wrap onto two lines, the footer consumes ~124px of the `58svh` (`~490px`) card height, leaving only ~2.5 lines of body text visible before scrolling.
- **Focus ring & `Return ×` target height:** `#preview-close-btn` is `36px` tall (`< 44px`). Meanwhile, auto-focusing `#preview-read-btn` on open triggers `:focus-visible` (`outline: 2px solid var(--ink-navy); outline-offset: 3px; box-shadow: 0 0 0 5px rgba(11, 31, 58, 0.12)`), painting a heavy dark double-halo around the dark navy `Read Full →` pill on initial open.

### Surface 6 — Honours & All 7 Honour Previews (`#honours`, `#honour/<slug>`)
**Screenshots:** `/tmp/unslop_audit/06_honours_{desktop,hover_desktop,mobile}.png`, `/tmp/unslop_audit/06_preview_honour_*_{desktop,mobile}.png`  
**Files:** [`index.html`](file:///Users/aaditya/Desktop/Aaditya/aadi's_projects/aadi-deshmukh.github.io/index.html#L261-L272), [`styles/main.css`](file:///Users/aaditya/Desktop/Aaditya/aadi's_projects/aadi-deshmukh.github.io/styles/main.css#L1021-L1122), [`styles/main.css`](file:///Users/aaditya/Desktop/Aaditya/aadi's_projects/aadi-deshmukh.github.io/styles/main.css#L1808-L1824), [`content.json`](file:///Users/aaditya/Desktop/Aaditya/aadi's_projects/aadi-deshmukh.github.io/content.json#L371-L617)

- **Invisible resting affordance (`06_honours_desktop.png`, `06_honours_mobile.png`):** At rest, `.honour-terrace-label--trophy::after` draws only a `5×5px` diamond at `opacity: 0.42` below the shelf. On `390×844` mobile—where hover does not exist—there is zero visual cue that the 7 trophies are tappable or what each trophy represents. Adding quiet compact Year chips (`2026`, `2024`, `2023`, `2021`) or subtle alabaster tap pills beneath the shelf on touch viewports solves discoverability without cluttering the trophies.
- **Purple & cyan hover glow (`styles/main.css:1085-1090`, `06_honours_hover_desktop.png`):** Hovered `.honour-terrace-label--trophy` cards use multi-hue shadows (`rgba(78, 228, 255, 0.34)` cyan + `rgba(141, 88, 255, 0.28)` purple), and `.work-preview-card--honour` (`styles/main.css:1811-1815`) also adds purple + cyan plinth shadows. Replace with warm neutral + gold hairline depth matching the alabaster palette.
- **Full-width empty `Honours` header bar on mobile (`06_honours_mobile.png`):** Because `.honours-topbar` inherits `.works-topbar` (`left: 0.75rem; right: 0.75rem; width: auto;` at `< 820px`), the small `Honours` heading stretches across the entire `366px` width of the mobile screen as a wide empty white bar. Keep `.honours-topbar` sized to `width: max-content` centered at top.
- **Heavy metadata & prose duplication inside honour previews (`06_preview_honour_oxford-mphys_desktop.png`, `06_preview_honour_oxford-physics-summit_desktop.png`, `06_preview_honour_ukqhack26-win_desktop.png`):**
  - `oxford-mphys` displays `2026` twice, `First-Class Honours` three times, and `University of Oxford` twice across 6 lines.
  - `oxford-physics-summit` displays `Founder & Host` badge directly above `Founder & Host — Inaugural Oxford Physics Summit`, and `2024` twice.
  - `ukqhack26-win` lists `readingTime: "7 min read"`, contradicting `works/ukqhack26`'s `"11 min read"` for the exact same `article.html?work=ukqhack26` manuscript.

### Surface 7 — Contact & Correspondence (`#contact`, `#contact/email`)
**Screenshots:** `/tmp/unslop_audit/07_contact_closed_{desktop,mobile}.png`, `/tmp/unslop_audit/07_contact_email_open_{desktop,mobile}.png`  
**Files:** [`index.html`](file:///Users/aaditya/Desktop/Aaditya/aadi's_projects/aadi-deshmukh.github.io/index.html#L304-L322), [`styles/main.css`](file:///Users/aaditya/Desktop/Aaditya/aadi's_projects/aadi-deshmukh.github.io/styles/main.css#L1392-L1535), [`content.json`](file:///Users/aaditya/Desktop/Aaditya/aadi's_projects/aadi-deshmukh.github.io/content.json#L366-L370)

- **Background medallion peek behind open 3D envelope (`07_contact_email_open_desktop.png`, `07_contact_email_open_mobile.png`):** When `#contact/email` magnifies the envelope toward the center, the GitHub circular medallion remains visible right behind the upper-left corner of the letter/envelope frame, creating a tangent distraction. Dimming/fading inactive sibling medallions while `#contact/email` is open keeps focus cleanly on the letter sheet.
- **Bottom mobile header vs right-corner trophies (`07_contact_closed_mobile.png`):** The bottom-docked `.contact-header-bar` slightly overlaps the peeking top tips of the Honours shelf trophies in the bottom-right background.
- **Kicker casing & generic note copy:** `content.json` sets `"Direct Correspondence"` (title case), whereas the 3D letter canvas and `article.html` footer render `"DIRECT CORRESPONDENCE"` (all caps). Meanwhile `"Always glad to connect on..."` is friendly but slightly generic compared to specific collaboration topics.
- **Copy confirmation checkmark (`js/app.js:2378`):** Clicking `#contact-copy-email-btn` sets `textContent = 'Copied ✓'`, injecting a heavy glyph/emoji-like checkmark in place of plain `'Copied'` (which `article.js:797` already uses cleanly with its crisp SVG icon).

### Surface 8 — About & Orientation (`#about`)
**Screenshots:** `/tmp/unslop_audit/08_about_desktop.png`, `/tmp/unslop_audit/08_about_mobile.png`, `/tmp/unslop_audit/08_about_scrolled_mobile.png`  
**Files:** [`index.html`](file:///Users/aaditya/Desktop/Aaditya/aadi's_projects/aadi-deshmukh.github.io/index.html#L274-L302), [`styles/main.css`](file:///Users/aaditya/Desktop/Aaditya/aadi's_projects/aadi-deshmukh.github.io/styles/main.css#L1228-L1388), [`content.json`](file:///Users/aaditya/Desktop/Aaditya/aadi's_projects/aadi-deshmukh.github.io/content.json#L323-L365)

- **Desktop bottom fold clipping (`08_about_desktop.png`):** At `1440×900`, the 3rd credential row (`QUANTUM · Universal Quantum & NQCC`) has its `.credential-notes` (`"Fault-tolerant QEC simulation and trapped-ion hardware modeling; Winner, 2026 UK Quantum Hackathon."`) clipped just below the bottom edge of `.about-panel` with no scroll cue. Tightening padding (`clamp(1.25rem, 2.4vw, 1.85rem)` → `1.35rem`) and trimming ~15% vertical bloat lets the entire card breathe with zero internal scrollbar on `1440×900`.
- **Cramped 3-column focus grid (`08_about_desktop.png`):** `.about-focus-list` squeezes 3 equal columns inside a `560px` drawer (`~150px` per card), wrapping body copy into 7–8 narrow lines (`2–3 words/line`) under uppercase tracked labels. Switching to 3 clean horizontal rows (matching `.credentials-list` below) or a 1-column stack with bold lead-ins gives much cleaner line lengths (`45–60ch`).
- **Duplicate `London` on `.about-meta-strip`:** `OXFORD · LONDON` sits immediately beside `● London · Technical AI Safety & Scientific ML` on the same horizontal row, echoing `London` twice within 20px.
- **Mobile `46svh` cramped bottom drawer (`08_about_mobile.png`, `08_about_scrolled_mobile.png`):** On `390×844`, the upper `54%` of the screen is just the floating `AD` star, forcing the user to scroll through 3 focus cards + 3 credential rows inside a `~388px` tall box with no visible scroll hint. Raising mobile `max-height` to `~58–62svh` (shifting the star slightly higher on `#about` mobile) reveals the headline, statement, and focus areas together.
- **Spelling & punctuation drift:** `content.json` uses US `"modeling"` twice (`focusAreas[1]`, `credentials[2]`) against UK `"modelling"` elsewhere, and ends `about.headline` with a period.

### Surface 9 — Full Editorial Dossiers (`article.html?work=<slug>`)
**Screenshots:** `/tmp/unslop_audit/09_article_*_{top,mid,bottom}_{desktop,mobile}.png` & `09_article_mphys_thesis_toc_mobile.png`  
**Files:** [`article.html`](file:///Users/aaditya/Desktop/Aaditya/aadi's_projects/aadi-deshmukh.github.io/article.html), [`styles/article.css`](file:///Users/aaditya/Desktop/Aaditya/aadi's_projects/aadi-deshmukh.github.io/styles/article.css), [`js/article.js`](file:///Users/aaditya/Desktop/Aaditya/aadi's_projects/aadi-deshmukh.github.io/js/article.js), `data/works/*.json`

- **Dangling middot (`·`) in `.article-meta-row` (`09_article_*_top_desktop.png` & `09_article_mphys_thesis_top_mobile.png`):**
  - On desktop (`mphys_thesis`, `ukqhack26`, `quantum_entanglement`, `tmms_quantum_dots_DBR`), `#article-readtime` wraps to line 2 leaving a trailing `·` at the end of line 1 (`2026 ·`).
  - On mobile (`390×844`), `styles/article.css:1135` hides `.meta-sep:nth-child(4)`, leaving `.meta-sep:nth-child(2)` dangling at the start of line 2 (`· 2026` on `mphys_thesis`). Rendering separators via CSS `gap` + `::before` on visible items—or placing venue/readtime in a clean two-line structure—fixes both viewports permanently.
- **Multi-hue gradient reading progress bar (`styles/article.css:85`):** `.reading-progress-bar` uses a 4-color gradient (`navy → gold → iris → sky`). A single solid `var(--gold-accent)` or `var(--ink-navy)` bar feels calmer and avoids rainbow chrome.
- **Asymmetric left-square/right-rounded boxes (`styles/article.css:399, 759, 853`):** `.article-abstract-plate`, `.article-code-block`, and `.math-block` pair `border-left: 3px solid ...` with `border-radius: 0 var(--radius-md) var(--radius-md) 0` (sharp left corners, rounded right corners). Using `border-radius: var(--radius-md)` with subtle top or inner accent rules (like `.article-metric-card`) aligns them with the site's card system.
- **Desktop TOC clipping & sub-44px targets (`09_article_quantum_entanglement_bottom_desktop.png`):**
  - Long manuscripts (`quantum_entanglement`, 30 TOC items) overflow `.article-toc-aside`, clipping `X References` vertically in half without auto-scrolling the active TOC link into view.
  - All `.toc-link` items (`24–25px` tall), `.article-brand-mark` (`34×34px`), `.back-link` (`38px`), `#article-toc-toggle` (`38px`), and `.copy-btn` (`36px`) are under `44px` height.
- **Cross-manuscript inconsistencies & asset/extraction defects:**
  - **`mphys_thesis`:** `Figure 1` (`assets/works/mphys_thesis/fig-1.png`, seen in `09_article_mphys_thesis_mid_desktop.png`) has the bottom ~25% of its x-axis label (`Cube Size L (units of l_ex)`) sliced off in the PNG crop. `Appendix A`, `Appendix B`, `Appendix C` lack descriptive titles in the TOC (`Appendix A — ...`), and `mphys_thesis.json` is the only full dossier missing a 4-card `metrics` summary strip.
  - **`ukqhack26`:** Repeats `"1st Place"`, `"Team 9"`, `"2026 UK Quantum Hackathon"`, and `"Tech Mahindra & Azure Pasqal"` 4–5 times across header meta, award badge, byline, credits, tags, abstract, and acknowledgements (`09_article_ukqhack26_top_desktop.png`). Also duplicates the `OFFICIAL EVENT COVERAGE & FILM` pill bar identically at both top and bottom (`09_article_ukqhack26_bottom_desktop.png`).
  - **`quantum_entanglement`:** Uses Roman numerals (`I`, `I.I`, `VI.I`) in section headings and TOC while the other 4 dossiers use Arabic numerals (`1`, `1.1`).
  - **`tmms_quantum_dots_DBR`:** Uses `"Overlayed"` / `"overlayed"` (non-standard spelling for `"Overlaid"` / `"overlaid"`) in captions for Figures `3.1`, `3.2`, and `4`.
  - **`epq`:** Section `2.1` (`09_article_epq_mid_desktop.png`) contains a mid-sentence PDF footnote placement (`", [19] Einstein proposed"`) and a grammatical typo (`"it can be visualise"` → `"visualised"`). `Figure 1` (`assets/works/epq/fig-1.png`) renders a dark blue/black glowing wireframe tunnel with a soft white vignette inside a bright white card, clashing with the warm archival paper surface. References `31–36` mix bare YouTube creator names (`Kurzgesagt`, `ayuta`, `Professor Dave`) with formal academic citations.
  - **Footer colophon (`09_article_epq_bottom_desktop.png`):** `"London, UK · Authored Static Edition"` — `"Authored Static Edition"` is uninformative template-style phrasing.

---

## 4. Typography & Editorial Hierarchy Audit

| Element / Selector | Measured Desktop (`1440×900`) | Measured Mobile (`390×844`) | Unslop Diagnosis & Redline Fix |
| :--- | :--- | :--- | :--- |
| `.hero-eyebrow` | `11.84px` / `500` / `ls: 2.6px` / `UPPERCASE` | `11.84px` / `500` / `ls: 2.6px` / `UPPERCASE` | Excessive `+0.22em` tracking; switch to sentence case (`Aaditya Deshmukh`, `0.03em`) |
| `.hero-headline` | `62.64px` / `400` / `lh: 67px` / `ls: -1.63px` | `34.4px` / `400` / `lh: 36.8px` / `ls: -0.89px` | Remove `background-clip: text` gradient & trailing period on `.headline-accent` |
| `.station-label-pill` | `11.52px` / `500` / `ls: 1.15px` / `UPPERCASE` | `10.88px` / `500` / `ls: 1.09px` / `UPPERCASE` | Below `11px` on mobile; convert to sentence case (`12–13px`, `min-height: 44px`) |
| `.work-terrace-label` | `15.68px` (title `13.8–15.4px`) | `11.52px` (`0.72rem`) | Mobile placard text shrinks too aggressively under 3-up squeeze; use concise `shortTitle` |
| `.zone-kicker` / `.credentials-label` / `#preview-section-label` | `10.56px–11.2px` / `400` / `ls: 1.3–1.5px` | `10.56px–11.2px` / `400` | Mixed casing: `Identity & Orientation` / `Direct Correspondence` in `content.json` vs hardcoded `CREDENTIALS & AFFILIATIONS`, `ABSTRACT`, `KEY CONTRIBUTIONS`, `RECOGNITION`, `PROJECT OVERVIEW`, `CONTENTS`. Unify all section kickers to crisp sentence case (`11.5–12px`, `0.02em–0.04em` tracking) |
| `.article-title` | `48.8px` / `400` / `lh: 54.2px` | `32px` / `400` / `lh: 35.5px` | Strong `Newsreader` display proportion; preserve |
| `.article-prose p` | `16.48px` / `400` / `lh: 29.3px` (`1.78`) | `16.48px` / `400` / `lh: 29.3px` | Comfortable `68ch` measure and `1.78` leading; preserve |
| `.article-toc-kicker` | `10.4px` / `400` / `ls: 1.46px` | `10.4px` / `400` / `ls: 1.46px` | Below `11px` readability floor; bump to `12px` sentence case (`Contents`) |
| `.article-table th` | `10.88px` / `500` / `UPPERCASE` | `10.08px` (`0.63rem`) | `10.08px` on mobile is below `11px`; bump mobile `th` to `0.7rem` (`11.2px`) |

---

## 5. Complete Copywriting & Microcopy Redline Table

> All suggested rewrites strictly use facts already present in `content.json` and `data/works/*.json`—no new claims, metrics, or affiliations are invented.

### A. Global Shell, Home, Pavilion, About & Contact

| Location | Current Copy (Before) | Flagged Issue | Suggested Copy (After) |
| :--- | :--- | :--- | :--- |
| `content.json` → `hero.eyebrow` | `Aaditya Deshmukh` (rendered `AADITYA DESHMUKH`) | Redundant with `<title>`; wide uppercase tracking | `London · Oxford MPhys` (or `Aaditya Deshmukh` in sentence case) |
| `content.json` → `hero.headlineMain` + `headlineAccent` | `Exploring the frontiers of science, and what comes next.` | Generic template phrasing ("exploring... and what comes next"); trailing period | `First-principles physics, scientific ML,` / `and frontier systems` |
| `content.json` → `hero.lead` | `Physics, AI, Quantum, and beyond — first-principles science, mathematical modelling, and frontier systems.` | Vague `"and beyond"`; mid-sentence capitalization (`AI, Quantum`); echoes headline | `Research and engineering across nonlinear PDEs, quantum error correction, trapped-ion control, and technical AI safety.` |
| `content.json` → `hero.ctaLabel` | `Enter` | Ambiguous destination on first visit | `Enter Sanctuary` |
| `index.html` → `#sanctuary-back-btn` | `← Home` / `← Overview` | `Overview` is clear; good | Keep `← Home` / `← Overview` (increase target to `44px`) |
| `index.html` → `.station-label-pill` | `WORKS`, `ABOUT`, `HONOURS`, `CONTACT` | Uppercase tracked pills | `Works`, `About`, `Honours`, `Contact` |
| `index.html` → `#works-year-marker` | `2026 - 2025 · 1 / 3` | Spaced ASCII hyphen `-` | `2025–2026 · 1 / 3` (or `2026–2025 · 1 / 3`) |
| `content.json` → `about.kicker` | `Identity & Orientation` | Slightly abstract/clinical | `Background` (or `About & Orientation` to match `article.html` footer) |
| `content.json` → `about.headline` | `From first-principles physics to scientific machine learning, quantum systems, and technical AI safety.` | Trailing period on headline; repeats `statement` | `From theoretical physics to scientific ML, quantum systems, and technical AI safety` |
| `content.json` → `about.coordinates` + `profile.status` | `OXFORD · LONDON` + `London · Technical AI Safety & Scientific ML` | `London` appears twice on the same line | `Oxford · London` + `Technical AI Safety & Scientific ML` |
| `content.json` → `about.focusAreas[1]` + `credentials[2]` | `trapped-ion device modeling` / `trapped-ion hardware modeling` | US `"modeling"` vs UK `"modelling"` used across the rest of the site | `trapped-ion device modelling` / `trapped-ion hardware modelling` |
| `content.json` → `about.credentials[*].notes` | `President, Oxford University Physics Society.` / `Mechanistic interpretability, transformer internals, and safety evaluations.` | Trailing periods on short fragments; `notes` in `credentials[2]` repeats `Universal Quantum & NQCC` | `President, Oxford University Physics Society` / `Mechanistic interpretability, transformer internals, and safety evaluations` / `QEC simulation and Paul-trap control; 1st Place, 2026 UK Quantum Hackathon` |
| `index.html` → `#about-ui` label | `CREDENTIALS & AFFILIATIONS` | Wide-tracked all-caps | `Credentials & affiliations` |
| `content.json` → `contact.kicker` / `headline` / `note` | `Direct Correspondence` / `Correspondence & Profiles` / `Always glad to connect on technical AI safety, scientific machine learning, dynamical systems, and quantum computing.` | `"Correspondence"` repeated in kicker + headline; `"Always glad to connect..."` slightly filler | `Correspondence` / `Get in touch` / `Open to research and engineering conversations across technical AI safety, scientific ML, dynamical systems, and quantum computing.` |
| `js/app.js:2378` | `Copied ✓` | Emoji-like checkmark in button text | `Copied` (matching `article.js`) |
| `article.html` → `.colophon` | `London, UK · Authored Static Edition` | `"Authored Static Edition"` is editorial filler | `London, UK` (or `London, UK · Static Archive`) |
| `index.html` / `article.html` → Back CTAs | `Return ×` / `Back to Preview` | `Return ×` is slightly opaque; `Back to Preview` is clear | `Close ×` (or `Back to Shelf ×`) and `Back to Preview` |

### B. All 7 Research Works & 4 Fun Projects (`content.json` & `#work/<slug>`)

| Work (`slug`) | Current Copy (Before) | Flagged Issue | Suggested Copy (After) |
| :--- | :--- | :--- | :--- |
| `mphys_thesis` | Status pill: `Featured`; Shelf title: full 62-char title; Tier-1 body: 127-word `abstract` (`"Modern computational methods for solving differential equations rely on computationally expensive numerical approximations..."`) | Generic `Featured` pill; long title truncates on mobile shelf; Tier-1 body clips before end; `"computational... computationally"` repetition | Remove `Featured` badge; add `shortTitle`: `Neural Operators for Micromagnetics`; render concise `summary` in Tier-1: `Evaluated coordinate MLPs and Fourier Neural Operators against MuMax3 for the Landau–Lifshitz–Gilbert equation, matching standard micromagnetic benchmarks in milliseconds.` |
| `ukqhack26` | Tier-1 body: 121-word `abstract` repeating `1st Place`, `Team 9`, `Tech Mahindra`; Reading time: `11 min read` (vs `7 min read` in Honours) | Redundant `1st Place` in topbar, status badge, abstract, and tags; `11` vs `7 min` discrepancy | Unify `readingTime` (`11 min read`) across `works` and `honours`; remove `1st Place` from `sublabel` & `tags` (keep badge `1st Place · 2026 UK Quantum Hackathon`); render concise `summary` in Tier-1 |
| `universal-quantum` | `abstractLabel`: `OVERVIEW`; `abstract`: `"As a Quantum Algorithms Scientist within Universal Quantum's quantum algorithms team, I drove a fault-tolerant quantum error correction workstream..."`; 5 long `highlights` clipped below fold | `"Quantum Algorithms"` repeated twice in 11 words; `"high-performance"` / `"high-efficiency"` filler; 5 bullets clip below `56svh` plinth | `abstractLabel`: `Overview`; Tier-1 summary: `Built Python, Stim, Qiskit, and PyMatching simulation pipelines at Universal Quantum to model coherent noise, estimate logical error rates, and reduce fault-tolerant qubit overheads.`; tighten to 3 concise bullets so all fit cleanly without clipping |
| `tmms_quantum_dots_DBR` | Shelf title: 81 chars (truncates on mobile); Tier-1 body: 147-word `abstract` (`"This work investigates..."`) | Truncates on `390×844`; overlaps `quantum_entanglement`'s opening `"This work investigates..."`; Tier-1 clips | Add `shortTitle`: `Quantum Dots in DBR Microcavities`; render `summary` in Tier-1 (converting `CsPbBr₃` / `TiO₂/SiO₂` cleanly) |
| `quantum_entanglement` | Shelf title: 91 chars (truncates on desktop AND mobile!); Tier-1 body: 103-word `abstract` (`"This work investigates..."`) | Truncates `Single-Photo...` on `1440×900`; starts identically to `tmms` (`"This work investigates..."`) | Add `shortTitle`: `Quantum Entanglement & Single-Photon Interference`; render `summary` in Tier-1 |
| `nqcc` | Shelf title: 49 chars (truncates on mobile); `abstract`: `"As a Trapped-Ion Quantum Computing Scientist at the UKRI National Quantum Computing Centre (NQCC)..."`; CTA: `Learn More ↗` | Same `"As a ... I ..."` template as `universal-quantum`; `"comprehensive Python programming toolkit"` wordy; generic `Learn More ↗` CTA | Add `shortTitle`: `Trapped-Ion Chain Shuttling`; tighten `abstract` to concise 2-sentence summary; change CTA from `Learn More ↗` to `NQCC Feature ↗` |
| `epq` | Tier-1 body: 132-word `abstract` cutting off at `γ = 1 / √(1 −` | Clips mid-formula in Tier-1 (`05_preview_work_epq_desktop.png`) | Add `shortTitle`: `Relativity & Quantum Compatibility`; render concise `summary` in Tier-1 |
| `interactive-mechanisms` | Status pill: `Fun Project`; Venue: `Personal Build · Open Source`; `abstract === summary`; clipped bullet | Redundant `Fun Project` badge; `Personal Build · Open Source` echoed on all 4 cards; `"immediately legible"` / `"intuitive at a glance"` overlap | Remove `Fun Project` badge; simplify venue to `Open-source build`; tighten summary to 1–2 punchy sentences so all 3 highlights fit inside the `520px` plinth |
| `wardrobe-scout` | Status pill: `Fun Project`; `"A local-first menswear fit-deduction..."` | Starts identically to `my-command-centre` and `finance-hub` (`"A local-first..."`) | Remove `Fun Project` badge; lead with action: `Menswear fit-deduction and 90-day markdown tracker powered by Marqo-FashionSigLIP, running privately on Apple Silicon (MPS/MLX).` |
| `my-command-centre` | Title: `My Command Centre` vs shelf `Command Centre`; `"A local-first personal workspace..."` | Title mismatch between shelf and preview; repetitive `"local-first"` phrasing | Unify title to `Command Centre`; lead with: `Personal directive deck and autosaving rich-text scratchpad with portable DATA_DIR persistence across macOS, Windows, and Linux.` |
| `finance-hub` | `"A local-first, single-user personal finance application..."` | Third consecutive `"A local-first..."` opening | `Single-user personal ledger built with FastAPI, SQLite, and Vue 3 using integer minor-unit arithmetic and offline bank statement imports.` |

### C. All 7 Honours Previews (`content.json` & `#honour/<slug>`)

| Honour (`slug`) | Current Copy (Before) | Flagged Issue | Suggested Copy (After) |
| :--- | :--- | :--- | :--- |
| `oxford-mphys` | Meta: `2026 · Academic Distinction`; Badge: `First-Class Honours`; Title: `First-Class Honours — Master of Physics (MPhys)`; Byline: `2026 · University of Oxford`; Body: `"Graduated with First-Class Honours in the Master of Physics (MPhys) at the University of Oxford."` | Repeats `2026` (2×), `First-Class Honours` (3×), `Oxford` (2×) in 6 lines | Omit year from byline (`University of Oxford`); drop redundant `First-Class Honours` badge; tighten body to: `Awarded First-Class Honours with Distinction in the four-year Master of Physics degree, specialising in theoretical and computational physics.` (only if Distinction is already verified in `about.statement`, which it is!) |
| `ukqhack26-win` | `readingTime`: `"7 min read"` vs work's `"11 min read"`; repeats `2026` (3×) and `1st Place` (2×) | `readingTime` conflict with `works/ukqhack26`; repeated year/rank | Sync `readingTime` to `"11 min read"`; omit year from byline (`National Quantum Computing Centre (NQCC)`) |
| `osis-panel` | Body: `"...translating frontier scientific research into real-world innovation. Convened scientists, founders, and investors to examine technical commercialisation from laboratory breakthroughs to scalable ventures."` | Two sentences saying the same thing (`"translating... into real-world innovation"` = `"commercialisation from laboratory breakthroughs to scalable ventures"`) | `Moderated the "From Lab to Launch" panel, convening scientists, founders, and investors on commercialising laboratory breakthroughs into scalable ventures.` |
| `fives-efa` | Title: `Eton Fives Association Trophy Champion`; Byline: `2026 · Eton Fives Association`; Body: `"Champion of the 2026 Eton Fives Association Trophy Championship, capturing the national title awarded by the Eton Fives Association."` | Pure tautology (`Champion of X, capturing the title awarded by X`) | `Won the 2026 national Eton Fives Association Trophy Championship.` (or keep venue `Eton Fives Association` and concise 1-sentence result) |
| `oxford-physics-summit` | Badge: `Founder & Host`; Title: `Founder & Host — Inaugural Oxford Physics Summit`; Byline: `2024 · University of Oxford · OUPS` | Badge `Founder & Host` duplicates title prefix verbatim | Drop redundant `Founder & Host` badge or set title to `Inaugural Oxford Physics Summit` |
| `oups-president` | Badge: `President`; Title: `President — Oxford University Physics Society`; Body: `"Elected President of the Oxford University Physics Society in 2023, leading Oxford's flagship physics society across physics, science, business, and entrepreneurship..."` | Repeats `President` (3×), `Oxford University Physics Society` (3×), `physics` (3×) | Drop redundant `President` badge; tighten body: `Elected in 2023 to lead Oxford's flagship physics society, expanding speaker series and cross-disciplinary industry programming.` |
| `fives-u18s` | Title: `Eton Fives Association U18 Individuals National Champion`; Body: `"Winner of the 2021 Eton Fives Association U18 Individuals National Championship, the national singles title for under-18 players."` | Repeats title verbatim; `"national singles title for under-18 players"` explains what `U18 Individuals National` already says | `Captured the 2021 national under-18 singles title in Eton Fives.` |

### D. Full Editorial Dossiers (`data/works/*.json` & `article.html`)

- **`mphys_thesis.json`:**
  - Abstract opening: `"Modern computational methods for solving differential equations rely on computationally expensive numerical approximations."` → `"Classical differential-equation solvers rely on computationally expensive numerical approximations."`
  - TOC `1.3 This Report` → `1.3 Report Structure` (align with `tmms_quantum_dots_DBR`).
  - `Appendix A`, `Appendix B`, `Appendix C` → `Appendix A — MuMax3 Classical Benchmarks`, `Appendix B — Curriculum Learning Visualisation`, `Appendix C — Neural Network & FNO Architectures` (matching `quantum_entanglement` and `tmms`).
  - Image crop (`assets/works/mphys_thesis/fig-1.png`): Re-crop with ~16px extra bottom padding so `"Cube Size L (units of l_ex)"` is not sliced off.
- **`ukqhack26.json`:**
  - Remove duplicate bottom `#article-footer-external-links` bar (keep only the top bar below metrics) and deduplicate `"1st Place"` across the award badge, `sublabel`, tags, and acknowledgements.
- **`quantum_entanglement.json`:**
  - Opening line (`"This work investigates fundamental quantum optical phenomena..."`) matches `tmms`'s `"This work investigates..."` → `"This experiment tests three non-classical signatures of light: photon antibunching via second-order coherence, Bell-inequality violation, and single-photon Mach–Zehnder interference."`
  - Optionally align Roman numerals (`I`, `I.I`) with Arabic numerals (`1`, `1.1`) used in the other 4 dossiers.
- **`tmms_quantum_dots_DBR.json`:**
  - Figure `3.1`, `3.2`, `4` captions: `"Overlayed"` / `"overlayed"` → `"Overlaid"` / `"overlaid"`.
  - `1.3 Monograph Structure` → align with `1.3 Report Structure` / `Structure`.
- **`epq.json`:**
  - Section `2.1`: `"differential geometry, [19] Einstein proposed"` → `"differential geometry, Einstein proposed [19]"` and `"it can be visualise"` → `"it can be visualised"`.
  - Replace/re-style `assets/works/epq/fig-1.png` (dark blue glowing tunnel with white vignette) with a clean warm-ivory or light-background spacetime diagram matching the paper aesthetic.

---

## 6. Prioritized Action Matrix

### High Impact / Low Risk (Quick CSS & JSON Polish)
1. **Use `work.summary` on Tier-1 plinths (`js/app.js:907`):** Switch `(work.abstract || '').trim() || (work.summary || '').trim()` to prefer `work.summary` for Tier-1 previews so zero works clip mid-sentence or mid-equation (`epq`, `mphys_thesis`, `universal-quantum`, `interactive-mechanisms`).
2. **Add `shortTitle` to all 7 `works` entries (`content.json` + `js/gallery.js`):** Prevent 5/6 mobile placard ellipses (`Data-Driven Neural Architectures f...`) and `quantum_entanglement` desktop truncation, and enforce uniform 2-line placard height per shelf.
3. **Fix `.article-meta-row` dangling middot (`article.html`, `styles/article.css:1135`):** Replace literal `<span class="meta-sep">` flex children with CSS-generated separators or clean line grouping so `·` never strands at line ends/starts on desktop or mobile.
4. **Raise all interactive controls to `>= 44px` (`styles/main.css`, `styles/article.css`):** Update `#sanctuary-back-btn` (`30px` → `44px` hit box via padding/min-height), `.station-label-pill` desktop (`36px` → `44px`), `#works-prev-btn` / `#works-next-btn` (`32/36px` → `44px`), `#preview-close-btn` (`36px` → `44px`), `.back-link` / `#article-toc-toggle` (`38px` → `44px`), `.copy-btn` (`36px` → `44px`), and `.toc-link` (`min-height: 36–44px` on mobile drawer).
5. **Fix copy inconsistencies & typos (`content.json`, `data/works/*.json`, `js/app.js`):** Sync `ukqhack26` reading time (`11 min read`), unify UK `"modelling"`, fix `epq` (`[19]`, `"visualised"`) and `tmms` (`"Overlaid"`), strip trailing periods on headlines/labels, remove redundant `Featured` / `Fun Project` / duplicate Honour badges, and replace `'Copied ✓'` with `'Copied'`.
6. **De-chrome gradients & colored glows (`styles/main.css`, `styles/article.css`):** Replace the 4-hue `.reading-progress-bar` gradient, the cyan/green glow on `.work-preview-card--fun`, the cyan/purple glow on `.honour-terrace-label--trophy:hover` and `.work-preview-card--honour`, and the `.works-mode-pill-indicator` blue gradient with warm alabaster/navy/gold tokens.

### High Impact / Medium Effort (Layout & Responsive Craft)
1. **Fix `#pavilion` mobile `CONTACT` pill overlap & Email medallion clipping (`js/gallery.js`):** Pull the `#contact` mobile overview camera slightly wider or adjust `CONTACT` projected anchor offset so all 3 medallions sit inside `390×844` with zero label overlap.
2. **Add resting touch discoverability for `#honours` (`styles/main.css`, `js/gallery.js`):** On `@media (hover: none)` / `< 820px`, surface quiet Year chips (`2026`, `2024`, `2023`, `2021`) beneath each trophy instead of invisible `5×5px` dots, and fix `.honours-topbar` to `width: max-content` on mobile.
3. **Eliminate `#about` desktop bottom clipping & mobile cramped `46svh` box (`styles/main.css`):** Convert `.about-focus-list` from 3 cramped columns to clean rows, deduplicate `London`, and tune spacing so all 3 credentials fit unclipped at `1440×900` (and raise mobile panel height / add scroll-fade cue).
4. **Reduce `#works` mobile dead space (`390×844`):** Shift mobile `#works` camera target slightly upward or bring `#works-mode-toggle` closer to the shelf frame so 295px of empty sky doesn't separate the toggle from the sculptures.
5. **Unify kicker casing & `:focus-visible` pill ring (`styles/main.css`, `styles/article.css`):** Replace wide-tracked all-caps kickers (`CREDENTIALS & AFFILIATIONS`, `ABSTRACT`, `CONTENTS`) with consistent sentence case (`11.5–12px`), and remove `border-radius: 4px` from global `:focus-visible` so pill buttons retain rounded focus outlines.

### Optional Polish
1. **Re-crop `assets/works/mphys_thesis/fig-1.png`** (+16px bottom padding for x-axis label) and **replace `assets/works/epq/fig-1.png`** with a light-ground spacetime schematic.
2. **Auto-scroll active `.toc-link` inside `.article-toc-aside`** on long manuscripts (`quantum_entanglement`) so `X References` and `Appendices` never clip mid-line.
3. **Add `metrics` strip & descriptive Appendix titles to `mphys_thesis.json`** for visual parity with the other 4 dossiers, and fade sibling medallions when `#contact/email` opens.
4. **Standardize section numbering** (`quantum_entanglement` Roman vs Arabic) and remove the duplicate bottom coverage bar in `ukqhack26`.

---

## 7. Intentional Craft — Do Not Over-Normalize

Do **not** apply generic SaaS/landing-page conventions where they would erase the bespoke architectural sanctuary identity defined in `AGENTS.md` and `docs/DESIGN_DIRECTION.md`:
- **Keep the Stage 1 → Stage 2 portal & 3D WebGL sanctuary:** The sunlit limestone/glass atrium overlooking Tom Tower, Radcliffe Camera, and London, plus the rotating 3D `AD` star and cantilevered display shelves, *are* the product's world and signature moments—not decorative filler.
- **Keep the 3D optical-glass & brushed-gold sculptures:** The custom `MeshPhysicalMaterial` motifs (Works and Honours) provide tactile physical weight and visual distinction.
- **Keep the single warm alabaster & Oxford navy palette:** Strictly no light/dark mode toggle (`AGENTS.md`).
- **Keep the Depth 0–3 radial-masked floor-rising plinth & Back stack:** Clearing peripheral clutter around the magnified 3D sculpture (`50% 23%` aperture) is core to the museum-plinth interaction model.
- **Keep the scraper-safe 3D correspondence letter sheet:** Rendering `aadityak (dot) deshmukh (at) googlemail (dot) com` in Three.js canvas and `article.html` without raw `@` or `mailto:` is an explicit security requirement.
