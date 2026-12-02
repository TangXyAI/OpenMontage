import test from 'node:test';
import assert from 'node:assert/strict';
import {activityRows} from '../src/board/activity.js';
test('parallel starts remain running until the matching number of completions',()=>{
  const events=[{tool:'gen',scene_id:'one',event:'start',ts:'1'},{tool:'gen',scene_id:'one',event:'start',ts:'2'},{tool:'gen',scene_id:'one',event:'finish',ts:'3'}];
  assert.deepEqual(activityRows(events).map(x=>x.event),['finish','start']);
  assert.deepEqual(activityRows([...events,{tool:'gen',scene_id:'one',event:'finish',ts:'4'}]).map(x=>x.event),['finish','finish']);
});
