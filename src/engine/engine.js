// AllergenTrace calculation engine. Pure functions over a plain data object:
// {
//   ingredients: [{ id, name, supplier, contains: [code], mayContain: [code], specRef? }],
//   recipes: [{ id, name, kind: 'intermediate' | 'product', components: [{ type: 'ingredient'|'recipe', id }],
//               markets?: ['US'|'EU'|'UK'], lines?: [lineId], labels?: { [market]: { contains: [code], mayContain: [code] } } }],
//   lines: [{ id, name, cleaningValidated: [code], validatedOn? }],
// }

import { REGIMES, isRegulated, allergenName } from './allergens.js';

export class RecipeCycleError extends Error {
  constructor(path) {
    super(`Recipe cycle detected: ${path.join(' -> ')}`);
    this.path = path;
  }
}

export function indexData(data) {
  const ingredients = new Map((data.ingredients ?? []).map((i) => [i.id, i]));
  const recipes = new Map((data.recipes ?? []).map((r) => [r.id, r]));
  const lines = new Map((data.lines ?? []).map((l) => [l.id, l]));
  return { data, ingredients, recipes, lines };
}

function addPath(map, code, path) {
  if (!map.has(code)) map.set(code, []);
  map.get(code).push(path);
}

// Resolve every allergen a recipe contains (and may contain via supplier cross-contact),
// with the ingredient path that brought it in. Paths read from ingredient to the recipe itself.
export function resolveRecipe(idx, recipeId, memo = new Map(), stack = []) {
  if (memo.has(recipeId)) return memo.get(recipeId);
  if (stack.includes(recipeId)) throw new RecipeCycleError([...stack, recipeId]);
  const recipe = idx.recipes.get(recipeId);
  if (!recipe) throw new Error(`Unknown recipe ${recipeId}`);
  const contains = new Map();
  const mayContain = new Map();
  const nextStack = [...stack, recipeId];
  for (const comp of recipe.components ?? []) {
    if (comp.type === 'ingredient') {
      const ing = idx.ingredients.get(comp.id);
      if (!ing) throw new Error(`Recipe ${recipeId} references unknown ingredient ${comp.id}`);
      for (const code of ing.contains ?? []) addPath(contains, code, [ing.id, recipeId]);
      for (const code of ing.mayContain ?? []) addPath(mayContain, code, [ing.id, recipeId]);
    } else {
      const sub = resolveRecipe(idx, comp.id, memo, nextStack);
      for (const [code, paths] of sub.contains) for (const p of paths) addPath(contains, code, [...p, recipeId]);
      for (const [code, paths] of sub.mayContain) for (const p of paths) addPath(mayContain, code, [...p, recipeId]);
    }
  }
  const result = { contains, mayContain };
  memo.set(recipeId, result);
  return result;
}

export function products(idx) {
  return [...idx.recipes.values()].filter((r) => r.kind === 'product');
}

// Union of allergens each line carries (from products that contain them).
export function lineAllergens(idx, memo = new Map()) {
  const out = new Map();
  for (const line of idx.lines.values()) out.set(line.id, new Map());
  for (const p of products(idx)) {
    const { contains } = resolveRecipe(idx, p.id, memo);
    for (const lineId of p.lines ?? []) {
      const m = out.get(lineId);
      if (!m) continue;
      for (const code of contains.keys()) {
        if (!m.has(code)) m.set(code, []);
        m.get(code).push(p.id);
      }
    }
  }
  return out;
}

function relevantToProduct(code, product) {
  return (product.markets ?? []).some((m) => isRegulated(code, m));
}

export function assessmentKey(productId, allergen, ingredientId, supplier) {
  return `${productId}|${allergen}|${ingredientId}|${supplier ?? ''}`;
}

