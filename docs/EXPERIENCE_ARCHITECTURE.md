# Experience Architecture — Aaditya Deshmukh Personal Website (Phase 5.5)

## 1. Two-Stage Spatial Architecture & Bidirectional Portal
The site operates as a two-stage spatial web application driven cleanly from a single source of truth (`content.json`):

### Stage 1 — The Entrance (`#entrance-stage`)
- Locked to `100svh` with zero vertical page scroll (`overflow: hidden`) and zero top navigation tabs.
- Displays the warm 18k champagne-gold CAD `AD` star mark (`#brand-home-btn`) at top-left, the editorial headline, lead statement, primary `Enter →` CTA (`#enter-portal-btn`), elevated full-arm portrait (`~14%–16%` crown headroom), and a transparent, invisible interactive portal hit-area (`#vortex-portal-trigger`) over the elevated glass vortex ring.
- **Forward Through-the-Loop Fly-Through (`~1.15s`):** Triggering `Enter →` or clicking the glass vortex smoothly parts the hero copy to the left and portrait to the bottom-right while expanding the glass loop up to `3.6×` and accelerating the WebGL camera through the luminous champagne-ivory center aperture directly into Stage 2's Interactive Architectural Sanctuary Overview (`prefers-reduced-motion: reduce` switches instantaneously).

### Stage 2 — Interactive Architectural Sanctuary (`#exhibition-space`)
An interactive Three.js 2.5D/3D spatial stage anchored on `assets/intellectual-space-backdrop.png`, with a stationary camera (zero mouse-driven perspective parallax), delicate perspective-foreshortened pool waves and soft-light water shimmer, gentle floor caustic pulse, and drifting sunlit dust motes. `updateShelfLayout` and `clampCameraToBackdrop` dynamically adapt overview framing and shelf item positions to the active viewport width/aspect so all 4 Works sculptures and all 3 Contact emblems sit cleanly on their cantilevered shelves with zero edge clipping.

Clicking any station pill or 3D landmark triggers an eased spatial camera flight directly toward its architectural station:
1. **Center Circular Dais — `About`:**
   - Anchored directly above the central circular dais via perspective ray calibration (`placeOnLandmarkRay`), casting a synced warm golden contact shadow and subtle caustic onto the dais below.
   - Topped by the **seamless front-STL 3D CAD 8-pointed 18k gold star** (`buildSculptedGoldStar`) featuring monolithic full-thickness outer side walls (zero horizontal layer seams, zero dark CAD edge lines), solid planar cardinal geometry (zero prism ridge creases, zero top keychain hole), stepped 45° diagonal darts, and **identical front-STL carved-inward `AD` + clean minimal underline pockets** (zero plaque text inside the underline) oriented forward (non-mirrored) on both front and back faces.
   - **Tactile Levitation & Free Multi-Axis Spin Physics:** Gently breathes vertically (`±0.045` units) with slow idle rotation (paused under `prefers-reduced-motion: reduce`), shows `grab` / `grabbing` cursors on hover and drag, supports unrestricted **multi-axis quaternion rotation around the star's midpoint** (both yaw/Y and pitch/X with angular velocity inertia and exponential damping, zero vertical clamping or snap-back), and turns quick clicks (`< 6px` drag) into a spin impulse that zooms into `About` from `Overview` (or triggers a fresh spin when already in `About`).
   - Frames the spinning 3D star cleanly beside the unnumbered translucent frosted editorial About panel (`Oxford · London`, status, statement, three focus areas, and credentials).
