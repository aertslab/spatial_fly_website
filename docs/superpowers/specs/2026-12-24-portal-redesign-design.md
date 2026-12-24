# Portal redesign: design

**Why:** let fly researchers answer "where is my gene expressed?" in the data of
Janssens et al., eLife 2025 (doi:10.7554/eLife.92618). The old page was a slide list.

**Goals**
- Home (`index.html`): gene search, paper and citation, highlights from the paper, section cards.
- Gene page (`gene.html?g=`): density maps across all sections of the panel(s), with counts.
- Section viewer (`viewer.html?s=&g=`): DAPI + up to 5 genes, points or density, scale bar, PNG, shareable URL.
- Downloads (`downloads.html`): every image and table with sizes.
- Fix wrong labels and the wrong D2-1 image link.

**Constraints**
- Plain static files; no server code, no HTTP range requests, no external runtime dependencies.
- Raw data and all existing URLs stay. TissUUmaps viewers stay as "advanced viewer".
- Only biological statements that the paper makes, each tied to its figure.
- 1 pixel = 0.138 µm (paper, Methods). Density grid = 36 px squares (paper's ~5 µm grid).

**Sections:** 13 head + 5 body. The site showed 4 body sections; the paper analyses 5. The fifth is
20254-Slide3_B2: its 1,727,479 transcripts, 510,619 Act88F and 112 MsR1 are the maxima/minimum quoted
in the paper. The other six files in `body/other_slides` are not in the paper and are not shown.

**Approaches considered**
1. Restyle TissUUmaps only: cheap, but still downloads every transcript and is not gene-first.
2. New gene-first pages on precomputed files, TissUUmaps kept alongside (**chosen**).
3. Hosted app (Vitessce, cellxgene): needs a server or a data conversion; heavier to maintain.
