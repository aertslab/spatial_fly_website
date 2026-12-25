// The paper behind the data. Statements here follow its text and the authors' comments on the data; `fig` names the figure.
export const PAPER = {
  title: 'Spatial transcriptomics in the adult Drosophila brain and body',
  doi: 'https://doi.org/10.7554/eLife.92618',
  elife: 'https://elifesciences.org/articles/92618',
  pubmed: 'https://pubmed.ncbi.nlm.nih.gov/40100257/',
  pmc: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC11919255/',
  citation: 'Janssens J, Mangeol P, Hecker N, Partel G, Spanier KI, Ismail JN, Hulselmans GJ, Aerts S, Schnorrer F. ' +
    'Spatial transcriptomics in the adult Drosophila brain and body. eLife 13 (2025). https://doi.org/10.7554/eLife.92618',
};

// "5" -> #fig5, "6s1" (figure 6, supplement 1) -> #fig6s1
export const figUrl = (fig) => `${PAPER.elife}#fig${fig}`;
export const figName = (fig) => `Figure ${fig.replace('s', ', supplement ')}`;

// Views of the portal data that show a finding of the paper. `view` = image centre x, y and width, in pixels; `size` = relative spot size.
export const STORIES = [
  { id: 'flight-muscle', panel: 'body', section: 'body_Slide3_D1-1', genes: ['TpnC4', 'Act88F', 'Mhc'], fig: '5', view: [10700, 1500, 1500], size: 0.6,
    title: 'Striped mRNA patterns in flight muscle', text: 'Act88F mRNA is enriched between the myofibrils, TpnC4 and Mhc mRNAs in complementary stripes. HCR-FISH confirmed the Act88F stripes, supported those of TpnC4 only in part, and did not confirm those of Mhc.' },
  { id: 'sls-nuclei', panel: 'body', section: 'body_Slide3_D1-1', genes: ['sls'], fig: '4', view: [12900, 2100, 2200],
    title: 'sls around muscle nuclei', text: 'sls mRNA is enriched around nuclei. In the indirect flight muscles, the signal is strongest near the muscle-tendon junctions.' },
  { id: 'gut', panel: 'body', section: 'body_Slide3_D1-1', genes: ['betaTry', 'alphaTry'], fig: '2', view: [4700, 1700, 3000],
    title: 'Two trypsin mRNAs in the gut epithelium', text: 'betaTry mRNA lies towards the inner side of the gut and alphaTry mRNA further out. This suggests that the two mRNAs localise to opposite sides of the enterocytes.' },
  { id: 'accessory-gland', panel: 'body', section: 'body_Slide3_D1-1', genes: ['Awh', 'eyg', 'nAChRalpha1'], fig: '2', view: [4550, 3050, 3300], size: 1.5,
    title: 'Male accessory gland', text: 'Awh, eyg and nAChRalpha1 together label the main cells of the accessory gland.' },
  { id: 'cell-classes', panel: 'head', section: 'head_Slide3_C2', genes: ['para', 'ninaC', 'alrm'], fig: '6',
    title: 'Neurons, astrocytes, photoreceptors', text: 'para marks neurons, alrm astrocytes and ninaC photoreceptors.' },
  { id: 'pros-scro', panel: 'head', section: 'head_Slide3_D2-2', genes: ['pros', 'scro'], fig: '6',
    title: 'Central brain meets optic lobe', text: 'pros is enriched in the central brain and scro in the optic lobe, which marks the boundary between the two regions.' },
  { id: 'wnt', panel: 'head', section: 'head_Slide4_B1', genes: ['Wnt4', 'Wnt10'], fig: '6', size: 3,
    title: 'Ventral Wnt4, dorsal Wnt10', text: 'Both mRNAs are sparse. Wnt4 is enriched in ventral and Wnt10 in dorsal regions of the brain.' },
  { id: 'blood-brain-barrier', panel: 'head', section: 'head_Slide3_B2-3', genes: ['repo', 'moody', 'Indy', 'Vmat'], fig: '6',
    title: 'Blood-brain barrier', text: 'moody, Indy and Vmat mark the blood-brain barrier at the periphery of the brain. repo marks glia in general.' },
  { id: 'neuropeptides', panel: 'head', section: 'head_Slide3_B2-3', genes: ['Ilp2', 'Pdf'], fig: '6s1',
    title: 'Insulin-producing cells and Pdf neurons', text: 'Ilp2 and Pdf mRNAs form circular patterns that overlap only weakly with the DAPI signal.' },
];

