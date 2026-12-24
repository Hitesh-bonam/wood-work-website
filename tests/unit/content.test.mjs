import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadContent, parseRate } from '../../src/content.mjs';
import { unitWords } from '../../src/pages.mjs';
import { makeFixture, writeText, writePhoto } from '../helpers/fixture.mjs';

let root;
let content;
const warnings = [];

before(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'ww-content-'));
  await makeFixture(root);
  content = await loadContent(root, (w) => warnings.push(w));
});
after(() => fs.rm(root, { recursive: true, force: true }));

const project = (num) => content.projects.find((p) => p.num === num);

test('projects are numbered from their folder names and shown newest first', () => {
  assert.deepEqual(content.projects.map((p) => p.num), [10, 4, 2, 1, null]);
  assert.deepEqual(content.projects.map((p) => p.slug), ['10', '4', '2', '1', 'new-villa']);
  assert.ok(warnings.some((w) => w.includes('"images/new villa" has no number, so it is shown at the end') && w.includes('project-11')));
});

test('a folder without a number never changes the numbers of the others', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ww-numbers-'));
  await writePhoto(dir, 'images/project-1/woodwork/a.jpg', 'wardrobe');
  await writePhoto(dir, 'images/project-1 copy/woodwork/a.jpg', 'wardrobe');
  await writePhoto(dir, 'images/Kondapur villa/woodwork/a.jpg', 'wardrobe');
  await writePhoto(dir, 'images/పూజ/woodwork/a.jpg', 'wardrobe');
  const w = [];
  const c = await loadContent(dir, (m) => w.push(m));
  assert.deepEqual(c.projects.map((p) => [p.num, p.slug, p.folderTitle]), [
    [1, '1', 'Project 1'],
    [null, 'kondapur-villa', 'Kondapur villa'],
    [null, 'project-1-copy', 'Project-1 copy'],
    [null, c.projects[3].slug, 'పూజ'],
  ]);
  assert.match(c.projects[3].slug, /^p-[0-9a-f]{8}$/);
  assert.ok(w.some((m) => m.includes('"images/project-1 copy" uses the number 1, which "images/project-1" already has') && m.includes('Rename "project-1 copy"')));
  // Every folder without a number gets its own suggestion, so following all the tips gives no clashes.
  const tips = w.map((m) => (m.match(/"project-(\d+)"/) || [])[1]).filter(Boolean);
  assert.deepEqual(tips.sort(), ['2', '3', '4']);
  await writePhoto(dir, 'images/project-7/woodwork/a.jpg', 'wardrobe');
  const c2 = await loadContent(dir, () => {});
  assert.deepEqual(c2.projects.map((p) => p.slug), ['7', '1', 'kondapur-villa', 'project-1-copy', c.projects[3].slug]);
  await fs.rm(dir, { recursive: true, force: true });
});

