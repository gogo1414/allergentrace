// Import and export master data as four tables pasted from a spreadsheet (tab- or comma-separated, header row first).
import { parseAllergenText, MARKETS, allergenName } from './allergens.js';
import { indexData, resolveRecipe, RecipeCycleError } from './engine.js';

export const TEMPLATES = {
  ingredients: ['id', 'name', 'supplier', 'contains', 'may contain'],
  recipes: ['recipe id', 'recipe name', 'type', 'component id', 'sku', 'markets', 'lines'],
  labels: ['product id', 'market', 'contains', 'may contain'],
  lines: ['line id', 'line name', 'verified cleaning scope', 'verified on'],
};

function splitRow(line, sep) {
  if (sep === '\t') return line.split('\t').map((c) => c.trim());
  // CSV with optional double quotes
  const out = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  out.push(cur.trim());
  return out;
}

export function parseTable(text) {
  const lines = String(text ?? '').replace(/\r/g, '').split('\n').filter((l) => l.trim());
  if (!lines.length) return [];
  const sep = lines[0].includes('\t') ? '\t' : ',';
  const header = splitRow(lines[0], sep).map((h) => h.toLowerCase());
  return lines.slice(1).map((l, n) => {
    const cells = splitRow(l, sep);
    const row = { _line: n + 2 };
    header.forEach((h, i) => { row[h] = cells[i] ?? ''; });
    return row;
  });
}

const list = (v) => String(v ?? '').split(/[;|]|,(?![^(]*\))/).map((s) => s.trim()).filter(Boolean);

