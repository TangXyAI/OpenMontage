import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

for (const name of ['openplan3d-scene.openplan.json', 'openplan3d-scene-example.openplan.json']) {
  test(`${name} has coherent project geometry`, () => {
    const project = JSON.parse(readFileSync(new URL(`../templates/${name}`, import.meta.url)));
    assert.ok(project.id && project.floors.length);
    for (const floor of project.floors) {
      const elements = ['walls', 'doors', 'windows', 'furniture', 'textAnnotations'].flatMap(key => floor[key] || []);
      assert.equal(new Set(elements.map(element => element.id)).size, elements.length);
      const walls = new Set(floor.walls.map(wall => wall.id));
      for (const opening of [...(floor.doors || []), ...(floor.windows || [])]) assert.ok(walls.has(opening.wallId));
      const numbers = value => { if (typeof value === 'number') assert.ok(Number.isFinite(value)); else if (value && typeof value === 'object') Object.values(value).forEach(numbers); };
      numbers(floor);
      if (name.includes('example')) for (const key of ['walls', 'doors', 'windows', 'furniture', 'textAnnotations']) assert.ok(floor[key].length, key);
    }
  });
}
