'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const api = import('../advanced-map.mjs');

function fixture() {
  const nodes = Array.from({ length: 101 }, (_, s) => ({
    t: s / 10, x: s, y: 0, s, localS: s, run: 1, angle: 0, split: !s
  }));
  const gps = nodes.map(p => [p.t, p.x, p.y]);
  const street = { id: 1, near: 46, far: 54, width: 8, lo: 0, hi: 100,
    arms: [{ path: [[0, 3, 0], [46, 3, 46], [100, 3, 100]] }] };
  const roads = [
    { kind: 'S1400', pts: [[0, 0], [53, 0], [100, 0]] },
    { kind: 'S1400', pts: [[53, -30], [53, 0], [53, 30]] }
  ];
  return { overview: { nodes, streets: [street] }, gps, roads };
}

test('Advanced adjusts a supported crossing without changing the recorded scene', async () => {
  const { buildLocalMap } = await api;
  const { overview, gps, roads } = fixture();
  const original = JSON.stringify(overview);
  const geo = buildLocalMap(overview, gps, roads);
  assert.equal(geo.matches.length, 1);
  assert.ok(Math.abs(geo.adjusted[0].near - 48.4) < 1e-6);
  const feature = { layout: 'crossroad', s: 50, run: 1, label: 'Estimated crossroad' };
  assert.equal(geo.feature(feature).label, 'Mapped crossroad');
  assert.equal(geo.feature({ ...feature, run: 2 }).label, 'Estimated crossroad');
  const sign = { kind: 'stop', s: 50, run: 1 };
  assert.equal(geo.feature(sign), sign);
  assert.equal(JSON.stringify(overview), original);
  assert.equal(geo.at(20), null);
});

test('No mapped junction from an overpass, T-junction, missing leg, or GPS mismatch', async () => {
  const { buildLocalMap } = await api;
  const { overview, gps, roads } = fixture();
  for (const pts of [[[53, -30], [53, 30]], [[53, 0], [53, 30]], [[53, -30], [53, 0], [53, 2]]]) {
    const geo = buildLocalMap(overview, gps, [roads[0], { kind: 'S1400', pts }]);
    assert.equal(geo.matches.length, 0);
    assert.equal(geo.adjusted[0], overview.streets[0]);
  }
  for (const samples of [[], gps.map(([t,x]) => [t,x,30]), gps.filter(([t]) => t < 3 || t > 8)]) {
    assert.equal(buildLocalMap(overview, samples, roads).matches.length, 0);
  }
  assert.equal(buildLocalMap({ ...overview, streets: [] }, gps, roads).matches.length, 0);
});

test('Aerial contrast must agree on both sides of a matched road', async () => {
  const { buildLocalMap } = await api;
  const { overview, gps, roads } = fixture();
  const sample = x => Math.abs(x - 55) < 4 ? 55 : 190;
  const supported = buildLocalMap(overview, gps, roads, sample);
  assert.ok(supported.matches[0].photo.offset > 1);
  assert.equal(buildLocalMap(overview, gps, roads, (x,y) => y < 0 ? null : sample(x)).matches[0].photo, null);
  assert.equal(buildLocalMap(overview, gps, [], sample).matches.length, 0);
});

test('Map providers receive fixed tiles for nearby points and never a recording ID', async () => {
  const { tilePlan, layerURL } = await api;
  const origin = { lat: 38.8895, lon: -77.0353 };
  const a = tilePlan(origin, [[0,0,0],[.1,0,0]], 14);
  const b = tilePlan({ ...origin, lon: origin.lon + .000001 }, [[44,0,0]], 14);
  assert.equal(a.length, 1);
  for (const source of ['roads','aerial','detail','satellite']) {
    assert.equal(layerURL(a[0], source), layerURL(b[0], source));
    assert.ok(!layerURL(a[0], source).includes(String(origin.lat)));
  }
  assert.deepEqual(tilePlan(origin, [[0,NaN,8]], 14), []);
});

