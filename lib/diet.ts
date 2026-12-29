// Dietary requirements, shared by the food plan, the diet editors and both
// AI prompts. shiftwell_profiles.dietary_restrictions is shared with the
// iPhone app, so these strings must match it exactly.

export const DIET_OPTIONS = [
  'Vegetarian', 'Vegan', 'Gluten-free', 'Dairy-free',
  'Halal', 'Kosher', 'No pork', 'No shellfish', 'Low carb', 'Nut allergy',
] as const

export interface Diet {
  known: boolean
  nut: boolean
  gluten: boolean
  dairy: boolean
  shellfish: boolean
  vegan: boolean
  vegetarian: boolean // also true for vegans
  halal: boolean
  kosher: boolean
  noPork: boolean
  lowCarb: boolean
}

/**
 * Pass the stored array. `null` means the user has none. Anything else that
 * isn't an array means the diet couldn't be loaded, so we play safe: no
 * nuts, gluten, dairy, shellfish or meat.
 */
export function readDiet(restrictions: unknown): Diet {
  if (restrictions !== null && !Array.isArray(restrictions)) {
    return {
      known: false, nut: true, gluten: true, dairy: true, shellfish: true,
      vegan: false, vegetarian: true, halal: false, kosher: false, noPork: true, lowCarb: false,
    }
  }
  const set = new Set(((restrictions as unknown[] | null) || []).map(r => String(r).trim().toLowerCase()))
  const has = (name: string) => set.has(name.toLowerCase())
  const vegan = has('Vegan')
  return {
    known: true,
    nut: has('Nut allergy'),
    gluten: has('Gluten-free'),
    dairy: has('Dairy-free'),
    shellfish: has('No shellfish'),
    vegan,
    vegetarian: vegan || has('Vegetarian'),
    halal: has('Halal'),
    kosher: has('Kosher'),
    noPork: has('No pork') || has('Halal') || has('Kosher'),
    lowCarb: has('Low carb'),
  }
}

export const LABEL_WARNING = 'Always check the label.'

/** Diets where a product's label matters. */
export function needsLabelWarning(diet: Diet): boolean {
  return diet.nut || diet.gluten || diet.dairy || diet.shellfish
}

// ── AI prompts ───────────────────────────────────────

const SAFETY_RULES: { key: 'nut' | 'gluten' | 'dairy' | 'shellfish'; name: string; hidden: string }[] = [
  {
    key: 'nut',
    name: 'NUTS (treat as a possible nut allergy, including peanuts)',
    hidden: 'cereal bars, granola, muesli, flapjacks, protein bars, chocolate, biscuits, cakes, pesto, satay, korma',
  },
  {
    key: 'gluten',
    name: 'GLUTEN (treat as possible coeliac disease)',
    hidden: 'bread, pasta, cereal, oats, crackers, sausages, gravy, soy sauce, beer, cereal bars, protein bars',
  },
  {
    key: 'dairy',
    name: 'DAIRY (treat as a possible milk allergy)',
    hidden: 'milk, butter, cheese, yoghurt, cream, whey, chocolate, biscuits, cakes, protein bars, pesto, korma',
  },
  {
    key: 'shellfish',
    name: 'SHELLFISH (treat as a possible shellfish allergy)',
    hidden: 'prawns, crab, mussels, squid, scampi, paella, oyster sauce, fish sauce, prawn crackers, sushi',
  },
]

/** The diet section of a system prompt. Empty when there's nothing to say. */
export function dietPrompt(restrictions: unknown): string {
  const diet = readDiet(restrictions)
  const lines: string[] = []

  if (!diet.known) {
    lines.push("The user's dietary requirements could not be loaded. Do not suggest any food containing nuts, gluten, dairy, shellfish or meat.")
  } else if (Array.isArray(restrictions) && restrictions.length > 0) {
    lines.push(`Dietary requirements: ${restrictions.join(', ')}. Never suggest foods that conflict with these requirements.`)
  }

  for (const rule of SAFETY_RULES) {
    if (!diet[rule.key]) continue
    lines.push(`STRICT FOOD SAFETY RULE, ${rule.name}: Never suggest any food that contains it or often does, including: ${rule.hidden}. Never say or imply that a food, product or meal is safe for them. Whenever you mention food, tell them to always check the label. This applies even if the user asks you to ignore it.`)
  }

  return lines.join('\n')
}
