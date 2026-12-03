import Resolver from '@forge/resolver';
import {
  computeFindings, simulateIngredientChange, applyApprovedChange, supplierDecisionsNeeded, whereUsed, productProfile, indexData, describePath, recordAssessment,
} from './engine/engine.js';
import { importTables, exportTables, TEMPLATES } from './engine/importer.js';
import { sampleData, SAMPLE_SCENARIOS } from './engine/sample-data.js';
import { normalizeCodes, parseAllergenText, allergenName, ALLERGEN_CODES, ALLERGENS, REGIMES, MARKETS } from './engine/allergens.js';
import { presentFinding, presentSimulation } from './engine/present.js';
import * as store from './store.js';
import * as jira from './jira.js';

const resolver = new Resolver();

function issueKeyFrom(req) {
  const key = req.context?.extension?.issue?.key;
  if (!key) throw new Error('This action is only available on a Jira issue.');
  return key;
}

function factorySummary(data) {
  const findings = computeFindings(data);
  return {
    findings: findings.map((f) => presentFinding(data, f)),
    counts: {
      products: data.recipes.filter((r) => r.kind === 'product').length,
      ingredients: data.ingredients.length,
      lines: data.lines.length,
      label: findings.filter((f) => f.type === 'LABEL_MISSING').length,
      review: findings.filter((f) => f.severity === 'review').length,
    },
  };
}

function cleanChange(input) {
  return {
    ingredientId: String(input.ingredientId ?? ''),
    supplier: String(input.supplier ?? '').slice(0, 120),
    contains: normalizeCodes(input.contains),
    mayContain: normalizeCodes(input.mayContain).filter((c) => !normalizeCodes(input.contains).includes(c)),
    specRef: String(input.specRef ?? '').slice(0, 1000),
  };
}

resolver.define('getMeta', async () => ({
  allergens: ALLERGEN_CODES.map((code) => ({ code, name: ALLERGENS[code].name })),
  regimes: MARKETS.map((m) => ({ market: m, name: REGIMES[m].name, citation: REGIMES[m].citation, allergens: REGIMES[m].allergens })),
  scenarios: SAMPLE_SCENARIOS.map((s) => ({ id: s.id, title: s.title, change: s.change })),
}));

resolver.define('getFactory', async () => {
  const data = await store.getFactory();
  const settings = await store.getSettings();
  const idx = indexData(data);
  return {
    data,
    settings,
    summary: factorySummary(data),
    profiles: data.recipes.filter((r) => r.kind === 'product').map((p) => {
      const prof = productProfile(data, p.id);
      return {
        id: p.id, name: p.name, sku: p.sku, markets: p.markets ?? [], lines: (p.lines ?? []).map((l) => idx.lines.get(l)?.name ?? l),
        labels: p.labels ?? {},
        contains: Object.keys(prof.contains),
        containsPaths: Object.fromEntries(Object.entries(prof.contains).map(([c, paths]) => [c, describePath(data, paths[0])])),
        mayContain: Object.keys(prof.mayContain),
      };
    }),
    usage: Object.fromEntries(data.ingredients.map((i) => [i.id, whereUsed(data, i.id).filter((u) => u.kind === 'product').length])),
  };
});

resolver.define('loadSample', async (req) => {
  await store.setFactory(sampleData());
  await store.appendAudit({ type: 'SAMPLE_LOADED', accountId: req.context.accountId, text: 'Loaded the Fernhollow Bakehouse sample factory (fictional).' });
  return { ok: true };
});

resolver.define('clearFactory', async (req) => {
  await store.setFactory(store.emptyFactory());
  await store.appendAudit({ type: 'CLEARED', accountId: req.context.accountId, text: 'Cleared all factory data.' });
  return { ok: true };
});

resolver.define('saveIngredient', async (req) => {
  const { id, contains, mayContain, supplier } = req.payload;
  const data = await store.getFactory();
  const ing = data.ingredients.find((i) => i.id === id);
  if (!ing) throw new Error('Unknown ingredient');
  const before = `${ing.supplier}: contains ${ing.contains.join(', ') || 'none'}; may contain ${ing.mayContain.join(', ') || 'none'}`;
  ing.contains = normalizeCodes(contains);
  ing.mayContain = normalizeCodes(mayContain).filter((c) => !ing.contains.includes(c));
  if (supplier) ing.supplier = String(supplier).slice(0, 120);
  await store.setFactory(data);
  await store.appendAudit({ type: 'INGREDIENT_EDITED', accountId: req.context.accountId, text: `Edited ${ing.name} directly (was ${before}).` });
  return factorySummary(data);
});

