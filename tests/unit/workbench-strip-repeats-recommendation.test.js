/** Critique 2026-12-11: beside the recommendation card the strip hides only what the card repeats. */
import { stripRepeatsRecommendation } from '../../shared/components/workbench/J27StageStrip';

const view = (over = {}) => ({
  chip: { kind: 'recommendation', label: 'Triage: Feasibility', tone: 'out' },
  band: null, headline: { kind: 'waiting', tone: 'muted', text: 'Waiting for the next meeting', sentence: 'Waiting for the next meeting' },
  tags: [], lines: ['Recommended Dec 11'], ...over,
});

test('repeats: waiting for the next meeting, the viewer\'s own recommend step, or nothing', () => {
  expect(stripRepeatsRecommendation(view())).toBe(true);
  expect(stripRepeatsRecommendation(view({ headline: { kind: 'owed', key: 'recommend', tone: 'mine' }, lines: [] }))).toBe(true);
  expect(stripRepeatsRecommendation(view({ headline: null }))).toBe(true);
  expect(stripRepeatsRecommendation(view(), { basis: 'partial' })).toBe(true);
});

test('keeps the strip whenever it says something the card does not', () => {
  expect(stripRepeatsRecommendation(null)).toBe(false);
  expect(stripRepeatsRecommendation(view({ band: 'Bubble' }))).toBe(false);
  expect(stripRepeatsRecommendation(view({ chip: { kind: 'band', label: 'Bubble', tone: 'work' } }))).toBe(false);
  expect(stripRepeatsRecommendation(view({ tags: [{ tone: 'mine', text: 'Review integrity' }] }))).toBe(false);
  expect(stripRepeatsRecommendation(view(), { blockers: ['no-lead'] })).toBe(false);
  expect(stripRepeatsRecommendation(view(), { basis: 'degraded' })).toBe(false);
  expect(stripRepeatsRecommendation(view({ lines: ['Recommended Dec 11', 'Recommendation changed since placed'] }))).toBe(false);
  expect(stripRepeatsRecommendation(view({ lines: ['Previous lead: Save for now, Dec 2'] }))).toBe(false);
  // Someone else owes it, or it cannot be done here: the strip names who and why.
  expect(stripRepeatsRecommendation(view({ headline: { kind: 'owed', key: 'recommend', tone: 'muted' } }))).toBe(false);
  expect(stripRepeatsRecommendation(view({ headline: { kind: 'owed', key: 'recommend', tone: 'help' } }))).toBe(false);
  expect(stripRepeatsRecommendation(view({ headline: { kind: 'owed', key: 'review-integrity', tone: 'mine' } }))).toBe(false);
  expect(stripRepeatsRecommendation(view({ headline: { kind: 'cannot-tell', tone: 'muted', text: 'Cannot tell: status' } }))).toBe(false);
  expect(stripRepeatsRecommendation(view({ headline: { kind: 'waiting', tone: 'muted', text: 'Waiting for the Chairs’ decision' } }))).toBe(false);
});
