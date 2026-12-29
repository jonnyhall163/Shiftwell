// Browser side of /api/access. Any failure is 'unknown', never 'none'.
export async function fetchAppStorePlan(accessToken: string | undefined): Promise<'live' | 'none' | 'unknown'> {
  try {
    const res = await fetch('/api/access', { headers: { Authorization: `Bearer ${accessToken}` } })
    if (!res.ok) return 'unknown'
    const { appStore } = await res.json()
    return appStore === 'live' || appStore === 'none' ? appStore : 'unknown'
  } catch {
    return 'unknown'
  }
}
