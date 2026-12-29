// Loading and saving the profile for both web editors (onboarding and edit
// schedule).
//
// The row is shared with the iPhone app, so a save works from three copies:
// what the page loaded (`base`), what's on screen (`form`), and the row as it
// is in the database right now (`latest`). Only what the user changed between
// `base` and `form` is applied to `latest`. Everything else, including fields
// this code has never heard of, is left as stored.

import type { SupabaseClient } from '@supabase/supabase-js'
import type { ShiftDefinition, PatternData, FixedPatternData, NightsPatternData, VariablePatternData } from './shiftEngine'
import { mergePatternData } from './patternData'

type Json = Record<string, any>

/** `_src` is the shift's position when loaded. It is never saved. */
export type EditorShift = ShiftDefinition & { _src?: number; [extra: string]: any }

export type VariableDay = {
  date: string
  label: string
  startTime: string
  endTime: string
  isOff: boolean
}

export interface ProfileForm {
  patternType: 'fixed' | 'nights' | 'variable' | null
  shifts: EditorShift[]
  cycleLength: number
  rotation: number[]
  startDate: string
  nightStart: string
  nightEnd: string
  variableStartDate: string
  variableWeeks: number
  variableSchedule: Record<string, VariableDay>
  hasKids: boolean
  schoolRunTime: string
  wakeConstraint: string
  lifeNotes: string
  diet: string[]
}

export const PRESET_SHIFTS: ShiftDefinition[] = [
  { label: 'Early', startTime: '06:00', endTime: '14:00', isOff: false },
  { label: 'Late',  startTime: '14:00', endTime: '22:00', isOff: false },
  { label: 'Night', startTime: '22:00', endTime: '06:00', isOff: false },
  { label: 'Off',   startTime: '',      endTime: '',      isOff: true  },
]

const isObject = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v)
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

export function generateDates(startDate: string, weeks: number): string[] {
  const dates: string[] = []
  const start = new Date(startDate + 'T12:00:00')
  for (let i = 0; i < weeks * 7; i++) {
    const d = new Date(start)
    d.setDate(start.getDate() + i)
    dates.push(d.toISOString().split('T')[0])
  }
  return dates
}

/** The editor's starting state for a stored row (or for a brand new user). */
export function formFromProfile(profile: Json | null, today: string): ProfileForm {
  const form: ProfileForm = {
    patternType: profile?.pattern_type ?? null,
    shifts: PRESET_SHIFTS.map(s => ({ ...s })),
    cycleLength: 28,
    rotation: Array(28).fill(0),
    startDate: today,
    nightStart: '22:00',
    nightEnd: '06:00',
    variableStartDate: today,
    variableWeeks: 2,
    variableSchedule: {},
    hasKids: !!profile?.has_kids,
    schoolRunTime: profile?.school_run_time || '08:00',
    wakeConstraint: profile?.wake_constraint || '',
    lifeNotes: profile?.life_notes || '',
    diet: Array.isArray(profile?.dietary_restrictions) ? [...profile!.dietary_restrictions] : [],
  }

  const data = profile?.pattern_data
  if (!isObject(data)) return form
  if (!form.patternType) form.patternType = (data.type as ProfileForm['patternType']) ?? null

  if (data.type === 'fixed') {
    if (Array.isArray(data.shifts)) form.shifts = data.shifts.map((s: EditorShift, i: number) => ({ ...s, _src: i }))
    form.cycleLength = data.cycleLength || 28
    form.startDate = data.startDate || today
    form.rotation = Array.isArray(data.rotation) ? [...data.rotation] : Array(form.cycleLength).fill(0)
  } else if (data.type === 'nights') {
    form.nightStart = data.shift?.startTime || data.startTime || form.nightStart
    form.nightEnd = data.shift?.endTime || form.nightEnd
  } else if (data.type === 'variable' && Array.isArray(data.schedule) && data.schedule.length) {
    form.variableStartDate = data.schedule[0].date
    form.variableWeeks = Math.min(6, Math.max(2, Math.round(data.schedule.length / 7)))
    for (const day of data.schedule) form.variableSchedule[day.date] = day
  }
  return form
}

/** Removes a shift type and keeps every other day pointing at the same shift. */
export function removeShiftType(shifts: EditorShift[], rotation: number[], index: number) {
  if (shifts.length <= 1) return { shifts, rotation }
  const next = shifts.filter((_, i) => i !== index)
  const off = next.findIndex(s => s.isOff)
  return {
    shifts: next,
    rotation: rotation.map(r => (r === index ? Math.max(off, 0) : r > index ? r - 1 : r)),
  }
}

const SHIFT_FIELDS = ['label', 'startTime', 'endTime', 'isOff'] as const
const strip = ({ _src, ...shift }: EditorShift) => shift as ShiftDefinition
const hasExtras = (s: Json) => Object.keys(s).some(k => !(SHIFT_FIELDS as readonly string[]).includes(k))
const labelKey = (s: Json) => String(s?.label ?? '').trim().toLowerCase()

