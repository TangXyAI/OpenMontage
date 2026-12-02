import test from 'node:test';
import assert from 'node:assert/strict';
import {normalize} from '../src/board/normalize.js';
test('legacy and malformed optional board fields become safe empty collections',()=>{
  const state=normalize({stages:[null,{name:'a',produces:{bad:true}}],events:[null],media:{renders:null},storyboard:{scenes:[null,{id:'1',takes:null}]}});
  assert.deepEqual(state.stages[0].produces,[]);assert.deepEqual(state.events,[]);assert.deepEqual(state.media.renders,[]);assert.deepEqual(state.storyboard.scenes[0].takes,[]);
});
