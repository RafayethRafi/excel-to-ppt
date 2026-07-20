import { useRef, useState } from 'react';
import { ACCEPTED_EXTENSIONS, MAX_UPLOAD_MB } from '../../config/index.js';
import { Button } from '../../components/ui/Button.jsx';
import { Spinner } from '../../components/ui/Spinner.jsx';

// Drag-and-drop / picker upload. `onUpload(file)` returns a promise.
export default function FileUpload({ onUpload, label = 'Upload spreadsheet', busy }) {
  const inputRef = useRef(null);
  const [error, setError] = useState(null);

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
    <div>
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          handle(e.dataTransfer.files?.[0]);
        }}
        className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-ink-200 dark:border-ink-700 p-8 text-center"
      >
        {busy ? (
          <Spinner />
        ) : (
          <>
            <p className="text-sm text-ink-500">Drag & drop, or</p>
            <Button variant="secondary" onClick={() => inputRef.current?.click()}>
              {label}
            </Button>
            <p className="text-xs text-ink-400">{ACCEPTED_EXTENSIONS.join(' · ')} up to {MAX_UPLOAD_MB} MB</p>
          </>
        )}
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPTED_EXTENSIONS.join(',')}
          className="hidden"
          onChange={(e) => handle(e.target.files?.[0])}
        />
      </div>
      {error && <p className="mt-2 text-sm text-danger">{error}</p>}
    </div>
  );
}