2. **Left Angled Wing — `Works` (True ~70° Knight's-Move Turn):**
   - Entering `Works` on desktop executes a **two-stage cubic-Bezier knight's-move curve (`~1.38s`)**: advancing forward into the center of the sanctuary first, then curving and rotating the camera heading `70°` left (`camYawDeg ≈ -70°`) to arrive **front-on / perpendicular** to the angled `Works` shelf (`leftWingMesh`), looking straight through the panoramic window at Tom Tower (with a smooth reverse un-turn back to `Overview`).
   - Clean unnumbered `"Works"` header (zero category filters, zero `01`/`02`/`03` badges) and 4 free-floating iridescent liquid-glass motif sculptures (`aero-pde`, `quantum-bifurcation`, `qec-lattice`, `trapped-ions`) hovering above luminous iridescent caustic discs along the angled left shelf.
   - Hovering/focusing a sculpture or its projected placard highlights both in sync; clicking either opens the **Full-Screen Editorial Folio Overlay** (`#folio-overlay`). Pressing `Escape` or `Close` returns to the zoomed-in `Works` view.
3. **Right Cantilevered Shelf — `Contact`:**
   - Preserves the smooth diagonal camera sweep into the right cantilevered shelf with an unnumbered `"Direct Correspondence"` header.
   - Three floating **frosted-sapphire optical-glass & brushed 18k champagne-gold wire** emblems hovering above luminous gold-sapphire caustic discs and delicate golden caustic rings along the right cantilevered shelf:
     1. **GitHub** (lenticular frosted-sapphire glass lens with brushed-gold halo wire bezels & Octocat relief — opens GitHub profile in a new tab)
     2. **LinkedIn** (beveled frosted-sapphire glass prism with twin brushed-gold wire contours & `in` letterforms — opens LinkedIn profile in a new tab)
     3. **Email** (articulated frosted-sapphire & iridescent optical-glass envelope framed in brushed 18k gold perimeter wire contours with hinged triangular flap and internal warm-ivory letter card — clicking smoothly magnifies (`~1.62×–1.75×` desktop, responsive non-clipping mobile), centers, and brings forward the 3D envelope toward the viewer, swings the flap open, and raises/extends the archival letter displaying the exact obfuscated address `aadityak (dot) deshmukh (at) googlemail (dot) com` directly on the face of the emerging 3D letter with zero raw `@` or `mailto:`, paired with unobtrusive `Copy Email` / `Close` pills beneath it that assemble the address via `String.fromCharCode(64)` solely on copy click; clicking the envelope again, clicking `Close`, or pressing `Escape` smoothly tucks the letter back in, closes the flap, and returns the envelope to its shelf).

## 2. Camera Choreography, Unified Top-Left Nav & Deep Linking
- **Unified Top-Left State-Aware Pill (`#sanctuary-back-btn`):** A single compact, low-contrast frosted pill sits immediately to the left of the top-left CAD star (`#brand-home-btn`) in Stage 2:
  - In `Overview`, it reads **`← Home`** (returning to Stage 1 entrance via the reverse portal zoom).
  - In `Works`, `About`, or `Contact`, it smoothly transitions in place to **`← Overview`** (with all duplicate station-level back buttons removed).
- **Keyboard Escape Choreography:**
  - From an open Editorial Folio → closes the folio back to `Works`.
  - From an open Email envelope in `Contact` → closes the envelope.
  - From `Works`, `About`, or `Contact` → zooms back out to `Overview`.
  - From `Overview` (or clicking top-left `#brand-home-btn` / `← Home`) → plays the `~1.05s` reverse zoom-out back through Stage 1's glass vortex portal onto the homepage hero and suspends Stage 2's canvas to `1×1`.
- **Responsive Mobile (`< 820px`):** Preserves the full spatial sanctuary with anti-overlap `Overview` station pills, touch swipe / Prev-Next stepper (`#works-mobile-stepper`) for individual Works sculptures, bottom-sheet About panel, non-overlapping Contact emblem pills & letter card, and zero horizontal overflow (`scrollWidth <= innerWidth`).
- **URL Hash Deep Linking:**
  - `#home` / `#entrance` (or no hash) → Stage 1 Entrance
  - `#pavilion` / `#overview` → Stage 2 Sanctuary Overview
  - `#exhibition` / `#works` / `#research` / `#projects` / `#writing` → Stage 2 `Works` station
  - `#about` / `#background` → Stage 2 `About` station
  - `#contact` → Stage 2 `Contact` station
  - `#work/<id>` → Stage 2 `Works` station with that item's Editorial Folio open

## 3. Single Source of Truth (`content.json`) & Standalone Folio (`article.html`)
- All biographical data, works, focus areas, credentials, and external links load dynamically from `content.json`.
- `article.html?id=<work-id>` renders any work as a standalone shareable editorial folio linking back to `./index.html#exhibition` and `./index.html#about`.
