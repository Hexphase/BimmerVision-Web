const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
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