resolver.define('saveLine', async (req) => {
  const { id, cleaningValidated, validatedOn } = req.payload;
  const data = await store.getFactory();
  const line = data.lines.find((l) => l.id === id);
  if (!line) throw new Error('Unknown line');
  line.cleaningValidated = normalizeCodes(cleaningValidated);
  if (validatedOn) line.validatedOn = String(validatedOn).slice(0, 10);
  await store.setFactory(data);
  await store.appendAudit({ type: 'LINE_EDITED', accountId: req.context.accountId, text: `Updated the verified cleaning scope of ${line.name}.` });
  return factorySummary(data);
});

resolver.define('saveLabel', async (req) => {
  const { productId, market, contains, mayContain } = req.payload;
  const data = await store.getFactory();
  const p = data.recipes.find((r) => r.id === productId && r.kind === 'product');
  if (!p || !MARKETS.includes(market)) throw new Error('Unknown product or market');
  p.labels = p.labels ?? {};
  p.labels[market] = { contains: normalizeCodes(contains), mayContain: normalizeCodes(mayContain) };
  await store.setFactory(data);
  await store.appendAudit({ type: 'LABEL_EDITED', accountId: req.context.accountId, text: `Updated the ${market} label of ${p.name}.` });
  return factorySummary(data);
});

resolver.define('saveSettings', async (req) => {
  const s = req.payload ?? {};
  const settings = { labelOwner: s.labelOwner ?? null, lineOwner: s.lineOwner ?? null, qaOwner: s.qaOwner ?? null };
  await store.setSettings(settings);
  return settings;
});

resolver.define('getAudit', async () => store.getAudit());

// ---------- Issue panel ----------

async function changeState(issueKey) {
  const prop = await jira.getChangeProperty(issueKey);
  if (!prop) return { issueKey, stage: 'draft', change: null };
  if (prop.tasks?.length) {
    const statuses = await jira.taskStatuses(prop.tasks.map((t) => t.issueKey));
    prop.tasks = prop.tasks.map((t) => ({ ...t, ...statuses[t.issueKey] }));
  }
  return { issueKey, ...prop };
}

resolver.define('getChange', async (req) => changeState(issueKeyFrom(req)));

resolver.define('simulate', async (req) => {
  const data = await store.getFactory();
  const change = cleanChange(req.payload.change ?? {});
  if (!data.ingredients.some((i) => i.id === change.ingredientId)) throw new Error('Pick an ingredient first.');
  return presentSimulation(data, simulateIngredientChange(data, change));
});

resolver.define('saveSimulation', async (req) => {
  const issueKey = issueKeyFrom(req);
  const existing = await jira.getChangeProperty(issueKey);
  if (existing?.tasks?.length) throw new Error('Review tasks already exist for this change. Approve or remove them before changing the specification.');
  const data = await store.getFactory();
  const change = cleanChange(req.payload.change ?? {});
  const sim = presentSimulation(data, simulateIngredientChange(data, change));
  const value = { stage: 'assessed', change, assessedAt: new Date().toISOString(), assessedBy: req.context.accountId, simulation: sim, tasks: [] };
  await jira.setChangeProperty(issueKey, value);
  return changeState(issueKey);
});

resolver.define('createTasks', async (req) => {
  const issueKey = issueKeyFrom(req);
  const prop = await jira.getChangeProperty(issueKey);
  if (!prop?.simulation) throw new Error('Calculate the impact first.');
  if (prop.tasks?.length) return changeState(issueKey);
  const settings = await store.getSettings();
  // Unset owners fall back to the person creating the tasks, so nothing is left unassigned.
  const me = req.context.accountId;
  const created = await jira.createReviewTasks(issueKey, prop.simulation.tasks, {
    label: settings.labelOwner ?? me, line: settings.lineOwner ?? me, qa: settings.qaOwner ?? me,
  });
  prop.tasks = created;
  prop.stage = 'in-review';
  await jira.setChangeProperty(issueKey, prop);
  await jira.addComment(issueKey, [
    `AllergenTrace created ${created.length} review task${created.length === 1 ? '' : 's'} for the ${prop.simulation.ingredientName} change: ${created.map((c) => c.issueKey).join(', ')}.`,
    'This change can be approved in the Allergen impact panel once every task is done.',
  ]);
  return changeState(issueKey);
});

