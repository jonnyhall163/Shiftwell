import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { shortLabels } from '../lib/shiftLabels'

const one = (label: string, extra = {}) => shortLabels([{ label, isOff: false, ...extra }])[0]

test('standard, custom and saved labels', () => {
  assert.deepEqual(shortLabels([{ label: 'Early' }, { label: 'Late' }, { label: 'Night' }, { label: 'Off', isOff: true }]), ['E', 'L', 'N', 'Off'])
  assert.equal(one('Nights'), 'NI')
  assert.equal(one('Sun Night'), 'SN')
  assert.equal(one('Day'), 'DA')
  assert.equal(one('Fri early start'), 'FE')
  assert.equal(one('Nights', { short: 'n8' }), 'N8')
  assert.equal(shortLabels([{ label: 'Annual leave', isOff: true }])[0], 'Off')
  assert.deepEqual(shortLabels([{ label: 'Days' }, { label: 'Dawn' }]), ['DA', 'DW'])
})

test('no shift label can ever show as "Nig"', () => {
  const names = ['Night', 'Nights', 'NIGHTS', ' nights ', 'Nig', 'nig', 'N I G', 'N-i-g', 'Nigel cover', 'Night in garage', 'Nightshift long', 'N ig', 'Ni g', 'Nine to five', '', 'N']
  const shorts = [undefined, '', 'nig', 'NIG', 'Nig', 'n i g', 'nigh', 'Night']
  for (const label of names) for (const short of shorts) for (const isOff of [false, true]) {
    const shift = { label, short, isOff }
    // Alone, and alongside others that use up the first choices.
    for (const rota of [[shift], [{ label: 'Night' }, { label: 'x', short: 'NI' }, shift, { ...shift }, { ...shift }]]) {
      for (const shown of shortLabels(rota)) {
        assert.notEqual(shown.toUpperCase(), 'NIG', JSON.stringify(shift))
        assert.ok(shown.length >= 1 && shown.length <= 3, shown)
      }
    }
  }
})

test('no page cuts a shift name short', () => {
  const files = ['pages', 'components', 'lib'].flatMap(dir =>
    readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter(f => /\.tsx?$/.test(f)).map(f => join(dir, f)))
  for (const f of files) {
    assert.doesNotMatch(readFileSync(f, 'utf8'), /(label|shift_type|shiftType)\??\.(slice|substring|substr)\(/, f)
  }
})
