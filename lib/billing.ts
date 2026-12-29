// Billing decisions shared by the pages and the API routes. No server secrets.

import { hasCompAccess } from './access'

export const APPLE_BILLING_MESSAGE =
  "Your plan is through Apple. Manage it on your iPhone: open Settings, tap your name, then Subscriptions."
export const TRY_AGAIN_MESSAGE = "We couldn't check your plan just now. Please try again in a moment."

type Profile = {
  comp_access?: boolean | null
  subscription_status?: string | null
  subscription_id?: string | null
  stripe_customer_id?: string | null
  trial_ends_at?: string | null
  created_at?: string | null
} | null | undefined

/** A web subscription Stripe may still bill, so they must be able to reach the portal. */
export function hasStripeSubscription(profile: Profile): boolean {
  return !!profile?.subscription_id &&
    ['active', 'trialing', 'past_due', 'unpaid', 'paused'].includes(profile.subscription_status || '')
}

/** What Stripe and the trial alone say about the web dashboard. */
export function webPaywall(profile: Profile, now = Date.now()): boolean {
  // Comp accounts (ambassadors) skip it entirely, whatever Stripe says.
  if (hasCompAccess(profile)) return false
  const status = profile?.subscription_status || ''
  const trialEnd = profile?.trial_ends_at ? Date.parse(profile.trial_ends_at) : null
  const trialExpired = trialEnd !== null && trialEnd < now
  // Stripe statuses that mean "no access". null (webhook not arrived yet) is
  // handled by the trial and no-customer checks.
  const cancelled = ['canceled', 'past_due', 'unpaid', 'incomplete_expired', 'paused'].includes(status)
  // Catches users who never completed Stripe checkout.
  const ageMinutes = profile?.created_at ? (now - Date.parse(profile.created_at)) / 60000 : 0
  const noStripeCustomer = !profile?.stripe_customer_id && ageMinutes > 60
  return cancelled || (trialExpired && status !== 'active') || noStripeCustomer
}

/** `appStore` is what /api/access answered; 'unknown' if it couldn't. */
export function dashboardGate(profile: Profile, appStore: 'live' | 'none' | 'unknown', now = Date.now()): 'allow' | 'subscribe' | 'retry' {
  if (!webPaywall(profile, now) || appStore === 'live') return 'allow'
  return appStore === 'none' ? 'subscribe' : 'retry'
}
