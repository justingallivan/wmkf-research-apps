# Independent review of the J27 Find contact plan

November 25, 2026 · Claude Fable 5.2 · Claude Code subscription OAuth. Fable reviewed the initial plan text only. Its verdict and findings below precede the revisions in the [current plan](../J27_FIND_CONTACT_OWNERSHIP_PLAN.md).

**Verdict: revise before Preview sign-off.** Building and running on D26 is fine, but the proposed gate cannot support the promotion decision as written. D26 shaped the design, the baseline is not like-for-like, and concurrent holds are asserted rather than tested. I reviewed the plan text only; the starting numbers and linked files were not checked.

## Priority changes

1. **Move the effectiveness claim off D26.** The 13 and 24 targets come from D26's slot-level diagnostic, so "at least 132 of 262" is scored on the data the parser was tuned to. Keep D26 for safety and regression only, and score uplift on a cohort frozen before parser work.
   - *Test:* the cohort manifest hash predates the first parser commit, and there is one sealed run of record. Any code or settings change after labels are joined voids the run.

2. **Gate against the paired baseline, not 122.** The 122 is a cached-page counterfactual, while the new arm fetches live pages. Use the old pipeline from the same run window, which the plan already collects. State the baseline contact-ready count, since "ten additional" currently has no anchor. Say whether parent-domain restoration ships, given §1.1 rejects a parent domain alone.
   - *Test:* the report shows both arms from the same window, with uplift computed with and without the two restoration cases, and the gate passes on the paired figure.

3. **Fix label and evidence provenance.** The labels have no stated as-of date, source, or adjudicator, and new promotions are judged after the system's answer is visible. "Authoritative domain record" and "independently approved" name no source.
   - *Test:* every label carries a source, date, and adjudicator. New promotions are adjudicated by someone blind to which arm produced them. Every decision records a page-byte hash, parser revision, and domain-record source. Labels older than an agreed age are re-verified before scoring.

4. **Test holds concurrently.** The rehearsal covers a coauthor hold, a deceased reviewer, and a staff choice in sequence. It omits identity and CRM-conflict holds, stacked holds, a hold placed mid-enrichment, and the same person on several proposals. "Never overwrite a staff choice" has no stated mechanism.
   - *Test:* a hold-type × timing matrix (before, during, and after enrichment, plus concurrent retries) asserts persisted state after reload. A stale write is rejected by a version check, and clearing email never changes any other hold.

5. **Make release criteria numeric and enforced.** Zero wrong recipients in about 10 new promotions still allows a true error rate near 26% at 95% confidence. Staff confirmation is therefore the real control, yet it is a procedure with a non-numeric exit. Reduced staff work is the stated decision criterion but is not in the gate.
   - *Test:* an invitation cannot be sent for an automated clearance without a recorded confirmation. Removing confirmation requires a pre-set minimum number of confirmed clearances and a maximum correction rate. Staff minutes per slot are compared against a measured baseline. Rollback re-holds slots that were cleared but not yet invited.

## Residual risks

- Even a fresh cohort will be small, so rare wrong-recipient modes such as namesakes and recent moves will first appear in J27.
- Live retrieval varies between runs, so one passing window may not reproduce.
- Institutional pages can themselves be stale or wrong, so correct ownership parsing does not guarantee a current address.
- New staff-review categories may raise workload even if correct primaries increase.