test('a new folder with a number that is already used never takes over the published project', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ww-dupes-'));
  try {
    // "07" sorts before "project-7", but project-7 is the published one and keeps its page.
    await writePhoto(dir, 'images/project-7/after/kitchen.jpg', 'kitchen', { width: 120, height: 90 });
    await writePhoto(dir, 'images/07/after/new.jpg', 'wardrobe', { width: 120, height: 90 });
    const w = [];
    const c = await loadContent(dir, (m) => w.push(m));
    assert.equal(c.projects.find((p) => p.num === 7).folder, 'project-7');
    assert.equal(c.projects.find((p) => p.folder === '07').num, null);
    assert.ok(w.some((m) => m.includes('Rename "07" (not the other one)')), w.join(' | '));
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('folders that start with _ and projects without usable photos are left out', () => {
  assert.equal(content.projects.some((p) => p.folder === '_template'), false);
  assert.equal(project(3), undefined);
  assert.ok(warnings.some((w) => w.includes('images/project-3 has no photos yet')));
  assert.ok(warnings.some((w) => w.includes('photo.heic') && w.includes('HEIC')));
  assert.ok(warnings.some((w) => w.includes('video.mp4') && w.includes('YouTube')));
});

test('chapters follow the story order and before/after photos with the same name become sliders', () => {
  const p = project(1);
  assert.deepEqual(p.chapters.map((c) => c.key), ['before', 'before-after', 'woodwork', 'painting', 'team']);
  assert.deepEqual(p.chapters[0].photos.map((photo) => [photo.name, photo.chapterTitle]), [['extra-corner.jpg', 'Before']]);
  const ba = p.chapters[1];
  assert.deepEqual(ba.pairs.map((pair) => [pair.before.name, pair.after.name]), [['hall.jpg', 'hall.jpg'], ['kitchen.jpg', 'kitchen.jpg']]);
  assert.deepEqual(ba.photos, []);
  assert.equal(p.allPhotos.length, 11);
  assert.deepEqual(p.chapters[2].photos.map((photo) => photo.name), ['01-tall-unit.jpg', '03-tv-unit.png', 'IMG_20261012_101010.jpg']);
  assert.deepEqual(p.chapters[2].photos.map((photo) => photo.caption), ['Tall unit', 'TV unit', '']);
});

test('a project with just a before and an after folder shows them in folder order, with nothing guessed', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ww-simple-'));
  try {
    // Phone names and plain numbers, three photos on each side: none of them belong together.
    for (const rel of ['Before/IMG_20261001_101500.jpg', 'Before/WhatsApp Image 2026-10-01 at 09.00.00.jpeg', 'Before/IMG_20261001_100000.jpg', 'AFTER/10.jpg', 'AFTER/2.jpg', 'AFTER/1.jpg']) {
      await writePhoto(dir, `images/project-7/${rel}`, 'wardrobe', { width: 120, height: 90 });
    }
    const w = [];
    const [p] = (await loadContent(dir, (m) => w.push(m))).projects;
    assert.equal(p.num, 7);
    assert.equal(p.title, '');
    assert.deepEqual(p.chapters.map((c) => [c.key, c.title]), [['before', 'Before'], ['after', 'After']]);
    assert.deepEqual(p.chapters[0].photos.map((photo) => photo.name), ['IMG_20261001_100000.jpg', 'IMG_20261001_101500.jpg', 'WhatsApp Image 2026-10-01 at 09.00.00.jpeg']);
    assert.deepEqual(p.chapters[1].photos.map((photo) => photo.name), ['1.jpg', '2.jpg', '10.jpg']);
    // The cover and the gallery show the finished work first; the story goes from before to after.
    assert.equal(p.cover.name, '1.jpg');
    assert.deepEqual(p.row.map((photo) => photo.name), ['1.jpg', '2.jpg', '10.jpg', 'IMG_20261001_100000.jpg', 'IMG_20261001_101500.jpg']);
    assert.deepEqual(p.allPhotos.map((photo) => photo.chapterTitle), ['Before', 'Before', 'Before', 'After', 'After', 'After']);
    assert.deepEqual(w.filter((m) => !m.includes('business.txt')), []);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('project details, price and types are read from info.txt', () => {
  const p = project(1);
  assert.equal(p.title, 'Kitchen & "Dining" <Room>');
  assert.equal(p.area, 'North');
  assert.equal(p.days, '10 days');
  assert.equal(p.finished, 'Sep 2026');
  assert.deepEqual(p.types, ['Kitchens', 'Painting']);
  assert.equal(p.review, 'Very good work.');
  assert.deepEqual(p.price.items, [{ item: 'Cabinets', amount: 120000 }, { item: 'Paint', amount: 30000 }, { item: 'Hardware', amount: 15000 }]);
  assert.equal(p.price.total, 165000);
  assert.ok(warnings.some((w) => w.includes('images/project-1/info.txt line') && w.includes('this line is wrong')));
});

test('a project with no info.txt uses its cover photo and loose photos', () => {
  const p = project(2);
  assert.equal(p.title, '');
  assert.equal(p.price, null);
  assert.equal(p.cover.name, 'cover.jpg');
  assert.equal(p.allPhotos[0], p.cover);
  assert.deepEqual(p.chapters.map((c) => c.key), ['photos']);
  assert.deepEqual(p.chapters[0].photos.map((photo) => photo.caption), ['A side view', '']);
  assert.deepEqual(p.types, []);
});

test('unknown folders become their own chapter, after the known ones', () => {
  const p = project(10);
  assert.deepEqual(p.chapters.map((c) => [c.title, c.id]), [['Woodwork', 'ch-woodwork'], ['Pooja room', 'ch-c1']]);
  assert.deepEqual(p.types, ['Wardrobes']);
  assert.equal(p.row.length, 5);
  assert.deepEqual(content.projects.find((x) => x.slug === 'new-villa').types, ['Woodwork']);
});

test('business details, phone numbers and links are tidied', () => {
  const b = content.business;
  assert.equal(b.name, 'Test Woodworks & Sons');
  assert.equal(b.wa, '919000000001');
  assert.equal(b.tel, '+919000000001');
  assert.equal(b.email, 'hello@example.com');
  assert.deepEqual(b.areas, ['North', 'South']);
  assert.equal(b.instagram, 'https://www.instagram.com/testwoodworks');
  assert.equal(b.map, 'https://www.google.com/maps/search/?api=1&query=Testville%20main%20road');
});

test('placeholder numbers hide the contact buttons and warn the owner', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ww-biz-'));
  await writeText(dir, 'site/business.txt', 'Business name: X\nPhone: +91 00000 00000\nWhatsApp: 91 00000 00000\nEmail: not-an-email\n');
  const w = [];
  const c = await loadContent(dir, (m) => w.push(m));
  assert.equal(c.business.wa, '');
  assert.equal(c.business.tel, '');
  assert.equal(c.business.email, '');
  assert.ok(w.some((m) => m.includes('add your Phone and WhatsApp numbers')));
  assert.ok(w.some((m) => m.includes("doesn't look right")));
  await fs.rm(dir, { recursive: true, force: true });
});

test('rates are read from rates.txt', () => {
  assert.equal(content.rates.asOf, 'Oct 2026');
  assert.deepEqual(content.rates.services, [
    { name: 'Wardrobes', std: 1200, prem: 1700, unit: 'sq ft' },
    { name: 'Painting', std: 18, prem: null, unit: 'sq ft' },
    { name: 'Repairs', note: 'Visit ₹500, then quoted' },
  ]);
  assert.deepEqual(parseRate('18/26 per sq ft'), { std: 18, prem: 26, unit: 'sq ft' });
  assert.deepEqual(parseRate('1,200 per running ft'), { std: 1200, prem: null, unit: 'running ft' });
  assert.deepEqual(parseRate('₹1500/sq ft'), { std: 1500, prem: null, unit: 'sq ft' });
  assert.deepEqual(parseRate('25000 per unit'), { std: 25000, prem: null, unit: 'unit' });
  assert.equal(parseRate('Visit ₹500, then quoted'), null);
});

test('materials and team photos take their name and note from the file name', () => {
  assert.deepEqual(content.materials.map((m) => [m.title, m.desc]), [['BWP ply', 'Strong and waterproof'], ['Laminate', '']]);
  assert.deepEqual(content.team.map((m) => [m.title, m.desc]), [['Lead carpenter', '10 years with us']]);
});

test('capital letters, doubled extensions, camera names and odd lines are all handled', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ww-quirks-'));
  await writeText(dir, 'site/Business.TXT', 'Business name: Caps Co\nPhone: 98765 43210 / 99887 76655\nWhatsApp: 98765 43210\nCurrency: Rs\n');
  await writeText(dir, 'site/rates.txt.txt', 'Doors = 2500 per doors\nPolish = Rs 40 per sq ft\n');
  await writePhoto(dir, 'site/LOGO.PNG', 'plywood', { width: 600, height: 200 });
  await writeText(dir, 'images/project-1/Info.TXT', 'Title: Caps\nPrice:\nWardrobes = 1,92,000\nNote: GST extra\nKitchen = 1,45,000\nTitel: a typo\n');
  await writePhoto(dir, 'images/project-1/woodwork/_DSC1234.JPG', 'wardrobe');
  await writePhoto(dir, 'images/project-1/woodwork/photo.jfif', 'kitchen');
  await writeText(dir, 'images/project-1/woodwork/quote.pdf', 'not a photo');
  await writePhoto(dir, 'images/project-1/3D wall panels/01-panel.jpg', 'tvunit');
  const w = [];
  const c = await loadContent(dir, (m) => w.push(m));
  const p = c.projects[0];
  assert.equal(p.title, 'Caps');
  assert.deepEqual(p.price.items.map((i) => i.item), ['Wardrobes', 'Kitchen']);
  assert.equal(p.price.total, 337000);
  assert.equal(p.price.note, 'GST extra');
  assert.equal(p.about, '');
  assert.deepEqual(p.chapters.map((ch) => ch.title), ['Woodwork', '3D wall panels']);
  assert.deepEqual(p.chapters[0].photos.map((x) => x.name).sort(), ['_DSC1234.JPG', 'photo.jfif']);
  assert.ok(w.some((m) => m.includes('quote.pdf') && m.includes("isn't a photo")));
  assert.ok(w.some((m) => m.includes('"Titel"')));
  assert.equal(c.business.name, 'Caps Co');
  assert.equal(c.business.tel, '+919876543210');
  assert.equal(c.business.phone, '98765 43210');
  assert.equal(c.business.wa, '919876543210');
  assert.equal(c.business.currency, '₹');
  assert.ok(w.some((m) => m.includes('only the first phone number')));
  assert.deepEqual(c.rates.services, [{ name: 'Doors', std: 2500, prem: null, unit: 'doors' }, { name: 'Polish', std: 40, prem: null, unit: 'sq ft' }]);
  assert.ok(c.logo.endsWith('LOGO.PNG'));
  await fs.rm(dir, { recursive: true, force: true });
});

test('a WhatsApp number without a country code is refused outside India', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ww-wa-'));
  await writeText(dir, 'site/business.txt', 'Business name: X\nWhatsApp: 555 123 4567\nCurrency: $\n');
  const w = [];
  const c = await loadContent(dir, (m) => w.push(m));
  assert.equal(c.business.wa, '');
  assert.ok(w.some((m) => m.includes('country code')));
  await fs.rm(dir, { recursive: true, force: true });
});

test('a missing site folder and an empty projects folder do not break anything', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ww-empty-'));
  const w = [];
  const c = await loadContent(dir, (m) => w.push(m));
  assert.deepEqual(c.projects, []);
  assert.equal(c.business.name, 'Your business name');
  assert.ok(w.some((m) => m.includes('site/business.txt is missing')));
  await writePhoto(dir, 'images/project-1/WOODWORK/Nested/Deeper/01-shelf.JPG', 'wardrobe');
  const c2 = await loadContent(dir, () => {});
  assert.equal(c2.projects[0].chapters[0].key, 'woodwork');
  assert.equal(c2.projects[0].allPhotos[0].caption, 'Shelf');
  await fs.rm(dir, { recursive: true, force: true });
});

