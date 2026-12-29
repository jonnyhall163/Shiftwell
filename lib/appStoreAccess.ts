// Server only: uses the service key. shiftwell_subscriptions has row level
// security on with no policies, so the user's own login can't read it. The
// iPhone app's RevenueCat webhook writes it.

import { createClient } from '@supabase/supabase-js'

/** 'unknown': we couldn't check. Never treat it as "no plan". */
export type AppStorePlan = 'live' | 'none' | 'unknown'

export type SubscriptionRow = { active?: boolean | null; expires_at?: string | null }

// Apple's renewal can reach us late. For this long after expires_at we still
// won't start a web checkout, so nobody pays twice. Access is not extended.
export const CHECKOUT_GRACE_MS = 3 * 86_400_000

// A cancelled plan stays active until it expires, so it counts until then.
export function isLivePlan(row: SubscriptionRow | null | undefined, now = Date.now(), graceMs = 0): boolean {
  return row?.active === true && !!row.expires_at && Date.parse(row.expires_at) + graceMs > now
}

/** Pass only a user id that has already been authenticated. */
export async function checkAppStorePlan(userId: string): Promise<AppStorePlan> {
  return (await readAppStorePlan(userId)).appStore
}

/** `checkoutBlocked` also covers the grace days after a plan's expiry. */
export async function readAppStorePlan(userId: string): Promise<{ appStore: AppStorePlan; checkoutBlocked: boolean }> {
  const unknown = { appStore: 'unknown' as const, checkoutBlocked: true }
  try {
    const admin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      { auth: { persistSession: false, autoRefreshToken: false } }
    )
    const { data, error } = await admin
      .from('shiftwell_subscriptions')
      .select('active, expires_at')
      .eq('user_id', userId)
      .maybeSingle()
    if (error) {
      console.error('App Store plan check failed:', error.code || error.message)
      return unknown
    }
    const now = Date.now()
    return { appStore: isLivePlan(data, now) ? 'live' : 'none', checkoutBlocked: isLivePlan(data, now, CHECKOUT_GRACE_MS) }
  } catch (err) {
    console.error('App Store plan check failed:', (err as Error)?.message)
    return unknown
  }
}
