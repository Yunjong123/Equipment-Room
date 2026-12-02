import { test, expect, type Page } from '@playwright/test';

async function signIn(page: Page, email: string) {
  await page.goto('/');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill('DemoRoom2026!');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Equipment', exact: true })).toBeVisible();
}

test('a failed reservation request keeps entered text', async ({ page }) => {
  await signIn(page, 'jordan@example.com');
  await page.goto('/');
  // CAM-02 is unreserved in the initial demo and is not changed by the other browser test.
  await page.getByLabel('Search', { exact: true }).fill('CAM-02');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByRole('link', { name: 'View Mirrorless camera kit, CAM-02' }).click();
  await page.getByLabel('What is it for?').fill('Keep this draft after a network failure');
  await page.route('**/api/bookings', (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({
            error: { code: 'TEST_FAILURE', message: 'Temporary test failure.' },
          }),
        })
      : route.continue(),
  );
  await page.getByRole('button', { name: 'Reserve equipment', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Temporary test failure.');
  await expect(page.getByLabel('What is it for?')).toHaveValue(
    'Keep this draft after a network failure',
  );
});

test('the catalog fits a narrow viewport without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'jordan@example.com');
  const size = await page.evaluate(() => ({
    page: document.documentElement.scrollWidth,
    viewport: window.innerWidth,
  }));
  expect(size.page).toBeLessThanOrEqual(size.viewport);
  await expect(page.getByRole('heading', { name: 'Equipment', exact: true })).toBeVisible();
});

async function createTestEquipment(page: Page) {
  const sessionResponse = await page.request.get('/api/auth/session');
  expect(sessionResponse.ok()).toBeTruthy();
  const session = await sessionResponse.json();
  const tag = `REG-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const payload = {
    assetTag: tag,
    name: `Regression camera ${tag}`,
    category: 'camera',
    description: 'Original description',
    location: 'Test desk',
    condition: 'ready',
    conditionNotes: '',
  };
  const response = await page.request.post('/api/equipment', {
    headers: { 'X-CSRF-Token': session.csrfToken },
    data: payload,
  });
  expect(response.status()).toBe(201);
  const { id } = await response.json();
  return { id: id as string, payload, csrfToken: session.csrfToken as string };
}

test('an expired cookie opens sign-in without discarding the reservation draft', async ({
  page,
}) => {
  await signIn(page, 'casey@example.com');
  const item = await createTestEquipment(page);
  await page.context().clearCookies();
  await signIn(page, 'jordan@example.com');
  await page.goto(`/equipment/${item.id}`);
  await page.getByLabel('What is it for?').fill('Keep this purpose while signing in again');
  await page.context().clearCookies();
  const rejected = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/bookings') && response.request().method() === 'POST',
  );
  await page.getByRole('button', { name: 'Reserve equipment', exact: true }).click();
  expect((await rejected).status()).toBe(403);
  const dialog = page.getByRole('dialog', { name: 'Sign in again' });
  await expect(dialog).toBeVisible();
  await expect(page.getByLabel('What is it for?')).toHaveValue(
    'Keep this purpose while signing in again',
  );
  await dialog.getByLabel('Email', { exact: true }).fill('jordan@example.com');
  await dialog.getByLabel('Password', { exact: true }).fill('DemoRoom2026!');
  await dialog.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(dialog).not.toBeVisible();
  await expect(page.getByLabel('What is it for?')).toHaveValue(
    'Keep this purpose while signing in again',
  );
  await page.getByRole('button', { name: 'Reserve equipment', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Reservation', exact: true })).toBeVisible();
  await expect(page.locator('.facts')).toContainText('Keep this purpose while signing in again');
});
