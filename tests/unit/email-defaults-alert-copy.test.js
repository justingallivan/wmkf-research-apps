/**
 * @jest-environment node
 */

jest.mock('../../lib/services/settings-service.js', () => ({ getSettingStrict: jest.fn() }));
jest.mock('../../lib/services/notification-service.js', () => ({
  __esModule: true,
  default: { notify: jest.fn() },
}));

const ENV_KEYS = ['DYNAMICS_URL', 'DYNAMICS_SANDBOX_URL', 'VERCEL_ENV'];
const savedEnv = {};

beforeEach(() => {
  for (const k of ENV_KEYS) { savedEnv[k] = process.env[k]; delete process.env[k]; }
  jest.clearAllMocks();
});
afterEach(() => {
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k]; else process.env[k] = savedEnv[k];
  }
});

describe('email default misconfiguration alert copy', () => {
  test('a blank default names the email, the Dataverse it was read from, and where to fix it', async () => {
    process.env.VERCEL_ENV = 'preview';
    process.env.DYNAMICS_SANDBOX_URL = 'https://orgd9e66399.crm.dynamics.com';
    process.env.DYNAMICS_URL = 'https://wmkf.crm.dynamics.com';
    const { getSettingStrict } = await import('../../lib/services/settings-service.js');
    const NotificationService = (await import('../../lib/services/notification-service.js')).default;
    const { readRequiredEmailDefaults } = await import('../../lib/services/email-defaults.js');
    getSettingStrict.mockResolvedValue({ found: false, value: null });

    const result = await readRequiredEmailDefaults(['email.reviewer_withdraw.body'], {
      source: 'review-manager/withdraw-sufficient:preview',
    });

    expect(result.failures).toEqual([{ key: 'email.reviewer_withdraw.body', reason: 'blank' }]);
    const alert = NotificationService.notify.mock.calls[0][0];
    expect(alert.title).toBe('Email default is empty');
    expect(alert.message).toBe(
      'The "Reviewer withdraw-sufficient body" default (email.reviewer_withdraw.body) is empty in the '
      + 'sandbox Dataverse settings (read by the preview deployment), so this email was not sent. '
      + 'Fill it in under Admin → Workflows → Messages & policies → Workflow email defaults on that deployment '
      + 'so emails of this kind can go out again.',
    );
    expect(alert.metadata).toEqual(expect.objectContaining({
      key: 'email.reviewer_withdraw.body',
      reason: 'blank',
      dataverseTarget: 'sandbox',
      deployment: 'preview',
    }));
    expect(alert.autoResolveKey).toBe('email-default-misconfigured:email.reviewer_withdraw.body');
  });

  test('an unreadable default says the read failed rather than that the text is empty', async () => {
    process.env.VERCEL_ENV = 'production';
    process.env.DYNAMICS_URL = 'https://wmkf.crm.dynamics.com';
    const { describeMisconfiguredDefault } = await import('../../lib/services/email-defaults.js');

    const copy = describeMisconfiguredDefault({
      key: 'email.reviewer_withdraw.subject',
      reason: 'unavailable',
      error: new Error('timeout'),
    });

    expect(copy.title).toBe('Email default could not be read');
    expect(copy.message).toContain('could not be read from the production Dataverse settings (read by the production deployment) (timeout)');
    expect(copy.message).toContain('"Reviewer withdraw-sufficient subject"');
  });
});
