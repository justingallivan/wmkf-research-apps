/**
 * Ask model PR 2: what an Initial Assessment row (and the request page strip)
 * shows, for one viewer (docs/plans/J27_PD_ASK_MODEL_BUILD_PLAN_2026-12-09.md
 * section 4). Pure. One view per row; the row, the Initial Assessment badge, the
 * "Needs a step" and "Needs attention" filters and the strip all read it, so they
 * cannot disagree (B9, B10).
 *
 * Input: a dashboard row whose `j27.ask` the server derived (PR 1), its
 * `viewerIsLead`, and the response-wide `viewer` (already validated by
 * validJ27Viewer; null when missing or malformed). A row without `ask` (every
 * phase but Initial Assessment) has no view; callers keep today's rules for it.
 *
 * Display only: every write keeps its own server checks.
 */
import { projectJ27Obligation } from '../../lib/services/workbench/j27-obligations';
import { TRIAGE_REASONS } from '../config/triageReasons';
import {
  J27_ASK_BEING_CLOSED_CLAUSE, J27_ASK_BLOCKED_CLAUSE, J27_ASK_CAPABILITY_UNKNOWN, J27_ASK_CAPABILITY_UNKNOWN_SENTENCE,
  J27_ASK_NO_LEAD_CLAUSE, J27_ASK_CANNOT_TELL_LABEL, J27_ASK_HELP_FALLBACK, J27_ASK_HELP_LABEL,
  J27_ASK_OTHER_LABEL, J27_ASK_OTHER_SENTENCE, J27_ASK_OWN_LABEL, J27_ASK_OWN_SENTENCE, J27_ASK_STANDING_LABEL,
  J27_ASK_WAITING_LABEL, J27_BAND_LABEL, J27_BAND_UNKNOWN_LABEL, J27_OUTCOME_LABEL, J27_RECOMMENDATION_LABEL,
} from '../config/j27Labels';

/** The server-derived ask on a row, or null (any phase but Initial Assessment, or an older payload). */
export function askOf(row) {
  const ask = row?.j27?.ask;
  return ask && typeof ask === 'object' && Array.isArray(ask.obligations) && ask.standing ? ask : null;
}

export function reasonLabel(value) {
  if (value == null || value === 'unknown') return null;
  return TRIAGE_REASONS.find((reason) => reason.value === Number(value))?.label ?? null;
}

const DATE_FORMAT = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'America/Los_Angeles' });
/** "Dec 12", or null for a missing or unreadable date. */
export function shortDate(value) {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : DATE_FORMAT.format(date);
}

export function savedLabel(savedAt) {
  const date = shortDate(savedAt);
  return date ? `Saved ${date}` : 'Saved';
}

/** "Save for now", "Triage: Feasibility", or null. */
function recommendationLabel(fact) {
  if (!fact || typeof fact !== 'object') return null;
  const base = J27_RECOMMENDATION_LABEL[fact.value];
  if (!base) return null;
  const reason = fact.value === 'triage' ? reasonLabel(fact.reason) : null;
  return reason ? `${base}: ${reason}` : base;
}

/**
 * Chip colour (owner, 2026-12-09, phase-list plan part B as revised): green when the
 * request is moving on, red when it is out or done, yellow when it needs work or is
 * undecided, grey otherwise. The chip keeps its words, so colour is never the only signal.
 */
export const J27_CHIP_TONE_CLASS = {
  go: 'bg-green-100 text-green-800',
  out: 'bg-rose-100 text-rose-800',
  work: 'bg-yellow-100 text-yellow-900',
  neutral: 'bg-gray-100 text-gray-700',
};
const BAND_TONE = { above: 'go', bubble: 'work', below: 'out' };
const bandTone = (band) => (band && typeof band === 'object' ? BAND_TONE[band.band] || 'neutral' : 'neutral');

/** "Above the line", "Bubble", "Below: Feasibility". */
function bandLabel(band) {
  if (band === 'unknown') return J27_BAND_UNKNOWN_LABEL;
  if (!band || typeof band !== 'object' || !J27_BAND_LABEL[band.band]) return null;
  const reason = band.band === 'below' ? reasonLabel(band.reason) : null;
  return reason ? `${J27_BAND_LABEL[band.band]}: ${reason}` : J27_BAND_LABEL[band.band];
}

