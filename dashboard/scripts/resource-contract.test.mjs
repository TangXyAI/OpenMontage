import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resourceContractErrors, projectLiteralErrors, reportContractErrors, structuredContractErrors, noSpecificDetailAccess, boardSourceErrors } from './check-resource-contract.mjs';
import { resourceContractPlugin } from './resource-contract-vite.mjs';

test('generic resource contract rejects bespoke field and project branches',()=>{
  const source=readFileSync(new URL('../src/board/Resources.tsx',import.meta.url),'utf8');
  assert.deepEqual(resourceContractErrors(source),[]);
  assert.ok(resourceContractErrors('const output = details.new_field;').length);
  assert.ok(resourceContractErrors("const output = details['new_field'];").length);
  assert.ok(resourceContractErrors('const specific = details;').length);
  assert.ok(resourceContractErrors('const value = item.details.new_field;').length);
  assert.ok(resourceContractErrors("const value = item['details'];").length);
  assert.ok(noSpecificDetailAccess('const value = details.new_field;').length);
  assert.ok(noSpecificDetailAccess('const value = item.details.new_field;').length);
  assert.ok(noSpecificDetailAccess("const value = item.details['new_field'];").length);
  assert.ok(noSpecificDetailAccess('const { new_field } = item.details;').length);
  assert.deepEqual(noSpecificDetailAccess('const value = item.details.shots;',{reportFields:['shots']}),[]);
  assert.ok(projectLiteralErrors("const record = stage.review_artifacts.episode_01_new_resource;").length);
  assert.ok(reportContractErrors('const value = stage?.review_artifacts?.new_project_report;').length);
  assert.ok(reportContractErrors("const value = stage.review_artifacts['new_project_report'];").length);
  assert.ok(reportContractErrors("const value = stage['review_artifacts']['new_project_report'];").length);
  assert.deepEqual(reportContractErrors('const value = stage?.review_artifacts?.staging_draft;'),[]);
  assert.ok(structuredContractErrors("if (key === 'new_field') show(value);").length);
  assert.ok(structuredContractErrors('switch (key) { default: break; }').length);
  assert.ok(boardSourceErrors('Resources.tsx','const specific = details.new_field;').length);
  assert.ok(boardSourceErrors('OtherComponent.tsx',"const x = stage.review_artifacts['episode_01_new'];").length);
  assert.ok(boardSourceErrors('OtherComponent.tsx','const record = item.details;').length);
  assert.ok(boardSourceErrors('OtherComponent.tsx','const { details } = item;').length);
  assert.ok(boardSourceErrors('OtherComponent.tsx','const { details: record } = item;').length);
  assert.ok(boardSourceErrors('OtherComponent.tsx',"const match = item.id === 'new-resource';").length);
  assert.ok(boardSourceErrors('OtherComponent.tsx',"const match = ['one','two'].includes(item.id);").length);
});

test('all current board components satisfy the enforced resource contract',()=>{
  const script=new URL('./check-resource-contract.mjs',import.meta.url);
  assert.doesNotThrow(()=>execFileSync(process.execPath,[fileURLToPath(script)],{stdio:'pipe'}));
  const pkg=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'));
  assert.equal(pkg.scripts.prebuild,'node scripts/check-resource-contract.mjs');
  assert.ok(readFileSync(new URL('../vite.config.ts',import.meta.url),'utf8').includes('resourceContractPlugin(boardPath)'));
});

test('development server rejects resource-specific source during hot reload',()=>{
  const plugin=resourceContractPlugin('/workspace/dashboard/src/board/');
  const context={error(message){throw new Error(message);}};
  assert.throws(()=>plugin.transform.call(context,'const sample = details.new_field;','/workspace/dashboard/src/board/Resources.tsx'),/generic structured renderer/i);
  assert.doesNotThrow(()=>plugin.transform.call(context,'const display = <StructuredResourceFields value={details}/>;','/workspace/dashboard/src/board/Resources.tsx'));
  assert.doesNotThrow(()=>plugin.transform.call(context,'const sample = details.new_field;','/workspace/other/Resources.tsx'));
});
