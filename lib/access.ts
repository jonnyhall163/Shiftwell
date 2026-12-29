// Who gets into the paid parts of ShiftWell.
//
// comp_access is a hand-set flag (ambassadors, the founders) that grants
// access regardless of Stripe. It's only settable with the service role:
// a database trigger ignores any attempt by a user to change their own.

export type AccessProfile = {
  comp_access?: boolean | null
  subscription_status?: string | null
} | null | undefined

export function hasCompAccess(profile: AccessProfile): boolean {
  return profile?.comp_access === true
}

/**
 * Server-side gate for the AI endpoints, from the profile row. App Store plans
 * are checked separately. 'trialing' is the default on every new row and can
 * outlive the trial, so it only counts until trial_ends_at.
 */
export function hasPaidAccess(
  profile: (AccessProfile & { trial_ends_at?: string | null }) | null | undefined,
  now = Date.now()
): boolean {
  if (!profile) return false
  if (hasCompAccess(profile)) return true
  if (profile.subscription_status === 'active') return true
  return profile.subscription_status === 'trialing' && !!profile.trial_ends_at && Date.parse(profile.trial_ends_at) > now
}

/**
 * Short subscription status for the dashboard menus. Trials show their real
 * end date rather than a length, since older trials were 14 days and new
 * ones are 7.
 */
export function subscriptionLabel(
  profile: (AccessProfile & { trial_ends_at?: string | null }) | null | undefined
): string {
  if (hasCompAccess(profile)) return 'Free access'
  switch (profile?.subscription_status) {
    case 'active': return 'Active'
    case 'trialing': {
      const end = profile?.trial_ends_at ? new Date(profile.trial_ends_at) : null
      if (!end || isNaN(end.getTime())) return 'Free trial'
      return `Free trial until ${end.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`
    }
    case 'past_due': return 'Payment failed'
    case 'canceled': return 'Canceled'
    default: return 'Manage'
  }
}