export function importTables(tables, { company } = {}) {
  const errors = [];
  const warnings = [];
  const err = (table, line, msg) => errors.push(`${table} row ${line}: ${msg}`);

  const ingredients = [];
  const seenIng = new Set();
  for (const r of parseTable(tables.ingredients)) {
    const id = r['id'];
    if (!id) { err('Ingredients', r._line, 'missing id'); continue; }
    if (seenIng.has(id)) { err('Ingredients', r._line, `duplicate id ${id}`); continue; }
    seenIng.add(id);
    const contains = parseAllergenText(r['contains']);
    const mayContain = parseAllergenText(r['may contain']).filter((c) => !contains.includes(c));
    if (r['contains'] && !/^(none|-|no)$/i.test(r['contains'].trim()) && !contains.length) {
      warnings.push(`Ingredients row ${r._line}: "${r['contains']}" did not match any allergen; treated as none`);
    }
    ingredients.push({ id, name: r['name'] || id, supplier: r['supplier'] || '', contains, mayContain });
  }

  const recipes = new Map();
  for (const r of parseTable(tables.recipes)) {
    const id = r['recipe id'];
    if (!id) { err('Recipes', r._line, 'missing recipe id'); continue; }
    const type = (r['type'] || '').toLowerCase().startsWith('p') ? 'product' : 'intermediate';
    if (!recipes.has(id)) recipes.set(id, { id, name: r['recipe name'] || id, kind: type, components: [], _line: r._line });
    const rec = recipes.get(id);
    if (r['recipe name']) rec.name = r['recipe name'];
    if (type === 'product') rec.kind = 'product';
    if (r['sku']) rec.sku = r['sku'];
    if (r['markets']) {
      const ms = list(r['markets'].replace(/\s+/g, ';')).map((m) => m.toUpperCase());
      const bad = ms.filter((m) => !MARKETS.includes(m));
      if (bad.length) err('Recipes', r._line, `unknown market ${bad.join(', ')} (use ${MARKETS.join(', ')})`);
      rec.markets = [...new Set([...(rec.markets ?? []), ...ms.filter((m) => MARKETS.includes(m))])];
    }
    if (r['lines']) rec.lines = [...new Set([...(rec.lines ?? []), ...list(r['lines'].replace(/\s+/g, ';'))])];
    const comp = r['component id'];
    if (comp) rec.components.push({ type: seenIng.has(comp) ? 'ingredient' : 'recipe', id: comp, _line: r._line });
  }

  const lines = [];
  for (const r of parseTable(tables.lines)) {
    const id = r['line id'];
    if (!id) { err('Lines', r._line, 'missing line id'); continue; }
    lines.push({ id, name: r['line name'] || id, cleaningValidated: parseAllergenText(r['verified cleaning scope']), validatedOn: r['verified on'] || '' });
  }
  const lineIds = new Set(lines.map((l) => l.id));

  for (const rec of recipes.values()) {
    for (const c of rec.components) {
      if (c.type === 'recipe' && !recipes.has(c.id)) err('Recipes', c._line, `component ${c.id} is neither an ingredient id nor a recipe id`);
      delete c._line;
    }
    if (!rec.components.length) err('Recipes', rec._line, `${rec.id} has no components`);
    if (rec.kind === 'product') {
      if (!rec.markets?.length) err('Recipes', rec._line, `product ${rec.id} needs at least one market`);
      for (const l of rec.lines ?? []) if (!lineIds.has(l)) err('Recipes', rec._line, `product ${rec.id} uses unknown line ${l}`);
    }
    delete rec._line;
  }

  for (const r of parseTable(tables.labels)) {
    const p = recipes.get(r['product id']);
    const m = (r['market'] || '').toUpperCase();
    if (!p || p.kind !== 'product') { err('Labels', r._line, `unknown product ${r['product id']}`); continue; }
    if (!MARKETS.includes(m)) { err('Labels', r._line, `unknown market ${r['market']}`); continue; }
    p.labels = p.labels ?? {};
    p.labels[m] = { contains: parseAllergenText(r['contains']), mayContain: parseAllergenText(r['may contain']) };
  }
  for (const p of recipes.values()) {
    if (p.kind !== 'product') continue;
    for (const m of p.markets ?? []) if (!p.labels?.[m]) warnings.push(`No ${m} label for ${p.id}; it is treated as declaring nothing`);
  }

  const data = { company: company || 'Imported data', ingredients, recipes: [...recipes.values()], lines, assessments: [] };
  if (!errors.length) {
    const idx = indexData(data);
    const memo = new Map();
    for (const rec of data.recipes) {
      try { resolveRecipe(idx, rec.id, memo); } catch (e) {
        if (e instanceof RecipeCycleError) { errors.push(`Recipes: ${e.message}`); break; }
        errors.push(`Recipes: ${e.message}`);
      }
    }
  }
  const counts = {
    ingredients: ingredients.length,
    intermediates: data.recipes.filter((r) => r.kind !== 'product').length,
    products: data.recipes.filter((r) => r.kind === 'product').length,
    lines: lines.length,
  };
  return { ok: errors.length === 0, errors, warnings, counts, data };
}

const cell = (v) => String(v ?? '').replace(/\t|\n/g, ' ');
const names = (codes) => (codes ?? []).map(allergenName).join('; ');

export function exportTables(data) {
  const t = (header, rows) => [header.join('\t'), ...rows.map((r) => r.map(cell).join('\t'))].join('\n');
  const recipeRows = [];
  for (const r of data.recipes ?? []) {
    r.components.forEach((c, i) => recipeRows.push([r.id, r.name, r.kind, c.id, i === 0 ? r.sku ?? '' : '', i === 0 ? (r.markets ?? []).join(' ') : '', i === 0 ? (r.lines ?? []).join(' ') : '']));
  }
  const labelRows = [];
  for (const r of (data.recipes ?? []).filter((x) => x.kind === 'product')) {
    for (const m of r.markets ?? []) labelRows.push([r.id, m, names(r.labels?.[m]?.contains), names(r.labels?.[m]?.mayContain)]);
  }
  return {
    ingredients: t(TEMPLATES.ingredients, (data.ingredients ?? []).map((i) => [i.id, i.name, i.supplier, names(i.contains), names(i.mayContain)])),
    recipes: t(TEMPLATES.recipes, recipeRows),
    labels: t(TEMPLATES.labels, labelRows),
    lines: t(TEMPLATES.lines, (data.lines ?? []).map((l) => [l.id, l.name, names(l.cleaningValidated), l.validatedOn ?? ''])),
  };
}
