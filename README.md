# Aaditya Deshmukh — Personal Site (`aadi-deshmukh.github.io`)
1. **Edit profile, overview, projects, or background:** Update `profile`, `overview`, `projects`, or `background` in `content.json`—no HTML, CSS, or JS changes required.
2. **Add a new paper or writing entry:** Append an object to `research` in `content.json` with `date`, `venue`, `status`, `title`, `summary`, `abstract`, `tags`, and optional `links` (`[{ "label": "PDF", "url": "https://..." }]`).
3. **Automatic site sync:** Editing `content.json` automatically refreshes the Research drawers, tag filter chips, section counters, and `Cmd+K` / `Ctrl+K` Quick Jump palette.
4. **Preview & deploy:** Serve locally with `python3 -m http.server 8000` (`http://localhost:8000`), then commit and push `content.json` to `main` to publish on GitHub Pages.
