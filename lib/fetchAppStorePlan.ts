// Browser side of /api/access. Any failure is 'unknown', never 'none'.
export async function fetchAccess(accessToken: string | undefined): Promise<{ appStore: 'live' | 'none' | 'unknown'; checkoutBlocked: boolean }> {
  const unknown = { appStore: 'unknown' as const, checkoutBlocked: true }
  try {
    const res = await fetch('/api/access', { headers: { Authorization: `Bearer ${accessToken}` } })
    if (!res.ok) return unknown
    const { appStore, checkoutBlocked } = await res.json()
    return appStore === 'live' || appStore === 'none' ? { appStore, checkoutBlocked: checkoutBlocked === true } : unknown
  } catch {
    return unknown
  }
}

export async function fetchAppStorePlan(accessToken: string | undefined) {
  return (await fetchAccess(accessToken)).appStore
}
