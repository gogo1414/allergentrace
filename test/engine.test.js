import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  recordAssessment, computeFindings, simulateIngredientChange, applyApprovedChange, whereUsed, supplierDecisionsNeeded,
  productProfile, RecipeCycleError, applyIngredientSpec, indexData, resolveRecipe, describePath,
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
  // Supplier reviews were done as tasks before approval, so nothing stays open.
  assert.deepEqual(computeFindings(next), []);
  assert.equal(next.ingredients.find((i) => i.id === 'ING-CHOCCHIP').supplier, 'Brightmoor Cocoa Works');
  assert.ok(next.recipes.find((r) => r.id === 'P-CLASSIC').labels.US.contains.includes('SOY'));
  assert.ok(next.lines.find((l) => l.id === 'L2').cleaningValidated.includes('SOY'));
  // original data is untouched
  assert.ok(!data.recipes.find((r) => r.id === 'P-CLASSIC').labels.US.contains.includes('SOY'));
});

test('supplier review outcome: "may contain" decision reaches every market label of the affected products', () => {
  const data = sampleData();
  const sim = simulateIngredientChange(data, scenario('choc-chip-supplier'));
  assert.deepEqual(supplierDecisionsNeeded(sim), ['SESAME']);
  const affected = [...new Set(sim.introduced.filter((f) => f.type === 'SUPPLIER_CROSS_CONTACT').map((f) => f.productId))];
  const pal = applyApprovedChange(data, sim, { decisions: { SESAME: 'pal' } });
  for (const id of affected) {
    const p = pal.recipes.find((r) => r.id === id);
    for (const m of p.markets) assert.ok(p.labels[m].mayContain.includes('SESAME'), `${id} ${m}`);
  }
  assert.ok(pal.assessments.filter((a) => a.allergen === 'SESAME').every((a) => a.outcome === 'pal'));
  const none = applyApprovedChange(data, sim, { decisions: { SESAME: 'no-pal' } });
  assert.ok(!none.recipes.find((r) => r.id === affected[0]).labels.US.mayContain.includes('SESAME'));
  assert.deepEqual(computeFindings(none), []);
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

test('a supplier assessment closes the review only for that supplier', () => {
  const data = sampleData();
  const changed = applyIngredientSpec(data, scenario('choc-chip-supplier'));
  assert.equal(computeFindings(changed).filter((f) => f.type === 'SUPPLIER_CROSS_CONTACT').length, 4);
  const decided = recordAssessment(changed, { productId: 'P-CLASSIC', allergen: 'SESAME', outcome: 'pal' });
  assert.equal(computeFindings(decided).filter((f) => f.type === 'SUPPLIER_CROSS_CONTACT').length, 3);
  assert.ok(decided.recipes.find((r) => r.id === 'P-CLASSIC').labels.EU.mayContain.includes('SESAME'));
  // A different supplier for the same chips reopens the review.
  const again = applyIngredientSpec(decided, { ingredientId: 'ING-CHOCCHIP', supplier: 'Another Mill', contains: ['MILK', 'SOY'], mayContain: ['SESAME'] });
  assert.equal(computeFindings(again).filter((f) => f.type === 'SUPPLIER_CROSS_CONTACT').length, 4);
});

test('export then import round-trips the sample factory', async () => {
  const { exportTables, importTables } = await import('../src/engine/importer.js');
  const data = sampleData();
  const res = importTables(exportTables(data), { company: 'Round trip' });
  assert.equal(res.ok, true, res.errors.join('\n'));
  assert.deepEqual(res.counts, { ingredients: 23, intermediates: 4, products: 11, lines: 3 });
  assert.deepEqual(computeFindings(res.data), []);
  const sim = simulateIngredientChange(res.data, scenario('choc-chip-supplier'));
  assert.equal(sim.tasks.length, 7);
});

test('import reports unknown components, markets and lines', async () => {
  const { importTables } = await import('../src/engine/importer.js');
  const res = importTables({
    ingredients: 'id\tname\tsupplier\tcontains\tmay contain\nI1\tFlour\tMill\twheat\t',
    recipes: 'recipe id\trecipe name\ttype\tcomponent id\tsku\tmarkets\tlines\nP1\tBread\tproduct\tI1\tB-1\tUS JP\tL9\nP1\tBread\tproduct\tX9\t\t\t',
    labels: 'product id,market,contains,may contain\nP1,US,wheat,',
    lines: 'line id\tline name\tverified cleaning scope\tverified on\nL1\tOven\t\t',
  });
  assert.equal(res.ok, false);
  const all = res.errors.join('\n');
  assert.match(all, /unknown market JP/);
  assert.match(all, /unknown line L9/);
  assert.match(all, /X9 is neither an ingredient id nor a recipe id/);
});