/** The complete pattern as the editor shows it. */
function fullPattern(form: ProfileForm): PatternData {
  if (form.patternType === 'fixed') {
    return {
      type: 'fixed', cycleLength: form.cycleLength, shifts: form.shifts.map(strip),
      rotation: form.rotation, startDate: form.startDate,
    } as FixedPatternData
  }
  if (form.patternType === 'nights') {
    return {
      type: 'nights',
      shift: { label: 'Night', startTime: form.nightStart, endTime: form.nightEnd, isOff: false },
      startTime: form.nightStart,
    } as NightsPatternData
  }
  return {
    type: 'variable',
    schedule: generateDates(form.variableStartDate, form.variableWeeks).map(date =>
      form.variableSchedule[date] || { date, label: 'Off', startTime: '', endTime: '', isOff: true }),
  } as VariablePatternData
}

// What the user can change, per pattern type: used to tell whether they did.
function patternFields(f: ProfileForm) {
  if (f.patternType === 'fixed') return [f.patternType, f.cycleLength, f.shifts, f.rotation, f.startDate]
  if (f.patternType === 'nights') return [f.patternType, f.nightStart, f.nightEnd]
  if (f.patternType === 'variable') return [f.patternType, f.variableStartDate, f.variableWeeks, f.variableSchedule]
  return [f.patternType]
}

// New shift types keep the extras of the old ones with the same name. Other old
// ones that carry extras stay in the list, so nothing set up on the phone is lost.
function replaceShifts(old: Json[], next: Json[]): Json[] {
  const used = new Set<Json>()
  const shifts: Json[] = next.map(s => {
    const match = old.find(o => !used.has(o) && labelKey(o) === labelKey(s))
    if (match) used.add(match)
    return { ...match, ...s }
  })
  for (const o of old) if (!used.has(o) && hasExtras(o)) shifts.push(o)
  return shifts
}

// Changing between fixed, nights and variable: shift extras (breaks, short
// labels, families) move across to the shift with the same name.
function switchPattern(stored: Json, form: ProfileForm): Json {
  const data: Json = mergePatternData(stored, fullPattern(form))
  const old: Json[] = (
    stored.type === 'fixed' ? stored.shifts :
    stored.type === 'nights' ? [stored.shift] :
    (stored.schedule || []).map(({ date, ...shift }: Json) => shift)
  )?.filter(isObject) ?? []
  const extrasFor = (s: Json) => old.find(o => labelKey(o) === labelKey(s) && hasExtras(o))

  if (data.type === 'fixed') data.shifts = replaceShifts(old, data.shifts)
  if (data.type === 'nights') data.shift = { ...extrasFor(data.shift), ...data.shift }
  if (data.type === 'variable') data.schedule = data.schedule.map((d: Json) => ({ ...extrasFor(d), ...d }))
  return data
}

function mergeFixed(latest: Json, base: ProfileForm, form: ProfileForm): Json {
  const stored: Json[] = Array.isArray(latest.shifts) ? latest.shifts : []
  const out: Json = { ...latest }
  if (form.startDate !== base.startDate) out.startDate = form.startDate

  // A new preset (or a fresh hand-built rota) replaces the shift types.
  if (!form.shifts.some(s => s._src !== undefined)) {
    const shifts = replaceShifts(stored, form.shifts.map(strip))
    return { ...out, shifts, rotation: form.rotation, cycleLength: form.cycleLength, startDate: form.startDate }
  }

  // The stored shift that was at position `i` when the page loaded.
  const counterpart = (i: number): Json | undefined =>
    stored.length === base.shifts.length ? stored[i] : stored.find(s => labelKey(s) === labelKey(base.shifts[i]))
  const changes = (s: EditorShift): Json => {
    const before = base.shifts[s._src!]
    return Object.fromEntries(SHIFT_FIELDS.filter(k => s[k] !== before[k]).map(k => [k, s[k]]))
  }

  const structureChanged =
    !same(form.rotation, base.rotation) ||
    form.cycleLength !== base.cycleLength ||
    !same(form.shifts.map(s => s._src ?? null), base.shifts.map(s => s._src ?? null))

  if (!structureChanged) {
    const edits = new Map<Json, Json>()
    form.shifts.forEach(s => {
      const target = counterpart(s._src!)
      if (target) edits.set(target, changes(s))
    })
    out.shifts = stored.map(s => ({ ...s, ...edits.get(s) }))
    return out
  }

  const shifts: Json[] = form.shifts.map(s =>
    s._src === undefined ? strip(s) : { ...(counterpart(s._src) ?? strip(base.shifts[s._src])), ...changes(s) })
  // Shift types added on the phone while this page was open.
  const known = new Set(base.shifts.map(labelKey))
  if (stored.length > base.shifts.length) {
    for (const s of stored) if (!known.has(labelKey(s))) shifts.push(s)
  }
  return { ...out, shifts, rotation: form.rotation, cycleLength: form.cycleLength }
}

