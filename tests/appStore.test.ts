// App Store subscribers on the web. Runs the real API handlers with a fake
// Supabase and Anthropic (global fetch) and a stubbed Stripe: nothing leaves
// the test process.
import test from 'node:test'
import assert from 'node:assert/strict'
import Stripe from 'stripe'

process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://fake.supabase.test'
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon'
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service'
process.env.STRIPE_SECRET_KEY = 'sk_test_fake'
process.env.ANTHROPIC_API_KEY = 'fake'
process.env.NEXT_PUBLIC_SITE_URL = 'https://site.test'

const stripeCalls: string[] = []
const probe = new Stripe('sk_test_fake')
const stub = (resource: any, name: string, result: any) => {
  Object.getPrototypeOf(resource)[name] = async () => { stripeCalls.push(name === 'create' ? result.kind : name); return result }
}
stub(probe.checkout.sessions, 'create', { kind: 'checkout', url: 'https://stripe.test/checkout' })
stub(probe.billingPortal.sessions, 'create', { kind: 'portal', url: 'https://stripe.test/portal' })
stub(probe.customers, 'create', { kind: 'customer', id: 'cus_new' })

const day = 86_400_000
const iso = (offset: number) => new Date(Date.now() + offset).toISOString()
const webSub = { stripe_customer_id: 'cus_1', subscription_id: 'sub_1', subscription_status: 'active' }
const noWeb = { stripe_customer_id: null, subscription_id: null, subscription_status: 'canceled', trial_ends_at: iso(-30 * day) }
const apple = (active: boolean, expires: number) => ({ active, expires_at: iso(expires) })

// name, web billing columns, App Store row, and what should happen
const CASES = [
  { name: 'live App Store plan', web: noWeb, row: apple(true, 30 * day), live: true, access: true },
  { name: 'cancelled but not expired', web: noWeb, row: { ...apple(true, 5 * day), will_renew: false }, live: true, access: true },
  { name: 'expired', web: noWeb, row: apple(false, -day), live: false, access: false },
  // Renewal may be late: no access, but no checkout either.
  { name: 'just expired, within grace', web: noWeb, row: apple(true, -2 * day), live: false, access: false, blocked: true },
  { name: 'past the grace days', web: noWeb, row: apple(true, -4 * day), live: false, access: false },
  { name: 'Stripe only', web: webSub, row: null, live: false, access: true },
  { name: 'both', web: webSub, row: apple(true, 30 * day), live: true, access: true },
  { name: 'neither', web: noWeb, row: null, live: false, access: false },
].map(c => ({ ...c, blocked: c.blocked ?? c.live }))

let world: { profile: any; row: any; broken: boolean; writes: string[] }
globalThis.fetch = (async (input: any, init: any = {}) => {
  const url = new URL(typeof input === 'string' ? input : input.url ?? input.href)
  const headers = new Headers(init.headers)
  const method = init.method || 'GET'
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  const one = (row: unknown) => headers.get('accept')?.includes('vnd.pgrst.object') ? json(row) : json(row ? [row] : [])
  if (url.hostname === 'api.anthropic.com') return json({ id: 'm', type: 'message', role: 'assistant', model: 'x', content: [{ type: 'text', text: 'hello' }], stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 } })
  assert.equal(url.hostname, 'fake.supabase.test', `unexpected request to ${url.hostname}`)
  if (url.pathname === '/auth/v1/user') return json({ id: world.profile.id, email: 'test@example.com' })
  if (url.pathname.endsWith('/shiftwell_subscriptions')) {
    // RLS: only the service key can read it.
    assert.equal(headers.get('apikey'), 'service')
    assert.equal(url.searchParams.get('user_id'), `eq.${world.profile.id}`)
    return world.broken ? json({ message: 'db down', code: '500' }, 500) : json(world.row ? [world.row] : [])
  }
  if (url.pathname.endsWith('/shiftwell_profiles')) {
    if (method !== 'GET') { world.writes.push(method); return json([]) }
    return one(world.profile)
  }
  throw new Error('unexpected ' + url.pathname)
}) as typeof fetch

let users = 0
function setup(c: { web: object; row: any }, broken = false) {
  stripeCalls.length = 0
  world = {
    broken, writes: [], row: c.row,
    profile: {
      id: `user-${++users}`, full_name: 'Test', comp_access: false, created_at: iso(-90 * day), trial_ends_at: null,
      pattern_type: 'nights', pattern_data: { type: 'nights', startTime: '22:00', shift: { label: 'Night', startTime: '22:00', endTime: '06:00', isOff: false } },
      dietary_restrictions: [], ...c.web,
    },
  }
}