test('a cover written with its folder is that exact photo; a bare name prefers photos that are not before photos', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ww-cover-'));
  try {
    for (const rel of ['before/2.jpg', 'woodwork/2.jpg', 'painting/2.jpg']) await writeText(dir, `images/project-1/${rel}`, 'x');
    const coverFor = async (line) => {
      await writeText(dir, 'images/project-1/info.txt', `Title: Cover test\n${line}\n`);
      const w = [];
      const [p] = (await loadContent(dir, (m) => w.push(m))).projects;
      return { cover: path.relative(path.join(dir, 'images', 'project-1'), p.cover.file).split(path.sep).join('/'), warned: w.some((m) => m.includes('cover photo')) };
    };
    assert.deepEqual(await coverFor('Cover: painting/2.jpg'), { cover: 'painting/2.jpg', warned: false });
    assert.deepEqual(await coverFor('Cover: Painting/2'), { cover: 'painting/2.jpg', warned: false });
    // A later photo of the same name in before/ never takes the cover's place.
    assert.deepEqual(await coverFor('Cover: 2.jpg'), { cover: 'woodwork/2.jpg', warned: false });
    assert.deepEqual(await coverFor('Cover: moved/2.jpg'), { cover: 'woodwork/2.jpg', warned: false });
    assert.deepEqual(await coverFor('Cover: before/2.jpg'), { cover: 'before/2.jpg', warned: false });
    const missing = await coverFor('Cover: woodwork/gone.jpg');
    assert.equal(missing.warned, true);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('before and after photos pair by name even when only the number in front differs', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ww-pairs-'));
  try {
    for (const rel of ['before/01-kitchen.jpg', 'before/02.jpg', 'before/hall.jpg', 'before/2bhk-bedroom.jpg', 'before/1-before.jpg', 'after/2.jpg', 'after/1-Kitchen.jpg', 'after/03-hall.jpg', 'after/bhk-bedroom.jpg', 'after/extra-corner.jpg', 'after/1-after.jpg']) {
      await writeText(dir, `images/project-1/${rel}`, 'x');
    }
    const [p] = (await loadContent(dir, () => {})).projects;
    const ba = p.chapters.find((c) => c.key === 'before-after');
    const pairs = ba.pairs.map((pair) => `${pair.before.name} ↔ ${pair.after.name}`).sort();
    assert.deepEqual(pairs, ['01-kitchen.jpg ↔ 1-Kitchen.jpg', '1-before.jpg ↔ 1-after.jpg', 'hall.jpg ↔ 03-hall.jpg']);
    // "02.jpg" and "2.jpg" are only numbers, there to set the order, so they are different photos.
    // "2bhk" is part of the name, not an order number, so it doesn't pair with "bhk-bedroom".
    assert.deepEqual(p.chapters.find((c) => c.key === 'before').photos.map((photo) => photo.name), ['02.jpg', '2bhk-bedroom.jpg']);
    assert.deepEqual(p.chapters.find((c) => c.key === 'after').photos.map((photo) => photo.name), ['2.jpg', 'bhk-bedroom.jpg', 'extra-corner.jpg']);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('a Total that is not what the price list adds up to is pointed out', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ww-total-'));
  try {
    const list = 'Price:\nKitchen = 1,00,000\nPainting = 45,000\n';
    for (const [n, total] of [[1, 'Total = 3,00,000\n'], [2, 'Total = 1,45,000\n'], [3, '']]) {
      await writeText(dir, `images/project-${n}/info.txt`, list + total);
      await writePhoto(dir, `images/project-${n}/after/a.jpg`);
    }
    const notes = [];
    await loadContent(dir, (w) => notes.push(w));
    const about = notes.filter((w) => w.includes('adds up to'));
    assert.equal(about.length, 1);
    assert.match(about[0], /project-1\/info\.txt.*3,00,000.*1,45,000/);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test('the estimator asks in natural words for every kind of unit', () => {
  const units = ['bed', 'unit', 'sq ft', 'sqft', 'running foot', 'box', 'metre', 'balcony', 'beds'];
  assert.deepEqual(units.map((u) => unitWords(u).units), ['beds', 'units', 'sq ft', 'sqft', 'running feet', 'boxes', 'metres', 'balconies', 'beds']);
  assert.deepEqual(units.filter((u) => unitWords(u).counted), ['bed', 'unit', 'box', 'balcony', 'beds']);
});
