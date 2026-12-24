const { PDFDocument } = require('pdf-lib');
const { buildNarrativeBibliographyPdf } = require('../../lib/services/test-requests/narrative-bibliography');

async function textPdf(lines) {
  const pdf = await PDFDocument.create();
  for (const line of lines) pdf.addPage().drawText(line);
  return Buffer.from(await pdf.save());
}

async function findProposalPdf() {
  const body = 'Synthetic research proposal: detect faint signals using interferometry and independently calibrate the reference channel.';
  const lastReference = 'Final synthetic citation: Reference Channel Calibration, 2025.';
  const { buffer } = await buildNarrativeBibliographyPdf(await textPdf([body]), await textPdf(['References', lastReference]));
  const response = new Response(buffer, { headers: { 'Content-Type': 'application/pdf' } });
  return { response, body, lastReference };
}

module.exports = { findProposalPdf };
