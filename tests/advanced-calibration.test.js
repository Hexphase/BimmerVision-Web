'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { CameraStore } = require('../camera-store');
const { BimmerVisionPlayer } = require('../player');
const { ClipExporter } = require('../exporter');

const base = {schemaVersion: 1, confirmed: true, phase0: 'frontRear', phase1: 'leftRight', flipHalves: false};
const alternate = {atUs: 1000000, phase0: 'leftRight', flipHalves: true};
const restore = {...alternate, atUs: 3000000, phase0: 'frontRear', flipHalves: false};
const timeline = {...base, changes: [alternate, restore]};

function storage() {
  const data = new Map();
  return {getItem: key => data.get(key), setItem: (key, value) => data.set(key, value)};
}

test('calibration boundaries are inclusive, including zero, and lookup is independent of seek direction', () => {
  const assignments = [0.99, 1, 2, 3, 1, 0].map(time => CameraStore.at(timeline, time));
  assert.deepEqual(assignments.map(({phase0, flipHalves}) => [phase0, flipHalves]), [
    ['frontRear', false], ['leftRight', true], ['leftRight', true], ['frontRear', false], ['leftRight', true], ['frontRear', false]
  ]);
  assert.equal(CameraStore.at({...base, changes: [{...alternate, atUs: 0}]}, 0).phase1, 'frontRear');
});

test('invalid timelines reject repeated, unordered, unsafe and malformed changes', () => {
  for (const changes of [
    null, [...timeline.changes].reverse(), [alternate, alternate],
    [{...alternate, atUs: -1}], [{...alternate, atUs: 2.25}], [{...alternate, atUs: Number.MAX_SAFE_INTEGER + 1}],
    [{...alternate, phase0: 'wrong'}], [{...alternate, flipHalves: 0}], Array(33).fill().map((_, atUs) => ({...alternate, atUs}))
  ]) assert.equal(CameraStore.valid({...base, changes}), false);
  assert.equal(CameraStore.valid(timeline), true);
});

test('advanced save requires the server to echo changes and preserves a pending browser copy on old servers', async () => {
  const cache = storage();
  const updated = new CameraStore((_url, init) => Response.json(JSON.parse(init.body)), cache);
  assert.deepEqual(await updated.save('recording', timeline), timeline);
  const old = new CameraStore(() => Response.json(base), cache);
  await assert.rejects(old.save('recording', {...base, changes: [alternate]}), error => error.savedLocally === true);
  assert.deepEqual(await old.load('recording'), {...base, changes: [alternate]});
  assert.deepEqual(await old.load('another-recording'), base);
});

test('editing earlier points retains later changes, and removing a point is isolated to a draft', () => {
  const draft = CameraStore.withChange(timeline, 500000, {phase0: 'frontRear', flipHalves: true});
  assert.deepEqual(draft.changes, [{atUs: 500000, phase0: 'frontRear', flipHalves: true}, alternate, restore]);
  assert.deepEqual(CameraStore.withChange(draft, 1000000, null).changes, [draft.changes[0], restore]);
  assert.deepEqual(timeline.changes, [alternate, restore]);
});

test('calibration checkpoints sample the clip and include recorded camera-mode changes', () => {
  const cameraViewEvents = [{atUs: 6000000, hex: '323207'}, {atUs: 12345678, hex: '010000'}, {atUs: 12400000, hex: '010000'}, {atUs: 13000000, hex: '323207'}];
  const points = CameraStore.checkpoints(100, cameraViewEvents, 6000000);
  assert.equal(points.length, 15);
  assert.deepEqual(points.filter(point => point.modeChange), [{time: 6.345678, modeChange: true}, {time: 7, modeChange: true}]);
  assert.equal(points[0].time, 0);
  assert.equal(points.at(-1).time, 100);
});

test('checkpoints remain distributed when camera modes change repeatedly at the start', () => {
  const modes = Array.from({length: 25}, (_, index) => ({atUs: index * 50000, hex: index % 2 ? '010000' : '323207'}));
  const points = CameraStore.checkpoints(100, modes, 0);
  assert.equal(points.length, 15);
  assert.ok(points.filter(point => point.time >= 50).length >= 5);
  assert.ok(points.some(point => point.modeChange));
});

function recording() {
  const player = Object.create(BimmerVisionPlayer.prototype);
  const outside = {id: 'outside'}, inside0 = {id: 'inside0'}, inside1 = {id: 'inside1'};
  Object.assign(player, {
    cameraMapping: timeline, manifest: {startMonotonicUs: 4000000}, duration: 4,
    accessUnits: [{index: 0, phase: 0, time: 0.9, atUs: 4900000}, {index: 1, phase: 1, time: 1, atUs: 5000000}, {index: 2, phase: 0, time: 1.1, atUs: 5100000}],
    decodedFrames: new Map([[0, outside], [1, inside1], [2, inside0]])
  });
  return {player, outside, inside0, inside1};
}

test('fine stepping uses actual source frame timestamps', () => {
  const {player} = recording();
  assert.equal(player.calibrationFrameTime(1.099), 1);
  assert.equal(player.calibrationFrameTime(1.099, 1), 1.1);
  assert.equal(player.calibrationFrameTime(1, -1), 0.9);
});

test('playback remaps both pairs and discards pre-change frames when seeking across a boundary', () => {
  const {player, outside, inside0, inside1} = recording();
  const draws = [];
  player._drawToCanvas = (fr, lr, mapping) => draws.push([fr || null, lr || null, mapping?.flipHalves]);
  for (const time of [0.9, 1, 1.1, 0.9]) player._renderFrameAtTime(time);
  assert.deepEqual(draws, [[outside, null, false], [inside1, null, true], [inside1, inside0, true], [outside, null, false]]);
});

test('composited export uses timeline-selected pairs and halves at the exported timestamp', () => {
  const {player, outside, inside1} = recording();
  const draws = [];
  const ctx = new Proxy({drawImage(...args) {draws.push(args);}}, {get(target, key) {return target[key] ?? (() => {});}});
  const canvas = {width: 1280, height: 960, getContext: () => ctx};
  const exporter = new ClipExporter(player);
  for (const time of [0.9, 1, 0.9]) exporter.renderFrame(canvas, {time, view: 'front', includeHud: false});
  assert.deepEqual(draws.map(call => call.slice(0, 3)), [[outside, 0, 0], [inside1, 640, 0], [outside, 0, 0]]);
});
