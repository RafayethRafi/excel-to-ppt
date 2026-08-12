import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { api } from '../../../lib/api.js';
import { Spinner } from '../../../components/ui/Spinner.jsx';
import { useSlides } from '../useViewer.js';

// Stable pptx preview: the crisp per-slide PNGs (identical to the download),
// shown as a carousel with a thumbnail strip — no squeezed live-HTML iframe.
export default function SlideCarousel({ slug, fileKey, version, bust = 0 }) {
  const { data, isLoading, error } = useSlides(slug, fileKey, version);
  const count = data?.count ?? 0;
  const [current, setCurrent] = useState(1);
  const q = bust ? `?t=${bust}` : '';
  const stripRef = useRef(null);
  const activeThumbRef = useRef(null);

  useEffect(() => setCurrent(1), [slug, fileKey, version]);

  useEffect(() => {
    function onKey(e) {
      if (e.key === 'ArrowLeft') setCurrent((c) => Math.max(1, c - 1));
      if (e.key === 'ArrowRight') setCurrent((c) => Math.min(count, c + 1));
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [count]);

  // Keep the active thumbnail visible in the strip when the slide changes
  // (arrows/keys). Scrolls only the strip horizontally, never the page.
  useEffect(() => {
    const strip = stripRef.current;
    const el = activeThumbRef.current;
    if (!strip || !el) return;
    const left = el.offsetLeft;
    const right = left + el.offsetWidth;
    const viewLeft = strip.scrollLeft;
    const viewRight = viewLeft + strip.clientWidth;
    if (left < viewLeft) {
      strip.scrollTo({ left: left - 8, behavior: 'smooth' });
    } else if (right > viewRight) {
      strip.scrollTo({ left: right - strip.clientWidth + 8, behavior: 'smooth' });
    }
  }, [current, count]);

  if (isLoading) {
    return (
      <div className="flex aspect-video items-center justify-center rounded-xl border border-ink-200 dark:border-ink-700">
        <Spinner />
      </div>
    );
  }
  if (error) return <p className="text-sm text-danger">{error.message}</p>;
  if (!count) return <p className="text-sm text-ink-500">No slides to display.</p>;

  return (
    <div className="space-y-4">
      <div className="text-xs font-mono text-ink-500">
        SLIDE {current} OF {count}
      </div>

      {/* Dark stage frame around the slide PNG. */}
      <div className="relative flex aspect-video items-center justify-center overflow-hidden rounded-xl border border-ink-800 bg-ink-900 p-4 shadow-2xl sm:p-8">
        <div className="pointer-events-none absolute inset-0 bg-ledger-lines opacity-10" />

        <div className="relative z-10 w-full overflow-hidden rounded-lg bg-white shadow-2xl">
          <img
            src={`${api.slideUrl(slug, fileKey, version, current)}${q}`}
            alt={`Slide ${current}`}
            className="aspect-video w-full object-contain"
          />
        </div>

        {count > 1 && (
          <div className="absolute bottom-4 left-1/2 z-20 flex -translate-x-1/2 items-center gap-4 rounded-full border border-white/10 bg-black/50 px-4 py-1.5 shadow-xl backdrop-blur-md">
            <button
              onClick={() => setCurrent((c) => Math.max(1, c - 1))}
              disabled={current === 1}
              aria-label="Previous slide"
              className="text-white transition-colors hover:text-edit-500 disabled:opacity-30 disabled:hover:text-white"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <span className="font-mono text-xs tracking-widest text-white">
              {String(current).padStart(2, '0')} / {String(count).padStart(2, '0')}
            </span>
            <button
              onClick={() => setCurrent((c) => Math.min(count, c + 1))}
              disabled={current === count}
              aria-label="Next slide"
              className="text-white transition-colors hover:text-edit-500 disabled:opacity-30 disabled:hover:text-white"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>
        )}
      </div>

      {count > 1 && (
        <div ref={stripRef} className="flex items-center gap-3 overflow-x-auto pb-2 custom-scrollbar">
          {Array.from({ length: count }, (_, i) => i + 1).map((n) => (
            <button
              key={n}
              ref={n === current ? activeThumbRef : null}
              onClick={() => setCurrent(n)}
              className={`shrink-0 overflow-hidden rounded-lg border-2 transition-all ${
                n === current
                  ? 'border-brand-500 ring-2 ring-brand-500/20'
                  : 'border-ink-200 opacity-70 hover:opacity-100 dark:border-ink-700'
              }`}
            >
              <img
                src={`${api.slideUrl(slug, fileKey, version, n)}${q}`}
                alt={`Slide ${n} thumbnail`}
                className="h-16 w-28 object-cover"
                loading="lazy"
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