// All findings for the current data. Each finding has a stable key so before/after can be diffed.
export function computeFindings(data) {
  const idx = indexData(data);
  const memo = new Map();
  const perLine = lineAllergens(idx, memo);
  const assessed = new Set((data.assessments ?? []).map((a) => assessmentKey(a.productId, a.allergen, a.ingredientId, a.supplier)));
  const findings = [];
  for (const p of products(idx)) {
    const { contains, mayContain } = resolveRecipe(idx, p.id, memo);
    for (const market of p.markets ?? []) {
      const regime = REGIMES[market];
      if (!regime) continue;
      const label = p.labels?.[market] ?? { contains: [], mayContain: [] };
      const declared = new Set(label.contains ?? []);
      for (const code of regime.allergens) {
        if (contains.has(code) && !declared.has(code)) {
          findings.push({
            key: `LABEL_MISSING:${p.id}:${market}:${code}`,
            type: 'LABEL_MISSING', severity: 'critical', productId: p.id, market, allergen: code,
            paths: contains.get(code), citation: regime.citation,
          });
        }
      }
      for (const code of declared) {
        if (!contains.has(code)) {
          findings.push({
            key: `OVER_DECLARED:${p.id}:${market}:${code}`,
            type: 'OVER_DECLARED', severity: 'info', productId: p.id, market, allergen: code, paths: [],
          });
        }
      }
    }
    const pal = new Set(Object.values(p.labels ?? {}).flatMap((l) => l.mayContain ?? []));
    for (const [code, paths] of mayContain) {
      if (contains.has(code) || !relevantToProduct(code, p)) continue;
      // A recorded risk assessment closes the review for that product, allergen and supplier source.
      const sources = [...new Set(paths.map((pp) => pp[0]))];
      if (sources.every((ingId) => assessed.has(assessmentKey(p.id, code, ingId, idx.ingredients.get(ingId)?.supplier)))) continue;
      findings.push({
        key: `SUPPLIER_CROSS_CONTACT:${p.id}:${code}`,
        type: 'SUPPLIER_CROSS_CONTACT', severity: 'review', productId: p.id, allergen: code,
        paths, palDeclared: pal.has(code),
      });
    }
    for (const lineId of p.lines ?? []) {
      const line = idx.lines.get(lineId);
      const carried = perLine.get(lineId);
      if (!line || !carried) continue;
      const validated = new Set(line.cleaningValidated ?? []);
      for (const [code, sources] of carried) {
        if (contains.has(code) || validated.has(code) || !relevantToProduct(code, p)) continue;
        findings.push({
          key: `LINE_CROSS_CONTACT:${p.id}:${lineId}:${code}`,
          type: 'LINE_CROSS_CONTACT', severity: 'review', productId: p.id, lineId, allergen: code,
          sourceProducts: sources.filter((s) => s !== p.id), palDeclared: pal.has(code),
        });
      }
    }
  }
  return findings;
}

export function productProfile(data, productId) {
  const idx = indexData(data);
  const p = idx.recipes.get(productId);
  if (!p || p.kind !== 'product') throw new Error(`Unknown product ${productId}`);
  const { contains, mayContain } = resolveRecipe(idx, productId);
  const findings = computeFindings(data).filter((f) => f.productId === productId);
  return {
    product: p,
    contains: Object.fromEntries(contains),
    mayContain: Object.fromEntries([...mayContain].filter(([c]) => !contains.has(c))),
    findings,
  };
}

// Which recipes and products use an ingredient, directly or through intermediates.
export function whereUsed(data, ingredientId) {
  const idx = indexData(data);
  const memo = new Map();
  const result = [];
  for (const r of idx.recipes.values()) {
    const uses = usesIngredient(idx, r.id, ingredientId, memo, []);
    if (uses) result.push({ recipeId: r.id, kind: r.kind, path: uses });
  }
  return result;
}

function usesIngredient(idx, recipeId, ingredientId, memo, stack) {
  const k = recipeId;
  if (memo.has(k)) return memo.get(k);
  if (stack.includes(recipeId)) throw new RecipeCycleError([...stack, recipeId]);
  const r = idx.recipes.get(recipeId);
  let found = null;
  for (const c of r?.components ?? []) {
    if (c.type === 'ingredient' && c.id === ingredientId) { found = [ingredientId, recipeId]; break; }
    if (c.type === 'recipe') {
      const sub = usesIngredient(idx, c.id, ingredientId, memo, [...stack, recipeId]);
      if (sub) { found = [...sub, recipeId]; break; }
    }
  }
  memo.set(k, found);
  return found;
}