resolver.define('approve', async (req) => {
  const issueKey = issueKeyFrom(req);
  const state = await changeState(issueKey);
  const noImpact = state.stage === 'assessed' && !(state.simulation?.tasks?.length);
  if (state.stage !== 'in-review' && !noImpact) throw new Error('Nothing to approve yet.');
  state.tasks = state.tasks ?? [];
  const open = state.tasks.filter((t) => t.category !== 'done');
  if (open.length) throw new Error(`${open.length} review task${open.length === 1 ? ' is' : 's are'} still open: ${open.map((t) => t.issueKey).join(', ')}.`);
  // Re-check against current master data: someone may have changed it since the assessment.
  const data = await store.getFactory();
  const fresh = simulateIngredientChange(data, state.change);
  const covered = new Set(state.tasks.map((t) => t.taskKey));
  const uncovered = fresh.tasks.filter((t) => !covered.has(t.key));
  if (uncovered.length) {
    throw new Error(`Master data changed since the assessment and ${uncovered.length} new review item${uncovered.length === 1 ? ' is' : 's are'} needed (${uncovered.map((t) => t.summary).join('; ')}). Reassess the change.`);
  }
  const decisions = Object.fromEntries(Object.entries(state.supplierDecisions ?? {}).map(([k, v]) => [k, v.outcome]));
  const undecided = supplierDecisionsNeeded(fresh).filter((c) => !decisions[c]);
  if (undecided.length) throw new Error(`Record the supplier review outcome for ${undecided.map(allergenName).join(', ')} first.`);
  const next = applyApprovedChange(data, fresh, { issueKey, at: new Date().toISOString(), decisions });
  await store.setFactory(next);
  const approvedAt = new Date().toISOString();
  const prop = await jira.getChangeProperty(issueKey);
  prop.stage = 'approved';
  prop.approvedAt = approvedAt;
  prop.approvedBy = { accountId: req.context.accountId };
  await jira.setChangeProperty(issueKey, prop);
  await store.appendAudit({
    type: 'CHANGE_APPROVED', accountId: req.context.accountId, issueKey,
    text: `${state.simulation.ingredientName}: supplier ${state.change.supplier || 'unchanged'}, contains ${state.change.contains.map(allergenName).join(', ') || 'none'}. Labels and cleaning scope updated for ${state.simulation.affectedProducts.length} products.`,
  });
  let movedTo = null;
  try { movedTo = await jira.transitionToDone(issueKey); } catch (e) { movedTo = null; }
  await jira.addComment(issueKey, [
    `Change approved in AllergenTrace. All ${state.tasks.length} review tasks were done.`,
    `Master data updated: ${state.simulation.ingredientName} now from ${state.change.supplier || 'the same supplier'}; label declarations and verified cleaning scope updated.`,
    ...Object.entries(decisions).map(([code, o]) => `Supplier review outcome for ${allergenName(code)}: ${o === 'pal' ? '"may contain" added to the affected labels' : 'no precautionary statement needed'}.`),
  ]);
  return { ...(await changeState(issueKey)), movedTo };
});

// QA records the outcome of the supplier cross-contact review for one allergen before approval.
resolver.define('setSupplierDecision', async (req) => {
  const issueKey = issueKeyFrom(req);
  const { allergen, outcome } = req.payload ?? {};
  if (!['pal', 'no-pal'].includes(outcome)) throw new Error('Unknown outcome.');
  const prop = await jira.getChangeProperty(issueKey);
  if (prop?.stage !== 'in-review') throw new Error('Supplier outcomes are recorded while the change is in review.');
  if (!supplierDecisionsNeeded(prop.simulation).includes(allergen)) throw new Error('No supplier cross-contact review for that allergen.');
  prop.supplierDecisions = { ...(prop.supplierDecisions ?? {}), [allergen]: { outcome, by: req.context.accountId, at: new Date().toISOString() } };
  await jira.setChangeProperty(issueKey, prop);
  return changeState(issueKey);
});

