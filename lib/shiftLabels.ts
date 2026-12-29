// What a shift shows in a rota grid. Same rules as the iPhone app
// (shiftwell-native lib/shiftColors.ts shortLabels): E, L, N and Off, a shift's
// own "short" label if it has one, otherwise the initials of its first two
// words or its first two letters. Names are never just cut off: the first three
// letters of "Nights" read as a slur.

type Shift = { label?: string | null; isOff?: boolean | null; short?: string | null }

const STANDARD: Record<string, string> = { early: 'E', late: 'L', night: 'N' }
const MAX = 3

// Never shown, wherever it came from (including a saved "short" label).
const allowed = (s: string) => s.toUpperCase() !== 'NIG'

const clean = (raw: string) => raw.replace(/\s+/g, '').slice(0, MAX).toUpperCase()

// Two-letter choices from a name, best first.
function candidates(name: string): string[] {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const letters = name.replace(/[^A-Za-z0-9]/g, '')
  const out: string[] = []
  if (words.length >= 2) out.push(`${words[0][0]}${words[1][0]}`)
  for (let i = 1; i < letters.length; i++) out.push(`${letters[0]}${letters[i]}`)
  if (letters) out.push(letters[0])
  return out.map(c => c.toUpperCase())
}

/** One label per shift type, all different among the working types. */
export function shortLabels(shifts: Shift[]): string[] {
  const out = shifts.map(() => '')
  const taken = new Set<string>()
  // Standard and saved labels first, so the others work around them.
  shifts.forEach((s, i) => {
    const saved = clean(s.short || '')
    const own = saved && allowed(saved) ? saved : s.isOff ? 'Off' : STANDARD[String(s.label ?? '').trim().toLowerCase()]
    if (!own) return
    out[i] = own
    if (!s.isOff) taken.add(own)
  })
  shifts.forEach((s, i) => {
    if (out[i]) return
    const name = String(s.label ?? '')
    let label = candidates(name).find(c => !taken.has(c) && allowed(c)) ?? (name.trim().charAt(0).toUpperCase() || '?')
    for (let n = 2; taken.has(label) && n < 100; n++) label = `${label.charAt(0)}${n}`
    out[i] = label
    taken.add(label)
  })
  return out
}