test('Invalid and duplicate road geometry is ignored', async () => {
  const { localRoads } = await api;
  const part = [[-77,38],[-77,38],[-77,38.01]];
  const features = [{ geometry: { paths: [part, part, [[-77,38],[null,38]], []] } }];
  const roads = localRoads([{ features }, { features }], { lat: 38, lon: -77 });
  assert.equal(roads.length, 1);
  assert.equal(roads[0].pts.length, 2);
});

test('Missing GPS and cancelled requests cannot create a map for a new clip', async () => {
  const { prepareContext } = await api;
  const { overview, gps } = fixture();
  const controller = new AbortController();
  await assert.rejects(prepareContext({}, overview, controller.signal), /GPS unavailable/);
  controller.abort();
  await assert.rejects(prepareContext({ gps, mapOrigin: { lat: 38, lon: -77 } }, overview, controller.signal), { name: 'AbortError' });
});

test('Advanced fetches fixed FHWA tiles and turns through-lane counts into world geometry', async t => {
  const { prepareContext } = await api;
  const { overview, gps } = fixture();
  overview.streets = [];
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push(url);
    assert.equal(options.credentials, 'omit');
    const features = url.includes('services.arcgis.com') ? [{
      attributes: { THROUGH_LANES: 4, LANE_WIDTH: 12, FACILITY_TYPE: 2 },
      geometry: { paths: [[[-77.001, 38.000016], [-76.997, 38.000016]]] }
    }] : [];
    return { ok: true, json: async () => ({ features }) };
  });
  const geo = await prepareContext({ gps, mapOrigin: { lat: 38, lon: -77 } }, overview, new AbortController().signal);
  assert.ok(calls.some(s => s.includes('THROUGH_LANES')));
  for(const id of [2,6,8])assert.ok(calls.some(s => s.includes('Transportation/MapServer/'+id+'/query')));
  assert.equal(geo.matches.length, 0);
  const road = geo.lanes.find(r => r.ink === 'asphalt');
  assert.equal(road.count, 4);
  assert.ok(Math.abs(road.path[10][3] - 4 * 12 * .3048) < .001);
  assert.equal(geo.lanes.filter(r => r.ink === 'guide').length, 2);
  assert.equal(geo.lanes.filter(r => r.ink === 'divide').length, 1);
});

test('Local streets get edges without invented centre lines or duplicate BMW markings', async () => {
  const { buildLocalMap } = await api;
  const { overview, gps, roads } = fixture();
  overview.streets = [];
  const local = buildLocalMap(overview, gps, roads);
  assert.deepEqual(local.lanes.map(r => r.ink), ['asphalt','verge','verge']);
  const line = (y,type) => ({run:1, type, dist:overview.nodes.map(n=>n.s), pts:overview.nodes.flatMap(n=>[n.x,y])});
  overview.paths = [line(4,'edge'),line(-3,'edge'),line(1.7,'paint')];
  const result = buildLocalMap(overview, gps, roads);
  assert.deepEqual(result.lanes.map(r => r.ink), ['asphalt']);
  assert.equal(result.lanes[0].path[9][3], 7);
  const both = [{pts:[[0,1.7],[110,1.7]],profile:{count:4,width:3.4}}];
  overview.paths=[line(-1.7,'paint')];
  const mapped=buildLocalMap(overview,gps,both);
  assert.equal(mapped.lanes.filter(r=>r.ink==='guide').length,1);
});

test('Mapped surfaces stop at lost GPS, perpendicular roads and disconnected runs', async () => {
  const { buildLocalMap } = await api;
  const { overview, gps, roads } = fixture();
  overview.streets = [];
  assert.equal(buildLocalMap(overview, gps, [roads[1]]).lanes.length, 0);
  assert.equal(buildLocalMap(overview, gps.map(([t,x])=>[t,x,40]), roads).lanes.length, 0);
  const sparse = gps.filter(([t]) => t < 3 || t > 8);
  const portions = buildLocalMap(overview,sparse,roads).lanes.filter(r=>r.ink==='asphalt');
  assert.equal(portions.length,2);
  assert.ok(portions[0].path.at(-1)[2]<50 && portions[1].path[0][2]>60);
  for (const p of overview.nodes.slice(50)) { p.run=2; p.split=p.s===50; }
  const split = buildLocalMap(overview,gps,roads).lanes.filter(r=>r.ink==='asphalt');
  assert.deepEqual(split.map(p=>p.run),[1,2]);
});

