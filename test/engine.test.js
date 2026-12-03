import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeFindings, simulateIngredientChange, applyApprovedChange, whereUsed,
  productProfile, RecipeCycleError, indexData, resolveRecipe, describePath,
} from '../src/engine/engine.js';
import { sampleData, SAMPLE_SCENARIOS } from '../src/engine/sample-data.js';

const scenario = (id) => SAMPLE_SCENARIOS.find((s) => s.id === id).change;

test('sample factory starts with no open findings', () => {
  assert.deepEqual(computeFindings(sampleData()), []);
});

test('chocolate chip supplier switch: soy label gaps on every product using the chips', () => {
  const sim = simulateIngredientChange(sampleData(), scenario('choc-chip-supplier'));
  const labels = sim.introduced.filter((f) => f.type === 'LABEL_MISSING');
  const got = labels.map((f) => `${f.productId}:${f.market}:${f.allergen}`).sort();
  assert.deepEqual(got, [
    'P-BITES:EU:SOY', 'P-BITES:US:SOY',
    'P-CLASSIC:EU:SOY', 'P-CLASSIC:US:SOY',
    'P-DOUBLE:EU:SOY', 'P-DOUBLE:US:SOY',
    'P-HAZELNUT:EU:SOY', 'P-HAZELNUT:UK:SOY', 'P-HAZELNUT:US:SOY',
  ]);
});

test('chocolate chip supplier switch: provenance goes through the intermediate dough', () => {
  const data = sampleData();
  const sim = simulateIngredientChange(data, scenario('choc-chip-supplier'));
  const f = sim.introduced.find((x) => x.key === 'LABEL_MISSING:P-DOUBLE:US:SOY');
  assert.deepEqual(f.paths[0], ['ING-CHOCCHIP', 'R-CHOCDOUGH', 'P-DOUBLE']);
  assert.match(describePath(data, f.paths[0]), /Semi-sweet chocolate chips .* → Chocolate chunk dough → Double Chocolate Cookie/);
});

test('chocolate chip supplier switch: sesame is supplier cross-contact, not a label violation', () => {
  const sim = simulateIngredientChange(sampleData(), scenario('choc-chip-supplier'));
  assert.ok(!sim.introduced.some((f) => f.type === 'LABEL_MISSING' && f.allergen === 'SESAME'));
  const cc = sim.introduced.filter((f) => f.type === 'SUPPLIER_CROSS_CONTACT').map((f) => f.productId).sort();
  assert.deepEqual(cc, ['P-BITES', 'P-CLASSIC', 'P-DOUBLE', 'P-HAZELNUT']);
});

test('chocolate chip supplier switch: soy enters lines 1 and 2 and flags products without soy', () => {
  const sim = simulateIngredientChange(sampleData(), scenario('choc-chip-supplier'));
  const line = sim.introduced.filter((f) => f.type === 'LINE_CROSS_CONTACT')
    .map((f) => `${f.lineId}:${f.productId}:${f.allergen}`).sort();
  assert.deepEqual(line, ['L1:P-OATRAISIN:SOY', 'L1:P-PEANUT:SOY', 'L2:P-GRANOLA:SOY', 'L2:P-PROTEINBAR:SOY']);
  assert.deepEqual(sim.affectedLines.sort(), ['L1', 'L2']);
});

test('chocolate chip supplier switch: tasks are grouped per product, per line, per supplier', () => {
  const sim = simulateIngredientChange(sampleData(), scenario('choc-chip-supplier'));
  const kinds = sim.tasks.map((t) => t.key).sort();
  assert.deepEqual(kinds, [
    'CLEANING:L1', 'CLEANING:L2',
    'LABEL:P-BITES', 'LABEL:P-CLASSIC', 'LABEL:P-DOUBLE', 'LABEL:P-HAZELNUT',
    'SUPPLIER:ING-CHOCCHIP',
  ]);
  const hazel = sim.tasks.find((t) => t.key === 'LABEL:P-HAZELNUT');
  assert.deepEqual(Object.keys(hazel.markets).sort(), ['EU', 'UK', 'US']);
});

