'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const script = fs.readFileSync(require.resolve('../android-beta.js'), 'utf8');

function visit(navigator, sessionStorage) {
  const page = { visible: false };
  const elements = {
    a: {}, img: {},
    button: { addEventListener(event, fn) { page[event] = fn; } },
    '.mast': { before() { page.visible = true; } },
    '.mast .logo': { focus() {} }
  };
  const document = {
    currentScript: { src: 'https://example.com/project/android-beta.js' },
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
  for (const userAgent of ['Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X)', 'Mozilla/5.0 (X11; Linux x86_64)']) {
    assert.equal(visit({ userAgent }).visible, false);
  }
});

test('dismissal survives navigation and back/forward cache restores in the same session', () => {
  const data = new Map();
  const session = { getItem: key => data.get(key), setItem: (key, value) => data.set(key, value) };
  const android = { userAgent: 'Android' };
  const first = visit(android, session);
  visit(android, session).click();
  assert.equal(visit(android, session).visible, false);
  first.pageshow({ persisted: true });
  assert.equal(first.visible, false);
  assert.equal(visit(android).visible, true);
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
