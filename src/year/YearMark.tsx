/** Значок «Плана на год»: вечернее небо, три звезды-цели, одна мерцает */
import './year.css';

export function YearMark({ size = 40 }: { size?: number }) {
  return (
    <svg className="yp-mark" width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
      <defs>
        <linearGradient id="yp-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0f1c3d" />
          <stop offset="0.62" stopColor="#23587a" />
          <stop offset="1" stopColor="#f0b780" />
        </linearGradient>
      </defs>
      <rect width="40" height="40" rx="12" fill="url(#yp-sky)" />
      <path d="M10 25 L19 13.5 L30 18.5" fill="none" stroke="#dbe9ff" strokeOpacity="0.55" strokeWidth="1.2" />
      <circle cx="10" cy="25" r="2" fill="#fff" />
      <circle cx="30" cy="18.5" r="2" fill="#fff" />
      <circle cx="31" cy="8.5" r="0.8" fill="#fff" fillOpacity="0.7" />
      <circle cx="9" cy="11" r="0.8" fill="#fff" fillOpacity="0.7" />
      <path className="yp-mark-star" d="M19 6.5 C19.5 11.4 21.1 13 26 13.5 C21.1 14 19.5 15.6 19 20.5 C18.5 15.6 16.9 14 12 13.5 C16.9 13 18.5 11.4 19 6.5 Z" fill="#ffd894" />
      <path d="M0 34 C7 30 12 32.5 18 32 C26 31.4 31 29 40 32.5 L40 40 L0 40 Z" fill="#0b1f2e" clipPath="inset(0 round 0 0 12px 12px)" />
    </svg>
  );
}
