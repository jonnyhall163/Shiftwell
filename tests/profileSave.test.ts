// Saving from each web editor must not lose anything the iPhone app stores.
// Both pages load with formFromProfile and save with saveProfileForm.
import test from 'node:test'
import assert from 'node:assert/strict'
import { formFromProfile, saveProfileForm, removeShiftType, PRESET_SHIFTS, type ProfileForm } from '../lib/profileSave'
import { ROTA_PRESETS } from '../lib/rotaPresets'

const TODAY = '2026-12-29'
const extras = { overrides: { '2027-01-04': 'holiday' }, dinnerTime: '17:30', somethingNew: { a: 1 } }

const fixedRow = () => ({
  id: 'u1', onboarding_complete: true, pattern_type: 'fixed',
  pattern_data: {
    type: 'fixed', cycleLength: 8, startDate: '2026-12-01', rotation: [0, 0, 1, 1, 2, 2, 2, 2], ...extras,
    shifts: [
      { label: 'Day', startTime: '07:00', endTime: '19:00', isOff: false, family: 'Day', short: 'D', breaks: ['12:00'], future: true },
      { label: 'Sun Day', startTime: '08:00', endTime: '18:00', isOff: false, family: 'Day', breaks: ['13:00'] },
      { label: 'Off', startTime: '', endTime: '', isOff: true, short: 'O' },
    ],
  },
  has_kids: true, school_run_time: '08:30', wake_constraint: '10:00', life_notes: 'Caring for Dad',
  dietary_restrictions: ['Nut allergy', 'Dairy-free', 'Added on phone later'],
})
const nightsRow = () => ({
  ...fixedRow(), pattern_type: 'nights',
  pattern_data: { type: 'nights', startTime: '21:00', ...extras,
    shift: { label: 'Nights', startTime: '21:00', endTime: '07:00', isOff: false, short: 'N', breaks: ['02:00'], family: 'N' } },
})
const variableRow = () => ({
  ...fixedRow(), pattern_type: 'variable',
  pattern_data: { type: 'variable', ...extras, schedule: Array.from({ length: 14 }, (_, i) => ({
    date: `2027-01-${String(i + 1).padStart(2, '0')}`, label: i % 2 ? 'Off' : 'Early',
    startTime: i % 2 ? '' : '06:00', endTime: i % 2 ? '' : '14:00', isOff: !!(i % 2),
    ...(i % 2 ? {} : { short: 'E', breaks: ['10:00'] }),
  })) },
})

// Just enough of the Supabase client: one row, reads and partial updates.
function fakeDb(row: any, { failRead = false } = {}) {
  const db = {
    row: structuredClone(row), writes: [] as any[],
    client: {
      from: () => ({
        select: () => ({ eq: () => ({ single: async () => failRead ? { data: null, error: { message: 'offline' } } : { data: structuredClone(db.row), error: null } }) }),
        update: (values: any) => ({ eq: async () => { db.writes.push(values); Object.assign(db.row, structuredClone(values)); return { error: null } } }),
      }),
    } as any,
  }
  return db
}

const PAGES = { 'edit schedule': {}, onboarding: { onboarding_complete: true } }

async function save(row: any, page: keyof typeof PAGES, edit: (f: ProfileForm) => void, phone?: (row: any) => void) {
  const db = fakeDb(row)
  const base = formFromProfile(structuredClone(row), TODAY)
  const form = structuredClone(base)
  edit(form)
  phone?.(db.row) // a change made on the iPhone while the page was open
  const { error } = await saveProfileForm(db.client, 'u1', base, form, PAGES[page])
  assert.equal(error, null)
  return db
}

