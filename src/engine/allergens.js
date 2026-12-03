// Allergen codes and regulatory regimes used by the engine.
// Sources are shown in the UI; see research/allergen_domain_facts.md.

export const ALLERGENS = {
  MILK: { name: 'Milk' },
  EGG: { name: 'Egg' },
  FISH: { name: 'Fish' },
  CRUSTACEAN: { name: 'Crustacean shellfish' },
  MOLLUSC: { name: 'Molluscs' },
  TREE_NUT: { name: 'Tree nuts' },
  PEANUT: { name: 'Peanuts' },
  WHEAT: { name: 'Wheat' },
  GLUTEN_CEREAL: { name: 'Other gluten cereals (rye, barley, oats)' },
  SOY: { name: 'Soy' },
  SESAME: { name: 'Sesame' },
  CELERY: { name: 'Celery' },
  MUSTARD: { name: 'Mustard' },
  SULPHITE: { name: 'Sulphites (>10 mg/kg as SO2)' },
  LUPIN: { name: 'Lupin' },
};

export const ALLERGEN_CODES = Object.keys(ALLERGENS);

const EU_14 = [
  'WHEAT', 'GLUTEN_CEREAL', 'CRUSTACEAN', 'EGG', 'FISH', 'PEANUT', 'SOY', 'MILK',
  'TREE_NUT', 'CELERY', 'MUSTARD', 'SESAME', 'SULPHITE', 'LUPIN', 'MOLLUSC',
];

export const REGIMES = {
  US: {
    market: 'US',
    name: 'United States: 9 major food allergens',
    citation: 'FD&C Act 201(qq) as amended by FALCPA (2004) and the FASTER Act (2021)',
    allergens: ['MILK', 'EGG', 'FISH', 'CRUSTACEAN', 'TREE_NUT', 'PEANUT', 'WHEAT', 'SOY', 'SESAME'],
  },
  EU: {
    market: 'EU',
    name: 'European Union: 14 substances (Annex II)',
    citation: 'Regulation (EU) No 1169/2011, Annex II',
    allergens: EU_14,
  },
  UK: {
    market: 'UK',
    name: 'United Kingdom: 14 allergens',
    citation: 'Retained Regulation (EU) No 1169/2011, Annex II (FSA)',
    allergens: EU_14,
  },
};

export const MARKETS = Object.keys(REGIMES);

export function allergenName(code) {
  return ALLERGENS[code]?.name ?? code;
}

export function isRegulated(code, market) {
  return REGIMES[market]?.allergens.includes(code) ?? false;
}

// Free-text parsing for agent inputs ("soy lecithin, sesame seeds").
const ALIASES = [
  ['MILK', ['milk', 'dairy', 'butter', 'whey', 'casein', 'lactose', 'cheese']],
  ['EGG', ['egg']],
  ['FISH', ['fish', 'anchov', 'salmon', 'tuna']],
  ['CRUSTACEAN', ['crustacean', 'shrimp', 'prawn', 'crab', 'lobster']],
  ['MOLLUSC', ['mollus', 'oyster', 'mussel', 'squid', 'clam']],
  ['PEANUT', ['peanut', 'groundnut']],
  ['TREE_NUT', ['tree nut', 'almond', 'hazelnut', 'walnut', 'cashew', 'pecan', 'pistachio', 'macadamia', 'brazil nut']],
  ['WHEAT', ['wheat', 'spelt', 'khorasan']],
  ['GLUTEN_CEREAL', ['gluten', 'rye', 'barley', 'oat']],
  ['SOY', ['soy', 'soya', 'lecithin (soy)']],
  ['SESAME', ['sesame', 'tahini']],
  ['CELERY', ['celery', 'celeriac']],
  ['MUSTARD', ['mustard']],
  ['SULPHITE', ['sulphite', 'sulfite', 'sulphur dioxide', 'sulfur dioxide', 'so2']],
  ['LUPIN', ['lupin', 'lupine']],
];

export function parseAllergenText(text) {
  if (Array.isArray(text)) return normalizeCodes(text);
  const out = [];
  const lower = String(text ?? '').toLowerCase();
  if (!lower.trim() || /^(none|no|n\/a|nothing)$/.test(lower.trim())) return out;
  for (const token of lower.split(/,|;|\band\b|\//)) {
    const t = token.trim();
    if (!t) continue;
    const direct = t.replace(/\s+/g, '_').toUpperCase();
    if (ALLERGENS[direct]) { if (!out.includes(direct)) out.push(direct); continue; }
    for (const [code, words] of ALIASES) {
      if (words.some((w) => new RegExp(`\\b${w.replace(/[()]/g, '\\$&')}`).test(t)) && !out.includes(code)) out.push(code);
    }
  }
  // "sunflower lecithin" must not count as soy.
  return out;
}

export function normalizeCodes(list) {
  const out = [];
  for (const raw of list ?? []) {
    const code = String(raw).trim().toUpperCase();
    if (ALLERGENS[code] && !out.includes(code)) out.push(code);
  }
  return out;
}