/**
 * Each open obligation with what it is to this viewer. With no viewer (a payload
 * without one, or a malformed one) nothing is coloured or counted: the projection
 * is `unknown`, and the badge says it is not current.
 */
export function projectAsk(ask, { viewer, viewerIsLead }) {
  const context = viewer ? { ...viewer, isLead: viewerIsLead === true } : null;
  return ask.obligations.map((obligation) => {
    if (!context) return { obligation, projection: 'unknown', counted: false, capability: null };
    const projected = projectJ27Obligation(obligation, {
      input: ask.capabilityInput || {}, standing: ask.standing, viewer: context,
    });
    return { obligation, ...projected };
  });
}

const live = (p) => !p.obligation.gate && !p.obligation.cannotTell;
// Blocks that hold for this whole site, not one request: the only ones said once
// above the list (a rehearsal request or a close in progress stay on their row).
const SITE_WIDE_REASONS = new Set(['field-not-ready', 'not-admitted', 'no-impersonation']);
const siteWide = (capability) => SITE_WIDE_REASONS.has(capability?.reason);
const MINE = ['owedByMe', 'owedByMeNeedsHelp'];

function helpText(capability) {
  return J27_ASK_HELP_LABEL[capability?.reason] || J27_ASK_HELP_FALLBACK;
}

/**
 * One obligation as a row phrase and a page sentence, with the tone it takes.
 *   tone: 'mine' (amber), 'help' (amber outline), 'muted', 'neutral' (no viewer)
 * `siteBlockSaidOnce`: the list says the site-level block once above it, so the row
 * leaves the clause out.
 */
export function obligationText(projected, { leadName, siteBlockSaidOnce = false } = {}) {
  const { obligation, projection, capability } = projected;
  const key = obligation.key;
  const name = leadName || 'The lead PD';
  const own = J27_ASK_OWN_LABEL[key] || key;
  const other = `${name}: ${J27_ASK_OTHER_LABEL[key] || key}`;
  const otherSentence = `Waiting on ${name} (lead PD) to ${J27_ASK_OTHER_SENTENCE[key] || key}`;
  if (key === 'assign-lead') {
    return { tone: 'muted', text: J27_ASK_OWN_LABEL['assign-lead'], sentence: J27_ASK_OWN_SENTENCE['assign-lead'] };
  }
  if (projection === 'unassigned') {
    // Owed with no lead PD (a closed row's drop reason): keep the step's own name.
    return {
      tone: 'muted', text: `${own} (${J27_ASK_NO_LEAD_CLAUSE})`,
      sentence: `${J27_ASK_OWN_SENTENCE[key] || own}. ${J27_ASK_OWN_SENTENCE['assign-lead']}`,
    };
  }
  if (projection === 'owedByMe') return { tone: 'mine', text: own, sentence: J27_ASK_OWN_SENTENCE[key] || own };
  if (projection === 'owedByMeNeedsHelp' && capability?.cannotTell) {
    // A fact the rule needs could not be read (admission, integrity access): never a definite "no".
    return {
      tone: 'help', text: `${own}: ${J27_ASK_CAPABILITY_UNKNOWN}`,
      sentence: `${J27_ASK_OWN_SENTENCE[key] || own}. Whether it ${J27_ASK_CAPABILITY_UNKNOWN_SENTENCE}.`,
    };
  }
  if (projection === 'owedByMeNeedsHelp') {
    const help = helpText(capability);
    return { tone: 'help', text: `${own}: ${help}`, sentence: `${J27_ASK_OWN_SENTENCE[key] || own}. This ${help}.` };
  }
  if (projection === 'blockedHere') {
    const clause = capability?.reason === 'being-closed' ? J27_ASK_BEING_CLOSED_CLAUSE : J27_ASK_BLOCKED_CLAUSE;
    const mine = projected.viewerIsLead;
    const text = mine ? own : other;
    return {
      tone: 'muted',
      text: siteBlockSaidOnce && siteWide(capability) ? text : `${text} (${clause})`,
      sentence: `${mine ? (J27_ASK_OWN_SENTENCE[key] || own) : otherSentence}. It ${clause}.`,
    };
  }
  if (projection === 'unknown') return { tone: 'neutral', text: own, sentence: J27_ASK_OWN_SENTENCE[key] || own };
  // owedByOther, canActForOther: muted, with the accountable person's name.
  return { tone: 'muted', text: other, sentence: otherSentence };
}

