import { useQuery } from '@tanstack/react-query';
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

// This version's sheet/insight/chart/edit tree, for the version's graph tab.
export function useVersionGraph(slug, fileKey, version, { enabled = true } = {}) {
  return useQuery({
    queryKey: ['version-graph', slug, fileKey, version],
    queryFn: () => api.getVersionGraph(slug, fileKey, version),
    enabled: !!slug && !!fileKey && !!version && enabled,
  });
}
