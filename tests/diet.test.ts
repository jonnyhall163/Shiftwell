// Every diet option in every combination, against every kind of shift.
import test from 'node:test'
import assert from 'node:assert/strict'
import { getFoodPlan } from '../lib/foodEngine'
import { DIET_OPTIONS, dietPrompt } from '../lib/diet'
import type { TodayShift } from '../lib/shiftEngine'

const shift = (startTime: string, endTime: string, isOff = false): TodayShift =>
  ({ label: isOff ? 'Off' : 'Shift', startTime, endTime, isOff, dayInCycle: 1 })
const SHIFTS = [
  shift('', '', true),           // rest day
  shift('06:00', '14:00'),       // early
  shift('14:00', '22:00'),       // late
  shift('22:00', '06:00'),       // night
  shift('03:00', '11:00'),       // fallback timing
]

const NUTS = /\bnuts?\b|peanut|almond|cashew|walnut|hazelnut|pecan|pistachio|granola|muesli|flapjack|cereal bar|protein bar|protein shake|trail mix|chocolate|biscuit|\bcakes?\b|pesto|satay|korma/i
const GLUTEN = /(?<!GF )\b(?<!GF overnight )(toast|oats|overnight oats|oatcakes?|wrap|sandwich|bread|crackers?|pasta|cereal|soup|soy sauce|sausages?|gravy|beer)\b|wholegrain|cereal bar|protein bar|protein shake|tempeh|granola|muesli|flapjack|couscous|barley/i
const DAIRY = /(?<!soya )\byoghurt\b|yogurt|halloumi|cheese|(?<!soya )\bmilk\b|(?<!nut )\bbutter\b|cream|whey|protein bar|protein shake|chocolate|biscuit|(?<!rice )\bcakes?\b|pesto|korma|granola/i
const SHELLFISH = /prawn|shrimp|crab|lobster|mussel|shellfish|squid|scampi|paella|oyster|fish sauce|sushi|scallop|clam|seafood/i
const MEAT = /chicken|turkey|beef|pork|bacon|ham\b|sausage|lamb|\bmeat\b|\bfish\b|tuna/i
const PORK = /pork|bacon|\bham\b|sausage|lean meat/i
const ANIMAL = /\beggs?\b|halloumi|(?<!soya )yoghurt|cheese|honey|whey|cereal bar|protein bar|(?<!plant-based )protein shake/i

const combos: string[][] = [[]]
for (const option of DIET_OPTIONS) for (const c of [...combos]) combos.push([...c, option])

// The food plan's own words, without the "(Vegan, Nut allergy)" note.
const words = (diet: string[] | undefined, s: TodayShift) => {
  const plan = getFoodPlan(s, diet)
  const note = diet?.length ? ` (${diet.join(', ')})` : ''
  return [plan.prepTip.replace(note, ''), ...plan.meals.map(m => `${m.description} ${m.suggestion}`)]
}

function check(diet: string[] | undefined, banned: [string, RegExp][]) {
  for (const s of SHIFTS) for (const text of words(diet, s)) {
    for (const [name, re] of banned) {
      assert.doesNotMatch(text, re, `${name} for [${diet?.join(', ') ?? 'unknown diet'}] at ${s.startTime || 'rest'}: ${text}`)
    }
  }
}

test(`food plan is safe in all ${combos.length} combinations`, () => {
  assert.equal(combos.length, 1024)
  for (const diet of combos) {
    const has = (d: string) => diet.includes(d)
    const vegan = has('Vegan')
    const banned: [string, RegExp][] = []
    if (has('Nut allergy')) banned.push(['nuts', NUTS])
    if (has('Gluten-free')) banned.push(['gluten', GLUTEN])
    if (has('Dairy-free')) banned.push(['dairy', DAIRY])
    if (has('No shellfish')) banned.push(['shellfish', SHELLFISH])
    if (vegan) banned.push(['animal food', ANIMAL])
    if (vegan || has('Vegetarian')) banned.push(['meat or fish', MEAT])
    if (has('No pork') || has('Halal') || has('Kosher')) banned.push(['pork', PORK])
    check(diet, banned)
  }
})

test('the label warning shows for the four safety diets only', () => {
  for (const diet of combos) {
    const expected = ['Nut allergy', 'Gluten-free', 'Dairy-free', 'No shellfish'].some(d => diet.includes(d))
    for (const s of SHIFTS) assert.equal(getFoodPlan(s, diet).warning, expected ? 'Always check the label.' : null, diet.join())
  }
})

test('unknown diet: no nuts, gluten, dairy, shellfish or meat', () => {
  check(undefined, [['nuts', NUTS], ['gluten', GLUTEN], ['dairy', DAIRY], ['shellfish', SHELLFISH], ['meat', MEAT]])
  assert.equal(getFoodPlan(SHIFTS[0]).warning, 'Always check the label.')
  assert.match(dietPrompt(undefined), /could not be loaded/)
  for (const name of ['NUTS', 'GLUTEN', 'DAIRY', 'SHELLFISH']) assert.match(dietPrompt(undefined), new RegExp(name))
})

test('a user with no requirements still gets the usual suggestions', () => {
  const night = words([], SHIFTS[3]).join(' ')
  assert.match(night, /rice cakes with peanut butter/)
  assert.match(night, /protein shake/)
  assert.equal(dietPrompt([]), '')
  assert.equal(dietPrompt(null), '')
})

test('AI prompts carry a strict rule and the hidden foods for each safety diet', () => {
  const RULES: Record<string, string[]> = {
    'Nut allergy': ['cereal bars', 'granola', 'muesli', 'flapjacks', 'protein bars', 'chocolate', 'biscuits', 'cakes', 'pesto', 'satay', 'korma'],
    'Gluten-free': ['bread', 'pasta', 'cereal', 'oats', 'crackers', 'sausages', 'gravy', 'soy sauce', 'beer', 'cereal bars', 'protein bars'],
    'Dairy-free': ['milk', 'butter', 'cheese', 'yoghurt', 'cream', 'whey', 'chocolate', 'biscuits', 'cakes', 'protein bars', 'pesto', 'korma'],
    'No shellfish': ['prawns', 'crab', 'mussels', 'squid', 'scampi', 'paella', 'oyster sauce', 'fish sauce', 'prawn crackers', 'sushi'],
  }
  for (const [diet, hidden] of Object.entries(RULES)) {
    const prompt = dietPrompt([diet])
    for (const food of hidden) assert.ok(prompt.includes(food), `${diet} rule is missing ${food}`)
    assert.match(prompt, /Never suggest any food that contains it or often does/)
    assert.match(prompt, /Never say or imply that a food, product or meal is safe/)
    assert.match(prompt, /always check the label/)
  }
  assert.equal(dietPrompt(Object.keys(RULES)).split('STRICT FOOD SAFETY RULE').length - 1, 4)
})
