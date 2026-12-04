# Design Direction — Aaditya Deshmukh Personal Website (Phase 5.5)

## 1. Central Concept
**Cohesive bidirectional portal transition from a luminous computational entrance into a hyper-realistic Interactive Architectural Sanctuary anchored on Aaditya's custom backdrop (`assets/intellectual-space-backdrop.png`).**

The site presents Aaditya Deshmukh's intellectual home—bridging Oxford theoretical and computational physics, scientific machine learning, nonlinear dynamical systems, quantum computing, and technical AI safety—as a sunlit, high-craft architectural sanctuary overlooking Christ Church's Tom Tower, the Radcliffe Camera, and the misty London skyline across a foreground reflecting pool.

## 2. Visual References & Asset Lineage
Source assets in `reference_images/` remain strictly untouched in the repository:
- `reference_images/Intellectual_space_backdrop.png`: Hyper-realistic 4096×2286 architectural sanctuary backdrop featuring left and right cantilevered display shelves, central circular backlit dais, sweeping curved ceiling coves, foreground reflecting pool, and misty Oxford/London horizon vistas (deployed verbatim as `assets/intellectual-space-backdrop.png`).
- `reference_images/Aadi GS7 Logo.jpeg` & `reference_images/AD GS7 Logo .stl`: Original 3D CAD golden eight-pointed beveled star proportions with 4 taller cardinal points, 4 stepped diagonal points, and recessed/raised `AD` monogram at center (calibrated into `assets/star-mark.webp`, `assets/star-mark.png`, `assets/favicon-star.png` for Stage 1, and procedurally sculpted in true 3D in Stage 2).
- `reference_images/example_landing_reference_visual.png`: Warm ivory luminous canvas, bespoke 18k champagne-gold CAD star top-left, Oxford navy serif headline with brushed gold italic accent, restrained rounded pill CTA, and elevated full-scale right-aligned portrait interwoven with a translucent 3D twisted glass torus.
- `reference_images/Aaditya_Headshot_Christ_Church_by_Ian_Wallman.jpg` & `reference_images/Gemini_Generated_Image_unfgkyunfgkyunfg.jpg`: Full-arm portrait source assets (`assets/portrait-full-1200.webp`, `assets/portrait-full-800.webp`, `assets/portrait-full-1200.png`).

## 3. Photorealistic Stage 2 & True 3D Non-Mirrored Gold Star
- **Color-Accurate Live Backdrop & Subtle Water Shimmer (`js/gallery.js`):**
  - `assets/intellectual-space-backdrop.png` is rendered inside a single-context Three.js perspective stage (`SRGBColorSpace`, `toneMapped: false` on the backdrop shader with `#include <colorspace_fragment>` so ACESFilmic never muddies or washes out the architectural photography).
  - Perspective-foreshortened multi-octave shader waves gently ripple across the foreground reflecting pool without crossing the stone coping rim, paired with delicate sunlit champagne glints, soft pearl-sky swell sheen, gentle warm floor caustic pulsing, and ~52 GPU-animated 3D sunlit dust motes (all cleanly paused under `prefers-reduced-motion: reduce`).
- **Responsive Viewport-Aware Shelf Placement (`updateShelfLayout` & `getOverviewVisibleU`):**
  - Computes the active camera's visible horizontal backdrop span (`[uVisMin, uVisMax]`) on init and resize, dynamically fitting all **4 Works sculptures** along the left cantilevered shelf and all **3 Contact emblems (GitHub, LinkedIn, Email)** along the right cantilevered shelf with safe edge padding and zero viewport clipping even on narrower desktop windows.
- **Seamless 3D Front-STL 8-Pointed Gold Star (`buildSculptedGoldStar`):**
  - Constructed cleanly matching the front face of `reference_images/AD GS7 Logo .stl` and `reference_images/Aadi GS7 Logo.jpeg`—with zero artificial prism creases on the 4 main spokes, zero top keychain hole, zero `EdgesGeometry` wireframe lines, and zero plaque text inside the underline bar:
    1. **Unified Seamless Cardinal Side Walls (`createUnifiedCardinalSideWall`):** One monolithic full-thickness outer side-wall mesh (`z ∈ [-Z_FACE, +Z_FACE]`) with exact per-quad outward normals (`goldStarSideWall`, `flatShading: false`), eliminating all horizontal layer seam lines across the star's side faces.
    2. **True Front-STL Carved Cardinal Faceplates (`createCarvedCardinalFaceplate`):** Applied identically to **both front (`+Z`) and back (`-Z`, rotated `π` around Y)** so the back matches the clean front CAD geometry and keeps the carved `AD` monogram and clean minimal horizontal underline slot properly oriented and non-mirrored when spun 180°. Flat front caps (`goldStarCardinal`) meet dark-bronze recessed pocket walls (`goldPocketWall`) and recessed golden pocket floors (`goldPocketFloor`).
    3. **Stepped 45° Diagonal Rays (`buildDiagonalRays`):** Four clean flat-faced diagonal darts emerging from the middle thickness layer (`goldStarDiagonal` + `goldStarSideWall`).
  - Floats cleanly above the central circular dais with unrestricted multi-axis quaternion rotation around its midpoint (yaw/Y + pitch/X with angular velocity inertia and exponential damping), subtle breathing levitation, and a synced golden contact shadow and subtle golden caustic pool below.
