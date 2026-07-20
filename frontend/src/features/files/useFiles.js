import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api.js';

// A version is "in flight" while its deck is being generated in the background.
const IN_FLIGHT = new Set(['pending', 'processing']);

function hasInFlight(versions) {
  return Array.isArray(versions) && versions.some((v) => IN_FLIGHT.has(v.status));
}

// Poll every 2s while any version across the file list is still processing.
function filesRefetchInterval(query) {
  const files = query.state.data;
  const busy = Array.isArray(files) && files.some((f) => hasInFlight(f.versions));
  return busy ? 2000 : false;
}

function fileRefetchInterval(query) {
  return hasInFlight(query.state.data?.versions) ? 2000 : false;
}

export function useFiles(slug) {
  return useQuery({
    queryKey: ['files', slug],
    queryFn: () => api.listFiles(slug),
    enabled: !!slug,
    refetchInterval: filesRefetchInterval,
  });
}

export function useFile(slug, fileKey) {
  return useQuery({
    queryKey: ['file', slug, fileKey],
    queryFn: () => api.getFile(slug, fileKey),
    enabled: !!slug && !!fileKey,
    refetchInterval: fileRefetchInterval,
  });
}

export function useUploadFile(slug) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (file) => api.uploadFile(slug, file),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['files', slug] });
      if (res?.file?.file_key) {
        qc.invalidateQueries({ queryKey: ['file', slug, res.file.file_key] });
      }
    },
  });
}
