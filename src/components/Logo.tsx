import { useId } from 'react';

export function LogoMark({ size = 34 }: { size?: number }) {
  const gradientId = `temates-logo-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  return (
    <svg width={size} height={size} viewBox="0 0 36 36" fill="none" aria-hidden="true" className="logo-mark">
      <defs>
        <linearGradient id={gradientId} x1="2" y1="2" x2="34" y2="34" gradientUnits="userSpaceOnUse">
          <stop stopColor="#7B83EB" />
          <stop offset="1" stopColor="#4B53BC" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="34" height="34" rx="10" fill={`url(#${gradientId})`} />
      <rect x="1.5" y="1.5" width="33" height="33" rx="9.5" stroke="rgba(255,255,255,0.26)" />
      <path
        d="M11 10.5h13.2a4.3 4.3 0 0 1 4.3 4.3v4.4a4.3 4.3 0 0 1-4.3 4.3h-4.7l-4.9 3.8v-3.8H11a4.3 4.3 0 0 1-4.3-4.3v-4.4a4.3 4.3 0 0 1 4.3-4.3Z"
        fill="#FFFFFF"
      />
      <circle cx="13.6" cy="16.9" r="1.35" fill="#5B5FC7" />
      <circle cx="18.3" cy="16.9" r="1.35" fill="#5B5FC7" />
      <circle cx="23" cy="16.9" r="1.35" fill="#5B5FC7" />
    </svg>
  );
}

export function BrandLockup({ compact = false }: { compact?: boolean }) {
  return (
    <span className={`brand-lockup ${compact ? 'brand-lockup-compact' : ''}`}>
      <LogoMark size={compact ? 26 : 34} />
      <span className="brand-text">
        <span className="brand-name">TeMates</span>
        {!compact && <span className="brand-tagline">MEETING INTELLIGENCE</span>}
      </span>
    </span>
  );
}
