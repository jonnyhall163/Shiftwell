import type { NextApiRequest, NextApiResponse } from 'next'
import Stripe from 'stripe'
import { createClient } from '@supabase/supabase-js'
import { checkAppStorePlan } from '../../../lib/appStoreAccess'
import { APPLE_BILLING_MESSAGE, TRY_AGAIN_MESSAGE, hasStripeSubscription } from '../../../lib/billing'

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!)

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' })

  const authHeader = req.headers.authorization
  if (!authHeader) return res.status(401).json({ error: 'No auth header' })

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { global: { headers: { Authorization: authHeader } } }
  )

  const { data: { user }, error: userError } = await supabase.auth.getUser()
  if (userError || !user) return res.status(401).json({ error: 'Invalid user' })

  const { data: profile } = await supabase
    .from('shiftwell_profiles')
    .select('stripe_customer_id, subscription_id, subscription_status')
    .eq('id', user.id)
    .single()

  // Apple plans are managed on the iPhone, not in Stripe. Someone who also has
  // a web subscription still gets the portal, so they can cancel that one.
  if (!hasStripeSubscription(profile)) {
    const appStore = await checkAppStorePlan(user.id)
    if (appStore === 'live') return res.status(409).json({ error: APPLE_BILLING_MESSAGE, appStore })
    if (appStore === 'unknown') return res.status(503).json({ error: TRY_AGAIN_MESSAGE, appStore })
  }

  if (!profile?.stripe_customer_id) {
    return res.status(400).json({ error: 'No Stripe customer found' })
  }

  const session = await stripe.billingPortal.sessions.create({
    customer: profile.stripe_customer_id,
    return_url: `${process.env.NEXT_PUBLIC_SITE_URL}/dashboard`,
    configuration: 'bpc_1TEciZBNgU0d5dDqds8K9A6D',
  })

  return res.status(200).json({ url: session.url })
}
