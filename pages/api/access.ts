// Tells the signed-in user's browser whether they have a live App Store plan.
import type { NextApiRequest, NextApiResponse } from 'next'
import { createClient } from '@supabase/supabase-js'
import { readAppStorePlan } from '../../lib/appStoreAccess'
import { TRY_AGAIN_MESSAGE } from '../../lib/billing'

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method not allowed' })

  const authHeader = req.headers.authorization
  if (!authHeader) return res.status(401).json({ error: 'No auth header' })

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { global: { headers: { Authorization: authHeader } } }
  )
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) return res.status(401).json({ error: 'Invalid user' })

  const { appStore, checkoutBlocked } = await readAppStorePlan(user.id)
  if (appStore === 'unknown') return res.status(503).json({ error: TRY_AGAIN_MESSAGE })
  return res.status(200).json({ appStore, checkoutBlocked })
}