const note = (text, fig) => ({ text, fig });
const SLIDE1 = ' Head sections Slide1_A8-1 and Slide1_A8-2 have few or no spots of this gene; do not read this as absence of expression.';
const OPN = 'Used together with other markers to locate olfactory projection neurons.';
export const GENE_NOTES = {
  elav: note('Marks neurons in the central and peripheral nervous system.', '2'),
  Syt1: note('Marks neurons in the central and peripheral nervous system.', '2'),
  repo: note('Glial marker.', '2'),
  alphaTry: note('Encodes a trypsin of the digestive system. The mRNA lies further out in the gut epithelium than betaTry mRNA.', '2'),
  betaTry: note('Encodes a trypsin of the digestive system. The mRNA lies towards the inner side of the gut.', '2'),
  AkhR: note('Fat body marker.', '2'),
  FASN2: note('Oenocyte marker.', '2'),
  Hml: note('Hemocyte marker, with local enrichments in head, thorax and abdomen.', '2'),
  LanB1: note('Encodes Laminin B1, a component of the extracellular matrix. Detected in many cell types, not only in hemocytes.', '2'),
  esg: note('Marker of adult stem cells. In the body sections, mostly limited to the gut.', '2'),
  Mhc: note('Labels all muscle cells. Its mRNA forms stripes in the flight muscles in these data, but HCR-FISH found it enriched near nuclei instead.', '5'),
  sls: note('Labels all muscle cells. Its mRNA is enriched around nuclei; in the indirect flight muscles, most strongly near the muscle-tendon junctions.', '4'),
  Act88F: note('Marker of the indirect flight muscles: 99.7% of its spots in the body sections lie within the segmented flight muscles.', '2'),
  TpnC4: note('Marker of the indirect flight muscles: 99.1% of its spots in the body sections lie within the segmented flight muscles. Its mRNA is depleted near nuclei in these data, although HCR-FISH also found it around some nuclei.', '5'),
  Act79B: note('Marker of leg muscles, where its mRNA lies close to the nuclei.', '3'),
  TpnC41C: note('Marker of leg muscles, where its mRNA is depleted near nuclei.', '3'),
  hth: note('In the body, used to identify epithelial cell subtypes.' + SLIDE1, '2'),
  grh: note('Epithelial marker.', '2'), svp: note('Used to identify epithelial cell subtypes.', '2'),
  pain: note('Used to identify epithelial cell subtypes.', '2'),
  tin: note('Together with Hand, marks the heart. Also detected in ejaculatory bulb muscles.', '2'),
  Hand: note('Together with tin, marks the heart.', '2'),
  Awh: note('In the body, labels the main cells of the male accessory gland, together with eyg and nAChRalpha1.' + SLIDE1, '2'),
  eyg: note('In the body, labels the main cells of the male accessory gland, together with Awh and nAChRalpha1.', '2'),
  nAChRalpha1: note('In the body, labels the main cells of the male accessory gland, together with Awh and eyg.', '2'),
  VAChT: note('Marker of cholinergic neurons.', '2s1'),
  VGlut: note('Marker of glutamatergic neurons. Also detected in the flight muscles, consistent with glutamatergic neuromuscular junctions.', '2s1'),
  Gad1: note('Marker of GABAergic neurons.' + SLIDE1, '2s1'),
  para: note('Marks neurons.', '6'), alrm: note('Marks astrocytes.', '6'), ninaC: note('Marks photoreceptors.', '6'),
  ninaE: note('Photoreceptor marker. Its signal was overexposed (optical crowding), so it was not analysed and its spots were removed from most sections. Do not use the counts in Slide1_A8-1 and Slide1_A8-2 quantitatively.', '6'),
  C15: note(OPN, '6'), acj6: note(OPN, '6'),
  Oaz: note(OPN, '6'), unpg: note(OPN, '6'),
  caup: note(`${OPN} Also detected in the dorsal half of the eye and at several sites in the central brain.`, '7s1'),
  moody: note('Marker of glia that form the blood-brain barrier.', '6'),
  Indy: note('Marker of glia that form the blood-brain barrier.', '6'),
  Vmat: note('Detected widely at the blood-brain barrier, with little or no signal in the central brain, where most dopaminergic neurons are expected.', '6s1'),
  DAT: note('Marker of dopaminergic neurons.', '6s1'),
  pros: note('Enriched in the central brain relative to the optic lobe. Together with scro, it marks the boundary between the two.', '6'),
  scro: note('Enriched in the optic lobe relative to the central brain. Together with pros, it marks the boundary between the two.' + SLIDE1, '6'),
  dati: note('Co-expressed with pros in both the spatial and the single-nucleus data.', '6s1'),
  ey: note(SLIDE1.trim()), sens: note(SLIDE1.trim()),
  lz: note('Strongly enriched in the retina.', '6'),
  Wnt4: note('In the head, sparse and enriched in ventral regions of the brain.' + SLIDE1, '6'),
  Wnt10: note('Sparse and enriched in dorsal regions of the brain.', '6'),
  Fer1: note('Marks a previously uncharacterised single-nucleus cluster, which the spatial data place in the central brain.', '6'),
  AstC: note('In the brain, limited to the dorsal part of the central brain, consistent with DN1 and DN3 neurons.', '6'),
  otp: note('In the brain, marks nuclei close to the lateral horn and the superior neuropils.', '6'),
  vg: note('In the brain, limited to the boundary region between optic lobe and central brain.', '6'),
  mirr: note('Known to be expressed in the dorsal half of the eye, and detected there in these data.', '7s1'),
  Ilp2: note('Encodes an insulin-like peptide of the insulin-producing cells. Its mRNA forms circular patterns that overlap only weakly with the DAPI signal.', '6s1'),
  Pdf: note('Encodes the neuropeptide pigment-dispersing factor (PDF). Its mRNA forms circular patterns that overlap only weakly with the DAPI signal.', '6s1'),
  Cpr72Ec: note('Encodes a structural protein of the eye lens. Marks a cluster on the outer side of the retina.', '7'),
};
