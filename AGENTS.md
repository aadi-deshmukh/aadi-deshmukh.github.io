# Project & Design Constitution — Aaditya Deshmukh Personal Site

## Core Identity & Aesthetic Direction
- **Persona:** Oxford MPhys (First, Distinction) physicist & former Optiver quantitative trader pivoting into frontier technical AI safety (mechanistic interpretability, dynamical systems, multi-agent control) in London.
- **Visual Direction ("Editorial Precision meets Computational Physics"):** Combine the typographic authority of *Stripe Press* / *Distill.pub* with the tactile, modern interface craft of *Linear* and *Raycast*.
- **Color & Atmosphere:** Single cohesive, bespoke palette—warm archival stone/alabaster canvas (`#F8F7F3`), deep carbon ink (`#121211`), Oxford navy (`#002147`) and muted bronze/amber (`#9A6B2F`) accents, with hairline borders (`1px solid rgba(18,18,17,0.09)`), subtle glass/card elevation, and crisp typographic hierarchy (`Newsreader` or `Instrument Serif` for display, `Inter` for UI/body, `JetBrains Mono` for metadata/metrics). Do NOT add a light/dark mode toggle.
- **Originality & Signature Craft:** Avoid generic portfolio templates. Include a tasteful, high-craft interactive physics/dynamical-systems element (e.g., an interactive HTML5 Canvas phase-portrait / PDE neural-operator wave field with subtle parameter controls) that feels native to the page rather than noisy decoration.

## Architecture & Content Decoupling (Strict)
- **Zero-Backend GitHub Pages Compatibility:** Must deploy cleanly as static files (`index.html`, `styles/`, `js/`, `content.json`) with no server-side runtime required.
- **Single Source of Truth (`content.json`):** ALL biographical text, research entries, projects, experience items, and external links MUST be loaded dynamically from `content.json` (with a clean noscript/fallback state). Adding or editing a paper or project must only require editing `content.json`.
- **Scraper-Safe Contact:** Never place a raw `@` email address or `mailto:` link in the HTML source. Render `aadityak (dot) deshmukh (at) googlemail (dot) com` in plaintext paired with a one-click Copy button that assembles the string in JS only on click and provides visual confirmation.

## Experience, Performance & Quality Bar
- **Navigation & Views:** Multi-view/tabbed architecture (`Overview`, `Research & Writing`, `Projects & Engineering`, `Background`) with smooth view transitions, URL hash deep-linking (`#research`), and an optional `Cmd+K` / `Ctrl+K` quick-jump command palette.
- **Mobile-First & Accessible:** Judged on a mid-range phone viewport first, then desktop. Full keyboard navigation, visible focus rings, `prefers-reduced-motion` support, and 95+ Google Lighthouse Performance & Accessibility scores.
