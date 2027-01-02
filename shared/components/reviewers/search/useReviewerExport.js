/**
 * Ownership: operation hook: owns export command and side effects; controller owns state and view modules render.
 */
import { useCallback } from 'react';
import { isCandidateSavable } from '../reviewer-search-logic';
import { buildScholarSearchUrl, isRealScholarProfileUrl } from '../../../../lib/utils/scholar-url';
import { candKey } from './candidateKeys';

export default function useReviewerExport({
  requestId,
  selected,
  displayCandidates,
  exportingRef,
  genRef,
  mountedRef,
  setExporting,
  setExportError,
}) {
  // Export the SELECTED candidates to an Excel workbook (Request Info + Candidates
  // sheets, built server-side). Slim DTO per row resolves the same fields the card
  // shows (email/orcid/scholar fall back to contactEnrichment); the server fetches
  // request metadata (number/institution/PI) authoritatively by requestId.
  const exportSelected = useCallback(async (keys = selected) => {
    const myGen = genRef.current;
    if (exportingRef.current !== null) return;
    const chosen = displayCandidates.filter((c) => keys.has(candKey(c)) && isCandidateSavable(c));
    if (chosen.length === 0) return;
    exportingRef.current = myGen;
    setExporting(true);
    setExportError(null);
    try {
      const rows = chosen.map((c) => {
        const enr = c.contactEnrichment || {};
        const realScholar = c.googleScholarUrl || enr.googleScholarUrl || null;
        return {
          name: c.name,
          affiliation: c.affiliation || null,
          email: c.email || enr.email || null,
          reasoning: c.reasoning || c.generatedReasoning || null,
          keywords: Array.isArray(c.expertiseAreas) && c.expertiseAreas.length
            ? c.expertiseAreas.join(', ')
            : (c.expertise || c.keywords || null),
          isApplicantRecommended: !!c.isApplicantRecommended,
          provenance: c.provenance || null,
          orcidUrl: c.orcidUrl || enr.orcidUrl || null,
          scholarUrl: realScholar || buildScholarSearchUrl(c.name, c.affiliation),
          hasRealScholar: isRealScholarProfileUrl(realScholar),
          hasInstitutionCOI: !!c.hasInstitutionCOI,
          institutionCOIDetails: c.institutionCOIDetails || null,
          hasCoauthorCOI: !!c.hasCoauthorCOI,
          coauthorCOIStrength: c.coauthorCOIStrength || null,
          coauthorships: Array.isArray(c.coauthorships) ? c.coauthorships : [],
          hIndex: c.hIndex ?? enr.hIndex ?? null,
          publicationCount5yr: c.publicationCount5yr ?? (Array.isArray(c.publications) ? c.publications.length : null),
          seniorityEstimate: c.seniorityEstimate || null,
        };
      });
      // eslint-disable-next-line no-restricted-syntax -- raw fetch: blob download reads Content-Disposition; allowlisted per CLIENT_REQUEST_LAYER_PLAN §2.6
      const res = await fetch('/api/workbench/export-candidates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId, candidates: rows }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Export failed (${res.status})`);
      }
      const blob = await res.blob();
      if (genRef.current !== myGen || !mountedRef.current) return;
      const disposition = res.headers.get('Content-Disposition') || '';
      const match = disposition.match(/filename="?([^"]+)"?/);
      const filename = match ? match[1] : 'reviewer-candidates.xlsx';
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) {
      if (genRef.current === myGen && mountedRef.current) setExportError(e.message);
    } finally {
      if (exportingRef.current === myGen) {
        exportingRef.current = null;
        if (genRef.current === myGen && mountedRef.current) setExporting(false);
      }
    }
  }, [
    displayCandidates,
    selected,
    requestId,
    exportingRef,
    genRef,
    mountedRef,
    setExporting,
    setExportError,
  ]);

  return { exportSelected };
}
