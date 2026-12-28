const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
const page = file => fs.readFileSync(path.join(root, file), 'utf8');
test('the first screen offers installation after three basic checks, with details optional', () => {
  const home = page('index.html');
  const intro = home.split('<section class="cover">')[1].split('</section>')[0];
  const checks = [...intro.matchAll(/<li>(.*?)<\/li>/g)].map(m => m[1].replace(/<[^>]+>/g, ''));
  assert.equal(checks.length, 3);
  assert.match(checks[0], /iDrive 7.*iDrive 8.*beta/i);
  assert.match(checks[0], /Intel/);
  assert.match(checks[1], /360° Surround View/);
  assert.match(checks[2], /MGU Store/);
  assert.doesNotMatch(intro, /ICAM|ARM64|exFAT/);
  const nextLink = intro.split('</ul>')[1].match(/<a [^>]*href="([^"]+)"[^>]*>([^<]+)/);
  assert.equal(nextLink[1], 'install/index.html');
  assert.equal(nextLink[2], 'Install BimmerVision');
  assert.match(intro, /href="https:\/\/github.com\/Hexphase\/BimmerVision"/);
  assert.match(intro, /href="#compatibility"/);
  const compatibility = home.split('id="compatibility"')[1].split('</section>')[0];
  assert.ok(compatibility.indexOf('href="install/index.html"') >= 0);
  assert.ok(compatibility.indexOf('href="install/index.html"') < compatibility.indexOf('<details'));
  assert.match(compatibility, /<details id="icam">/);
  assert.match(home, /id="install"/); // Older setup bookmarks.
  for (const file of ['player.html', 'mobile/index.html']) {
    assert.ok(page(file).includes('install/index.html'), file);
    assert.match(page(file), /href="(?:\.\.\/)?index\.html#compatibility"/);
  }
});

test('owners can install either build and verify all four cameras without leaving the steps', () => {
  const install = page('install/index.html');
  const steps = [...install.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map(m => m[1].replace(/<[^>]+>/g, ''));
  assert.equal(steps.length, 6);
  assert.match(steps[0], /MGU Store[\s\S]*Sources → Add source/);
  assert.match(steps[1], /Hexphase\/BimmerVision[\s\S]*Releases/);
  assert.match(steps[2], /iDrive 7[\s\S]*BimmerVision[\s\S]*BimmerVision iDrive 8 Beta/);
  assert.match(steps[2], /Intel/);
  assert.match(steps[3], /USB 3\.0[\s\S]*Enable recording/);
  assert.match(steps[4], /parking[\s\S]*Pause recording/i);
  assert.match(steps[5], /Recordings[\s\S]*four[\s\S]*Enable recording/);
  assert.doesNotMatch(install, /app-banner\.js|wiki\/index\.html#camera-test/);
  assert.match(install, /apps\/idrive8#install-and-report-a-test/);
});

test('installation is in main navigation and legacy guide anchors still resolve', () => {
  for (const file of ['index.html', 'wiki/index.html', 'mobile/index.html', 'support/index.html']) {
    const nav = page(file).split('<nav aria-label="Main">')[1].split('</nav>')[0];
    assert.match(nav, /href="(?:\.\.\/)?install\/index\.html"/, file);
  }
  const guide = page('wiki/index.html');
  for (const id of ['compatibility', 'icam', 'setup', 'camera-test', 'check-recording']) {
    assert.ok(guide.includes('id="' + id + '"'), id);
  }
  for (const file of ['index.html', 'install/index.html', 'wiki/index.html', 'mobile/index.html', 'support/index.html']) {
    for (const [,ref,id] of page(file).matchAll(/href="([^"#:]*)#([^"]+)"/g)) {
      const target = ref ? path.join(path.dirname(file), ref) : file;
      // The player handles its own routes in JavaScript.
      if (target === 'player.html') continue;
      assert.ok(page(target).includes('id="' + id + '"'), file + ': missing ' + ref + '#' + id);
    }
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
 for (const file of ['index.html','install/index.html','player.html','mobile/index.html','wiki/index.html','support/index.html','phone-backup.html']) {
  const html = fs.readFileSync(path.join(root,file),'utf8');
  const refs = [...html.matchAll(/(?:src|href)="([^"#?]+)(?:[?#][^"]*)?"/g)].map(match => match[1]);
  for (const ref of refs.filter(ref => !/^[a-z]+:/i.test(ref))) {
   assert.ok(!ref.startsWith('/'), file + ': asset must be relative: ' + ref);
   assert.ok(fs.statSync(path.resolve(root,path.dirname(file),ref)).isFile(), file + ': missing ' + ref);
  }
 }
});
test('all recording API calls use selected source and maps use public credential-free tiles',()=>{const app=fs.readFileSync(path.join(root,'app.js'),'utf8');assert.doesNotMatch(app,/await fetch\([`'"]\/api\/v1/);const map=fs.readFileSync(path.join(root,'dark-osm-map.js'),'utf8');assert.match(map,/https:\/\/tile\.openstreetmap\.org/);assert.doesNotMatch(map,/\/api\/v1\/tiles/);});
