// Small things a visitor notices: wording, alignment, spacing and photos that jump. Each one was a real bug.
import { test, expect } from '@playwright/test';
import { watchForProblems, isPhoneSize } from './helpers.mjs';

const REAL = 'http://127.0.0.1:4401/';

test('one matching project says "1 project", in both languages', async ({ page }) => {
  await page.goto('./');
  await page.locator('[data-type="kitchens"]').click();
  await expect(page.locator('.gal-count')).toHaveText('1 project');
  await page.locator('[data-type="woodwork"]').click();
  await expect(page.locator('.gal-count')).toHaveText('2 projects');
  await page.goto('te/');
  await expect(page.locator('[data-type="kitchens"]')).toHaveText('కిచెన్లు');
  await page.locator('[data-type="kitchens"]').click();
  await expect(page.locator('.gal-count')).toHaveText('1 ప్రాజెక్ట్');
});

test('the estimator asks for beds in beds, and shows the estimate again after Back', async ({ page }) => {
  await page.goto(`${REAL}pricing/`);
  const form = page.locator('#estimator');
  const bed = form.locator('#est-svc option', { hasText: /bed/i });
  await form.locator('#est-svc').selectOption(await bed.first().getAttribute('value'));
  const size = form.getByLabel('How many beds?');
  await expect(size).toHaveAttribute('placeholder', 'For example 2');
  await expect(form.locator('#est-out')).toHaveText('Enter how many to see an estimate');
  await size.fill('1');
  await expect(form.locator('#est-wa')).toHaveAttribute('href', /1%20bed%2C/);
  await size.fill('2');
  await expect(form.locator('#est-wa')).toHaveAttribute('href', /2%20beds%2C/);
  await page.goto(`${REAL}contact/`);
  await page.goBack();
  // Whatever the browser put back in the form, the question and the answer belong to it.
  await expect.poll(() => page.evaluate(() => {
    const rates = JSON.parse(document.getElementById('rates-data').textContent).services;
    const service = rates[Number(document.getElementById('est-svc').value)];
    const typed = document.getElementById('est-qty').value !== '';
    return document.getElementById('est-qty-label').textContent === service.ask && (document.getElementById('est-out').textContent !== service.start) === typed;
  })).toBe(true);
});

test('the pricing page promises past costs only when it lists them', async ({ page }) => {
  for (const url of ['pricing/', `${REAL}pricing/`]) {
    await page.goto(url);
    const listed = await page.locator('table.past').count();
    const intro = await page.locator('.page-head p').textContent();
    expect(intro.includes('past projects'), url).toBe(listed > 0);
  }
});

test('icons line up with their words in the footer and the "All projects" links', async ({ page }) => {
  await page.goto('project/1/');
  const off = await page.locator('.foot-contact a, .foot-contact span, .crumb a, .back-all a').evaluateAll((links) => links.map((a) => {
    const icon = a.querySelector('svg').getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(a.lastChild);
    const words = range.getBoundingClientRect();
    return Math.abs((icon.top + icon.bottom) / 2 - (words.top + words.bottom) / 2);
  }));
  expect(off.length).toBeGreaterThan(4);
  expect(Math.max(...off)).toBeLessThan(3);
});

test('review and price boxes leave space under their headings', async ({ page }) => {
  await page.goto('project/1/');
  const gaps = await page.evaluate(() => ['#ch-review', '#ch-price'].map((id) => {
    const h = document.querySelector(`${id} h2`);
    return h.nextElementSibling.getBoundingClientRect().top - h.getBoundingClientRect().bottom;
  }));
  for (const gap of gaps) expect(gap).toBeGreaterThan(8);
});

test('dragging the before/after line past the photo reaches the end', async ({ page }, testInfo) => {
  test.skip(!testInfo.project.name.startsWith('laptop'), 'mouse only');
  await page.goto('project/1/');
  const frame = page.locator('.ba-frame').first();
  await frame.scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  const box = await frame.boundingBox();
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 60, y);
  await page.mouse.move(box.x + box.width + 40, y);
  await expect(page.locator('.ba-range').first()).toHaveValue('100');
  await page.mouse.up();
  await page.mouse.move(box.x + 20, y);
  await expect(page.locator('.ba-range').first()).toHaveValue('100');
});

test('a photo opens at its full size at once, and the biggest file is not downloaded for nothing', async ({ page }) => {
  const problems = watchForProblems(page);
  await page.goto('./');
  const tile = page.locator('#project-10 a.tile').first();
  const biggest = await tile.getAttribute('data-l');
  const asked = [];
  page.on('request', (r) => asked.push(new URL(r.url()).pathname));
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await page.route('**/project/10/photos.json', async (route) => { await held; await route.continue(); });
  await tile.click();
  const img = page.locator('.viewer .v-img');
  await expect.poll(() => img.evaluate((el) => el.naturalWidth)).toBeGreaterThan(0);
  const first = await img.boundingBox();
  expect(asked).not.toContain(biggest);
  release();
  await expect(page.locator('.viewer .v-title')).toContainText('1 / 6');
  await page.waitForTimeout(500);
  const later = await img.boundingBox();
  expect(Math.abs(later.width - first.width)).toBeLessThan(2);
  expect(problems).toEqual([]);
});

test('Telugu pages show the city, areas and hours in Telugu, and describe themselves in Telugu', async ({ page }) => {
  for (const path of ['te/', 'te/pricing/', 'te/contact/', 'te/materials/']) {
    await page.goto(`${REAL}${path}`);
    const description = await page.locator('meta[name="description"]').getAttribute('content');
    expect(description, path).toMatch(/[\u0C00-\u0C7F]/);
    expect(description, path).not.toMatch(/Serving|Rates|materials|Open all/);
    const foot = await page.locator('.foot-contact span').allTextContents();
    for (const text of foot) expect(text, path).toMatch(/[\u0C00-\u0C7F]/);
  }
  await page.goto(`${REAL}te/contact/`);
  for (const text of await page.locator('.facts dd').allTextContents()) expect(text).toMatch(/[\u0C00-\u0C7F]/);
});

test('the keyboard focus ring on the gallery buttons is not cut off', async ({ page }, testInfo) => {
  test.skip(isPhoneSize(page), 'keyboard only');
  await page.goto('./');
  const room = await page.evaluate(() => document.querySelector('.chip').getBoundingClientRect().top - document.querySelector('.filters').getBoundingClientRect().top);
  expect(room).toBeGreaterThanOrEqual(5);
});
