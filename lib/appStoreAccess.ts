// Server only: uses the service key. shiftwell_subscriptions has row level
// security on with no policies, so the user's own login can't read it. The
// iPhone app's RevenueCat webhook writes it.

import { createClient } from '@supabase/supabase-js'

/** 'unknown': we couldn't check. Never treat it as "no plan". */
export type AppStorePlan = 'live' | 'none' | 'unknown'

export type SubscriptionRow = { active?: boolean | null; expires_at?: string | null }

// A cancelled plan stays active until it expires, so it counts until then.
export function isLivePlan(row: SubscriptionRow | null | undefined, now = Date.now()): boolean {
  return row?.active === true && !!row.expires_at && Date.parse(row.expires_at) > now
}

/** Pass only a user id that has already been authenticated. */
export async function checkAppStorePlan(userId: string): Promise<AppStorePlan> {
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
      return 'unknown'
    }
    return isLivePlan(data) ? 'live' : 'none'
  } catch (err) {
    console.error('App Store plan check failed:', (err as Error)?.message)
    return 'unknown'
  }
}
