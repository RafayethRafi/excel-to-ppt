import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Bold, AlignLeft, AlignCenter, AlignRight, AlignJustify, X, Check } from 'lucide-react';
import { Card } from '../../../components/ui/Card.jsx';
import { Spinner } from '../../../components/ui/Spinner.jsx';

// Fallbacks for the very first layout pass, before the panel has ever been
// measured (matches the `w-64` class and a typical rendered height).
const FALLBACK_WIDTH = 256;
const FALLBACK_HEIGHT = 260;

const FONT_SIZES = [12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 48, 60, 72];
const ALIGNMENTS = [
  { value: 'left', Icon: AlignLeft, title: 'Align left' },
  { value: 'center', Icon: AlignCenter, title: 'Align center' },
  { value: 'right', Icon: AlignRight, title: 'Align right' },
  { value: 'justify', Icon: AlignJustify, title: 'Justify' },
];

function rgbToHex(value) {
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(value || '');
  if (!m) return '#000000';
  const toHex = (n) => Number(n).toString(16).padStart(2, '0');
  return `#${toHex(m[1])}${toHex(m[2])}${toHex(m[3])}`;
}

function nearestFontSize(value) {
  const n = parseFloat(value) || 16;
  return FONT_SIZES.reduce((best, cur) => (Math.abs(cur - n) < Math.abs(best - n) ? cur : best), FONT_SIZES[0]);
}