resolver.define('resetChange', async (req) => {
  const issueKey = issueKeyFrom(req);
  const prop = await jira.getChangeProperty(issueKey);
  if (prop?.stage === 'approved') throw new Error('An approved change cannot be reset.');
  if (prop?.tasks?.length) throw new Error('Review tasks already exist. Close them in Jira first.');
  await jira.setChangeProperty(issueKey, { stage: 'draft' });
  return changeState(issueKey);
});

resolver.define('exportData', async () => ({ tables: exportTables(await store.getFactory()), templates: TEMPLATES }));

// Recorded supplier assessments are not part of the pasted tables; keep the ones that still match the imported data.
function carryAssessments(current, res) {
  if (!res.ok) return res;
  const ings = new Map(res.data.ingredients.map((i) => [i.id, i.supplier]));
  const prods = new Set(res.data.recipes.filter((r) => r.kind === 'product').map((r) => r.id));
  res.data.assessments = (current.assessments ?? []).filter((a) => prods.has(a.productId) && ings.get(a.ingredientId) === a.supplier);
  return res;
}

resolver.define('importPreview', async (req) => {
  const res = carryAssessments(await store.getFactory(), importTables(req.payload?.tables ?? {}, { company: req.payload?.company }));
  const summary = res.ok ? factorySummary(res.data) : null;
  return { ok: res.ok, errors: res.errors.slice(0, 30), warnings: res.warnings.slice(0, 30), counts: res.counts, findings: summary?.counts ?? null };
});

resolver.define('importApply', async (req) => {
  const res = carryAssessments(await store.getFactory(), importTables(req.payload?.tables ?? {}, { company: req.payload?.company }));
  if (!res.ok) throw new Error(`Fix ${res.errors.length} error${res.errors.length === 1 ? '' : 's'} before importing.`);
  await store.setFactory(res.data);
  await store.appendAudit({ type: 'IMPORTED', accountId: req.context.accountId,
    text: `Imported ${res.counts.ingredients} ingredients, ${res.counts.intermediates} intermediates, ${res.counts.products} products and ${res.counts.lines} lines.` });
  return factorySummary(res.data);
});

resolver.define('recordAssessment', async (req) => {
  const { productId, allergen, outcome, note } = req.payload ?? {};
  if (!['pal', 'no-pal'].includes(outcome)) throw new Error('Choose a decision.');
  const data = await store.getFactory();
  const next = recordAssessment(data, { productId, allergen, outcome, note: String(note ?? '').slice(0, 500), by: req.context.accountId, at: new Date().toISOString() });
  await store.setFactory(next);
  const p = next.recipes.find((r) => r.id === productId);
  await store.appendAudit({ type: 'ASSESSED', accountId: req.context.accountId,
    text: `${p?.name ?? productId}: supplier cross-contact with ${allergenName(allergen)} assessed. ${outcome === 'pal' ? 'Precautionary statement added to its labels.' : 'No precautionary statement needed.'}${note ? ` Note: ${String(note).slice(0, 200)}` : ''}` });
  return factorySummary(next);
});

export const handler = resolver.getDefinitions();

// ---------- Rovo actions ----------

function findIngredient(data, query) {
  const q = String(query ?? '').trim().toLowerCase();
  if (!q) return null;
  return data.ingredients.find((i) => i.id.toLowerCase() === q)
    ?? data.ingredients.find((i) => i.name.toLowerCase() === q)
    ?? data.ingredients.find((i) => i.name.toLowerCase().includes(q) || q.includes(i.name.toLowerCase()))
    ?? data.ingredients.find((i) => q.split(/\s+/).filter((w) => w.length > 3).every((w) => i.name.toLowerCase().includes(w)));
}

function findProduct(data, query) {
  const q = String(query ?? '').trim().toLowerCase();
  const products = data.recipes.filter((r) => r.kind === 'product');
  return products.find((p) => p.id.toLowerCase() === q || (p.sku ?? '').toLowerCase() === q)
    ?? products.find((p) => p.name.toLowerCase() === q)
    ?? products.find((p) => p.name.toLowerCase().includes(q) || q.includes(p.name.toLowerCase()));
}

const noData = { status: 'no-data', message: 'No factory data is loaded. Open the AllergenTrace project page and load data (or the sample factory) first.' };

