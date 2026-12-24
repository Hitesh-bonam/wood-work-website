// Whole visits, the way customers really use the website: tapping fast, losing signal, going back and
// forward, turning the phone, and very large text. Runs in every browser on your own website.
import { test, expect } from '@playwright/test';
import { watchForProblems, expectNoSidewaysScroll } from './helpers.mjs';

const REAL = 'http://127.0.0.1:4401/';
const viewer = '.viewer[open]:not(.story)';
const locked = (page) => page.evaluate(() => document.documentElement.classList.contains('noscroll'));
const opened = (page) => page.locator('.viewer[open]');

test('gallery, photo, full project, and Back returns to the same place, ready to use', async ({ page }) => {
  const problems = watchForProblems(page);
  await page.goto('./');
  const tile = page.locator('#project-1 a.tile').first();
  await tile.scrollIntoViewIfNeeded();
  await tile.click();
  await expect(page.locator(viewer)).toBeVisible();
  // Measured with the photo open: the test tool itself may scroll a little while the tile slides in.
  const before = await page.evaluate(() => window.scrollY);
  await page.locator(`${viewer} .v-link`).click();
  await expect(page).toHaveURL(/\/project\/1\/$/);
  await page.goBack();
  await expect(page.locator('.gal-count')).toBeVisible();
  await expect(opened(page)).toHaveCount(0);
  expect(await locked(page)).toBe(false);
  await expect.poll(async () => Math.abs((await page.evaluate(() => window.scrollY)) - before)).toBeLessThan(150);
  expect(problems).toEqual([]);
});

test('tapping "next" very fast ends on the right photo, words and number', async ({ page }) => {
  await page.goto('project/1/');
  await page.locator('main a[data-lb="0"]').click();
  for (let i = 0; i < 25; i++) await page.locator(`${viewer} .v-next`).click();
  await expect(page.locator(`${viewer} .v-title`)).toContainText('4 / 11');
  await expect.poll(() => page.evaluate(() => {
    const p = JSON.parse(document.getElementById('photos-data').textContent)[3];
    const img = document.querySelector('.viewer[open] .v-img');
    return img.alt === p.alt && [p.s, p.l, ...p.v.map((x) => x[0])].includes(new URL(img.src).pathname);
  })).toBe(true);
});

test('double taps, and opening and closing many times, never leave the page stuck', async ({ page }) => {
  await page.goto('./');
  await page.goto('project/1/');
  await page.locator('[data-story]').dblclick();
  await page.waitForTimeout(400);
  await page.keyboard.press('Escape');
  await expect(opened(page)).toHaveCount(0);
  for (let i = 0; i < 4; i++) {
    await page.locator('main a[data-lb="0"]').click();
    await expect(page.locator(viewer)).toBeVisible();
    await page.locator(`${viewer} .v-close`).click();
    await expect(opened(page)).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => Boolean(history.state && history.state.woodworkOverlay))).toBe(false);
  }
  expect(await locked(page)).toBe(false);
  await page.goBack();
  await expect(page).toHaveURL(/woodwork-test\/$/);
});

test('losing the signal: the photo still opens, the story still ends, and it recovers', async ({ page, context }) => {
  await page.goto('./');
  const tile = page.locator('#project-10 a.tile').first();
  await tile.scrollIntoViewIfNeeded();
  await expect.poll(() => tile.locator('img').evaluate((i) => i.naturalWidth)).toBeGreaterThan(0);
  await context.setOffline(true);
  await tile.click();
  await expect.poll(() => page.locator(`${viewer} .v-img`).evaluate((i) => i.naturalWidth)).toBeGreaterThan(0);
  await page.waitForTimeout(400);
  await page.locator(`${viewer} .v-close`).click();
  await context.setOffline(false);
  await tile.click();
  await expect(page.locator(`${viewer} .v-title`)).toContainText('/ 6');
  await page.goto('project/2/');
  await context.setOffline(true);
  await page.locator('[data-story]').click();
  for (let i = 0; i < 3; i++) await page.locator('.story .s-next').click();
  await expect(page.locator('.s-end')).toBeVisible();
  await context.setOffline(false);
});

test('turning the phone while a photo is open keeps the photo and Close on the screen', async ({ page }) => {
  await page.goto('project/1/');
  await page.locator('main a[data-lb="0"]').click();
  for (const size of [{ width: 844, height: 390 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(size);
    await expect.poll(() => page.evaluate(() => {
      const inside = (sel) => { const r = document.querySelector(`.viewer[open] ${sel}`).getBoundingClientRect(); return r.width > 40 && r.left >= -1 && r.top >= -1 && r.right <= innerWidth + 1 && r.bottom <= innerHeight + 1; };
      return inside('.v-img') && inside('.v-close');
    })).toBe(true);
  }
});

test('a link straight to the price shows the price, below the menus', async ({ page }) => {
  await page.goto('project/1/#ch-price');
  await expect.poll(() => page.evaluate(() => {
    const top = document.querySelector('#ch-price h2').getBoundingClientRect().top;
    return top >= document.querySelector('.chap-nav').getBoundingClientRect().bottom - 2 && top < innerHeight;
  })).toBe(true);
});

test('with very large phone text the logo, menus and pages stay whole', async ({ page }) => {
  const { width, height } = page.viewportSize();
  // Also the narrowest tablet, and letters wider than this computer's: every phone and tablet has its own fonts.
  const widths = width >= 600 && width < 1024 ? [width, 768] : [width];
  const wide = '*{font-family:Verdana,"DejaVu Sans","Nirmala UI",sans-serif!important}';
  for (const w of widths) for (const font of ['', wide]) for (const path of ['', 'te/', 'te/pricing/', 'contact/']) {
    await page.setViewportSize({ width: w, height });
    await page.goto(REAL + path);
    await page.addStyleTag({ content: `html{font-size:200%}${font}` });
    if (!font) await expectNoSidewaysScroll(page);
    const cut = await page.evaluate(() => {
      const spills = [...document.querySelectorAll('.tabbar a, .top .mono, .top .bn, .top .bs')].filter((el) => {
        if (!el.getClientRects().length) return false;
        const bar = el.closest('.tabbar, .top').getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(el);
        const words = range.getBoundingClientRect();
        return words.top < bar.top - 1 || words.bottom > bar.bottom + 1;
      }).map((el) => el.className || el.textContent);
      const mono = document.querySelector('.top .mono');
      const range = document.createRange();
      range.selectNodeContents(mono);
      if (range.getClientRects().length !== 1) spills.push('monogram wraps');
      if (document.querySelector('.skip').getBoundingClientRect().bottom > 0) spills.push('skip link shows');
      return spills;
    });
    expect(cut, `${w}px ${font ? 'wide letters ' : ''}/${path}`).toEqual([]);
  }
});