// Floating inspector anchored to a clicked slide element's bounding box.
// Follows ChatPanel.jsx's ModelPicker anchored-popover mechanics (outside
// click / Escape dismissal) since it's the one existing floating-popover
// precedent in this codebase.
export default function DirectEditInspector({ bbox, containerSize, currentStyle, onPreview, onApply, onCancel, applying, error }) {
  const ref = useRef(null);
  const [fontSize, setFontSize] = useState(() => nearestFontSize(currentStyle['font-size']));
  const [bold, setBold] = useState(() => parseInt(currentStyle['font-weight'], 10) >= 600);
  const [color, setColor] = useState(() => rgbToHex(currentStyle.color));
  const [bgColor, setBgColor] = useState(() => rgbToHex(currentStyle['background-color']));
  const [align, setAlign] = useState(null);
  const [pos, setPos] = useState({ top: bbox.y + bbox.height + 8, left: Math.max(8, bbox.x) });
  const pendingRef = useRef({});

  useEffect(() => {
    function onDocClick(e) {
      if (ref.current && !ref.current.contains(e.target)) onCancel();
    }
    function onKey(e) {
      if (e.key === 'Escape') onCancel();
    }
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [onCancel]);

  // Clamp/flip against the container's actual bounds once the panel's real
  // size is known — a naive "below and left-aligned to the click" position
  // (the old behavior) runs off the right/bottom edge for anything clicked
  // near the border of the slide. Runs before paint (useLayoutEffect), so
  // there's no visible jump from the initial estimate to the corrected spot.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const w = el.offsetWidth || FALLBACK_WIDTH;
    const h = el.offsetHeight || FALLBACK_HEIGHT;
    const cw = containerSize?.width || w + 16;
    const ch = containerSize?.height || h + 16;

    // Prefer below the clicked element; flip above it when there's no room.
    let top = bbox.y + bbox.height + 8;
    if (top + h > ch - 8) {
      const above = bbox.y - h - 8;
      top = above >= 8 ? above : Math.max(8, ch - h - 8);
    }
    const left = Math.min(Math.max(8, bbox.x), Math.max(8, cw - w - 8));
    top = Math.min(Math.max(8, top), Math.max(8, ch - h - 8));
    setPos({ top, left });
  }, [bbox.x, bbox.y, bbox.width, bbox.height, containerSize?.width, containerSize?.height]);

  function set(prop, value) {
    pendingRef.current = { ...pendingRef.current, [prop]: value };
    onPreview(pendingRef.current);
  }

  return (
    <div ref={ref} className="absolute z-10" style={{ top: pos.top, left: pos.left }}>
    <Card className="w-64 space-y-3 border-2 border-brand-500 p-3.5 text-sm shadow-2xl">
      <div className="flex items-center justify-between border-b border-ink-200 pb-2 dark:border-ink-700">
        <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-900 dark:text-ink-50">
          Inspect &amp; Restyle
        </span>
        <button
          type="button"
          onClick={onCancel}
          className="rounded p-0.5 text-ink-400 hover:text-ink-700 dark:hover:text-ink-200"
          title="Close"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex items-center justify-between gap-2">
        <select
          value={fontSize}
          onChange={(e) => {
            const v = Number(e.target.value);
            setFontSize(v);
            set('font-size', `${v}px`);
          }}
          className="flex-1 rounded-md border border-ink-200 dark:border-ink-700 bg-transparent px-2 py-1 text-xs"
        >
          {FONT_SIZES.map((s) => (
            <option key={s} value={s}>{s}px</option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => {
            const next = !bold;
            setBold(next);
            set('font-weight', next ? '700' : '400');
          }}
          className={`rounded-md border px-2.5 py-1.5 ${
            bold ? 'border-brand-500 bg-brand-500 text-white' : 'border-ink-200 dark:border-ink-700'
          }`}
          title="Bold"
        >
          <Bold className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex items-center gap-3">
        <label className="flex flex-1 items-center gap-1.5 text-xs text-ink-500">
          Text
          <input
            type="color"
            value={color}
            onChange={(e) => {
              setColor(e.target.value);
              set('color', e.target.value);
            }}
            className="h-6 w-8 cursor-pointer rounded border border-ink-200 dark:border-ink-700"
          />
        </label>
        <label className="flex flex-1 items-center gap-1.5 text-xs text-ink-500">
          Fill
          <input
            type="color"
            value={bgColor}
            onChange={(e) => {
              setBgColor(e.target.value);
              set('background-color', e.target.value);
            }}
            className="h-6 w-8 cursor-pointer rounded border border-ink-200 dark:border-ink-700"
          />
        </label>
      </div>

      <div className="flex gap-1">
        {ALIGNMENTS.map((a) => (
          <button
            key={a.value}
            type="button"
            title={a.title}
            onClick={() => {
              setAlign(a.value);
              set('text-align', a.value);
            }}
            className={`flex flex-1 items-center justify-center rounded-md border py-1.5 ${
              align === a.value ? 'border-brand-500 bg-brand-500 text-white' : 'border-ink-200 dark:border-ink-700'
            }`}
          >
            <a.Icon className="h-3.5 w-3.5" />
          </button>
        ))}
      </div>

      <div className="flex gap-2">
        <label className="flex-1 text-xs text-ink-500">
          Width (px)
          <input
            type="number"
            min={1}
            max={2000}
            placeholder={Math.round(parseFloat(currentStyle.width) || 0)}
            onChange={(e) => e.target.value && set('width', `${e.target.value}px`)}
            className="mt-0.5 w-full rounded-md border border-ink-200 dark:border-ink-700 bg-transparent px-2 py-1"
          />
        </label>
        <label className="flex-1 text-xs text-ink-500">
          Height (px)
          <input
            type="number"
            min={1}
            max={2000}
            placeholder={Math.round(parseFloat(currentStyle.height) || 0)}
            onChange={(e) => e.target.value && set('height', `${e.target.value}px`)}
            className="mt-0.5 w-full rounded-md border border-ink-200 dark:border-ink-700 bg-transparent px-2 py-1"
          />
        </label>
      </div>

      {error && <p className="text-xs text-danger">{error}</p>}

      <div className="flex items-center justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={onCancel}
          disabled={applying}
          className="rounded-full px-3 py-1 text-xs text-ink-500 hover:text-ink-800 dark:hover:text-ink-200 disabled:opacity-50"
        >
          Cancel
        </button>
        <button
          type="button"
          onClick={() => onApply(pendingRef.current)}
          disabled={applying || !Object.keys(pendingRef.current).length}
          className="flex items-center gap-1.5 rounded-full bg-brand-500 px-3 py-1 text-xs font-medium text-white shadow-sm disabled:opacity-50"
        >
          {applying ? <Spinner className="h-3.5 w-3.5" /> : <Check className="h-3.5 w-3.5" />}
          Apply
        </button>
      </div>
    </Card>
    </div>
  );
}
