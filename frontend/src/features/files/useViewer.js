import { useMutation, useQuery } from '@tanstack/react-query';
import { api } from '../../lib/api.js';

// Slide count for the deck carousel (backend renders + caches the PNGs on demand).
export function useSlides(slug, fileKey, version) {
  return useQuery({
    queryKey: ['slides', slug, fileKey, version],
    queryFn: () => api.getSlides(slug, fileKey, version),
    enabled: !!slug && !!fileKey && !!version,
    staleTime: 5 * 60_000,
  });
}

// Bounded multi-sheet grid for the read-only spreadsheet viewer.
export function useSheet(slug, fileKey, version) {
  return useQuery({
    queryKey: ['sheet', slug, fileKey, version],
    queryFn: () => api.getSheet(slug, fileKey, version),
    enabled: !!slug && !!fileKey && !!version,
    staleTime: 5 * 60_000,
  });
}

// Persist a design-mode style edit for one clicked slide element. No cache
// invalidation here — the caller (DeckDesignEditor) invokes the page's own
// `bustPreview()` on success, the same one a chat edit's `preview_updated`
// SSE frame already triggers, so both editing paths converge on one
// invalidation contract instead of a second, competing one.
export function useApplyDirectStyleEdit(slug, fileKey, version) {
  return useMutation({
    mutationFn: ({ slideIndex, elementPath, style }) =>
      api.applyDirectStyleEdit(slug, fileKey, version, { slideIndex, elementPath, style }),
  });
}

// This version's sheet/insight/chart/edit tree, for the version's graph tab.
export function useVersionGraph(slug, fileKey, version, { enabled = true } = {}) {
  return useQuery({
    queryKey: ['version-graph', slug, fileKey, version],
    queryFn: () => api.getVersionGraph(slug, fileKey, version),
    enabled: !!slug && !!fileKey && !!version && enabled,
  });
}
