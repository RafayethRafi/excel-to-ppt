import { useEffect, useRef } from 'react';

// Run `callback` every `intervalMs` while `active` is true.
export function usePolling(callback, intervalMs, active = true) {
  const saved = useRef(callback);
  saved.current = callback;
  useEffect(() => {
    if (!active) return undefined;
    const id = setInterval(() => saved.current(), intervalMs);
    return () => clearInterval(id);
  }, [intervalMs, active]);
}
