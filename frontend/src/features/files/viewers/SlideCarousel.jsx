import { useEffect, useRef, useState } from 'react';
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
    <div className="space-y-3">
      <div className="relative overflow-hidden rounded-xl border border-ink-200 dark:border-ink-700 shadow-card bg-white">
        <img
          src={`${api.slideUrl(slug, fileKey, version, current)}${q}`}
          alt={`Slide ${current}`}
          className="aspect-video w-full object-contain"
        />
        {count > 1 && (
          <>
            <button
              onClick={() => setCurrent((c) => Math.max(1, c - 1))}
              disabled={current === 1}
              aria-label="Previous slide"
              className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-black/50 px-3 py-2 text-white disabled:opacity-30"
            >
              ‹
            </button>
            <button
              onClick={() => setCurrent((c) => Math.min(count, c + 1))}
              disabled={current === count}
              aria-label="Next slide"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-black/50 px-3 py-2 text-white disabled:opacity-30"
            >
              ›
            </button>
            <span className="absolute bottom-2 right-3 rounded-full bg-black/60 px-2 py-0.5 text-xs text-white">
              {current} / {count}
            </span>
          </>
        )}
      </div>

      {count > 1 && (
        <div ref={stripRef} className="flex gap-2 overflow-x-auto pb-1">
          {Array.from({ length: count }, (_, i) => i + 1).map((n) => (
            <button
              key={n}
              ref={n === current ? activeThumbRef : null}
              onClick={() => setCurrent(n)}
              className={`shrink-0 overflow-hidden rounded-md border-2 transition ${
                n === current
                  ? 'border-brand-500'
                  : 'border-transparent opacity-70 hover:opacity-100'
              }`}
            >
              <img
                src={`${api.slideUrl(slug, fileKey, version, n)}${q}`}
                alt={`Slide ${n} thumbnail`}
                className="h-14 w-24 object-cover"
                loading="lazy"
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