async function call(path: string, method = 'POST', body: unknown = {}) {
  const handler = (await import(`../pages/api/${path}`)).default
  const out: { status: number; body: any } = { status: 0, body: null }
  const res = { status(s: number) { out.status = s; return this }, json(b: unknown) { out.body = b; return this } }
  await handler({ method, body, headers: { authorization: 'Bearer token' } } as any, res as any)
  return out
}
const AI = () => Promise.all([
  call('briefing', 'POST', { localDate: '2026-12-29', localHour: 20, localMinute: 0 }),
  call('companion', 'POST', { messages: [{ role: 'user', content: 'hi' }] }),
])

for (const c of CASES) {
  test(`${c.name}: access check`, async () => {
    setup(c)
    assert.deepEqual(await call('access', 'GET'), { status: 200, body: { appStore: c.live ? 'live' : 'none', checkoutBlocked: c.blocked } })
  })

  test(`${c.name}: checkout endpoint ${c.blocked ? 'refuses' : 'starts'}`, async () => {
    setup(c)
    const out = await call('stripe/checkout', 'POST', { priceId: 'price_1' })
    if (c.blocked) {
      assert.equal(out.status, 409)
      assert.match(out.body.error, /through Apple/)
      assert.deepEqual(stripeCalls, [], 'no Stripe customer or session')
      assert.deepEqual(world.writes, [])
    } else {
      assert.equal(out.status, 200)
      assert.ok(stripeCalls.includes('checkout'))
    }
  })

  test(`${c.name}: briefing and Companion`, async () => {
    setup(c)
    // Stripe says cancelled for the non-web cases, so only Apple can let them in.
    for (const out of await AI()) assert.equal(out.status, c.access ? 200 : 403, JSON.stringify(out.body))
  })

  test(`${c.name}: dashboard`, async () => {
    const { dashboardGate } = await import('../lib/billing')
    setup(c)
    assert.equal(dashboardGate(world.profile, c.live ? 'live' : 'none'), c.access ? 'allow' : 'subscribe')
  })
}

test('billing portal: Apple only gets the message, anyone with a web subscription gets Stripe', async () => {
  for (const c of CASES) {
    setup(c)
    const out = await call('stripe/portal')
    if (c.web === webSub) assert.deepEqual(stripeCalls, ['portal'], c.name)
    else if (c.live) {
      assert.equal(out.status, 409, c.name)
      assert.match(out.body.error, /iPhone: open Settings/)
      assert.deepEqual(stripeCalls, [])
    }
  }
})

test('when the check fails nobody is sent to checkout, and they are told to try again', async () => {
  const { dashboardGate } = await import('../lib/billing')
  for (const c of CASES) {
    setup(c, true)
    for (const out of [await call('access', 'GET'), await call('stripe/checkout', 'POST', { priceId: 'price_1' })]) {
      assert.equal(out.status, 503, c.name)
      assert.match(out.body.error, /try again/i)
    }
    assert.deepEqual(stripeCalls, [], c.name)
    assert.equal(dashboardGate(world.profile, 'unknown'), c.web === webSub ? 'allow' : 'retry', c.name)
    for (const out of await AI()) assert.equal(out.status, c.web === webSub ? 200 : 503, c.name)
  }
})

test('the browser treats any failed check as unknown, never as no plan', async () => {
  const { fetchAppStorePlan } = await import('../lib/fetchAppStorePlan')
  const real = globalThis.fetch
  for (const fake of [async () => { throw new Error('offline') }, async () => new Response('{}', { status: 503 }), async () => new Response('<html>', { status: 200 })]) {
    globalThis.fetch = fake as typeof fetch
    assert.equal(await fetchAppStorePlan('t'), 'unknown')
  }
  globalThis.fetch = real
})

test('expiry decides, not only the active flag', async () => {
  const { isLivePlan } = await import('../lib/appStoreAccess')
  assert.equal(isLivePlan(apple(true, -1000)), false)
  assert.equal(isLivePlan(apple(false, day)), false)
  assert.equal(isLivePlan({ active: true, expires_at: null }), false)
  assert.equal(isLivePlan(apple(true, day)), true)
})

test('AI: "trialing" only counts while trial_ends_at is in the future', async () => {
  const trial = (ends: number | null) => ({ ...noWeb, subscription_status: 'trialing', trial_ends_at: ends === null ? null : iso(ends) })
  const rows = [
    { name: 'trial running', web: trial(day), row: null, status: 200 },
    { name: 'trial ended, Stripe customer only', web: { ...trial(-day), stripe_customer_id: 'cus_1' }, row: null, status: 403 },
    { name: 'no trial end saved', web: trial(null), row: null, status: 403 },
    { name: 'trial ended, live App Store plan', web: trial(-day), row: apple(true, day), status: 200 },
    { name: 'live Stripe plan', web: { ...webSub, trial_ends_at: iso(-60 * day) }, row: null, status: 200 },
    { name: 'canceled, live Stripe trial date', web: { ...noWeb, trial_ends_at: iso(day) }, row: null, status: 403 },
  ]
  for (const c of rows) {
    setup(c)
    for (const out of await AI()) assert.equal(out.status, c.status, c.name)
  }
})
