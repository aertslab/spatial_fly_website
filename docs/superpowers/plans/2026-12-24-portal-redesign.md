# Portal redesign: implementation plan

**Goal:** build the portal in `docs/superpowers/specs/2026-12-24-portal-redesign-design.md`.
**Architecture:** `scripts/build_portal_data.py` turns the CSVs and DAPI tiles into small static files;
plain ES modules render them. OpenSeadragon (already in the repo) draws DAPI, WebGL draws transcripts.

## Files
- `scripts/build_portal_data.py` -> `portal/data/`
  - `manifest.json`: pixel size, sections (id, panel, size, counts per gene, file paths and sizes), genes (FlyBase id, panels)
  - `spots/<section>/<gene>.bin`: little-endian uint16 x,y pairs
  - `density/<panel>/<gene>.png`: 8-bit counts per bin, sections stacked vertically
  - `thumbs/`: section previews and faint DAPI backgrounds
- `portal/js/`: `common.js` (data, header, search), `home.js`, `gene.js`, `viewer.js`, `downloads.js`, `paper.js` (paper links and highlights)
- `tests/test_portal_data.py`, `tests/portal.spec.js`

## Tasks
- [x] Data build. Test: spot files reproduce the CSV exactly, per gene and section.
- [x] Shared shell, home, downloads. Test: every internal link and download resolves; labels match targets.
- [x] Gene page. Test: counts shown equal the manifest; unknown gene gives a helpful message.
- [x] Section viewer. Test: URL state round-trips; spots align with DAPI; unknown section or gene handled.
- [x] TissUUmaps body header, README, visual check on desktop and phone.

## Review focus
- Gene symbols differing in case or Greek letters: search is case-insensitive.
- Gene absent from a section (not measured) versus zero: shown as "not in file".
- Gene in both panels: both panels shown.
- Switching genes quickly: late downloads must not appear.
- No WebGL: clear message with a link to the raw data.
