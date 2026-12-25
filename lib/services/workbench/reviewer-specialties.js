/** A stable role belongs to one proposal version. Never recycle removed IDs. */
import { sql } from '@vercel/postgres';
import { ServiceHttpError } from '../service-http-error';

const priorities = ['Essential', 'Important', 'Complementary'];

function check(condition, httpStatus = 400) {
  if (!condition) throw new ServiceHttpError('Invalid or changed specialties', { httpStatus });
}

export async function specialtyVersion({ host, run, request, proposalHash, proposal }) {
  const { rows: [last] } = await sql`
    SELECT revision, areas, next_role FROM reviewer_specialty_history
     WHERE target_host = ${host} AND synthetic_run_id = ${run}
       AND request_id = ${request} AND proposal_hash = ${proposalHash}
     ORDER BY revision DESC LIMIT 1`;
  const areas = last?.areas || proposal.areas;
  return { revision: last?.revision || 0, next: last?.next_role || Math.max(0, ...areas.map(a => a.role)) + 1,
    areas: [...areas].sort((a, b) => priorities.indexOf(a.priority) - priorities.indexOf(b.priority)) };
}

export function editSpecialties(version, input) {
  check(Array.isArray(input) && input.length && input.length <= 40);
  let next = version.next;
  const labels = new Set();
  const roles = new Set();
  const areas = input.map(row => {
    check(typeof row?.label === 'string' && typeof row.question === 'string'
      && priorities.includes(row.priority) && !/[\u0000-\u001f]/.test(row.label + row.question));
    const label = row.label.trim();
    const question = row.question.trim();
    const key = label.toLowerCase();
    check(label && label.length <= 100 && question && question.length <= 800 && !labels.has(key));
    labels.add(key);
    const old = version.areas.find(a => a.role === row.role);
    check(row.role == null || old && !roles.has(old.role));
    const role = old?.role ?? next++;
    roles.add(role);
    const unchanged = old?.label === label && old.question === question;
    return { role, label, question, priority: row.priority,
      version: unchanged ? old.version || 0 : version.revision + 1 };
  });
  return { areas, next };
}

export async function recordSpecialties(scope, input) {
  const { host, run, request, proposalHash, actor, specialties } = scope;
  const { areas, next } = editSpecialties(specialties, input);
  const { rows } = await sql`
    INSERT INTO reviewer_specialty_history
      (target_host, synthetic_run_id, request_id, proposal_hash, revision, areas, next_role, actor_id)
    VALUES (${host}, ${run}, ${request}, ${proposalHash}, ${specialties.revision + 1}, ${JSON.stringify(areas)}::jsonb, ${next}, ${actor})
    ON CONFLICT DO NOTHING RETURNING revision`;
  check(rows.length, 409);
  return { revision: rows[0].revision };
}