test('Divided highways never allocate the full two-direction total to one carriageway', async () => {
  const { laneProfile } = await import('../map-lanes.mjs');
  const both = { THROUGH_LANES: 6, F_SYSTEM: 1 };
  assert.equal(laneProfile(both).count, 3);
  assert.equal(laneProfile(both).reported, false);
  assert.equal(laneProfile({ ...both, DIR_THROUGH_LANES: 4 }).count, 4);
  assert.equal(laneProfile({ THROUGH_LANES: 99 }).count, 0);
});

test('A brief GPS pull toward a parallel road does not break the current lane corridor', async () => {
  const { mapLanes } = await import('../map-lanes.mjs');
  const { overview } = fixture();
  overview.streets = [];
  const roads = [0,5].map((y,i)=>({pts:[[0,y],[100,y]],profile:{count:i?6:2,width:3.5,reported:true}}));
  const trace = overview.nodes.map((p,i)=>({...p,nodeIndex:i,y:i>=48 && i<=52?4.5:0}));
  const sections = mapLanes(overview,trace,roads).filter(p=>p.ink==='asphalt');
  assert.deepEqual(sections.map(p=>p.count),[2]);
  assert.equal(sections[0].path.at(-1)[2],100);
});

test('Tied parallel roads with conflicting counts cannot generate lane dividers', async () => {
  const { buildLocalMap } = await api;
  const { overview,gps } = fixture();
  overview.streets=[];
  const roads = [-3,3].map((y,i)=>({pts:[[0,y],[100,y]],profile:{count:i?6:4,width:3.5}}));
  for(const order of [roads,roads.slice().reverse()]){
    const { lanes } = buildLocalMap(overview,gps,order);
    assert.ok(lanes.length);
    assert.ok(lanes.every(p=>p.uncertain==='parallel' && !p.count));
    assert.ok(!lanes.some(p=>['guide','divide'].includes(p.ink)));
  }
});

test('Two recorded curbs veto a lane count that cannot physically fit', async () => {
  const { buildLocalMap } = await api;
  const { overview,gps } = fixture();
  overview.streets=[];
  overview.paths=[3.45,-3.45].map(y=>({type:'edge',run:1,
    dist:overview.nodes.map(n=>n.s),pts:overview.nodes.flatMap(n=>[n.x,y])}));
  const { lanes }=buildLocalMap(overview,gps,[{pts:[[0,0],[100,0]],profile:{count:4,width:3.5}}]);
  assert.deepEqual(lanes.map(p=>p.ink),['asphalt']);
  assert.equal(lanes[0].uncertain,'edges');
  assert.ok(Math.abs(lanes[0].path[8][3]-6.9)<1e-5);
});

test('Width changes stay local and an isolated measurement cannot set the entire route width', async () => {
  const { buildLocalMap } = await api;
  const { overview,gps } = fixture();
  overview.streets=[];
  for(const n of overview.nodes)if(n.s<=32)n.laneWidth=3.1;
  overview.nodes[80].laneWidth=4.1;
  const { lanes }=buildLocalMap(overview,gps,[{pts:[[0,0],[100,0]],profile:{count:2,width:3.6}}]);
  const path=lanes.find(p=>p.ink==='asphalt').path;
  assert.ok(Math.abs(path[4][3]-6.2)<.001);
  assert.ok(Math.abs(path.at(-4)[3]-7.2)<.001);
});

test('Fresh stationary GPS fixes keep the road visible while waiting at a stop', async () => {
  const { buildLocalMap } = await api;
  const { overview }=fixture();
  overview.nodes=overview.nodes.map(p=>({...p,s:0,x:0,localS:0}));
  const geo=buildLocalMap(overview,overview.nodes.map(n=>[n.t,0,0]),[]);
  assert.ok(geo.at(6));
  assert.equal(geo.at(13),null);
});
