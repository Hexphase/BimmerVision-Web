'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {normalize, find, speedAdvice} = require('../support/troubleshooter');
const page = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const html = page('support/index.html');
const text = s => normalize(s.replace(/<[^>]+>/g, ' ').replaceAll('&amp;', '&'));
const entries = [...html.matchAll(/<details id="([^"]+)" data-topic="([^"]+)"[^>]*data-terms="([^"]*)">\s*<summary>([^<]+)<\/summary>([\s\S]*?)<\/details>/g)]
  .map(([,id,topic,terms,heading,body]) => ({id, topic, terms:text(terms), heading:text(heading), body:text(body)}));

test('natural symptom wording and warning messages lead to the relevant article', () => {
  const cases = {
    'it says write speed error while recording':'write-speed',
    'USB writes are falling behind':'write-speed',
    'my headunit fully boots when I get in the car':'full-boot',
    'my head unit shuts down after not being in the car for 20+ minutes':'full-boot',
    'head unit CPU busy over 95% in use':'cpu',
    'CarPlay calls':'cpu',
    'no writable USB connected':'usb-missing',
    'no new clips':'no-recordings',
    'recording asleep':'asleep',
    'stuck in parking mode':'parking-view',
    'QR code times out':'pairing',
    'Android Auto':'android-auto',
    'Wi-Fi backup paused':'wifi-backup',
    'MGU store older version':'store-version',
    'will it work with a rear camera only':'compatibility',
    'iDrive 8 ARM64':'compatibility',
    'does it work on iDrive 8.5':'compatibility',
    'factory 360 surround view':'compatibility',
    'check car compatibility':'compatibility',
    'ICAM2 ECU V1':'icam',
    'ICAM2-ECU V2':'icam',
    'ICAM3 HWEL 0000807D':'icam',
    '66519459780':'icam',
    'iDrive 7 Lite':'icam',
    'only records when parking cameras active':'icam',
    '6DR':'drive-recorder',
    'do I need a BMW Drive Recorder subscription':'drive-recorder',
    'export video':'export',
    'deep sleep monitor':'sleep-monitor',
    'collect logs':'diagnostics'
  };
  for (const [query, id] of Object.entries(cases)) {
    assert.equal(find(entries, normalize(query))[0]?.id, id, query);
  }
  assert.deepEqual(find(entries, 'noexistingsymptom'), []);
});

test('test results distinguish sustained speed from stalls and use exact boundaries', () => {
  assert.match(speedAdvice(2.9, 1000, false), /3 MB\/s/);
  assert.match(speedAdvice(9.9, 2500, false), /10 MB\/s.*two seconds/);
  assert.match(speedAdvice(10, 1999, false), /meet the targets/);
  assert.match(speedAdvice(30, 2000, false), /backlog/);
  assert.match(speedAdvice(30, 100, true), /stall/);
});

test('each symptom is browsable and support links land on existing page targets', () => {
  assert.equal(entries.length, [...html.matchAll(/<details id=/g)].length);
  const topics = new Set(entries.map(e => e.topic));
  assert.ok(topics.size >= 6);
  for (const topic of topics) assert.ok(html.includes('<button type="button" data-topic="' + topic + '"'));
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(ids.length, new Set(ids).size);
  for (const [,id] of html.matchAll(/href="#([^"]+)"/g)) assert.ok(ids.includes(id), id);
  for (const file of ['wiki/index.html','index.html','player.html']) {
    assert.ok(page(file).includes('support/index.html'));
    for (const [,id] of page(file).matchAll(/support\/index.html#([^"]+)"/g)) assert.ok(ids.includes(id), id);
  }
  for (const [,id] of html.matchAll(/wiki\/index.html#([^"]+)"/g)) assert.ok(page('wiki/index.html').includes('id="' + id + '"'), id);
});

test('all product buttons and the web player open the matching GitHub issue forms', () => {
  const issueUrl = 'https://github.com/Hexphase/BimmerVision/issues/new';
  const products = html.match(/<nav class="products"[^>]*>([\s\S]*?)<\/nav>/)[1];
  const links = [...products.matchAll(/href="([^"]+)"/g)].map(([,href]) => new URL(href.replaceAll('&amp;', '&')));
  const expected = new Map([
    ['Android', 'Android App'], ['iOS', 'iOS App'], ['Website', 'BimmerVision Website'],
    ['iDrive 7', 'BimmerVision iDrive App'], ['iDrive 8', 'BimmerVision iDrive App'],
    ['Diagnostics', 'BimmerVision Diagnostics App'], ['Other', 'Other']
  ]);
  assert.equal(links.length, expected.size);
  for (const url of links) {
    assert.equal(url.origin + url.pathname, issueUrl);
    const params = url.searchParams;
    assert.equal(params.get('template'), 'bug-report.yml');
    assert.equal(params.has('body'), false);
    const product = params.get('title').trim().slice(1, -1);
    assert.equal(params.get('app'), expected.get(product));
    assert.equal(params.get('idrive'), product.startsWith('iDrive') ? product : null);
    assert.ok(html.includes('<option value="' + product + '">'));
    if (product === 'Website') assert.ok(page('player.html').replaceAll('&amp;', '&').includes(url.href));
    expected.delete(product);
  }
  assert.equal(expected.size, 0);
  assert.ok(html.includes(issueUrl + '?template=idrive-8-beta.yml'));
});
