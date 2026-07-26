import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api.js';

export function useProjects() {
  return useQuery({
    queryKey: ['projects'],
    queryFn: () => api.listProjects(),
  });
}

export function useProject(slug) {
  return useQuery({
    queryKey: ['project', slug],
    queryFn: () => api.getProject(slug),
    enabled: !!slug,
  });
}

export function useProjectGraph(slug, { enabled = true } = {}) {
  return useQuery({
    queryKey: ['graph', slug],
    queryFn: () => api.getProjectGraph(slug),
    enabled: !!slug && enabled,
  });
}

export function useCreateProject() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ name, description }) => api.createProject({ name, description }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['projects'] }),
  });
}

export function useCollaborators(slug) {
  return useQuery({
    queryKey: ['collaborators', slug],
    queryFn: () => api.listCollaborators(slug),
    enabled: !!slug,
  });
}

// Existing users not already on the project (owner-only) — populates the
// invite dropdown so owners pick a real account instead of typing a username.
export function useAvailableCollaborators(slug, { enabled = true } = {}) {
  return useQuery({
    queryKey: ['available-collaborators', slug],
    queryFn: () => api.listAvailableCollaborators(slug),
    enabled: !!slug && enabled,
  });
}

export function useAddCollaborator(slug) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ username, role }) => api.addCollaborator(slug, username, role),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['collaborators', slug] });
      qc.invalidateQueries({ queryKey: ['available-collaborators', slug] });
    },
  });
}

export function useRemoveCollaborator(slug) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (userId) => api.removeCollaborator(slug, userId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['collaborators', slug] });
      qc.invalidateQueries({ queryKey: ['available-collaborators', slug] });
    },
  });
}
