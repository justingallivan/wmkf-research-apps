const { test, expect } = require('@playwright/test');

test('personal feedback reader works without a staff session on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.route('**/api/external/proposal-list/feedback/**', route => {
    if (route.request().url().endsWith('/inactive')) return route.fulfill({ status: 401, body: 'Inactive' });
    return route.fulfill({ json: {
      kind: 'feedback', name: 'Sample Advisor', cycleLabel: 'June 2027',
      items: [{ number: '1001', title: 'Sample proposal', institution: 'Sample University' }],
    } });
  });
  await page.goto('/external/proposal-list/feedback/example');
  await expect(page.getByRole('heading', { name: 'Request for feedback' })).toBeVisible();
  await expect(page.getByText('Sample University', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'View staff PDF' })).toHaveAttribute('href',
    '/api/external/proposal-list/feedback/example?request=1001');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  await page.goto('/external/proposal-list/feedback/inactive');
  await expect(page.getByText(/This link is inactive/)).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(0);
});
