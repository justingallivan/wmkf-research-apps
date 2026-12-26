import { createContext } from 'react';

// Presentation only. Existing role, eligibility and operation checks still apply.
export const CandidateEvaluationContext = createContext(false);

export function evaluationLayoutForRequest(requestId, context) {
  return Boolean(requestId) && context?.requestId === requestId
    && (context.peerReviewPilot === true || (process.env.NODE_ENV === 'development' || process.env.NODE_ENV === 'test')
      && context.isTestRequest === true)
    && context.cycleCode === 'J27' && context.phaseLayout === true;
}