function mergeNights(latest: Json, base: ProfileForm, form: ProfileForm): Json {
  const out: Json = { ...latest }
  const shift: Json = { label: 'Night', startTime: form.nightStart, endTime: form.nightEnd, isOff: false, ...latest.shift }
  if (form.nightStart !== base.nightStart) {
    shift.startTime = form.nightStart
    out.startTime = form.nightStart
  }
  if (form.nightEnd !== base.nightEnd) shift.endTime = form.nightEnd
  out.shift = shift
  return out
}

function mergeVariable(latest: Json, base: ProfileForm, form: ProfileForm): Json {
  const days = new Map<string, Json>()
  for (const d of Array.isArray(latest.schedule) ? latest.schedule : []) days.set(d.date, d)

  for (const [date, edited] of Object.entries(form.variableSchedule)) {
    const before = base.variableSchedule[date]
    if (before && SHIFT_FIELDS.every(k => before[k] === edited[k])) continue
    const day: Json = { ...days.get(date), ...edited }
    // A different shift on that day: the old one's short label, family and
    // break times would be wrong for it.
    if (before && before.label !== edited.label) {
      for (const k of ['short', 'family', 'breaks']) if (!(k in edited) || edited[k as keyof VariableDay] === before[k as keyof VariableDay]) delete day[k]
    }
    days.set(date, day)
  }

  // Days newly covered by the editor with nothing set are rest days.
  if (form.variableStartDate !== base.variableStartDate || form.variableWeeks !== base.variableWeeks) {
    for (const date of generateDates(form.variableStartDate, form.variableWeeks)) {
      if (!days.has(date)) days.set(date, { date, label: 'Off', startTime: '', endTime: '', isOff: true })
    }
  }

  return { ...latest, schedule: Array.from(days.values()).sort((a, b) => String(a.date).localeCompare(String(b.date))) }
}

/** The columns to write. Empty when the user changed nothing. */
export function buildProfileUpdate(latest: Json | null, base: ProfileForm, form: ProfileForm): Json {
  const update: Json = {}
  const stored = isObject(latest?.pattern_data) ? (latest!.pattern_data as Json) : null

  if (form.patternType && (!stored || !same(patternFields(base), patternFields(form)))) {
    let data: Json
    if (!stored) data = mergePatternData(null, fullPattern(form))
    else if (stored.type !== form.patternType) data = switchPattern(stored, form)
    else if (form.patternType === 'fixed') data = mergeFixed(stored, base, form)
    else if (form.patternType === 'nights') data = mergeNights(stored, base, form)
    else data = mergeVariable(stored, base, form)
    update.pattern_type = form.patternType
    update.pattern_data = data
  }

  if (form.hasKids !== base.hasKids) update.has_kids = form.hasKids
  const schoolRun = (f: ProfileForm) => (f.hasKids ? f.schoolRunTime : null)
  if (schoolRun(form) !== schoolRun(base)) update.school_run_time = schoolRun(form)
  if (form.wakeConstraint !== base.wakeConstraint) update.wake_constraint = form.wakeConstraint || null
  if (form.lifeNotes !== base.lifeNotes) update.life_notes = form.lifeNotes || null

  const added = form.diet.filter(d => !base.diet.includes(d))
  const removed = base.diet.filter(d => !form.diet.includes(d))
  if (added.length || removed.length) {
    const current: string[] = Array.isArray(latest?.dietary_restrictions) ? latest!.dietary_restrictions : []
    update.dietary_restrictions = [...current, ...added.filter(d => !current.includes(d))].filter(d => !removed.includes(d))
  }

  return update
}

/**
 * Reads the row as it is now, applies the user's changes and writes them.
 * If the read fails nothing is written, so a save never goes ahead blind.
 */
export async function saveProfileForm(
  supabase: SupabaseClient,
  userId: string,
  base: ProfileForm,
  form: ProfileForm,
  extra: Json = {}
): Promise<{ error: string | null }> {
  const { data: latest, error: readError } = await supabase
    .from('shiftwell_profiles')
    .select('pattern_data, dietary_restrictions')
    .eq('id', userId)
    .single()
  if (readError || !latest) return { error: readError?.message || 'Profile not found' }

  const changes = buildProfileUpdate(latest, base, form)
  const update: Json = { ...changes, ...extra }
  if (Object.keys(changes).length) Object.assign(update, { briefing_cache: null, briefing_date: null })
  if (!Object.keys(update).length) return { error: null }

  const { error } = await supabase.from('shiftwell_profiles').update(update).eq('id', userId)
  return { error: error?.message ?? null }
}
