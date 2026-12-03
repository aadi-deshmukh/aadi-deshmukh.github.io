# Design Direction — Aaditya Deshmukh Personal Website

## 1. Central Concept
**Luminous computational elegance, with an editorial soul and an exploratory spatial experience.**

The site presents Aaditya Deshmukh's intellectual home—bridging Oxford theoretical/computational physics, quantitative decision-making, and frontier technical AI safety—as an authored, atmospheric environment rather than a CV template or SaaS landing page.

## 2. Visual References & Creative Synthesis
Four source assets in `reference_images/` establish the visual baseline (kept strictly untouched in the repository):
- `reference_images/example_landing_reference_visual.png`: Warm ivory luminous canvas, bespoke golden eight-pointed CAD star top-left, quiet centered editorial navigation resting on a hairline rule with gold active marker, uppercase gold eyebrow + rule, Oxford navy serif headline with burnished gold italic accent, restrained rounded pill CTA (`Explore →`), scroll cue, and right-aligned portrait interwoven with a translucent sweeping 3D twisted glass torus in midnight sapphire, sky blue, iris-violet, and champagne gold with fine orbital streamlines, glowing nodes, and a low soft-focus foreground glass crest along the bottom edge.
- `reference_images/Aadi GS7 Logo.jpeg`: Original 3D CAD golden eight-pointed beveled star with "AD" relief carving at center and engraved bar underneath.
- `reference_images/Aaditya_Headshot_Christ_Church_by_Ian_Wallman.jpg`: Original portrait wearing a navy collared jacket over an off-white ribbed quarter-zip against warm golden Christ Church stone bokeh.
- `reference_images/Gemini_Generated_Image_unfgkyunfgkyunfg.jpg`: Edited full-arm portrait against a neutral studio backdrop, preserving the complete navy jacket torso and reconstructed arm without cut-off sleeve edges.

Qualities translated (never blindly duplicated):
- Atmospheric warmth, spatial depth, and warm-gold × cool-blue interplay.
- Editorial typographic authority paired with modern linear interface craft.
- No light/dark mode toggle (strictly a single cohesive luminous palette per `AGENTS.md`).

## 3. Personal Identity Assets
### A. Personal CAD Star (`assets/star-mark.webp`, `assets/star-mark.png`, `assets/favicon-star.png`)
- **Geometry preservation:** Extracted via exterior-only flood-fill and 1–2px fringe decontamination so all 3D bevels, proportions, and central "AD" carving remain 100% intact. Never approximated with SVG or icon-library stars. Harmonized via a calibrated 18k champagne-gold CSS filter (`hue-rotate(-14deg) sepia(0.38) saturate(1.25) brightness(0.92) contrast(1.08)`) to match the display headline gold.
- **Restrained placement:** Used strictly as the browser favicon, header brand signature (`66px` desktop), Stage A transition anchor, personal identity medallion in `#about`, and miniature colophon seal.

### B. Portrait (`assets/portrait-full-1200.webp`, `assets/portrait-full-800.webp`, `assets/portrait-full-1200.png`; legacy `assets/portrait-hero-*`, `assets/portrait-800.webp`, `assets/portrait-480.webp`)
- **Authenticity & Full-Arm Extraction:** Extracted from `reference_images/Gemini_Generated_Image_unfgkyunfgkyunfg.jpg` via macOS Vision (`VNGenerateForegroundInstanceMaskRequest`) with boundary color decontamination so hair strands, warm rim highlights, and dark navy jacket/arm contours render cleanly on a transparent alpha channel with zero neutral-background haloing. Preserves natural golden skin tone, navy jacket, off-white quarter-zip, and complete arm/torso geometry.
- **Architectural framing & optical integration:** Anchored bottom-right (`bottom: -8px`, `right: clamp(0.5rem, 2.8vw, 3.2rem)` on desktop) with generous headroom below the sticky navigation bar and open right-margin space for the sweeping sapphire/cyan 3D glass torus loop. Warm sunlit luminance (`brightness(1.03) contrast(1.02) saturate(1.03)`), a champagne-gold backlight halo (`portrait-frame::before`), and silhouette-following rim-light `drop-shadow`s integrate Aaditya naturally into the scene while a low, shallow foreground glass crest sweeps only across the bottom-most jacket hem (`y ~ 89%–100%`).

