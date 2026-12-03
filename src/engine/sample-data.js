// Fictional sample factory used for onboarding and the demo. Not a real company.

const ing = (id, name, supplier, contains = [], mayContain = []) => ({ id, name, supplier, contains, mayContain });
const I = (id) => ({ type: 'ingredient', id });
const R = (id) => ({ type: 'recipe', id });
const label = (contains, mayContain = []) => ({ contains, mayContain });

export const SAMPLE_COMPANY = 'Northfield Bakehouse (fictional)';

export function sampleData() {
  return {
    company: SAMPLE_COMPANY,
    ingredients: [
      ing('ING-FLOUR', 'Wheat flour', 'Millbrook Mills', ['WHEAT']),
      ing('ING-RYE', 'Whole rye flour', 'Millbrook Mills', ['GLUTEN_CEREAL']),
      ing('ING-OATS', 'Rolled oats', 'Prairie Grain Co.', ['GLUTEN_CEREAL']),
      ing('ING-BUTTER', 'Unsalted butter', 'Greenvale Dairy', ['MILK']),
      ing('ING-MILKPOWDER', 'Skimmed milk powder', 'Greenvale Dairy', ['MILK']),
      ing('ING-WHEY', 'Whey protein concentrate', 'Greenvale Dairy', ['MILK']),
      ing('ING-CHEESE', 'Cheddar cheese powder', 'Greenvale Dairy', ['MILK']),
      ing('ING-EGG', 'Whole egg powder', 'Hillcrest Eggs', ['EGG']),
      ing('ING-SUGAR', 'Cane sugar', 'Sweetfield Sugar'),
      ing('ING-BROWNSUGAR', 'Light brown sugar', 'Sweetfield Sugar'),
      ing('ING-HONEY', 'Clover honey', 'Bee Meadow Apiaries'),
      ing('ING-CHOCCHIP', 'Semi-sweet chocolate chips', 'Cacao & Co.', ['MILK']),
      ing('ING-COCOA', 'Cocoa powder', 'Cacao & Co.'),
      ing('ING-VANILLA', 'Vanilla extract', 'Orchid Flavors'),
      ing('ING-SALT', 'Sea salt', 'Coastline Salt'),
      ing('ING-SODA', 'Baking soda', 'Coastline Salt'),
      ing('ING-SUNOIL', 'High-oleic sunflower oil', 'Sunridge Oils'),
      ing('ING-HAZELNUT', 'Roasted hazelnuts', 'Orchard Valley Nuts', ['TREE_NUT']),
      ing('ING-ALMOND', 'Sliced almonds', 'Orchard Valley Nuts', ['TREE_NUT']),
      ing('ING-PEANUTBUTTER', 'Peanut butter', 'Orchard Valley Nuts', ['PEANUT']),
      ing('ING-RAISIN', 'Golden raisins (sulphite-treated)', 'Sunvine Dried Fruit', ['SULPHITE']),
      ing('ING-SESAME', 'Hulled sesame seeds', 'Spice Route Ltd', ['SESAME']),
      ing('ING-HERBS', 'Herb seasoning blend', 'Spice Route Ltd'),
    ],
    recipes: [
      { id: 'R-CHOCDOUGH', name: 'Chocolate chunk dough', kind: 'intermediate',
        components: [I('ING-FLOUR'), I('ING-BUTTER'), I('ING-SUGAR'), I('ING-BROWNSUGAR'), I('ING-EGG'), I('ING-CHOCCHIP'), I('ING-VANILLA'), I('ING-SALT'), I('ING-SODA')] },
      { id: 'R-OATDOUGH', name: 'Oat dough base', kind: 'intermediate',
        components: [I('ING-OATS'), I('ING-FLOUR'), I('ING-BUTTER'), I('ING-BROWNSUGAR'), I('ING-EGG'), I('ING-SODA')] },
      { id: 'R-CHOCCLUSTER', name: 'Chocolate oat clusters', kind: 'intermediate',
        components: [I('ING-OATS'), I('ING-HONEY'), I('ING-SUNOIL'), I('ING-CHOCCHIP')] },
      { id: 'R-CRACKERBASE', name: 'Cracker dough base', kind: 'intermediate',
        components: [I('ING-FLOUR'), I('ING-RYE'), I('ING-SUNOIL'), I('ING-SALT')] },

      { id: 'P-CLASSIC', name: 'Classic Chocolate Chunk Cookie', kind: 'product', sku: 'NB-101',
        components: [R('R-CHOCDOUGH')], markets: ['US', 'EU'], lines: ['L1'],
        labels: { US: label(['WHEAT', 'MILK', 'EGG']), EU: label(['WHEAT', 'MILK', 'EGG']) } },
      { id: 'P-DOUBLE', name: 'Double Chocolate Cookie', kind: 'product', sku: 'NB-102',
        components: [R('R-CHOCDOUGH'), I('ING-COCOA')], markets: ['US', 'EU'], lines: ['L1'],
        labels: { US: label(['WHEAT', 'MILK', 'EGG']), EU: label(['WHEAT', 'MILK', 'EGG']) } },
      { id: 'P-HAZELNUT', name: 'Hazelnut Chocolate Cookie', kind: 'product', sku: 'NB-103',
        components: [R('R-CHOCDOUGH'), I('ING-HAZELNUT')], markets: ['US', 'EU', 'UK'], lines: ['L1'],
        labels: { US: label(['WHEAT', 'MILK', 'EGG', 'TREE_NUT']), EU: label(['WHEAT', 'MILK', 'EGG', 'TREE_NUT']), UK: label(['WHEAT', 'MILK', 'EGG', 'TREE_NUT']) } },
      { id: 'P-OATRAISIN', name: 'Oat Raisin Cookie', kind: 'product', sku: 'NB-104',
        components: [R('R-OATDOUGH'), I('ING-RAISIN')], markets: ['US', 'EU'], lines: ['L1'],
        labels: { US: label(['WHEAT', 'MILK', 'EGG']), EU: label(['WHEAT', 'GLUTEN_CEREAL', 'MILK', 'EGG', 'SULPHITE']) } },
      { id: 'P-PEANUT', name: 'Peanut Butter Cookie', kind: 'product', sku: 'NB-105',
        components: [I('ING-FLOUR'), I('ING-PEANUTBUTTER'), I('ING-BUTTER'), I('ING-SUGAR'), I('ING-EGG')], markets: ['US'], lines: ['L1'],
        labels: { US: label(['WHEAT', 'PEANUT', 'MILK', 'EGG']) } },

      { id: 'P-BITES', name: 'Chocolate Granola Bites', kind: 'product', sku: 'NB-201',
        components: [R('R-CHOCCLUSTER'), I('ING-MILKPOWDER')], markets: ['US', 'EU'], lines: ['L2'],
        labels: { US: label(['MILK']), EU: label(['MILK', 'GLUTEN_CEREAL']) } },
      { id: 'P-GRANOLA', name: 'Honey Oat Granola', kind: 'product', sku: 'NB-202',
        components: [I('ING-OATS'), I('ING-HONEY'), I('ING-SUNOIL'), I('ING-ALMOND')], markets: ['US', 'EU', 'UK'], lines: ['L2'],
        labels: { US: label(['TREE_NUT']), EU: label(['GLUTEN_CEREAL', 'TREE_NUT']), UK: label(['GLUTEN_CEREAL', 'TREE_NUT']) } },
      { id: 'P-PROTEINBAR', name: 'Peanut Protein Bar', kind: 'product', sku: 'NB-203',
        components: [I('ING-OATS'), I('ING-PEANUTBUTTER'), I('ING-HONEY'), I('ING-WHEY')], markets: ['US'], lines: ['L2'],
        labels: { US: label(['PEANUT', 'MILK']) } },

      { id: 'P-SESAMECRACKER', name: 'Sesame Rye Crackers', kind: 'product', sku: 'NB-301',
        components: [R('R-CRACKERBASE'), I('ING-SESAME')], markets: ['US', 'EU'], lines: ['L3'],
        labels: { US: label(['WHEAT', 'SESAME']), EU: label(['WHEAT', 'GLUTEN_CEREAL', 'SESAME']) } },
      { id: 'P-HERBCRACKER', name: 'Herb Crackers', kind: 'product', sku: 'NB-302',
        components: [R('R-CRACKERBASE'), I('ING-HERBS')], markets: ['US', 'EU', 'UK'], lines: ['L3'],
        labels: { US: label(['WHEAT']), EU: label(['WHEAT', 'GLUTEN_CEREAL']), UK: label(['WHEAT', 'GLUTEN_CEREAL']) } },
      { id: 'P-CHEDDAR', name: 'Cheddar Crackers', kind: 'product', sku: 'NB-303',
        components: [R('R-CRACKERBASE'), I('ING-CHEESE')], markets: ['US'], lines: ['L3'],
        labels: { US: label(['WHEAT', 'MILK']) } },
    ],
    lines: [
      { id: 'L1', name: 'Line 1: Cookie depositor', cleaningValidated: ['PEANUT', 'TREE_NUT', 'SULPHITE', 'GLUTEN_CEREAL'], validatedOn: '2026-09-14' },
      { id: 'L2', name: 'Line 2: Bar and cluster former', cleaningValidated: ['PEANUT', 'MILK', 'TREE_NUT'], validatedOn: '2026-10-02' },
      { id: 'L3', name: 'Line 3: Cracker sheeter', cleaningValidated: ['SESAME', 'MILK'], validatedOn: '2026-08-21' },
    ],
  };
}

// Demo scenarios offered in the issue panel.
export const SAMPLE_SCENARIOS = [
  {
    id: 'choc-chip-supplier',
    title: 'Switch chocolate chip supplier to Valrosa Foods',
    change: {
      ingredientId: 'ING-CHOCCHIP', supplier: 'Valrosa Foods',
      contains: ['MILK', 'SOY'], mayContain: ['SESAME'],
      specRef: 'Valrosa spec VF-CC-55: sugar, chocolate liquor, cocoa butter, milk fat, soy lecithin. Produced in a facility that also handles sesame.',
    },
  },
  {
    id: 'herb-blend-reformulation',
    title: 'Herb seasoning blend reformulated with celery seed',
    change: {
      ingredientId: 'ING-HERBS', supplier: 'Spice Route Ltd',
      contains: ['CELERY'], mayContain: [],
      specRef: 'Spice Route spec SR-HB-12 rev C: oregano, thyme, garlic, celery seed.',
    },
  },
];
