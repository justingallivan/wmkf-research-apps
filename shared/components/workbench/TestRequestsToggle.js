/**
 * The one control every staff list uses to show or hide test requests
 * (owner, 2026-12-06: hidden by default, the choice remembered, the same
 * control in the same place on every list). Renders nothing when the list
 * holds no test requests. The choice itself comes from `useShowTestRequests`,
 * held once per page and passed down.
 *
 * @param {{ count: number, shown: boolean, onChange: (next: boolean) => void, disabled?: boolean }} props
 */
export default function TestRequestsToggle({ count, shown, onChange, disabled = false }) {
  if (!count) return null;
  return (
    <button type="button" className="underline hover:text-gray-900 disabled:cursor-not-allowed disabled:no-underline disabled:opacity-60"
      disabled={disabled} onClick={() => onChange(!shown)}>
      {shown ? 'Hide test requests' : `${count} test request${count === 1 ? '' : 's'} hidden`}
    </button>
  );
}

/** Empty-list sentence when every row in view is a hidden test request. */
export const ONLY_HIDDEN_TESTS = 'Only test requests are here, and they are hidden.';
