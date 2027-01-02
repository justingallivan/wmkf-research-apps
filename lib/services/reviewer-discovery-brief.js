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
    'Discuss the reviewer search with the program director. Return only JSON with two string fields: message and draft. Use plain text without Markdown.',
    'In message, briefly interpret the proposal or respond directly to the latest reply. On the first turn ask one useful question about scope. Never mention empty inputs. Do not repeat the brief.',
    'In draft, give the entire current search brief in under 100 words. Only draft goes to discovery. Incorporate the latest guidance while retaining earlier priorities unless changed.',
    'Prioritize basic science and broad transferable expertise including adjacent fields. Use at most three themes. Avoid slots, ratings, narrow requirements, names and identifying details.',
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
