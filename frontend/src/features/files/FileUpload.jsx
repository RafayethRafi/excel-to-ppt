import { useRef, useState } from 'react';
import { Upload, AlertCircle } from 'lucide-react';
import { ACCEPTED_EXTENSIONS, MAX_UPLOAD_MB } from '../../config/index.js';
import { Spinner } from '../../components/ui/Spinner.jsx';

// Drag-and-drop / picker upload. `onUpload(file)` returns a promise.
export default function FileUpload({ onUpload, label = 'Upload spreadsheet', busy }) {
  const inputRef = useRef(null);
  const [error, setError] = useState(null);
  const [dragging, setDragging] = useState(false);

  function validate(file) {
    const ext = '.' + file.name.split('.').pop().toLowerCase();
    if (!ACCEPTED_EXTENSIONS.includes(ext)) {
      setError(`Unsupported type. Allowed: ${ACCEPTED_EXTENSIONS.join(', ')}`);
      return false;
    }
    if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
      setError(`File exceeds ${MAX_UPLOAD_MB} MB`);
      return false;
    }
    setError(null);
    return true;
  }

  function handle(file) {
    if (file && validate(file)) onUpload(file);
  }

  return (
    <div className="space-y-2">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!busy) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (!busy) handle(e.dataTransfer.files?.[0]);
        }}
        onClick={() => !busy && inputRef.current?.click()}
        className={`relative rounded-xl border-2 border-dashed p-8 text-center transition-all ${
          dragging
            ? 'border-brand-500 bg-brand-50/50 dark:bg-brand-900/20'
            : 'border-ink-200 bg-white/50 hover:border-brand-300 dark:border-ink-700 dark:bg-ink-800/50 dark:hover:border-ink-600'
        } ${busy ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'}`}
      >
        {busy ? (
          <div className="flex flex-col items-center justify-center gap-3 py-2">
            <Spinner className="h-8 w-8" />
            <p className="text-sm font-medium text-ink-700 dark:text-ink-200">
              Parsing spreadsheet &amp; building AI artifacts…
            </p>
            <p className="text-xs text-ink-400">Generating deck, report, &amp; knowledge graph</p>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-50 text-brand-600 dark:bg-brand-900/40 dark:text-brand-300">
              <Upload className="h-5 w-5" />
            </span>
            <div className="space-y-1">
              <p className="text-sm font-medium text-ink-800 dark:text-ink-200">
                Drag &amp; drop, or{' '}
                <span className="font-semibold text-brand-600 hover:underline dark:text-brand-400">
                  browse file
                </span>
              </p>
              <p className="text-xs text-ink-500">
                {ACCEPTED_EXTENSIONS.join(' · ')} up to {MAX_UPLOAD_MB} MB
              </p>
            </div>
          </div>
        )}
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPTED_EXTENSIONS.join(',')}
          className="hidden"
          onChange={(e) => handle(e.target.files?.[0])}
        />
      </div>
      {error && (
        <div className="flex items-center gap-1.5 px-1 text-xs font-medium text-danger">
          <AlertCircle className="h-3.5 w-3.5" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
}
