// Inline SVG thumbnail for the racing game card.
export default function RacingThumbnail() {
  return (
    <svg viewBox="0 0 300 180" role="img" aria-label="Racing car on a road" className="thumb">
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#7c2d12" /><stop offset="1" stopColor="#f97316" /></linearGradient>
        <linearGradient id="body" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#0284c7" /><stop offset="0.5" stopColor="#38bdf8" /><stop offset="1" stopColor="#0284c7" /></linearGradient>
      </defs>
      <rect width="300" height="180" fill="url(#sky)" />
      <polygon points="0,180 0,70 300,70 300,180" fill="#166534" />
      <polygon points="120,70 180,70 290,180 10,180" fill="#374151" />
      <polygon points="146,70 154,70 168,180 132,180" fill="none" />
      {[0, 1, 2, 3].map((i) => (
        <polygon key={i} fill="#f8fafc" points={`${148 - i * 2},${78 + i * 24} ${152 + i * 2},${78 + i * 24} ${153 + i * 3},${92 + i * 24} ${147 - i * 3},${92 + i * 24}`} />
      ))}
      <g transform="translate(112 92)">
        <rect x="-4" y="14" width="14" height="30" rx="4" fill="#020617" /><rect x="66" y="14" width="14" height="30" rx="4" fill="#020617" />
        <rect x="4" y="0" width="68" height="62" rx="18" fill="url(#body)" />
        <rect x="14" y="10" width="48" height="16" rx="6" fill="#0f172a" opacity="0.85" />
        <rect x="34" y="4" width="8" height="54" fill="#fff" opacity="0.35" />
        <rect x="10" y="54" width="14" height="5" rx="2" fill="#ef4444" /><rect x="52" y="54" width="14" height="5" rx="2" fill="#ef4444" />
      </g>
      <g transform="translate(176 76) scale(0.45)">
        <rect width="68" height="62" rx="18" fill="#eab308" /><rect x="14" y="32" width="40" height="16" rx="6" fill="#0f172a" opacity="0.85" />
      </g>
    </svg>
  );
}
