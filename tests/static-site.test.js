const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
test('recording compatibility and setup links resolve in the static site', () => {
  const home = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const guide = fs.readFileSync(path.join(root, 'wiki/index.html'), 'utf8');
  const intro = home.split('<section class="cover">')[1].split('</section>')[0];
  assert.match(intro, /most BMWs with iDrive 7 and factory 360° Surround View/i);
  assert.match(home, /href="#compatibility"/);
  assert.match(home, /id="install"/); // Older setup bookmarks.
  assert.match(home, /id="compatibility"/);
  for (const file of ['player.html', 'mobile/index.html']) {
    assert.match(fs.readFileSync(path.join(root, file), 'utf8'), /href="(?:\.\.\/)?index\.html#compatibility"/);
  }
  for (const id of ['compatibility', 'icam', 'setup']) {
    assert.ok(home.includes('href="wiki/index.html#' + id + '"'));
    assert.ok(guide.includes('id="' + id + '"'));
  }
  assert.ok(home.indexOf('id="icam"') > 0 && home.indexOf('id="icam"') < home.indexOf('/releases/latest'));
  for (const [,id] of guide.matchAll(/href="#([^"]+)"/g)) {
    assert.ok(guide.includes('id="' + id + '"'), 'Missing guide target ' + id);
  }
});
test('the ICAM recording support decision is consistent across owner pages', () => {
  for (const file of ['index.html', 'wiki/index.html', 'mobile/index.html', 'support/index.html', 'player.html']) {
    const body = fs.readFileSync(path.join(root, file), 'utf8').split('<body')[1].replace(/<[^>]+>/g, '');
    assert.match(body, /ICAM3/, file);
    assert.match(body, /ICAM2 ECU V1 (?:is |· )?not supported/i, file);
  }
});
test('Pages project subpath resolves bundled links and assets on every entry page', () => {
 for (const file of ['index.html','player.html','mobile/index.html','wiki/index.html','support/index.html','phone-backup.html']) {
  const html = fs.readFileSync(path.join(root,file),'utf8');
  const refs = [...html.matchAll(/(?:src|href)="([^"#?]+)(?:[?#][^"]*)?"/g)].map(match => match[1]);
  for (const ref of refs.filter(ref => !/^[a-z]+:/i.test(ref))) {
   assert.ok(!ref.startsWith('/'), file + ': asset must be relative: ' + ref);
   assert.ok(fs.statSync(path.resolve(root,path.dirname(file),ref)).isFile(), file + ': missing ' + ref);
  }
 }
});
test('all recording API calls use selected source and maps use public credential-free tiles',()=>{const app=fs.readFileSync(path.join(root,'app.js'),'utf8');assert.doesNotMatch(app,/await fetch\([`'"]\/api\/v1/);const map=fs.readFileSync(path.join(root,'dark-osm-map.js'),'utf8');assert.match(map,/https:\/\/tile\.openstreetmap\.org/);assert.doesNotMatch(map,/\/api\/v1\/tiles/);});
