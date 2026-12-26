'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const script = fs.readFileSync(require.resolve('../app-banner.js'), 'utf8');

function visit(navigator, sessionStorage) {
  const page = { visible: false };
  const elements = {
    a: {}, img: {},
    button: { addEventListener(event, fn) { page[event] = fn; } },
    '.mast': { before() { page.visible = true; } },
    '.mast .logo': { focus() {} }
  };
  const document = {
    currentScript: { src: 'https://example.com/project/app-banner.js' },
    querySelector: key => elements[key],
    createElement: () => ({
      setAttribute() {}, querySelector: key => elements[key],
      remove() { page.visible = false; }
    })
  };
  const window = { addEventListener(event, fn) { page[event] = fn; } };
  vm.runInNewContext(script, { URL, navigator, document, window, sessionStorage });
  page.link = elements.a.href?.href;
  return page;
}

test('the beta invitation detects Android and links within the deployed project', () => {
  for (const navigator of [{ userAgentData: { platform: 'Android' } }, { userAgent: 'Mozilla/5.0 (Linux; Android 14)' }]) {
    const page = visit(navigator);
    assert.equal(page.visible, true);
    assert.equal(page.link, 'https://example.com/project/mobile/index.html#android-beta');
    page.click(); // Still dismissible if browser storage is unavailable.
    assert.equal(page.visible, false);
  }
  for (const userAgent of ['Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 'Mozilla/5.0 (X11; Linux x86_64)']) {
    assert.equal(visit({ userAgent }).visible, false);
  }
});

const appStore = 'https://apps.apple.com/app/id6839821631';
test('iPhone, iPad (including desktop mode) and Mac go directly to the BimmerVision App Store listing', () => {
  for (const navigator of [
    { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X)' },
    { userAgent: 'Mozilla/5.0 (iPad; CPU OS 18_4 like Mac OS X)' },
    { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15) Version/18.4 Mobile/15E148 Safari/604.1' },
    { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' },
    { userAgentData: { platform: 'macOS' } },
    { userAgentData: { platform: 'iOS' } }
  ]) {
    const page = visit(navigator);
    assert.equal(page.link, appStore);
    assert.equal(page.visible, true);
    page.click();
    assert.equal(page.visible, false);
  }
});

for (const [device, other] of [['iPhone', 'Android'], ['Android', 'iPhone']]) {
  test(`${device} dismissal survives navigation and cache restores only for that platform and session`, () => {
    const data = new Map();
    const session = { getItem: key => data.get(key), setItem: (key, value) => data.set(key, value) };
    const navigator = { userAgent: device };
    const first = visit(navigator, session);
    assert.equal(first.visible, true);
    visit(navigator, session).click();
    assert.equal(visit(navigator, session).visible, false);
    first.pageshow({ persisted: true });
    assert.equal(first.visible, false);
    assert.equal(visit({ userAgent: other }, session).visible, true);
    assert.equal(visit(navigator).visible, true);
  });
}

test('home and mobile visitors can reach the App Store without JavaScript', () => {
  for (const file of ['index.html', 'mobile/index.html']) {
    const html = fs.readFileSync(require.resolve('../' + file), 'utf8');
    const links = [...html.matchAll(/<a\s[^>]*href="([^"]+)"/g)].map(match => match[1]);
    assert.ok(links.includes(appStore), file);
  }
});

test('closed-test installation uses the signed-in tester page instead of a public store link', () => {
  const html = fs.readFileSync(require.resolve('../mobile/index.html'), 'utf8');
  assert.match(html, /href="#android-beta"/);
  const steps = html.split('id="android-beta"')[1].split('</section>')[0];
  assert.doesNotMatch(steps, /play\.google\.com\/store\/apps\/details/);
  assert.match(steps, /download link on your confirmation page/);
  assert.match(steps, /Install from a computer/);
  assert.deepEqual([...steps.matchAll(/href="(https:\/\/[^"]+)"/g)].map(match => match[1]), [
    'https://groups.google.com/g/bimmervision-android-testers/about',
    'https://play.google.com/apps/testing/app.bimmervision.android',
    'https://play.google.com/apps/testing/app.bimmervision.android'
  ]);
});

test('the player offers one download card with an offline image and a regular mobile link', () => {
  const player = fs.readFileSync(require.resolve('../player.html'), 'utf8');
  const promo = player.match(/<aside class="mobile-app"[\s\S]*?<\/aside>/)?.[0];
  assert.match(promo, /href="mobile\/index.html" target="_blank" rel="noopener noreferrer"/);
  assert.equal((player.match(/href="mobile\/index.html"/g) || []).length, 1);
  assert.match(player, /src="mobile-app\.js"/);
  assert.match(player, /href="mobile-app\.css"/);
  const css = fs.readFileSync(require.resolve('../mobile-app.css'), 'utf8');
  for (const ref of css.matchAll(/url\("([^"]+)"\)/g)) {
    assert.match(ref[1], /^assets\//);
    assert.ok(fs.statSync(require.resolve('../' + ref[1])).isFile());
  }
});