- **Stationary Perspective, Unnumbered Headers & Unified Top-Left Navigation:**
  - Camera stays strictly anchored at each station view with **zero mouse-driven perspective parallax**; movement occurs only during station flights and direct 3D star drag/spin.
  - Station headers (`Works`, `About`, `Contact`) read cleanly without `01` / `02` / `03` index badges.
  - The left `Works` shelf and Tom Tower panoramic window sit on a projective-mapped 70° folded architectural wing (`leftWingMesh`) seamlessly hinged at `u = 0.346`, allowing the camera to execute a true forward-then-turn knight's-move curve into a front-on view out the window.
  - A single compact, low-contrast frosted pill (`#sanctuary-back-btn`) sits immediately to the left of the top-left CAD star—reading `← Home` in Sanctuary Overview and smoothly transitioning to `← Overview` inside `Works`, `About`, and `Contact` (zero duplicate station back buttons).
- **Floating Shelf Sculptures & Magnified In-Letter Email Envelope:**
  - **Works (Left Angled Wing Shelf):** Four bespoke iridescent liquid-glass motif sculptures (`aero-pde`, `quantum-bifurcation`, `qec-lattice`, `trapped-ions`) float directly above luminous iridescent caustic discs along the angled left shelf.
  - **Contact (Right Cantilevered Ledge):** Translucent frosted-sapphire & iridescent optical-glass (`contactFrostedSapphire`, `contactOpticalGlass`) emblems framed in sleek brushed 18k champagne-gold wire contours (`goldWire`) for GitHub, LinkedIn, and the articulated opening Email envelope. Clicking Email smoothly magnifies (`~1.62×–1.75×` desktop, responsive non-clipping mobile) and centers the 3D envelope toward the viewer, swings open the flap, and raises/extends an archival ivory 3D letter sheet bearing the exact obfuscated address `aadityak (dot) deshmukh (at) googlemail (dot) com` directly on the letter surface (`drawLetterCanvas`, zero raw `@` on the letter or in source code; clipboard assembly uses `String.fromCharCode(64)` solely on copy click).

## 4. Colour Palette & Design Tokens (`styles/tokens.css`)
- **Surfaces:** `--bg-canvas` (`#FAF8F3`), `--bg-alabaster` (`#F3EFE6`), `--stone-light` (`#FCFBF7`), `--stone-travertine` (`#F3EDE0`), `--stone-edge` (`#E5DCCB`), `--arch-recess` (`#EFE9DC`), `--surface-pure` (`#FFFFFF`).
- **Ink & Hierarchy:** `--ink-primary` (`#141923`), `--ink-navy` (`#081B36`), `--ink-oxford` (`#002147`), `--ink-secondary` (`#394250`), `--ink-muted` (`#555E6D`).
- **Gold & Cool Blue/Iris Accents:** `--gold-luminous` (`#DFB460`), `--gold-accent` (`#C08E3B`), `--gold-text` (`#845B1C`), `--sky` (`#79B6DE`), `--iris` (`#4A488C`).
- Single cohesive luminous palette (strictly no light/dark mode toggle per `AGENTS.md`).

## 5. Two-Stage Graphics & GPU/Memory Discipline
- **Stage 1 — Optical Glass Vortex Portal (`js/continuum.js`):**
  - Preserves the single Stage 1 WebGL context (`#hero-webgl-canvas`) and foreground ribbon (`#hero-foreground-canvas`).
  - Suspends its RAF loop and collapses backing buffers to `1×1` (`suspendStage()`) once Stage 2 is entered.
- **Stage 2 — Photorealistic Spatial Sanctuary (`js/gallery.js`, Three.js ESM):**
  - Lazily instantiates a single Stage 2 WebGL context (`#pavilion-canvas`) only when preparing/entering Stage 2, capped at `DPR <= 1.5` with `powerPreference: 'low-power'` and `transmissionResolutionScale = 0.5`.
  - Uses a one-shot HDR procedural `PMREMGenerator` environment map (temporary scene and generator disposed immediately) and lightweight radial contact shadows (no heavy shadow-map pass).
  - Suspends its framebuffer to `1×1` whenever returning to Stage 1 (`suspend()`), pauses when `document.hidden` or `#folio-overlay` is open, and disposes all geometries, materials, textures, and renderer on `pagehide`.
