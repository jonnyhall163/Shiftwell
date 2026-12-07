import { APP_STORE_URL } from '../lib/appStore'
import { trackAppStoreClick, type AppStoreWhere } from '../lib/analytics'

// Apple's official black "Download on the App Store" badge, unmodified
// (public/badges/download-on-the-app-store.svg, from developer.apple.com's
// marketing guidelines; US-UK English). Apple's rules: don't recolour,
// stretch or alter it, keep it at least 40px tall on screen, and leave clear
// space around it of at least a quarter of its height.

export default function AppStoreBadge({ where, height = 48 }: { where: AppStoreWhere; height?: number }) {
  const h = Math.max(40, height)
  return (
    <a
      href={APP_STORE_URL}
      target="_blank"
      rel="noopener noreferrer"
      onClick={() => trackAppStoreClick(where)}
      style={{ display: 'inline-block', lineHeight: 0, padding: Math.round(h / 4) }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/badges/download-on-the-app-store.svg"
        alt="Download on the App Store"
        width={Math.round(h * (119.66407 / 40))}
        height={h}
        style={{ display: 'block', height: h, width: 'auto' }}
      />
    </a>
  )
}
