// Turns engine output into rows the UI and the Rovo agent can show without more lookups.
import { allergenName, REGIMES } from './allergens.js';
import { indexData, describePath, applyIngredientSpec } from './engine.js';

const TYPE_LABEL = {
  LABEL_MISSING: 'Mandatory label update',
  SUPPLIER_CROSS_CONTACT: 'Supplier cross-contact',
  LINE_CROSS_CONTACT: 'Shared line cross-contact',
  OVER_DECLARED: 'Possible over-declaration',
};

export function presentFinding(data, f) {
  const idx = indexData(data);
  const product = idx.recipes.get(f.productId);
  const line = f.lineId ? idx.lines.get(f.lineId) : null;
  let source = '';
  if (f.type === 'LINE_CROSS_CONTACT') {
    source = `${line?.name ?? f.lineId}: carried by ${f.sourceProducts.map((id) => idx.recipes.get(id)?.name ?? id).join(', ')}`;
  } else if (f.paths?.length) {
    source = describePath(data, f.paths[0]);
    if (f.paths.length > 1) source += ` (+${f.paths.length - 1} more path${f.paths.length > 2 ? 's' : ''})`;
  }
  let action;
  switch (f.type) {
    case 'LABEL_MISSING':
      action = `Declare ${allergenName(f.allergen)} on the ${f.market} label (${REGIMES[f.market]?.citation}).`;
      break;
    case 'SUPPLIER_CROSS_CONTACT':
      action = `Risk-assess and verify supplier controls. Precautionary labelling is voluntary${f.palDeclared ? '; a "may contain" statement is already on the label' : ''}.`;
      break;
    case 'LINE_CROSS_CONTACT':
      action = `Verify the line cleaning removes ${allergenName(f.allergen)}, or change run order. Then review precautionary labelling${f.palDeclared ? ' (already declared)' : ''}.`;
      break;
    default:
      action = 'Review whether the declaration is still needed.';
  }
  return {
    key: f.key,
    type: f.type,
    typeLabel: TYPE_LABEL[f.type],
    severity: f.severity,
    productId: f.productId,
    productName: product?.name ?? f.productId,
    sku: product?.sku ?? '',
    market: f.market ?? '',
    lineId: f.lineId ?? '',
    lineName: line?.name ?? '',
    allergen: f.allergen,
    allergenName: allergenName(f.allergen),
    source,
    action,
    palDeclared: !!f.palDeclared,
  };
}

// One row per product and allergen, listing every market whose label needs it.
export function groupLabelRows(rows) {
  const groups = new Map();
  for (const r of rows.filter((x) => x.type === 'LABEL_MISSING')) {
    const k = `${r.productId}:${r.allergen}`;
    if (!groups.has(k)) groups.set(k, { ...r, key: `GROUP:${k}`, markets: [] });
    groups.get(k).markets.push(r.market);
  }
  return [...groups.values()].map((g) => ({
    ...g,
    market: g.markets.join(', '),
    action: `Add ${g.allergenName} to the Contains statement on the ${g.markets.join(', ')} label${g.markets.length > 1 ? 's' : ''}.`,
  }));
}

export function presentSimulation(data, sim) {
  const idx = indexData(data);
  const nextData = applyIngredientSpec(data, sim.change);
  const ing = idx.ingredients.get(sim.change.ingredientId);
  return {
    change: sim.change,
    ingredientName: ing?.name ?? sim.change.ingredientId,
    previousSupplier: ing?.supplier ?? '',
    previousContains: ing?.contains ?? [],
    previousMayContain: ing?.mayContain ?? [],
    introduced: sim.introduced.map((f) => presentFinding(nextData, f)),
    labelGroups: groupLabelRows(sim.introduced.map((f) => presentFinding(nextData, f))),
    resolved: sim.resolved.map((f) => presentFinding(data, f)),
    affectedProducts: sim.affectedProducts.map((id) => ({ id, name: idx.recipes.get(id)?.name ?? id })),
    affectedLines: sim.affectedLines.map((id) => ({ id, name: idx.lines.get(id)?.name ?? id })),
    whereUsed: sim.whereUsed.map((u) => ({ ...u, name: idx.recipes.get(u.recipeId)?.name ?? u.recipeId, pathText: describePath(data, u.path) })),
    tasks: sim.tasks,
    counts: {
      label: sim.introduced.filter((f) => f.type === 'LABEL_MISSING').length,
      labelProducts: new Set(sim.introduced.filter((f) => f.type === 'LABEL_MISSING').map((f) => f.productId)).size,
      supplier: sim.introduced.filter((f) => f.type === 'SUPPLIER_CROSS_CONTACT').length,
      line: sim.introduced.filter((f) => f.type === 'LINE_CROSS_CONTACT').length,
      lines: sim.affectedLines.length,
      resolved: sim.resolved.length,
    },
  };
}