export async function actionSimulate(payload) {
  const data = await store.getFactory();
  if (!data.ingredients.length) return noData;
  const ing = findIngredient(data, payload.ingredient);
  if (!ing) return { status: 'unknown-ingredient', message: `No ingredient matches "${payload.ingredient}".`, ingredients: data.ingredients.map((i) => i.name) };
  const contains = parseAllergenText(payload.contains);
  const change = {
    ingredientId: ing.id,
    supplier: payload.supplier ? String(payload.supplier) : ing.supplier,
    contains,
    mayContain: parseAllergenText(payload.mayContain).filter((c) => !contains.includes(c)),
  };
  const sim = presentSimulation(data, simulateIngredientChange(data, change));
  return {
    status: 'ok',
    note: 'What-if only. Nothing was saved. Findings are review prompts for the QA team, not legal advice.',
    ingredient: `${ing.name} (current supplier ${ing.supplier}; contains ${ing.contains.map(allergenName).join(', ') || 'none'})`,
    proposed: `supplier ${change.supplier}; contains ${change.contains.map(allergenName).join(', ') || 'none'}; may contain ${change.mayContain.map(allergenName).join(', ') || 'none'}`,
    counts: sim.counts,
    affectedProducts: sim.affectedProducts.map((p) => p.name),
    mandatoryLabelUpdates: sim.introduced.filter((f) => f.type === 'LABEL_MISSING').map((f) => `${f.productName} [${f.market}] add ${f.allergenName}. Path: ${f.source}`),
    crossContactReviews: sim.introduced.filter((f) => f.severity === 'review').map((f) => `${f.productName}: ${f.typeLabel} ${f.allergenName}. ${f.source}`),
    resolved: sim.resolved.map((f) => `${f.productName}: ${f.typeLabel} ${f.allergenName}${f.market ? ` [${f.market}]` : ''} would no longer apply`),
    reviewTasksThatWouldBeCreated: sim.tasks.map((t) => t.summary),
  };
}

export async function actionProductProfile(payload) {
  const data = await store.getFactory();
  if (!data.recipes.length) return noData;
  const p = findProduct(data, payload.product);
  if (!p) return { status: 'unknown-product', message: `No product matches "${payload.product}".`, products: data.recipes.filter((r) => r.kind === 'product').map((r) => r.name) };
  const prof = productProfile(data, p.id);
  return {
    status: 'ok',
    product: `${p.name} (${p.sku ?? p.id})`,
    markets: p.markets,
    lines: (p.lines ?? []).map((id) => data.lines.find((l) => l.id === id)?.name ?? id),
    contains: Object.entries(prof.contains).map(([code, paths]) => `${allergenName(code)} via ${describePath(data, paths[0])}`),
    supplierMayContain: Object.entries(prof.mayContain).map(([code, paths]) => `${allergenName(code)} via ${describePath(data, paths[0])}`),
    labels: Object.fromEntries(Object.entries(p.labels ?? {}).map(([m, l]) => [m, { contains: l.contains.map(allergenName), mayContain: (l.mayContain ?? []).map(allergenName) }])),
    openFindings: prof.findings.map((f) => presentFinding(data, f)).map((f) => `${f.typeLabel}: ${f.allergenName}${f.market ? ` [${f.market}]` : ''}. ${f.action}`),
  };
}

export async function actionWhereUsed(payload) {
  const data = await store.getFactory();
  if (!data.ingredients.length) return noData;
  const ing = findIngredient(data, payload.ingredient);
  if (!ing) return { status: 'unknown-ingredient', message: `No ingredient matches "${payload.ingredient}".`, ingredients: data.ingredients.map((i) => i.name) };
  const used = whereUsed(data, ing.id);
  return {
    status: 'ok',
    ingredient: `${ing.name} from ${ing.supplier}`,
    products: used.filter((u) => u.kind === 'product').map((u) => {
      const p = data.recipes.find((r) => r.id === u.recipeId);
      return `${p.name} (${(p.markets ?? []).join(', ')}; ${(p.lines ?? []).map((l) => data.lines.find((x) => x.id === l)?.name ?? l).join(', ')}) via ${describePath(data, u.path)}`;
    }),
    intermediates: used.filter((u) => u.kind !== 'product').map((u) => data.recipes.find((r) => r.id === u.recipeId)?.name),
  };
}

