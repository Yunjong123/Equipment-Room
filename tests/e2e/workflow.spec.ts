import { test, expect, type Page } from '@playwright/test';

async function signIn(page: Page, email: string) {
  await page.goto('/');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill('DemoRoom2026!');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Equipment', exact: true })).toBeVisible();
}

test('member reserves, staff hands over and confirms a return', async ({ browser }) => {
  const staffContext = await browser.newContext();
  const memberContext = await browser.newContext();
  const staff = await staffContext.newPage();
  const member = await memberContext.newPage();
  const tag = `E2E-${Date.now()}`;
  await signIn(staff, 'casey@example.com');
  await staff.getByRole('link', { name: 'Add equipment', exact: true }).click();
  await staff.getByLabel('Asset tag', { exact: true }).fill(tag);
  await staff.getByLabel('Equipment name', { exact: true }).fill(`Workflow camera ${tag}`);
  await staff.getByRole('button', { name: 'Add equipment', exact: true }).click();
  await expect(staff.getByRole('heading', { name: `Workflow camera ${tag}` })).toBeVisible();
  const equipmentUrl = staff.url();
  await signIn(member, 'jordan@example.com');
  await member.goto(equipmentUrl);
  await member.getByLabel('What is it for?').fill('Browser workflow test');
  await member.getByRole('button', { name: 'Reserve equipment', exact: true }).click();
  await expect(member.getByRole('heading', { name: 'Reservation', exact: true })).toBeVisible();
  const bookingUrl = member.url();
  await staff.goto(bookingUrl);
  staff.on('dialog', (dialog) => void dialog.accept());
  await staff.getByRole('button', { name: 'Check out equipment', exact: true }).click();
  await expect(staff.getByRole('button', { name: 'Confirm return', exact: true })).toBeVisible();
  await staff.getByLabel('Desk notes', { exact: true }).fill('All parts accounted for.');
  await staff.getByRole('button', { name: 'Confirm return', exact: true }).click();
  await expect(staff.getByText('This reservation is closed.')).toBeVisible();
  await member.reload();
  await expect(member.locator('.page-heading .badge')).toHaveText('Returned');
  await staffContext.close();
  await memberContext.close();
});

test('staff pages are inaccessible to members', async ({ page }) => {
  await signIn(page, 'taylor@example.com');
  await page.goto('/staff');
  await expect(page.getByRole('heading', { name: 'Staff access is required' })).toBeVisible();
});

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

test('a background refresh cannot attach a new version to an old equipment draft', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await signIn(page, 'casey@example.com');
  const item = await createTestEquipment(page);
  await page.goto(`/staff/equipment/${item.id}/edit`);
  await expect(page.getByLabel('Equipment name', { exact: true })).toHaveValue(item.payload.name);
  await page
    .getByRole('textbox', { name: 'Description', exact: true })
    .fill('My unsaved description');

  const changedName = `Renamed ${item.payload.assetTag}`;
  const update = await page.request.patch(`/api/equipment/${item.id}`, {
    headers: { 'X-CSRF-Token': item.csrfToken },
    data: { ...item.payload, name: changedName, expectedVersion: 1 },
  });
  expect(update.status()).toBe(200);
  // Queries stay fresh for 15 seconds. Refocus only after this query is stale.
  await page.waitForTimeout(15_100);
  const refresh = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/api/equipment/${item.id}`) && response.request().method() === 'GET',
  );
  await page.bringToFront();
  await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
  const refreshed = await (await refresh).json();
  expect(refreshed.equipment.version).toBe(2);
  await expect(page.getByLabel('Equipment name', { exact: true })).toHaveValue(item.payload.name);

  const save = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/api/equipment/${item.id}`) &&
      response.request().method() === 'PATCH',
  );
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  expect((await save).status()).toBe(409);
  await expect(page.getByRole('alert')).toContainText('This record changed in another window.');
  await expect(page.getByRole('textbox', { name: 'Description', exact: true })).toHaveValue(
    'My unsaved description',
  );
  const stored = await page.request.get(`/api/equipment/${item.id}`);
  expect((await stored.json()).equipment.name).toBe(changedName);

  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: 'Reload latest', exact: true }).click();
  await expect(page.getByLabel('Equipment name', { exact: true })).toHaveValue(changedName);
  await page
    .getByRole('textbox', { name: 'Description', exact: true })
    .fill('Saved after an explicit reload');
  const retry = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/api/equipment/${item.id}`) &&
      response.request().method() === 'PATCH',
  );
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  expect((await retry).status()).toBe(200);
});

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
