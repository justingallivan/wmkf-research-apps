/**
 * Which J27 request page layout a deployment offers
 * (docs/plans/WORKBENCH_REQUEST_LAYOUT_V2_PLAN_2026-12-11.md, "The switch").
 *
 * `WORKBENCH_REQUEST_LAYOUT`, non-secret, server-only, read in the request page's
 * getServerSideProps:
 *   unset / `off`  today's layout (v1) for everyone
 *   `testers`      superusers can switch between v1 and v2 per browser; everyone else v1
 *   `on`           v2 for everyone
 * Any other value is `off`, so a typo never shows an unfinished layout to PDs.
 */
export const REQUEST_LAYOUT_MODES = Object.freeze(['off', 'testers', 'on']);

export function requestLayoutMode(env = process.env) {
  const value = typeof env.WORKBENCH_REQUEST_LAYOUT === 'string' ? env.WORKBENCH_REQUEST_LAYOUT.trim() : '';
  return REQUEST_LAYOUT_MODES.includes(value) ? value : 'off';
}
