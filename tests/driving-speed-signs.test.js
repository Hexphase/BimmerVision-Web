const assert = require('node:assert/strict');
const signs = require('../traffic-signs.js');
const data = {speedLimits:[{t:0,market:0,limit:100,unit:'km/h'}],
  signs:[{t:0,signs:[{kind:'speed-limit',value:100,unit:'km/h',plates:[17]},{kind:'stop'}]}]};
const original = JSON.stringify(data);
const us = signs.at(data,0,'mph'), metric = signs.at(data,0,'km/h');
for (const sign of [us.camera[0],us.display.find(s=>s.kind==='speed-limit'),us.limit]) {
  assert.equal(sign.market,2);
  assert.equal(sign.value,62);
  assert.equal(sign.unit,'mph');
}
assert.deepEqual(us.camera[0].plates,[17]);
assert.equal(us.camera[1].market,0);
assert.notEqual(us.camera[0].key,metric.camera[0].key);
assert.equal(metric.camera[0].market,0);
assert.equal(metric.limit.value,100);
assert.equal(JSON.stringify(data),original);
assert.equal(signs.at({speedLimits:[{t:0,market:2,limit:55,unit:'mph'}]},0,'km/h').limit.value,89);
assert.equal(signs.at(data,3,'mph').display.length,0);
function face(sign){
  const labels=[], shapes=[];
  signs.draw({save(){},restore(){},translate(){},scale(){},beginPath(){},fill(){},
    roundRect(){shapes.push('rectangle')},arc(){shapes.push('circle')},fillText(label){labels.push(label)}},sign,0,0,128);
  return [shapes[0],...labels];
}
assert.deepEqual(face(us.limit),['rectangle','SPEED','LIMIT','62','mph']);
assert.deepEqual(face(metric.limit),['circle','100','km/h']);
// Toggle the units on a paused frame. An unchanged sign key would leave stale pixels.
const {BVDrivingView} = require('../driving-view.js');
const drawn=[];
const ctx={save(){},restore(){},translate(){},scale(){},beginPath(){},fill(){},
  roundRect(){},arc(){},fillText(label){drawn.push(label)}};
let unit='mph';
const view={data:{speedLimits:data.speedLimits},time:0,speedUnit:()=>unit,
  signCanvas:{getContext:()=>ctx,dataset:{},setAttribute(){}}};
BVDrivingView.prototype.updateSigns.call(view);
unit='km/h';
BVDrivingView.prototype.updateSigns.call(view);
assert.deepEqual(drawn,['SPEED','LIMIT','62','mph','100','km/h']);
console.log('Driving View sign and unit-switch tests passed');
