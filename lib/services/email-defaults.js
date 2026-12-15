import { getSettingStrict } from './settings-service.js';
import NotificationService from './notification-service.js';
import { EDITABLE_TEXT_DEFAULTS_BY_KEY } from '../../shared/config/editableTextDefaults.js';
import { classifyDeployment, classifyTarget } from '../dataverse/core/interlock.js';

const EMAIL_DEFAULTS_ADMIN_PATH = 'Admin → Workflows → Messages & policies → Workflow email defaults';

// Plain-language alert copy: which email, which Dataverse the setting was read
// from (a sandbox-backed deployment has its own, often unfilled, settings), and
// where to fix it. Mirrors dataverse-settings-service's URL resolution.
export function describeMisconfiguredDefault({ key, reason, error }) {
  const label = EDITABLE_TEXT_DEFAULTS_BY_KEY[key]?.label || key;
  const dataverseTarget = classifyTarget(process.env.DYNAMICS_SANDBOX_URL || process.env.DYNAMICS_URL || '');
  const deployment = classifyDeployment();
  const where = `the ${dataverseTarget} Dataverse settings (read by the ${deployment} deployment)`;
  if (reason === 'blank') {
    return {
      title: 'Email default is empty',
      message: `The "${label}" default (${key}) is empty in ${where}, so this email was not sent. `
        + `Fill it in under ${EMAIL_DEFAULTS_ADMIN_PATH} on that deployment so emails of this kind can go out again.`,
      dataverseTarget,
      deployment,
    };
  }
  const detail = error ? ` (${String(error.message || error).slice(0, 200)})` : '';
  return {
    title: 'Email default could not be read',
    message: `The "${label}" default (${key}) could not be read from ${where}${detail}, so this email was not sent. `
      + 'Check that this deployment can reach its Dataverse settings.',
    dataverseTarget,
    deployment,
  };
}

async function notifyMisconfiguredDefault({ key, reason, source, error }) {
  try {
    const { title, message, dataverseTarget, deployment } = describeMisconfiguredDefault({ key, reason, error });
    await NotificationService.notify({
      type: 'email_default_misconfigured',
      severity: 'error',
      title,
      message,
      metadata: {
        key,
        reason,
        dataverseTarget,
        deployment,
        error: error ? String(error.message || error).slice(0, 500) : undefined,
      },
      source,
      autoResolveKey: `email-default-misconfigured:${key}`,
      emailAdmins: true,
      category: 'ops',
    });
  } catch (notifyError) {
    console.error('[email-defaults] misconfiguration alert failed:', notifyError.message || notifyError);
  }
}

export async function readRequiredEmailDefaults(keys, { source = 'email-defaults' } = {}) {
  const values = {};
  const failures = [];

  for (const key of keys) {
    try {
      const result = await getSettingStrict(key);
      const value = result?.found ? String(result.value ?? '') : '';
      if (value.trim() === '') {
        failures.push({ key, reason: 'blank' });
        continue;
      }
      values[key] = value;
    } catch (error) {
      failures.push({ key, reason: 'unavailable', error });
    }
  }

  await Promise.all(failures.map((failure) =>
    notifyMisconfiguredDefault({ ...failure, source })
  ));

  return {
    ok: failures.length === 0,
    values,
    failures,
  };
}