## 4. Colour Palette & Design Tokens (`styles/tokens.css`)
All tokens live in `styles/tokens.css`:
- **Surfaces:**
  - `--bg-canvas: #FAF8F3` (Warm luminous ivory)
  - `--bg-alabaster: #F3EFE6` (Archival paper tint)
  - `--surface-pure: #FFFFFF`
  - `--surface-veil: rgba(255, 253, 249, 0.82)`
  - `--surface-veil-strong: rgba(255, 253, 249, 0.94)`
- **Ink & Hierarchy:**
  - `--ink-primary: #141923` (Deep carbon ink)
  - `--ink-navy: #081B36` (Primary display & structural navy)
  - `--ink-oxford: #002147` (Oxford deep navy)
  - `--ink-secondary: #394250` (Body prose)
  - `--ink-muted: #555E6D` (WCAG AA compliant metadata)
- **Gold & Cool Blue/Iris Accents:**
  - `--gold-luminous: #DFB460` (Specular highlight & ribbon rim)
  - `--gold-accent: #C08E3B` (Editorial 18k champagne-gold italic & rule accent)
  - `--gold-text: #845B1C` (Accessible WCAG AA gold for small text & eyebrows)
  - `--gold-soft: rgba(179, 131, 54, 0.12)`
  - `--sky: #79B6DE` (Aerodynamic cyan-sky flow)
  - `--cyan-soft: rgba(121, 182, 222, 0.16)`
  - `--iris: #4A488C` (Deep iris-violet ribbon depth)
  - `--navy-soft: rgba(11, 31, 58, 0.065)`
- **Borders & Hairlines:**
  - `--hairline: rgba(11, 31, 58, 0.09)`
  - `--hairline-strong: rgba(11, 31, 58, 0.18)`
  - `--hairline-gold: rgba(179, 131, 54, 0.36)`

## 5. Typography
- **Display & Editorial Serif:** `'Newsreader'`, Georgia, serif — optical sizing, upright Oxford navy paired with italic gold accents (`letter-spacing: -0.025em` at display scale). The hero italic accent (`<em>`) uses a 118° brushed champagne-to-burnished gold metallic gradient (`#B6812E → #DFB564 → #9F6D20 → #D9AD5B → #B47E2B`) via `@supports (-webkit-background-clip: text)` with generous overhang padding to avoid descender clipping and a clean `--gold-accent` solid fallback.
- **UI & Body Sans:** `'Inter'`, system sans — crisp legibility, `64ch`–`68ch` prose measure, `1.68` line-height.
- **Technical Metadata:** `'JetBrains Mono'`, monospace — restrained labels, dates, coordinates, tags, and phase-space readouts (`font-variant-numeric: tabular-nums`).

## 6. Continuous Graphical Language (Two-Register Architecture)
Synthesizes the site's physics and optical craft into **a coordinated two-register WebGL + Canvas 2D sculptural continuum** (`js/continuum.js`) with **no standalone physics widget** on the page:
- **Register 1 — Twisted Aerodynamic Glass Blades & Painterly Sky Hero (`#hero-webgl-canvas` & `#hero-foreground-canvas`, WebGL2 with WebGL1 & Canvas 2D fallbacks):**
  - *Atmosphere:* Keeps the left editorial typography column (`x < 46%`) pure warm ivory (`#FAF8F3`) and champagne-amber mist behind Aaditya's shoulders, transitioning into a rich painterly slate-cobalt & sunlit warm-ivory cumulus cloudscape (`#82A2CC` / `#96B0D1` / `#B5C9E2` sky with `#F7F4EC` sunlit cloud crests and `#88A2C6` cool cloud undersides) in the upper-right quadrant, providing dark-to-light spatial contrast behind the refracting glass.
  - *Wide, Razor-Thin Twisted Aerodynamic Glass Blades:* Two interwoven, closed monumental tilted elliptical vortex loops built on a torsion-free parallel-transport (Bishop) frame with an ultra-thin cambered aerodynamic foil cross-section (`halfThick ~ 0.0038–0.0048`, `halfWidth ~ 0.188–0.255` desktop) and unhurried single-turn axial Möbius roll (`twistTurns = 1.0`). Real-time Snell RGB chromatic refraction, Beer-Lambert cobalt-sapphire optical absorption (`#051139` midnight ultramarine, `#0B256A` Oxford indigo, `#1B4BB1` royal cobalt, `#383394` twilight violet, `#AD681B` burnished amber-bronze, `#DF9F3E` rich warm gold, `#FFF7DC`/`#FFFDF5` incandescent white-gold), high broadside face transparency that lets sunlit clouds shine through, smooth longitudinal optical flow striations, 4 ultra-fine golden caustic threads, and embedded golden stardust glints create crisp sculptural depth without cylindrical pipe highlights or S-kinks.
  - *Orbital Wires, Gold Spheres & Diffraction Glints:* Three razor-thin elliptical gold orbital trajectories (`x > 46%` on desktop) paired with glossy per-pixel shaded 3D metallic gold spheres, 4-point diffraction star glints, and 42 seeded warm golden stardust sparkles along the twisting blades.
  - *Crisp Low-Profile Foreground Glass Wave (`#hero-foreground-canvas`):* A sleek, low-angle midnight-indigo (`#07153B`) and burnished-amber (`#D99436`) glass horizon along the bottom edge (`y ~ 88%–100%` desktop, `y ~ 91.5%–100%` mobile) crowned with a razor-sharp incandescent white-gold rim (`#FFF9E6`) and pinpoint star sparks while keeping the `Scroll to explore` cue and full arm unobstructed.
  - *Continuous Per-Load Seeded Stochastic Variation:* Each page load generates a fresh cryptographic/Mulberry32 `sessionSeed` (recorded on `data-seed`) with tightly bounded loop geometry (`priDriftX/Y`, `priTiltOffset`, `priScaleX/Y`, `priHarm2X/Y`) that produces gracefully distinct organic variations while strictly preventing right-side U-turn kinks, edge cusps, or corner shoot-offs.
