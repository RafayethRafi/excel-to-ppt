import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { api } from '../../../lib/api.js';
import { config } from '../../../config/index.js';
import { useApplyDirectStyleEdit } from '../useViewer.js';
import DirectEditInspector from './DirectEditInspector.jsx';

const API_ORIGIN = new URL(config.apiBaseUrl).origin;
const DEFAULT_SLIDE_SIZE = { width: 1280, height: 720 };

// Direct-manipulation design mode: a live HTML iframe (the deck's own
// `?interactive=1` render, which injects assets/direct_edit.js) the user can
// click into, plus a floating inspector for font/color/align/size. All
// interaction between this page and the iframe crosses the postMessage
// boundary — the deck is served from the backend's own origin, so the parent
// cannot reach into the iframe's DOM directly (same-origin policy), even
// though the session cookie itself attaches to the iframe's request fine.
//
// The assembled deck stacks every slide in normal document flow with no
// on-screen pagination of its own, so this component asks the injected script
// to show one slide at a time (`deck-edit:show-slide`) — same one-slide
// view as the read-only PNG carousel — and scales the iframe down to fit the
// panel via a CSS transform (the iframe's own internal viewport stays at the
// deck's real px size, so click coordinates from inside it are unaffected;
// only the *visual* presentation is scaled, which is why bbox values from the
// iframe are multiplied by `scale` before positioning the inspector).
export default function DeckDesignEditor({ slug, fileKey, version, bust, bustPreview }) {
  const iframeRef = useRef(null);
  const containerRef = useRef(null);
  const [selection, setSelection] = useState(null);
  const [error, setError] = useState(null);
  const [ready, setReady] = useState(false);
  const [slideIndex, setSlideIndex] = useState(0);
  const [slideCount, setSlideCount] = useState(1);
  const [slideSize, setSlideSize] = useState(DEFAULT_SLIDE_SIZE);
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });
  const applyEdit = useApplyDirectStyleEdit(slug, fileKey, version);

  const scale = containerSize.width && slideSize.width ? containerSize.width / slideSize.width : 1;

  // A fresh route (different version) starts back at slide 1; going into
  // design mode after a chat/direct edit (bust changes) keeps the user's
  // place, same as the read-only carousel already does.
  useEffect(() => {
    setSlideIndex(0);
  }, [slug, fileKey, version]);

  // Each `key={bust}` remount is a brand-new iframe/script instance that has
  // to send its own fresh `deck-edit:ready` before pagination/selection can
  // work again.
  useEffect(() => {
    setReady(false);
    setSelection(null);
    setError(null);
  }, [bust]);

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver((entries) => {
      const { width, height } = entries[0].contentRect;
      setContainerSize({ width, height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  function postToIframe(message) {
    iframeRef.current?.contentWindow?.postMessage(message, API_ORIGIN);
  }

  function goToSlide(index) {
    const clamped = Math.max(0, Math.min(slideCount - 1, index));
    setSlideIndex(clamped);
    setSelection(null);
    setError(null);
  }

  useEffect(() => {
    if (!ready) return;
    postToIframe({ type: 'deck-edit:show-slide', slideIndex });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, slideIndex]);

  useEffect(() => {
    function onMessage(ev) {
      if (ev.origin !== API_ORIGIN) return;
      const msg = ev.data;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'deck-edit:ready') {
        setSlideCount(msg.slideCount || 1);
        setSlideSize({ width: msg.slideWidth, height: msg.slideHeight });
        setReady(true);
      } else if (msg.type === 'deck-edit:selected') {
        setError(null);
        // Store the iframe's raw (un-scaled) bbox — it's multiplied by the
        // *current* `scale` at render time below, so a window resize while
        // something is selected doesn't leave the inspector positioned
        // against a stale scale factor.
        setSelection({
          slideIndex: msg.slideIndex,
          elementPath: msg.elementPath,
          bbox: msg.bbox,
          currentStyle: msg.currentStyle || {},
        });
      } else if (msg.type === 'deck-edit:cleared') {
        setSelection(null);
        setError(null);
      }
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  function handlePreview(style) {
    if (!selection) return;
    postToIframe({
      type: 'deck-edit:preview',
      slideIndex: selection.slideIndex,
      elementPath: selection.elementPath,
      style,
    });
  }

  function handleApply(style) {
    if (!selection || !Object.keys(style).length) return;
    setError(null);
    applyEdit.mutate(
      { slideIndex: selection.slideIndex, elementPath: selection.elementPath, style },
      {
        onSuccess: () => {
          setSelection(null);
          bustPreview();
        },
        onError: (err) => {
          if (err.message.includes('(409)')) {
            setSelection(null);
            setError('That element changed — click it again to restyle it.');
          } else {
            setError(err.message || 'Could not apply that change.');
          }
        },
      },
    );
  }

  return (
    <div className="space-y-2">
      <div
        ref={containerRef}
        className="relative aspect-video w-full overflow-hidden rounded-xl border border-ink-200 dark:border-ink-700 bg-white"
      >
        <iframe
          key={bust}
          ref={iframeRef}
          // Cache-bust like every other cache-bustable resource in this app
          // (SlideCarousel/ReportViewer both append `?t=`) — a brand-new
          // iframe element still issues a plain GET for this exact URL, and
          // without a change in the URL itself the browser's HTTP cache can
          // serve the pre-edit response, making an applied change look like
          // it "didn't take" even though the server already has it.
          src={`${api.deckUrl(slug, fileKey, version, { interactive: true })}${bust ? `&t=${bust}` : ''}`}
          title="Deck design editor"
          className="absolute left-0 top-0 border-0"
          style={{
            width: slideSize.width,
            height: slideSize.height,
            transform: `scale(${scale})`,
            transformOrigin: 'top left',
          }}
        />

        {slideCount > 1 && (
          <>
            <button
              onClick={() => goToSlide(slideIndex - 1)}
              disabled={slideIndex === 0}
              aria-label="Previous slide"
              className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-black/50 px-3 py-2 text-white disabled:opacity-30"
            >
              ‹
            </button>
            <button
              onClick={() => goToSlide(slideIndex + 1)}
              disabled={slideIndex === slideCount - 1}
              aria-label="Next slide"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-black/50 px-3 py-2 text-white disabled:opacity-30"
            >
              ›
            </button>
            <span className="absolute bottom-2 right-3 rounded-full bg-black/60 px-2 py-0.5 text-xs text-white">
              {slideIndex + 1} / {slideCount}
            </span>
          </>
        )}

        {selection && (
          <DirectEditInspector
            // Force a fresh instance per selection — otherwise React reuses
            // the same component across clicks and its internal state (font
            // size, color, and the pending-edits ref) keeps showing/queuing
            // whatever the *previous* element had instead of resetting to
            // match the newly clicked one.
            key={`${selection.slideIndex}:${JSON.stringify(selection.elementPath)}`}
            bbox={{
              x: selection.bbox.x * scale,
              y: selection.bbox.y * scale,
              width: selection.bbox.width * scale,
              height: selection.bbox.height * scale,
            }}
            containerSize={containerSize}
            currentStyle={selection.currentStyle}
            onPreview={handlePreview}
            onApply={handleApply}
            onCancel={() => setSelection(null)}
            applying={applyEdit.isPending}
            error={error}
          />
        )}
        {!selection && (
          <p className="pointer-events-none absolute bottom-2 left-3 rounded-full bg-black/60 px-2.5 py-1 text-xs text-white">
            Click any text or box to restyle it
          </p>
        )}
      </div>

      {slideCount > 1 && (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {Array.from({ length: slideCount }, (_, i) => i).map((i) => (
            <button
              key={i}
              onClick={() => goToSlide(i)}
              className={`shrink-0 rounded-md border-2 px-2.5 py-1 text-xs transition ${
                i === slideIndex
                  ? 'border-brand-500 text-brand-600'
                  : 'border-transparent text-ink-500 opacity-70 hover:opacity-100'
              }`}
            >
              {i + 1}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
