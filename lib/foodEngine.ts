import type { TodayShift } from './shiftEngine'
import { readDiet, needsLabelWarning, LABEL_WARNING, type Diet } from './diet'

export interface MealWindow {
  label: string
  time: string
  description: string
  suggestion: string
  icon: string
}

export interface FoodPlan {
  /** Set when the diet means the user has to read food labels. */
  warning: string | null
  prepTip: string
  meals: MealWindow[]
}

function addMinutes(time: string, minutes: number): string {
  const [h, m] = time.split(':').map(Number)
  const total = h * 60 + m + minutes
  const newH = Math.floor(total / 60) % 24
  const newM = total % 60
  return `${String(newH).padStart(2, '0')}:${String(newM).padStart(2, '0')}`
}

function subtractMinutes(time: string, minutes: number): string {
  return addMinutes(time, -minutes)
}

// ── Diet-aware suggestions ───────────────────────────
// Every food named here must be safe for the diet passed in: see
// tests/foodEngine.test.ts, which checks every combination.

function listOf(items: string[]): string {
  if (items.length < 2) return items.join('')
  if (items.length === 2) return items.join(' or ')
  return `${items.slice(0, -1).join(', ')}, or ${items[items.length - 1]}`
}

function protein(d: Diet): string {
  if (d.vegan) return d.gluten ? 'plain tofu, lentils, or chickpeas' : 'tofu, tempeh, lentils, or chickpeas'
  if (d.vegetarian) return listOf(['eggs', d.dairy ? 'plain tofu' : 'halloumi', 'lentils', 'chickpeas'])
  if (d.halal) return 'halal chicken, turkey or beef, fish, or eggs'
  if (d.kosher) return 'kosher chicken, turkey or beef, fish, or eggs'
  if (d.noPork) return 'chicken, turkey, beef, fish, or eggs'
  return 'chicken, eggs, fish, or lean meat'
}

const yoghurt = (d: Diet) => (d.dairy ? 'soya yoghurt' : 'yoghurt')
const oats = (d: Diet) => `${d.gluten ? 'GF ' : ''}overnight oats${d.dairy ? ' made with soya milk' : ''}`

// Shop-bought bars and shakes often hide nuts, gluten or milk.
const plainDiet = (d: Diet) => !d.nut && !d.gluten && !d.dairy

function quickSnack(d: Diet): string {
  const items = ['fruit']
  if (!d.nut) {
    items.push('nuts', `rice cakes with ${plainDiet(d) && !d.vegan ? 'peanut butter' : 'nut butter'}`)
  } else {
    items.push('veg sticks with hummus')
    if (!d.vegan) items.push('a boiled egg')
  }
  if (!d.vegan || d.nut) items.push(d.vegan ? 'soya yoghurt' : yoghurt(d))
  return listOf(items)
}

function preMeal(d: Diet): string {
  const items = [oats(d)]
  items.push(d.nut ? (d.gluten ? 'banana on GF toast' : 'banana on toast') : `banana with ${d.gluten || d.dairy ? 'nut' : 'peanut'} butter`)
  if (d.vegan) items.push('a homemade fruit smoothie')
  else if (d.vegetarian) items.push(`${yoghurt(d)} with fruit`)
  else items.push('eggs')
  return listOf(items)
}

function postShiftMeal(d: Diet): string {
  if (d.lowCarb) return `${protein(d)} with plenty of veg and salad. Keep carbs minimal`
  return `${protein(d)} with veg${d.gluten ? ' and rice or potatoes' : ' and rice, potatoes, or wholegrain'}`
}

function mainMeal(d: Diet): string {
  if (d.lowCarb) return `${protein(d)} with roasted veg or a big salad. Skip the heavy carbs`
  if (d.gluten) return `${protein(d)} with rice, potatoes, or quinoa and veg`
  return `${protein(d)} with wholegrain carbs and veg`
}

function restBreakfast(d: Diet): string {
  const toast = d.gluten ? 'GF toast' : 'wholegrain toast'
  if (d.vegan) return `Tofu scramble or ${oats(d)} with fruit${d.nut ? '' : ' and nuts'}`
  if (d.vegetarian) return `Eggs any style, ${toast}, fruit`
  return `${protein(d)} with ${toast} or ${d.gluten ? 'GF oats' : 'oats'} and fruit`
}

