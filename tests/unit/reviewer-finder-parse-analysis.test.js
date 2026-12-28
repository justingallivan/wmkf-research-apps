/**
 * Coverage for parseAnalysisResponse markdown-decoration tolerance.
 *
 * Reviewer Finder hit "Found 0 suggestions, 11 queries" in prod 2026-05-27
 * after the model resolver started returning concrete sonnet-4-6, which
 * emits reviewer headers with markdown bold + numbering. The parser used
 * to split on bare `REVIEWER:` only. These cases lock in the tolerant
 * regex shape.
 */

import { parseAnalysisResponse, sanitizeReviewerSuggestions } from '../../shared/config/prompts/reviewer-finder';

const PROPOSAL_METADATA = `## PART 1: PROPOSAL METADATA

TITLE: Example proposal
PRINCIPAL_INVESTIGATOR: Dr. Foo
AUTHOR_INSTITUTION: ExampleU
PRIMARY_RESEARCH_AREA: Cell biology
KEYWORDS: term1, term2

---
`;

const PART_3 = `
---

## PART 3: DATABASE SEARCH QUERIES

PUBMED_QUERIES:
1. cell signaling query
2. apoptosis query
`;

describe('parseAnalysisResponse — reviewer block tolerance', () => {
  test('plain REVIEWER: header (legacy format)', () => {
    const response = `${PROPOSAL_METADATA}
## PART 2: REVIEWER SUGGESTIONS

REVIEWER:
NAME: Dr. Alice Smith
INSTITUTION: Stanford
EXPERTISE: signaling, biochemistry
SENIORITY: Senior
REASONING: Known expert in the field.
POTENTIAL_CONCERNS: None identified
SOURCE: Known expert
${PART_3}`;

    const result = parseAnalysisResponse(response);
    expect(result.reviewerSuggestions).toHaveLength(1);
    expect(result.reviewerSuggestions[0].name).toBe('Dr. Alice Smith');
    expect(result.reviewerSuggestions[0].suggestedInstitution).toBe('Stanford');
    expect(result.reviewerSuggestions[0].expertiseAreas).toEqual(['signaling', 'biochemistry']);
  });

  test('**REVIEWER:** markdown-bold header', () => {
    const response = `${PROPOSAL_METADATA}
## PART 2: REVIEWER SUGGESTIONS

**REVIEWER:**
**NAME:** Dr. Bob Jones
**INSTITUTION:** MIT
**EXPERTISE:** chemistry, kinetics
**SENIORITY:** Mid-career
**REASONING:** Cited in proposal.
**POTENTIAL_CONCERNS:** None identified
**SOURCE:** Mentioned in proposal
${PART_3}`;

    const result = parseAnalysisResponse(response);
    expect(result.reviewerSuggestions).toHaveLength(1);
    expect(result.reviewerSuggestions[0].name).toBe('Dr. Bob Jones');
    expect(result.reviewerSuggestions[0].suggestedInstitution).toBe('MIT');
    expect(result.reviewerSuggestions[0].source).toBe('Mentioned in proposal');
  });

  test('**REVIEWER 1:** numbered + bold header', () => {
    const response = `${PROPOSAL_METADATA}
## PART 2: REVIEWER SUGGESTIONS

**REVIEWER 1:**
NAME: Dr. Carol Davis
INSTITUTION: UCSF
EXPERTISE: structural biology
SENIORITY: Senior
REASONING: Field leader.
POTENTIAL_CONCERNS: None
SOURCE: Field leader

**REVIEWER 2:**
NAME: Dr. Dan Edwards
INSTITUTION: Yale
EXPERTISE: genetics
SENIORITY: Early-career
REASONING: Rising star.
POTENTIAL_CONCERNS: None
SOURCE: Known expert
${PART_3}`;

    const result = parseAnalysisResponse(response);
    expect(result.reviewerSuggestions).toHaveLength(2);
    expect(result.reviewerSuggestions[0].name).toBe('Dr. Carol Davis');
    expect(result.reviewerSuggestions[1].name).toBe('Dr. Dan Edwards');
  });

  test('### REVIEWER 1 heading style (no colon, no bold)', () => {
    const response = `${PROPOSAL_METADATA}
## PART 2: REVIEWER SUGGESTIONS

### REVIEWER 1
NAME: Dr. Eve Foster
INSTITUTION: Princeton
EXPERTISE: immunology
SENIORITY: Senior
REASONING: Sole expert in subfield.
POTENTIAL_CONCERNS: None
SOURCE: Known expert
${PART_3}`;

    const result = parseAnalysisResponse(response);
    expect(result.reviewerSuggestions).toHaveLength(1);
    expect(result.reviewerSuggestions[0].name).toBe('Dr. Eve Foster');
  });

  test('list-marker `- REVIEWER:` variant', () => {
    const response = `${PROPOSAL_METADATA}
## PART 2: REVIEWER SUGGESTIONS

- REVIEWER:
  NAME: Dr. Fred Gold
  INSTITUTION: Harvard
  EXPERTISE: neuroscience
  SENIORITY: Senior
  REASONING: Senior expert.
  POTENTIAL_CONCERNS: None
  SOURCE: Known expert
${PART_3}`;

    const result = parseAnalysisResponse(response);
    expect(result.reviewerSuggestions).toHaveLength(1);
    expect(result.reviewerSuggestions[0].name).toBe('Dr. Fred Gold');
  });

  test('numbered list marker `1. REVIEWER:` variant', () => {
    const response = `${PROPOSAL_METADATA}
## PART 2: REVIEWER SUGGESTIONS

1. REVIEWER:
NAME: Dr. Henry Iverson
INSTITUTION: Berkeley
EXPERTISE: spectroscopy
SENIORITY: Senior
REASONING: Long-time expert.
POTENTIAL_CONCERNS: None
SOURCE: Field leader
${PART_3}`;

    const result = parseAnalysisResponse(response);
    expect(result.reviewerSuggestions).toHaveLength(1);
    expect(result.reviewerSuggestions[0].name).toBe('Dr. Henry Iverson');
  });

  test('REASONING line that starts with "REVIEWER" does NOT split block', () => {
    const response = `${PROPOSAL_METADATA}
## PART 2: REVIEWER SUGGESTIONS

**REVIEWER 1:**
NAME: Dr. Ida Jefferson
INSTITUTION: Duke
EXPERTISE: virology
SENIORITY: Senior
REASONING: Reviewer is especially qualified because her work overlaps the proposal's central method.
POTENTIAL_CONCERNS: None
SOURCE: Known expert
${PART_3}`;

    const result = parseAnalysisResponse(response);
    expect(result.reviewerSuggestions).toHaveLength(1);
    expect(result.reviewerSuggestions[0].name).toBe('Dr. Ida Jefferson');
    expect(result.reviewerSuggestions[0].reasoning).toMatch(/Reviewer is especially qualified/);
  });

  test('header with trailing whitespace still matches', () => {
    const response = `${PROPOSAL_METADATA}
## PART 2: REVIEWER SUGGESTIONS

**REVIEWER 1:**   \t
NAME: Dr. Jack Klein
INSTITUTION: Columbia
EXPERTISE: oncology
SENIORITY: Mid-career
REASONING: Direct topical overlap.
POTENTIAL_CONCERNS: None
SOURCE: Known expert
${PART_3}`;

    const result = parseAnalysisResponse(response);
    expect(result.reviewerSuggestions).toHaveLength(1);
    expect(result.reviewerSuggestions[0].name).toBe('Dr. Jack Klein');
  });

  test('search queries are no longer parsed, even if a model emits them (removed S253)', () => {
    const response = `${PROPOSAL_METADATA}
## PART 2: REVIEWER SUGGESTIONS

**REVIEWER 1:**
NAME: Dr. Grace Hall
INSTITUTION: Caltech
EXPERTISE: chemistry
SENIORITY: Senior
REASONING: Expert.
POTENTIAL_CONCERNS: None
SOURCE: Known expert
${PART_3}`;

    const result = parseAnalysisResponse(response);
    expect(result.reviewerSuggestions).toHaveLength(1);
    // PART 3 removed S253 — the parser no longer extracts query lines; shape stays empty.
    expect(result.searchQueries.pubmed).toEqual([]);
  });
});