export function applyIngredientSpec(data, change) {
  const next = structuredClone(data);
  const ing = next.ingredients.find((i) => i.id === change.ingredientId);
  if (!ing) throw new Error(`Unknown ingredient ${change.ingredientId}`);
  if (change.supplier) ing.supplier = change.supplier;
  if (change.name) ing.name = change.name;
  ing.contains = [...(change.contains ?? [])];
  ing.mayContain = [...(change.mayContain ?? [])];
  if (change.specRef) ing.specRef = change.specRef;
  return next;
}

// What-if: replace one ingredient's specification and report what changes.
export function simulateIngredientChange(data, change) {
  const before = computeFindings(data);
  const nextData = applyIngredientSpec(data, change);
  const after = computeFindings(nextData);
  const beforeKeys = new Set(before.map((f) => f.key));
  const afterKeys = new Set(after.map((f) => f.key));
  const introduced = after.filter((f) => !beforeKeys.has(f.key));
  const resolved = before.filter((f) => !afterKeys.has(f.key));
  const used = whereUsed(data, change.ingredientId);
  const affectedProducts = [...new Set([
    ...used.filter((u) => u.kind === 'product').map((u) => u.recipeId),
    ...introduced.map((f) => f.productId),
    ...resolved.map((f) => f.productId),
  ])];
  const affectedLines = [...new Set(introduced.filter((f) => f.lineId).map((f) => f.lineId))];
  return {
    change,
    introduced,
    resolved,
    stillOpen: after.filter((f) => beforeKeys.has(f.key)),
    affectedProducts,
    affectedLines,
    whereUsed: used,
    tasks: tasksFromFindings(nextData, introduced, change),
  };
}

// Group findings into the review tasks a QA lead would assign.
export function tasksFromFindings(data, findings, change) {
  const idx = indexData(data);
  const name = (id) => idx.recipes.get(id)?.name ?? idx.lines.get(id)?.name ?? id;
  const tasks = [];
  const labelByProduct = new Map();
  for (const f of findings.filter((x) => x.type === 'LABEL_MISSING')) {
    if (!labelByProduct.has(f.productId)) labelByProduct.set(f.productId, new Map());
    const m = labelByProduct.get(f.productId);
    if (!m.has(f.market)) m.set(f.market, []);
    m.get(f.market).push(f.allergen);
  }
  for (const [productId, markets] of labelByProduct) {
    const parts = [...markets].map(([m, codes]) => `${m}: add ${codes.map(allergenName).join(', ')}`);
    tasks.push({
      key: `LABEL:${productId}`, role: 'label', kind: 'Label update', productId,
      summary: `Label update: ${name(productId)} (${[...markets.keys()].join(', ')})`,
      detail: `Mandatory allergen declaration missing. ${parts.join('; ')}.`,
      markets: Object.fromEntries(markets),
    });
  }
  const lineGroups = new Map();
  for (const f of findings.filter((x) => x.type === 'LINE_CROSS_CONTACT')) {
    if (!lineGroups.has(f.lineId)) lineGroups.set(f.lineId, { allergens: new Set(), products: new Set() });
    lineGroups.get(f.lineId).allergens.add(f.allergen);
    lineGroups.get(f.lineId).products.add(f.productId);
  }
  for (const [lineId, g] of lineGroups) {
    tasks.push({
      key: `CLEANING:${lineId}`, role: 'line', kind: 'Cleaning verification', lineId,
      summary: `Cleaning verification review: ${name(lineId)} (${[...g.allergens].map(allergenName).join(', ')})`,
      detail: `A new allergen on this shared line is outside the line's verified cleaning scope. Products at risk: ${[...g.products].map(name).join(', ')}. Verify the cleaning removes it (or change run order), then review precautionary labelling.`,
      allergens: [...g.allergens],
    });
  }
  const supplier = findings.filter((x) => x.type === 'SUPPLIER_CROSS_CONTACT');
  if (supplier.length) {
    const codes = [...new Set(supplier.map((f) => f.allergen))];
    const ing = idx.ingredients.get(change?.ingredientId);
    tasks.push({
      key: `SUPPLIER:${change?.ingredientId ?? 'unknown'}`, role: 'qa', kind: 'Supplier verification',
      summary: `Supplier cross-contact review: ${ing?.name ?? 'ingredient'} (${codes.map(allergenName).join(', ')})`,
      detail: `Supplier states possible cross-contact with ${codes.map(allergenName).join(', ')}. Complete a risk assessment, verify the supplier's allergen controls, and decide on precautionary labelling (voluntary). Products: ${[...new Set(supplier.map((f) => name(f.productId)))].join(', ')}.`,
      allergens: codes,
    });
  }
  return tasks;
}