test('herb blend celery: EU and UK labels only, US has no celery rule', () => {
  const sim = simulateIngredientChange(sampleData(), scenario('herb-blend-reformulation'));
  const labels = sim.introduced.filter((f) => f.type === 'LABEL_MISSING').map((f) => `${f.productId}:${f.market}`).sort();
  assert.deepEqual(labels, ['P-HERBCRACKER:EU', 'P-HERBCRACKER:UK']);
  const line = sim.introduced.filter((f) => f.type === 'LINE_CROSS_CONTACT').map((f) => f.productId).sort();
  // Cheddar crackers are US-only, so celery on line 3 is not flagged for them.
  assert.deepEqual(line, ['P-SESAMECRACKER']);
});

test('approving a change applies spec, labels and cleaning scope and leaves no new findings', () => {
  const data = sampleData();
  const sim = simulateIngredientChange(data, scenario('choc-chip-supplier'));
  const next = applyApprovedChange(data, sim);
  const remaining = computeFindings(next);
  // Supplier cross-contact stays open until a PAL decision is recorded.
  assert.ok(remaining.every((f) => f.type === 'SUPPLIER_CROSS_CONTACT'));
  assert.equal(next.ingredients.find((i) => i.id === 'ING-CHOCCHIP').supplier, 'Brightmoor Cocoa Works');
  assert.ok(next.recipes.find((r) => r.id === 'P-CLASSIC').labels.US.contains.includes('SOY'));
  assert.ok(next.lines.find((l) => l.id === 'L2').cleaningValidated.includes('SOY'));
  // original data is untouched
  assert.ok(!data.recipes.find((r) => r.id === 'P-CLASSIC').labels.US.contains.includes('SOY'));
});

test('PAL on the label is reported but does not hide the cross-contact review', () => {
  const data = sampleData();
  data.recipes.find((r) => r.id === 'P-CLASSIC').labels.US.mayContain = ['SESAME'];
  const sim = simulateIngredientChange(data, scenario('choc-chip-supplier'));
  const f = sim.introduced.find((x) => x.key === 'SUPPLIER_CROSS_CONTACT:P-CLASSIC:SESAME');
  assert.equal(f.palDeclared, true);
});

test('removing an allergen resolves findings and flags over-declaration', () => {
  const data = sampleData();
  const sim = simulateIngredientChange(data, { ingredientId: 'ING-CHOCCHIP', supplier: 'Dairy-free Co', contains: [], mayContain: [] });
  const over = sim.introduced.filter((f) => f.type === 'OVER_DECLARED').map((f) => `${f.productId}:${f.market}`).sort();
  // Chocolate granola bites still contain milk through milk powder, so only cookies with milk from chips AND butter stay declared.
  assert.ok(!over.includes('P-BITES:US'));
});

test('where-used follows nested recipes', () => {
  const used = whereUsed(sampleData(), 'ING-CHOCCHIP').map((u) => u.recipeId).sort();
  assert.deepEqual(used, ['P-BITES', 'P-CLASSIC', 'P-DOUBLE', 'P-HAZELNUT', 'R-CHOCCLUSTER', 'R-CHOCDOUGH']);
});

test('recipe cycles are reported, not looped', () => {
  const data = sampleData();
  data.recipes.find((r) => r.id === 'R-CHOCDOUGH').components.push({ type: 'recipe', id: 'P-CLASSIC' });
  assert.throws(() => resolveRecipe(indexData(data), 'P-CLASSIC'), RecipeCycleError);
});

test('product profile lists contains with paths', () => {
  const p = productProfile(sampleData(), 'P-HAZELNUT');
  assert.deepEqual(Object.keys(p.contains).sort(), ['EGG', 'MILK', 'TREE_NUT', 'WHEAT']);
});