describe('parseAnalysisResponse — POTENTIAL_CONCERNS retired (Chunk 2b, S254)', () => {
  // The field was retired: the prompt no longer asks for it and the parser no
  // longer extracts it. A lingering emission (e.g. a not-yet-reseeded prod row
  // in the deploy→reseed window, or a per-user prompt override) must cleanly
  // TERMINATE reasoning and be dropped — never bleed into the rendered REASONING.
  test('a lingering POTENTIAL_CONCERNS line is dropped, not folded into reasoning', () => {
    const response = `${PROPOSAL_METADATA}
## PART 2: REVIEWER SUGGESTIONS

REVIEWER:
NAME: Dr. Taekjip Ha
INSTITUTION: Harvard Medical School
EXPERTISE: single-molecule biophysics
SENIORITY: Senior
REASONING: Leading single-molecule biophysicist.
POTENTIAL_CONCERNS: Former Johns Hopkins faculty — shared institution with the PI.
SOURCE: Known expert
${PART_3}`;
    const r = parseAnalysisResponse(response);
    const reviewer = r.reviewerSuggestions[0];
    // No advisory field is produced.
    expect(reviewer.potentialConcerns).toBeUndefined();
    // Reasoning is clean — the POTENTIAL_CONCERNS line did not bleed in.
    expect(reviewer.reasoning).toBe('Leading single-molecule biophysicist.');
    expect(reviewer.reasoning).not.toMatch(/Johns Hopkins/);
    expect(reviewer.reasoning).not.toMatch(/POTENTIAL_CONCERNS/i);
    expect(reviewer.source).toBe('Known expert');
  });

  test('a reviewer block with no POTENTIAL_CONCERNS line (post-reseed shape) parses cleanly', () => {
    const response = `${PROPOSAL_METADATA}
## PART 2: REVIEWER SUGGESTIONS

REVIEWER:
NAME: Dr. Alice Smith
INSTITUTION: Stanford
EXPERTISE: signaling
SENIORITY: Senior
REASONING: Known expert.
SOURCE: Known expert
${PART_3}`;
    const r = parseAnalysisResponse(response);
    const reviewer = r.reviewerSuggestions[0];
    expect(reviewer.reasoning).toBe('Known expert.');
    expect(reviewer.source).toBe('Known expert');
    expect(reviewer.potentialConcerns).toBeUndefined();
  });
});