function cannotTellText(key) {
  const what = J27_ASK_CANNOT_TELL_LABEL[key] || key;
  return { tone: 'muted', text: `Cannot tell: ${what}`, sentence: `The ${what} could not be read. Reload to try again.` };
}

/** The chip: where the request stands (ask model 2.1). */
function standingChip(ask) {
  const { standing } = ask;
  const key = standing.key;
  if (key === 'unscored') {
    // Placed by a meeting: the band. Not yet placed: the lead's recommendation.
    if (ask.band && typeof ask.band === 'object' && ask.band.placed) return { kind: 'band', label: bandLabel(ask.band), tone: bandTone(ask.band) };
    if (ask.recommendation === 'unknown') return { kind: 'standing', label: J27_ASK_STANDING_LABEL.unscored, tone: 'neutral' };
    const rec = ask.recommendation && typeof ask.recommendation === 'object' ? ask.recommendation.value : null;
    return {
      kind: 'recommendation',
      label: recommendationLabel(ask.recommendation) || 'No recommendation yet',
      tone: rec === 'save' ? 'go' : rec === 'triage' ? 'out' : 'work',
    };
  }
  if (key === 'not-scored' || key === 'not-recommended') {
    const reason = reasonLabel(ask.dropReason);
    const base = J27_ASK_STANDING_LABEL[key];
    return { kind: 'closed', label: reason ? `${base}: ${reason}` : base, tone: 'out' };
  }
  if (key === 'closed-in-dynamics') return { kind: 'closed', label: standing.phaseIStatusLabel || 'Closed', tone: 'neutral' };
  if (key === 'not-recognised') {
    // Ask model 2.1: the raw value and label, so whoever maintains the status can fix it.
    const raw = standing.phaseIStatusLabel || (standing.phaseIStatus != null ? String(standing.phaseIStatus) : null);
    return { kind: 'cannot-tell', label: raw ? `${J27_ASK_STANDING_LABEL['not-recognised']}: ${raw}` : J27_ASK_STANDING_LABEL['not-recognised'], tone: 'work' };
  }
  if (standing.closed) return { kind: 'closed', label: J27_ASK_STANDING_LABEL[key] || J27_OUTCOME_LABEL[key] || 'Closed', tone: 'out' };
  // Scored, Recommended Invite, Invited: moving on.
  return { kind: 'standing', label: J27_ASK_STANDING_LABEL[key] || key, tone: ['scored', 'recommended-invite', 'invited'].includes(key) ? 'go' : 'neutral' };
}

/** The lead's recommendation with its date, the placed marker and the previous lead (B2). */
function recommendationLines(ask, chip) {
  const lines = [];
  if (ask.standing.closed || !['unscored', 'scored', 'recommended-invite'].includes(ask.standing.key)) return lines;
  const rec = ask.recommendation;
  if (rec && typeof rec === 'object') {
    const label = recommendationLabel(rec);
    const date = shortDate(rec.updatedAt);
    if (label) {
      const named = chip.kind === 'recommendation' && chip.label === label;
      lines.push(named
        ? (date ? `Recommended ${date}` : null)
        : `Lead PD: ${label}${date ? `, ${date}` : ''}`);
    }
  }
  if (ask.band && typeof ask.band === 'object' && ask.band.recommendationChanged === true) {
    lines.push('Recommendation changed since placed');
  }
  const previous = ask.previousLead;
  if (previous && typeof previous === 'object') {
    const label = recommendationLabel(previous);
    const date = shortDate(previous.updatedAt);
    if (label) lines.push(`Previous lead: ${label}${date ? `, ${date}` : ''}`);
  }
  return lines.filter(Boolean);
}

/**
 * The full view of one Initial Assessment row for one viewer, or null for a row
 * without `ask`.
 *
 * @returns {null | {
 *   chip: {kind, label}, band: string|null,
 *   headline: {tone, text, sentence, kind}|null,
 *   tags: Array<{tone, text}>, lines: string[],
 *   counted: boolean, attention: boolean, closedHidden: boolean, siteBlocked: boolean,
 * }}
 */
