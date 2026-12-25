'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const script = fs.readFileSync(require.resolve('../landing-route.js'), 'utf8');

function destination(path, changedHash) {
  const url = new URL(path, 'https://example.com/BimmerVision/');
  let redirected, onHashChange;
  const state = {
      href: url.href, search: url.search, hash: url.hash,
      replace(value) { redirected = new URL(value, url).href; }
  };
  vm.runInNewContext(script, {
    URL, URLSearchParams, location: state,
    addEventListener(event, listener) { if (event === 'hashchange') onHashChange = listener; }
  });
  if (changedHash) {
    state.hash = changedHash;
    onHashChange();
  }
  return redirected;
}

test('landing keeps its own navigation and preserves existing viewer links', () => {
  for (const path of ['', '#features', '#install', '#compatibility', '#icam', '#support', '?utm_source=newsletter']) {
    assert.equal(destination(path), undefined);
  }
  for (const path of [
    '#home', '#recordings', '#backup', '#googleDriveConnection', '?car=192.168.1.10&code=12345678',
    '?playback=native', '#car=http%3A%2F%2F192.168.1.10%3A8765&code=12345678&backup=1'
  ]) {
    assert.equal(destination(path), 'https://example.com/BimmerVision/player.html' + path);
  }
});

test('opening an old viewer hash in an already-loaded landing tab still redirects', () => {
  assert.equal(destination('', '#support'), undefined);
  assert.equal(destination('', '#backup'), 'https://example.com/BimmerVision/player.html#backup');
});

test('the homepage retains the version marker read by installed iOS builds', () => {
  const versionPattern = /BimmerVision Web (\d+\.\d+\.\d+) · runs on your device/;
  for (const page of ['../index.html','../player.html']) {
    const html = fs.readFileSync(require.resolve(page), 'utf8');
    assert.equal(html.match(versionPattern)?.[1], require('../package.json').version);
  }
});