test('pilot parses valid areas independently and keeps full notes and ambiguous corrections', () => {
  const raw = `EXPERTISE_NEEDED: Radar | Essential | Can radar resolve the layers?
EXPERTISE_NEEDED: radar | Important | Duplicate
EXPERTISE_NEEDED: Ice | Optional | Bad
EXPERTISE_NEEDED: Ice | Important | Extra | field
REVIEWER:
NAME: Dr. Lee
REASONING: Evaluates the ice model. I am not confident about the name or affiliation here.
SOURCE: References
I'm unsure of the name given for this entry. Please drop any entry you cannot verify.`;
  expect(parseAnalysisResponse(raw).proposalInfo.expertiseNeeded).toBeUndefined();
  const { sanitizedResult: result } = sanitizeReviewerSuggestions(parseAnalysisResponse(raw, { pilot: true }));
  expect(result.proposalInfo.expertiseNeeded).toEqual([{ label: 'Radar', priority: 'Essential', question: 'Can radar resolve the layers?' }]);
  expect(result.searchWarnings).toContain("After the entry for Dr. Lee: I'm unsure of the name given for this entry. Please drop any entry you cannot verify.");
  expect(result.reviewerSuggestions).toEqual([{ name: 'Dr. Lee', source: 'References',
    reasoning: 'Evaluates the ice model. I am not confident about the name or affiliation here.' }]);
});

test.each([
  'Correction: the last entry above is invalid and should be disregarded.',
  'Correction: this entry should be disregarded.',
  '**Correction:** the entry above is invalid.',
  '- **Correction**: please disregard the entry above.',
  'Retraction: this entry is withdrawn.',
  'Correction: the entry above is not usable, so please disregard it.',
  "I should correct the entry above: I can't confirm this person exists, so I'm removing it.",
])('withdraws only the immediately preceding block without a separate field — %s', correction => {
  const parsed = parseAnalysisResponse(`REVIEWER:
NAME: Ada Lee
REASONING: Evaluates the data.
SOURCE: References
${correction}
REVIEWER:
NAME: Anna Lee
REASONING: Evaluates the method.
SOURCE: References`, { pilot: true });
  expect(sanitizeReviewerSuggestions(parsed).sanitizedResult.reviewerSuggestions.map(r => r.name)).toEqual(['Anna Lee']);
});

test('identical local caveats retain their positions while a general postscript stays separate', () => {
  const local = 'Check the affiliation for this entry.';
  const general = 'Please verify both Lee and Wu against the exclusions.';
  const raw = ['Lee', 'Wu', 'Kim'].map(name =>
    `REVIEWER:\nNAME: ${name}\nSOURCE: References\n${name === 'Kim' ? general : local}`
  ).join('\n');
  const result = parseAnalysisResponse(raw, { pilot: true });
  expect(result.searchWarnings).toEqual([`After the entry for Lee: ${local}`, `After the entry for Wu: ${local}`, general]);
  expect(result.reviewerSuggestions.every(r => !r.withdrawn)).toBe(true);
  expect(parseAnalysisResponse(raw).searchWarnings).toBeUndefined();
});

test('a formatted correction that explicitly preserves an entry stays advisory', () => {
  const parsed = parseAnalysisResponse('REVIEWER:\nNAME: Lee\nSOURCE: References\n**Correction:** this entry should not be disregarded.', { pilot: true });
  expect(parsed.reviewerSuggestions[0].withdrawn).toBeUndefined();
  expect(parsed.searchWarnings[0]).toMatch(/After the entry for Lee/);
});