for (const page of Object.keys(PAGES) as (keyof typeof PAGES)[]) {
  for (const [name, make] of Object.entries({ fixed: fixedRow, nights: nightsRow, variable: variableRow })) {
    test(`${page}: saving an untouched ${name} rota changes nothing`, async () => {
      const db = await save(make(), page, () => {})
      assert.deepEqual(db.row, make())
      assert.ok(db.writes.every(w => Object.keys(w).join() === 'onboarding_complete'))
    })
  }

  test(`${page}: editing one shift time keeps every extra`, async () => {
    const db = await save(fixedRow(), page, f => { f.shifts[0].startTime = '07:30' })
    const want = fixedRow().pattern_data
    want.shifts[0].startTime = '07:30'
    assert.deepEqual(db.row.pattern_data, want)
    assert.deepEqual(db.row.dietary_restrictions, fixedRow().dietary_restrictions)
    assert.equal(db.row.life_notes, 'Caring for Dad')
  })

  test(`${page}: editing the rota grid keeps every extra`, async () => {
    const db = await save(fixedRow(), page, f => { f.rotation[0] = 2 })
    assert.deepEqual(db.row.pattern_data.shifts, fixedRow().pattern_data.shifts)
    assert.equal(db.row.pattern_data.rotation[0], 2)
    for (const [k, v] of Object.entries(extras)) assert.deepEqual((db.row.pattern_data as any)[k], v)
  })

  test(`${page}: removing a shift type keeps the others' extras and days`, async () => {
    const db = await save(fixedRow(), page, f => Object.assign(f, removeShiftType(f.shifts, f.rotation, 0)))
    assert.deepEqual(db.row.pattern_data.shifts, fixedRow().pattern_data.shifts.slice(1))
    assert.deepEqual(db.row.pattern_data.rotation, [1, 1, 0, 0, 1, 1, 1, 1])
  })

  test(`${page}: adding and removing together never moves extras to another shift`, async () => {
    const db = await save(fixedRow(), page, f => {
      Object.assign(f, removeShiftType(f.shifts, f.rotation, 1))
      f.shifts = [...f.shifts, { label: 'New', startTime: '09:00', endTime: '17:00', isOff: false }]
    })
    assert.deepEqual(db.row.pattern_data.shifts.at(-1), { label: 'New', startTime: '09:00', endTime: '17:00', isOff: false })
    assert.deepEqual(db.row.pattern_data.shifts[1], fixedRow().pattern_data.shifts[2])
  })

  test(`${page}: a new preset keeps time off, dinner time and shift extras`, async () => {
    const p = ROTA_PRESETS.early_late_night as any
    const db = await save(fixedRow(), page, f => {
      f.shifts = p.shifts.map((s: any) => ({ ...s })); f.rotation = [...p.rotation]; f.cycleLength = p.rotation.length
    })
    for (const [k, v] of Object.entries(extras)) assert.deepEqual((db.row.pattern_data as any)[k], v)
    for (const old of fixedRow().pattern_data.shifts) {
      const now = db.row.pattern_data.shifts.find((s: any) => s.label === old.label)
      assert.ok(now, `${old.label} was lost`)
      for (const k of ['family', 'short', 'breaks', 'future']) assert.deepEqual(now[k], (old as any)[k])
    }
  })

  test(`${page}: changing nights times keeps the shift's name and extras`, async () => {
    const db = await save(nightsRow(), page, f => { f.nightEnd = '08:00' })
    const want = nightsRow().pattern_data
    want.shift.endTime = '08:00'
    assert.deepEqual(db.row.pattern_data, want)
  })

  test(`${page}: switching nights to a fixed rota keeps extras`, async () => {
    const db = await save(nightsRow(), page, f => { f.patternType = 'fixed'; f.shifts = PRESET_SHIFTS.map(s => ({ ...s })) })
    for (const [k, v] of Object.entries(extras)) assert.deepEqual((db.row.pattern_data as any)[k], v)
    assert.ok(db.row.pattern_data.shifts.some((s: any) => s.label === 'Nights' && s.breaks && s.short === 'N'))
  })

  test(`${page}: changing one day of a variable rota leaves the rest alone`, async () => {
    const db = await save(variableRow(), page, f => { f.variableSchedule['2027-01-03'] = { ...f.variableSchedule['2027-01-03'], endTime: '15:00' } })
    const want = variableRow().pattern_data
    want.schedule[2].endTime = '15:00'
    assert.deepEqual(db.row.pattern_data, want)
  })

  test(`${page}: changes made on the phone while the page was open survive`, async () => {
    const db = await save(fixedRow(), page, f => { f.lifeNotes = 'New note'; f.diet = [...f.diet, 'Halal'] }, row => {
      row.pattern_data.overrides['2027-02-01'] = 'sick'
      row.pattern_data.shifts[0].startTime = '06:45'
      row.dietary_restrictions.push('Vegan')
      row.wake_constraint = '11:00'
    })
    assert.equal(db.row.pattern_data.shifts[0].startTime, '06:45')
    assert.equal(db.row.pattern_data.overrides['2027-02-01'], 'sick')
    assert.deepEqual(db.row.dietary_restrictions, ['Nut allergy', 'Dairy-free', 'Added on phone later', 'Vegan', 'Halal'])
    assert.equal(db.row.wake_constraint, '11:00')
    assert.equal(db.row.life_notes, 'New note')
    assert.ok(!('pattern_data' in db.writes[0]), 'an untouched rota is not rewritten')
  })

  test(`${page}: Nut allergy can be turned off`, async () => {
    const db = await save(fixedRow(), page, f => { f.diet = f.diet.filter(d => d !== 'Nut allergy') })
    assert.deepEqual(db.row.dietary_restrictions, ['Dairy-free', 'Added on phone later'])
  })

  test(`${page}: nothing is written if the latest row can't be read`, async () => {
    const db = fakeDb(fixedRow(), { failRead: true })
    const base = formFromProfile(fixedRow(), TODAY)
    const { error } = await saveProfileForm(db.client, 'u1', base, { ...base, lifeNotes: '' }, PAGES[page])
    assert.equal(error, 'offline')
    assert.equal(db.writes.length, 0)
  })
}

test('onboarding: a brand new user gets their whole setup saved', async () => {
  const fresh = { id: 'u1', pattern_type: null, pattern_data: null, has_kids: false, dietary_restrictions: [] }
  const db = await save(fresh, 'onboarding', f => { f.patternType = 'fixed'; f.hasKids = true; f.diet = ['Nut allergy'] })
  assert.equal(db.row.pattern_type, 'fixed')
  assert.equal(db.row.pattern_data.rotation.length, 28)
  assert.ok(db.row.pattern_data.shifts.every((s: any) => !('_src' in s)))
  assert.equal((db.row as any).school_run_time, '08:00')
  assert.deepEqual(db.row.dietary_restrictions, ['Nut allergy'])
})