function midShiftLunch(d: Diet): string {
  return d.gluten ? 'Rice box or GF wrap' : 'Rice box, wrap, or a sandwich'
}

function lateSnack(d: Diet): string {
  const items = [d.gluten ? 'rice box' : 'wrap, rice box']
  if (d.gluten) items.push(d.nut ? 'veg sticks with hummus' : 'GF oatcakes with nut butter')
  items.push(d.nut ? 'fruit' : 'fruit and nuts')
  return listOf(items)
}

function bedtimeSnack(d: Diet): string {
  const items = ['banana']
  if (!d.nut) items.push('handful of nuts')
  if (plainDiet(d)) items.push(d.vegan ? 'a small plant-based protein shake' : 'a small protein shake')
  else items.push(`a little ${d.vegan ? 'soya yoghurt' : yoghurt(d)}`)
  return listOf(items)
}

// ── Diet restriction note ─────────────────────────────
function dietNote(restrictions: unknown): string {
  if (!Array.isArray(restrictions) || restrictions.length === 0) return ''
  return ` (${restrictions.join(', ')})`
}

// Leave dietaryRestrictions out (or pass anything that isn't a list or null)
// when the diet couldn't be loaded: the plan then avoids everything risky.
export function getFoodPlan(shift: TodayShift, dietaryRestrictions?: string[] | null): FoodPlan {
  const r = dietaryRestrictions
  const d = readDiet(r)
  const warning = needsLabelWarning(d) ? LABEL_WARNING : null

  // ── REST DAY ───────────────────────────────────────
  if (shift.isOff) {
    return {
      warning,
      prepTip: `Rest day, so no shift constraints today. Use this time to batch cook for your upcoming shifts. Even 30 mins of prep saves you all week.${dietNote(r)}`,
      meals: [
        {
          label: 'Meal 1',
          time: '08:00–09:30',
          description: 'Start of day. Take your time with this one.',
          suggestion: `${restBreakfast(d)}. Proper fuel with no rush.`,
          icon: '🌅'
        },
        {
          label: 'Meal 2',
          time: '13:00–14:00',
          description: 'Midday. Keep it balanced.',
          suggestion: `Good day to batch cook. Make extra ${protein(d)} for shift days. It saves you when you're tired and time-poor.`,
          icon: '☀️'
        },
        {
          label: 'Meal 3',
          time: '18:00–19:30',
          description: 'Evening wind-down meal.',
          suggestion: `${mainMeal(d)}. No need to eat late tonight.`,
          icon: '🌙'
        },
      ]
    }
  }

  const start = shift.startTime
  const end = shift.endTime
  const startHour = parseInt(start.split(':')[0])

  // ── EARLY SHIFT ────────────────────────────────────
  if (startHour >= 4 && startHour <= 10) {
    return {
      warning,
      prepTip: `Early start at ${start}. Your biggest enemy is skipping Meal 1. Even something small before you leave is better than nothing. Prep Meal 2 the night before.${dietNote(r)}`,
      meals: [
        {
          label: 'Meal 1',
          time: `${subtractMinutes(start, 45)}–${subtractMinutes(start, 15)}`,
          description: 'Before you leave. Small but essential.',
          suggestion: `Quick and easy: ${preMeal(d)}. Something is always better than nothing.`,
          icon: '⚡'
        },
        {
          label: 'Meal 2',
          time: `${addMinutes(start, 180)}–${addMinutes(start, 240)}`,
          description: 'Mid-shift energy top up.',
          suggestion: `Prepped the night before ideally. ${midShiftLunch(d)} with ${protein(d)}. Avoid heavy carbs here.`,
          icon: '🔋'
        },
        {
          label: 'Meal 3',
          time: `${addMinutes(end, 30)}–${addMinutes(end, 90)}`,
          description: 'Post-shift recovery meal.',
          suggestion: `${postShiftMeal(d)}. You're winding down, so keep it light on carbs.`,
          icon: '🌙'
        },
      ]
    }
  }

  // ── LATE SHIFT ─────────────────────────────────────
  if (startHour >= 11 && startHour <= 17) {
    return {
      warning,
      prepTip: `Late shift starting ${start}. You have time this morning. A proper Meal 1 now sets you up for the whole shift. Pack Meal 2 before you leave.${dietNote(r)}`,
      meals: [
        {
          label: 'Meal 1',
          time: `${addMinutes(start, -180)}–${addMinutes(start, -120)}`,
          description: 'Before your shift. Biggest meal of the day.',
          suggestion: `You have time to cook. ${mainMeal(d)}. This carries you through the first half of the shift.`,
          icon: '🌅'
        },
        {
          label: 'Meal 2',
          time: `${addMinutes(start, 180)}–${addMinutes(start, 240)}`,
          description: "Mid-shift. You're 3 hours in, energy dips now.",
          suggestion: `Grab-and-go from your bag: ${lateSnack(d)}. Something prepped before you left.`,
          icon: '🔋'
        },
        {
          label: 'Meal 3',
          time: `${addMinutes(end, 30)}–${addMinutes(end, 75)}`,
          description: 'Post-shift. Keep it light, sleep is coming.',
          suggestion: `Small and protein-led: ${protein(d)} with veg. Avoid anything heavy or spicy. You want to wind down, not spike your energy.`,
          icon: '🌙'
        },
      ]
    }
  }

  // ── NIGHT SHIFT ────────────────────────────────────
  if (startHour >= 18 || startHour <= 2) {
    return {
      warning,
      prepTip: `Night shift starting ${start}. Meal timing is fully inverted tonight. Avoid heavy meals in the 3–5am window when digestion slows right down.${dietNote(r)}`,
      meals: [
        {
          label: 'Meal 1',
          time: `${subtractMinutes(start, 120)}–${subtractMinutes(start, 60)}`,
          description: 'Pre-shift. Your main meal before you go in.',
          suggestion: `Proper meal: ${mainMeal(d)}. This is your equivalent of lunch. Don't skip it.`,
          icon: '🌆'
        },
        {
          label: 'Meal 2',
          time: `${addMinutes(start, 180)}–${addMinutes(start, 240)}`,
          description: 'Mid-shift. Keep it light, avoid the 3am slump.',
          suggestion: `Easy on the stomach: ${quickSnack(d)}. Avoid anything heavy or fried.`,
          icon: '🌙'
        },
        {
          label: 'Meal 3',
          time: `${addMinutes(end, 30)}–${addMinutes(end, 60)}`,
          description: 'Post-shift. Small meal before sleep.',
          suggestion: `Very light: ${bedtimeSnack(d)}. You're about to sleep, so don't overload your digestion.`,
          icon: '🌅'
        },
      ]
    }
  }

  // Fallback
  return {
    warning,
    prepTip: `Align your meals to your waking hours, not the clock.${dietNote(r)}`,
    meals: [
      { label: 'Meal 1', time: 'On waking', description: 'First meal of your day.', suggestion: `${protein(d)} and slow carbs to start your day well.`, icon: '🌅' },
      { label: 'Meal 2', time: '4–5 hrs later', description: 'Mid-day meal.', suggestion: `Balanced: ${mainMeal(d)}.`, icon: '☀️' },
      { label: 'Meal 3', time: 'Before sleep', description: 'Wind down meal.', suggestion: `Light and protein-led: ${protein(d)} with veg.`, icon: '🌙' },
    ]
  }
}

export function getNextMeal(shift: TodayShift, dietaryRestrictions?: string[] | null): string {
  if (!shift || shift.isOff) return 'Rest day'
  const plan = getFoodPlan(shift, dietaryRestrictions)
  const now = new Date()
  const currentMins = now.getHours() * 60 + now.getMinutes()

  for (const meal of plan.meals) {
    const startStr = meal.time.split('–')[0].trim()
    if (!startStr.includes(':')) continue
    const [h, m] = startStr.split(':').map(Number)
    const mealMins = h * 60 + m
    if (mealMins > currentMins) {
      return `${meal.label} · ${startStr}`
    }
  }

  return 'Done for today'
}
