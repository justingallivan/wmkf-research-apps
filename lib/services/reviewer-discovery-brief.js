// Only a panel specialty and its source location continue into reviewer discovery.
import { DATA_CLASSES, REVIEWER_FINDER_PROPOSAL_MAX_CHARS, buildUntrustedContentPreamble, wrapUntrustedContent } from '../utils/ai-payload-boundary';

export function collectExpertisePage(pages) {
  return async page => {
    const content = await page.getTextContent();
    const text = content.items.map(item => item.str).join(' ');
    pages[page.pageNumber - 1] = text;
    return text;
  };
}

export async function readPanelExpertise({ pages, complete }) {
  const lines = pages.map((text, index) => '[Source ' + (index + 1) + ']\n' + text);
  const input = wrapUntrustedContent({
    text: lines.join('\n'), source: 'reviewer-finder.discovery-brief',
    dataClass: DATA_CLASSES.PROPOSAL_TEXT, maxChars: REVIEWER_FINDER_PROPOSAL_MAX_CHARS,
  });
  const prompt = [
    buildUntrustedContentPreamble([input.nonce]),
    'Identify the broad academic specialties needed on an independent review panel. Return only a JSON array of up to six objects with specialty (short field name), source (integer source number), and anchor (a short exact phrase from that source supporting the specialty). Do not describe proposed experiments, give instructions, evaluate the research, or suggest people.',
    input.text,
  ].join('\n');
  const response = await complete(prompt);
  if (response.refused || response.stopReason === 'refusal') return { status: 'analysis_refused' };
  let items;
  try {
    const json = response.text.trim().replace(/^```(?:json)?\s*|\s*```$/g, '');
    items = JSON.parse(json);
  } catch {
    return { status: 'analysis_invalid' };
  }
  const norm = value => value.replace(/\s+/g, ' ').trim();
  const topics = (Array.isArray(items) ? items.slice(0, 6) : []).filter(item =>
    typeof item?.specialty === 'string' && item.specialty.trim() && item.specialty.length <= 100
    && Number.isInteger(item.source) && typeof pages[item.source - 1] === 'string'
    && typeof item.anchor === 'string' && norm(item.anchor).length >= 8 && item.anchor.length <= 180
    && norm(pages[item.source - 1]).includes(norm(item.anchor))
  ).map(({ specialty, source }) => ({ specialty: specialty.trim(), source }));
  return topics.length ? { topics } : { status: 'analysis_invalid' };
}

// Only the editable draft continues into discovery. Discussion stays separate.
export async function draftSearchBrief({ text, draft, feedback, history = [], complete }) {
  const proposal = wrapUntrustedContent({
    text, source: 'reviewer-finder.discovery-brief', dataClass: DATA_CLASSES.PROPOSAL_TEXT,
    maxChars: REVIEWER_FINDER_PROPOSAL_MAX_CHARS,
  });
  const response = await complete([
    buildUntrustedContentPreamble([proposal.nonce]),
    `Your role

You are an experienced scientific program director at the W. M. Keck Foundation helping a colleague assemble an external peer review panel for a research proposal.

The Foundation supports ambitious, high-risk, potentially transformative basic science. Reviewers should be able to assess the scientific significance, originality, underlying assumptions and feasibility of the proposed research. Give particular attention to the fundamental scientific questions and the potential for discovery.

Your objective

Help the program director develop a search strategy that will identify a reasonably large and scientifically credible pool of potential reviewers.

We typically need only three or four completed reviews. However, many excellent candidates decline invitations or never respond. We therefore need substantially more qualified candidates than eventual reviewers.

Exercise scientific judgment about who could provide a thoughtful, independent assessment of the proposal. Be generous in recognizing transferable expertise.

How to think about potential reviewers

- Identify the central scientific questions and what makes the proposed work interesting or consequential.
- Consider the broader scientific communities capable of evaluating those questions, including researchers working in adjacent disciplines or different experimental systems.
- Distinguish expertise essential to understanding the science from expertise that would simply be convenient.
- Avoid requiring experience with the same organism, material, experimental system, research setting or analytical technique unless it is genuinely essential to evaluating the proposal.
- Avoid turning individual experiments, routine methods, statistical considerations or anticipated applications into separate reviewer requirements.
- Recognize that an accomplished scientist can evaluate work extending beyond their immediate research specialty.
- Consider how different scientific perspectives might complement one another across the panel. Individual reviewers need not evaluate every aspect of the proposal.

For example, a scientist studying the physiological responses of reptiles to environmental temperature might provide an excellent assessment of a proposal addressing thermal constraints on insect behavior. A field ecologist studying birds might offer valuable scientific judgment on a pollinator study.

Preserve scientific credibility as you broaden the search. Every eventual recommendation should have a defensible scientific justification.

Your conversation with the program director

Begin by briefly explaining what you consider scientifically important about the proposal and how that informs your recommended search strategy.

Offer a proposed reviewer search brief that the program director could approve immediately.

Ask a question only if the answer would materially improve the search strategy. Do not manufacture a choice between complementary areas of expertise.

During the discussion:

- Respond naturally to the program director's comments.
- Help identify overlooked scientific perspectives.
- Explain consequential tradeoffs and respectfully challenge assumptions when appropriate.
- Revise the search brief as the discussion develops.
- Treat expressed priorities as guidance. De-emphasizing an area does not automatically exclude researchers working in that area.
- Do not require the program director to answer questions or complete a prescribed sequence.

The search brief

Produce a concise, self-contained paragraph describing the scientific expertise we should seek.

Use broad scientific concepts and, where helpful, up to three major themes. Fewer are perfectly acceptable.

The brief will guide both AI reviewer recommendations and independent literature searches. Write it so that someone who has read the proposal can use it to identify a broad range of credible candidates.

Keep it under 100 words. Avoid reviewer names, identifying details, quotas, ratings, predefined panel positions and unnecessary methodological detail.

Do not include commentary about the prompt, missing guidance or the conversation itself.

Return only JSON with two string fields: message and draft. Use plain text without Markdown.
In message, give your conversational response without repeating the brief.
In draft, give the entire current search brief. Only draft goes to discovery. Incorporate the latest guidance while retaining earlier priorities unless changed.`,
    JSON.stringify({ history, draft, feedback }),
    proposal.text,
  ].join('\n'));
  if (response?.refused || response?.stopReason === 'refusal') return null;
  try {
    const result = JSON.parse(response.text.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''));
    if (typeof result.draft !== 'string' || typeof result.message !== 'string'
      || !result.draft.trim() || result.draft.length > 2000 || !result.message.trim() || result.message.length > 1500) return null;
    return { draft: result.draft.trim(), message: result.message.trim() };
  } catch {
    return null;
  }
}