export function j27AskRowView(row, viewer, { siteBlockSaidOnce = false, keepRepeated = false } = {}) {
  const ask = askOf(row);
  if (!ask) return null;
  const leadName = row.programDirector || null;
  const projected = projectAsk(ask, { viewer, viewerIsLead: row.viewerIsLead })
    .map((p) => ({ ...p, viewerIsLead: row.viewerIsLead === true }));
  const open = projected.filter(live);
  // B6: the viewer's own obligation first, so the badge and the row agree; then the
  // fixed order (recovery first, then the phase's obligations by completing event).
  const headlineProjected = open.find((p) => p.projection === 'owedByMe')
    || open.find((p) => p.projection === 'owedByMeNeedsHelp')
    || open[0] || null;

  const chip = standingChip(ask);
  // Scored shows its band beside it; an unscored row whose placement could not be read
  // says so rather than reading as not yet placed.
  const band = ask.standing.key === 'scored' ? bandLabel(ask.band)
    : (ask.standing.key === 'unscored' && ask.band === 'unknown' ? bandLabel('unknown') : null);
  const bandToneKey = band ? bandTone(ask.band) : null;
  // Owner, 2026-12-09: a yellow "No recommendation yet" chip already says the
  // recommendation is owed, so the row does not repeat it. Kept when it adds
  // something: help or a block here, which the chip cannot show.
  // The request page strip passes `keepRepeated`: it speaks in full sentences.
  const repeatsChip = (p) => !keepRepeated && p.obligation.key === 'recommend' && chip.kind === 'recommendation' && chip.tone === 'work'
    && ['owedByMe', 'owedByOther', 'canActForOther', 'unknown'].includes(p.projection);
  let headline = null;
  if (headlineProjected && repeatsChip(headlineProjected)) {
    headline = null;
  } else if (headlineProjected) {
    headline = { kind: 'owed', key: headlineProjected.obligation.key, ...obligationText(headlineProjected, { leadName, siteBlockSaidOnce }) };
  } else if (ask.group === 'cannot-tell') {
    const unknown = projected.find((p) => p.obligation.cannotTell);
    headline = { kind: 'cannot-tell', ...cannotTellText(unknown ? unknown.obligation.key : 'status') };
  } else if (ask.group === 'waiting') {
    headline = ask.waiting === 'cannot-tell'
      ? { kind: 'cannot-tell', ...cannotTellText('waiting') }
      : { kind: 'waiting', tone: 'muted', text: J27_ASK_WAITING_LABEL[ask.waiting] || null, sentence: J27_ASK_WAITING_LABEL[ask.waiting] || null };
  }

  // Every other open obligation is named as a short tag (D84 (2)); an unreadable one as "Cannot tell".
  const tags = [];
  for (const p of projected) {
    if (headlineProjected && p === headlineProjected) continue;
    if (repeatsChip(p)) continue;
    if (p.obligation.gate) continue;
    if (p.obligation.cannotTell) {
      if (headline?.kind === 'cannot-tell' && headline.text === cannotTellText(p.obligation.key).text) continue;
      tags.push(cannotTellText(p.obligation.key));
    } else {
      const { tone, text } = obligationText(p, { leadName, siteBlockSaidOnce });
      tags.push({ tone, text });
    }
  }

  const keys = new Set(ask.obligations.map((o) => o.key));
  return {
    chip,
    band,
    bandTone: bandToneKey,
    headline,
    tags,
    lines: recommendationLines(ask, chip),
    // B9/B10: counts in the personal badge and lists under "Needs a step".
    counted: projected.some((p) => p.counted),
    // B11: no lead PD, a drop reason owed (or unreadable), anything that cannot be told.
    // Also any obligation, capability or waiting state the row shows as "Cannot tell".
    attention: keys.has('assign-lead') || keys.has('record-drop-reason') || ask.group === 'cannot-tell'
      || ask.standing.key === 'not-recognised' || ask.waiting === 'cannot-tell'
      || projected.some((p) => p.obligation.cannotTell || p.capability?.cannotTell),
    // B14/B15: hidden with "closed hidden" only when closed with nothing open.
    closedHidden: ask.standing.closed === true && ask.group === 'closed',
    // The site cannot record this row's headline (said once above the list when every row agrees).
    siteBlocked: headlineProjected?.projection === 'blockedHere' && siteWide(headlineProjected.capability),
  };
}

/** The viewer's personal Initial Assessment count: distinct requests (ask model 4). */
export function needYouCount(rows, viewer) {
  if (!viewer) return null;
  return (Array.isArray(rows) ? rows : []).filter((row) => j27AskRowView(row, viewer)?.counted).length;
}