// Allergens that the supplier review of this change has to decide on (precautionary statement or not).
export function supplierDecisionsNeeded(simulation) {
  return [...new Set(simulation.introduced.filter((x) => x.type === 'SUPPLIER_CROSS_CONTACT').map((x) => x.allergen))];
}

// After approval: record the new spec, the label declarations the label tasks added,
// and the outcome QA recorded for each supplier cross-contact allergen.
// meta.decisions maps allergen code -> 'pal' (add "may contain") | 'no-pal' (no statement needed).
export function applyApprovedChange(data, simulation, meta = {}) {
  const next = applyIngredientSpec(data, simulation.change);
  const decisions = meta.decisions ?? {};
  next.assessments = next.assessments ?? [];
  for (const f of simulation.introduced.filter((x) => x.type === 'SUPPLIER_CROSS_CONTACT')) {
    const outcome = decisions[f.allergen] ?? 'reviewed';
    for (const ingId of new Set(f.paths.map((pp) => pp[0]))) {
      const supplier = next.ingredients.find((i) => i.id === ingId)?.supplier;
      next.assessments.push({ productId: f.productId, allergen: f.allergen, ingredientId: ingId, supplier,
        outcome, issueKey: meta.issueKey ?? null, at: meta.at ?? null });
    }
    if (outcome === 'pal') {
      const p = next.recipes.find((r) => r.id === f.productId);
      p.labels = p.labels ?? {};
      for (const m of p.markets ?? []) {
        const l = (p.labels[m] = p.labels[m] ?? { contains: [], mayContain: [] });
        l.mayContain = l.mayContain ?? [];
        if (!l.mayContain.includes(f.allergen) && !(l.contains ?? []).includes(f.allergen)) l.mayContain.push(f.allergen);
      }
    }
  }
  for (const f of simulation.introduced.filter((x) => x.type === 'LABEL_MISSING')) {
    const p = next.recipes.find((r) => r.id === f.productId);
    p.labels = p.labels ?? {};
    const label = (p.labels[f.market] = p.labels[f.market] ?? { contains: [], mayContain: [] });
    if (!label.contains.includes(f.allergen)) label.contains.push(f.allergen);
  }
  for (const t of simulation.tasks.filter((x) => x.role === 'line')) {
    const line = next.lines.find((l) => l.id === t.lineId);
    for (const code of t.allergens) if (!line.cleaningValidated.includes(code)) line.cleaningValidated.push(code);
  }
  return next;
}

export function describePath(data, path) {
  const idx = indexData(data);
  return path.map((id) => {
    const ing = idx.ingredients.get(id);
    if (ing) return ing.supplier ? `${ing.name} (${ing.supplier})` : ing.name;
    return idx.recipes.get(id)?.name ?? id;
  }).join(' → ');
}

// Record a manual precautionary-labelling decision for open supplier cross-contact findings.
export function recordAssessment(data, { productId, allergen, outcome, note, by, at }) {
  const next = structuredClone(data);
  const p = next.recipes.find((r) => r.id === productId && r.kind === 'product');
  if (!p) throw new Error(`Unknown product ${productId}`);
  const idx = indexData(next);
  const { mayContain } = resolveRecipe(idx, productId);
  const paths = mayContain.get(allergen);
  if (!paths) throw new Error('No supplier cross-contact for that allergen');
  next.assessments = next.assessments ?? [];
  for (const ingId of new Set(paths.map((pp) => pp[0]))) {
    next.assessments.push({ productId, allergen, ingredientId: ingId, supplier: idx.ingredients.get(ingId)?.supplier,
      outcome, note: note ?? '', by: by ?? null, at: at ?? null });
  }
  if (outcome === 'pal') {
    p.labels = p.labels ?? {};
    for (const m of p.markets ?? []) {
      const l = (p.labels[m] = p.labels[m] ?? { contains: [], mayContain: [] });
      l.mayContain = l.mayContain ?? [];
      if (!l.mayContain.includes(allergen)) l.mayContain.push(allergen);
    }
  }
  return next;
}