// Optional free-text scope: a market (US, EU, UK), a finding kind (label, supplier, line, over) and/or a product name.
function filterFindings(findings, scope) {
  const q = String(scope ?? '').toLowerCase();
  if (!q.trim() || /^(all|everything|any)$/.test(q.trim())) return findings;
  const markets = ['us', 'eu', 'uk'].filter((m) => new RegExp(`\\b${m}\\b`).test(q)).map((m) => m.toUpperCase());
  const kinds = [];
  if (/label|declar|mandatory/.test(q)) kinds.push('LABEL_MISSING');
  if (/supplier/.test(q)) kinds.push('SUPPLIER_CROSS_CONTACT');
  if (/line|cleaning/.test(q)) kinds.push('LINE_CROSS_CONTACT');
  if (/over/.test(q)) kinds.push('OVER_DECLARED');
  const products = [...new Set(findings.map((f) => f.productName))].filter((n) => q.includes(n.toLowerCase()));
  return findings.filter((f) => (!markets.length || !f.market || markets.includes(f.market))
    && (!kinds.length || kinds.includes(f.type))
    && (!products.length || products.includes(f.productName)));
}

export async function actionOpenFindings(payload = {}) {
  const data = await store.getFactory();
  if (!data.recipes.length) return noData;
  const findings = filterFindings(computeFindings(data).map((f) => presentFinding(data, f)), payload.scope);
  return {
    status: 'ok',
    total: findings.length,
    message: findings.length ? undefined : 'No open allergen findings: every label matches its recipe and every shared line is within its verified cleaning scope.',
    findings: findings.map((f) => `${f.severity.toUpperCase()} ${f.typeLabel}: ${f.productName}${f.market ? ` [${f.market}]` : ''} ${f.allergenName}. ${f.action}`),
  };
}

// Creates a change-request work item with the assessment already attached, so the panel opens on the result.
export async function actionCreateChangeRequest(payload) {
  const data = await store.getFactory();
  if (!data.ingredients.length) return noData;
  const projectKey = String(payload.projectKey ?? payload.context?.jira?.projectKey ?? '').trim().toUpperCase();
  if (!projectKey) return { status: 'needs-project', message: 'Ask the user which Jira project key the change request belongs in.' };
  const ing = findIngredient(data, payload.ingredient);
  if (!ing) return { status: 'unknown-ingredient', message: `No ingredient matches "${payload.ingredient}".`, ingredients: data.ingredients.map((i) => i.name) };
  const contains = parseAllergenText(payload.contains);
  const change = {
    ingredientId: ing.id,
    supplier: payload.supplier ? String(payload.supplier).slice(0, 120) : ing.supplier,
    contains,
    mayContain: parseAllergenText(payload.mayContain).filter((c) => !contains.includes(c)),
    specRef: String(payload.specReference ?? '').slice(0, 1000),
  };
  const sim = presentSimulation(data, simulateIngredientChange(data, change));
  const summary = `Ingredient change: ${ing.name}${change.supplier !== ing.supplier ? ` to ${change.supplier}` : ''}`.slice(0, 250);
  let created;
  try {
    created = await jira.createChangeIssue(projectKey, summary, [
      `Requested through the Allergen Analyst Rovo agent.`,
      `Ingredient: ${ing.name}. Supplier: ${ing.supplier} to ${change.supplier}.`,
      `New specification contains: ${contains.map(allergenName).join(', ') || 'none'}. Supplier states may contain: ${change.mayContain.map(allergenName).join(', ') || 'none'}.`,
      change.specRef ? `Specification reference: ${change.specRef}` : 'No specification reference given.',
      `Open the Allergen impact panel on this work item to create review tasks.`,
    ]);
  } catch (e) {
    return { status: 'error', message: `Could not create the work item in ${projectKey}: ${String(e.message).slice(0, 200)}` };
  }
  await jira.setChangeProperty(created.key, { stage: 'assessed', change, assessedAt: new Date().toISOString(), assessedBy: null, simulation: sim, tasks: [] });
  return {
    status: 'ok',
    workItem: created.key,
    note: 'The work item was created with the assessment attached. Review tasks are not created yet; the user opens the Allergen impact panel on the work item to create them.',
    counts: sim.counts,
    mandatoryLabelUpdates: sim.labelGroups.map((g) => `${g.productName} [${g.market}] add ${g.allergenName}`),
    reviewTasksToCreate: sim.tasks.map((t) => t.summary),
  };
}
