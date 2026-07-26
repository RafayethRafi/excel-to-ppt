// The wordmark's glyph: a spreadsheet grid folding into a slide corner —
// the whole product in one mark.
export function Mark({ size = 20, className = '' }) {
  return (
    <svg width={size} height={size} viewBox="0 0 20 20" fill="none" aria-hidden="true" className={className}>
      <rect x="0.75" y="0.75" width="18.5" height="18.5" rx="3" className="stroke-brand-500" strokeWidth="1.5" />
      <path d="M0.75 7.4H19.25M0.75 13.3H19.25M7 0.75V19.25M13 0.75V19.25" className="stroke-brand-500/50" strokeWidth="1" />
      <path d="M13 13.3H19.25V19.25L13 13.3Z" className="fill-brand-500" />
    </svg>
  );
}