- **Register 2 — Subtle Interactive Ethereal Glass Continuum (`#continuum-canvas`, Below the Fold):**
  - As the user scrolls past the bold hero (`scrollY > 0`), `#continuum-canvas` smoothly crossfades from the hero into 3 lighter, airy translucent crystal-glass ribbons (preserving its pastel champagne-gold, ice-cyan, and whisper-amethyst palette) tuned to ~18%–32% visual subtlety behind Transition, Landscape, Research, Projects, Writing, and About—preserving effortless foreground legibility.
  - *Subconscious Pointer-Attractor & Wave-Interference Physics:* Gently damped pointer-attractor mechanics (spring-damped cursor velocity + Gaussian Hamiltonian pull) and travelling wave-interference ripples bend, phase-shift, and illuminate the translucent ribbons' dual Fresnel rims, 2 internal caustic filaments, and 4 subtle orbital nodes, weaving down into a serene infinity lemniscate around `#about`. Under `prefers-reduced-motion: reduce`, continuous loops and pointer oscillation pause and render a calm static seeded composition.

## 7. Materials, Lighting & Depth
- Multi-layered hero atmosphere combining pure warm luminous ivory (`#FAF8F3`) behind the left editorial column (`x < 46%`) and champagne-amber mist behind the portrait's shoulders with a painterly slate-cobalt & sunlit warm-ivory cumulus cloudscape in the upper-right quadrant, layered across CSS (`hero-section::before`, `portrait-frame::before`), `#continuum-canvas` (`drawHeroAtmosphere`), and the WebGL crystal-glass & sky shaders.
- Subtle translucent paper veils (`backdrop-filter: blur(10px)`) over the continuum canvas so legibility stays crisp without heavy borders or dark-heavy blocks.
- Hairline `1px` rules and delicate corner tick accents replace boxy cards.

## 8. Motion & Interaction Principles
- Fluid cubic-bezier easing (`--ease-fluid: cubic-bezier(0.22, 1, 0.36, 1)`), subtle hover lifts (`translateY(-2px)`), sliding active nav indicator, and scroll-reveal entrances that never trap or delay content.
- Full `prefers-reduced-motion: reduce` support: disables continuous canvas loops, renders clean static geometry, and zeroes transition durations.

## 9. Explicit Anti-Patterns
Avoided by design: dark-heavy modes, light/dark toggle switches, generic 3-column card grids, pill-button spam, random floating blobs, glowing neon borders, arbitrary equations scattered over the background, circular headshot beside generic headline, and oversized empty slogans.

## 10. Accessibility
- WCAG AA contrast across all text (`#141923`, `#0B1F3A`, `#434B59`, `#5F6775`, `#7F581D` on `#FAF8F3`).
- Skip-to-content link, semantic landmarks (`header`, `nav`, `main`, `section`, `footer`), `44px × 44px` minimum interactive targets on touch/mobile, visible `:focus-visible` navy/gold rings, keyboard-navigable controls, and screen-reader live announcements.
