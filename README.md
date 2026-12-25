# Spatial Fly

Portal for the spatial transcriptomics data of the adult *Drosophila* head (100 genes, 13 sections) and body (50 genes, 5 sections), measured with Molecular Cartography (Resolve Biosciences). A collaboration between the [Aerts lab](https://aertslab.org/) and the [Schnorrer lab](http://muscledynamics.org/).

![Body section](images/body_banner_rs-fs8.png)

**Paper:** Janssens J, Mangeol P, Hecker N, Partel G, Spanier KI, Ismail JN, Hulselmans GJ, Aerts S, Schnorrer F. Spatial transcriptomics in the adult *Drosophila* brain and body. *eLife* 13 (2025). https://doi.org/10.7554/eLife.92618

**Portal:** https://spatialfly.aertslab.org/

![Head section](images/head_banner_rs-fs8.png)

## Pages

| Page | Shows |
|---|---|
| `index.html` | gene search, findings from the paper, all sections |
| `gene.html?g=pros` | one gene across every section |
| `viewer.html?s=head_Slide3_B2-3&g=Ilp2,Pdf` | one section, with single mRNAs on the DAPI image |
| `viewer.html?s=head_Slide3_B2-3,head_Slide3_C2&g=Ilp2,Pdf` | the same genes in up to four sections side by side |
| `downloads.html` | transcript tables and DAPI images |

The original TissUUmaps viewers are in `head/*/index.html` and `body/*/index.html`.

## Run locally

The site is static. Serve the repository with any web server:

```bash
python3 -m http.server 8123
```

Then open http://localhost:8123.

## Data

Each `*_results_R_round.csv` has the columns `x`, `y`, `z` and `gene`. `x` and `y` are pixels of the DAPI image; one pixel is 0.138 µm.

The pages load small files in `portal/data`, which are built from these tables and the DAPI tiles (needs numpy, pandas and Pillow):

```bash
python3 scripts/build_portal_data.py
```

FlyBase ids are in `scripts/flybase_ids.json`; each was checked against its FlyBase report page. The head and body icons are from the [Fly Cell Atlas](https://flycellatlas.org/).

Colours, paper links and gene notes are in `portal/js/common.js` and `portal/js/paper.js`. After changing the findings, `scripts/render_stories.js` redraws their card images.

## Tests

```bash
python3 tests/test_portal_data.py
```

With the site served on port 8123 and Playwright installed:

```bash
node tests/portal.spec.js
```
