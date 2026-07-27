// Thin client over the xl2pptx backend HTTP API. The base URL includes
// /api/v1. Session is a JWT in an HttpOnly cookie (not a bearer token) — it
// attaches automatically to every request, including the iframe/img/anchor
// endpoints (deckUrl / pptxUrl / slideUrl / etc.) that the browser loads
// directly, so no Authorization header plumbing is needed anywhere.

import { config } from '../config/index.js';

let onUnauthorized = null;

// Registered by AuthContext so an expired/invalid session can proactively
// clear client auth state instead of just failing scattered queries.
export function setUnauthorizedHandler(fn) {
  onUnauthorized = fn;
}

async function request(path, { method = 'GET', body, isForm = false } = {}) {
  const headers = {};
  let payload = body;
  if (body && !isForm) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${config.apiBaseUrl}${path}`, {
    method,
    headers,
    body: payload,
    credentials: 'include',
  });
  if (res.status === 401) onUnauthorized?.();
  if (res.status === 204) return null;
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const message = data?.message || res.statusText;
    throw new Error(`${method} ${path} failed (${res.status}): ${message}`);
  }
  return data;
}

const enc = encodeURIComponent;

export const api = {
  // Auth
  signup: (username, email, password) =>
    request('/auth/signup', { method: 'POST', body: { username, email, password } }),
  login: (username, password) =>
    request('/auth/login', { method: 'POST', body: { username, password } }),
  logout: () => request('/auth/logout', { method: 'POST' }),
  getMe: () => request('/auth/me'),
  forgotPassword: (email) =>
    request('/auth/forgot-password', { method: 'POST', body: { email } }),
  resetPassword: (token, newPassword) =>
    request('/auth/reset-password', {
      method: 'POST',
      body: { token, new_password: newPassword },
    }),

  // Projects
  listProjects: () => request('/projects'),
  createProject: ({ name, description }) =>
    request('/projects', { method: 'POST', body: { name, description } }),
  getProject: (slug) => request(`/projects/${enc(slug)}`),
  // Nested project → file → version → insight/chart/edit tree for the graph explorer.
  getProjectGraph: (slug) => request(`/projects/${enc(slug)}/graph`),

  // Collaborators
  listCollaborators: (slug) => request(`/projects/${enc(slug)}/collaborators`),
  listAvailableCollaborators: (slug) =>
    request(`/projects/${enc(slug)}/collaborators/available`),
  addCollaborator: (slug, username, role) =>
    request(`/projects/${enc(slug)}/collaborators`, {
      method: 'POST',
      body: { username, role },
    }),
  removeCollaborator: (slug, userId) =>
    request(`/projects/${enc(slug)}/collaborators/${enc(userId)}`, { method: 'DELETE' }),

  // Files + versions
  listFiles: (slug) => request(`/projects/${enc(slug)}/files`),
  getFile: (slug, fileKey) => request(`/projects/${enc(slug)}/files/${enc(fileKey)}`),
  uploadFile: (slug, file) => {
    const form = new FormData();
    form.append('file', file);
    return request(`/projects/${enc(slug)}/files`, { method: 'POST', body: form, isForm: true });
  },

  // Project edit-chat
  getChatMessages: (slug) => request(`/projects/${enc(slug)}/chat/messages`),
  clearChat: (slug) => request(`/projects/${enc(slug)}/chat`, { method: 'DELETE' }),
  // SSE streaming turn. Calls the on* handlers as frames arrive; resolves when
  // done. Pass `signal` (from an AbortController) to let the caller stop a
  // turn mid-stream — an abort resolves quietly instead of surfacing onError.
  streamChat: async (slug, { question, target, model }, handlers = {}, signal) => {
    let res;
    try {
      res = await fetch(`${config.apiBaseUrl}/projects/${enc(slug)}/chat/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, target, model }),
        credentials: 'include',
        signal,
      });
    } catch (e) {
      if (e.name === 'AbortError') return;
      throw e;
    }
    if (res.status === 401) onUnauthorized?.();
    if (!res.ok || !res.body) {
      throw new Error(`chat stream failed (${res.status})`);
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        // SSE frames are separated by a blank line.
        const frames = buffer.split('\n\n');
        buffer = frames.pop() ?? '';
        for (const frame of frames) {
          const line = frame.split('\n').find((l) => l.startsWith('data:'));
          if (!line) continue;
          let msg;
          try {
            msg = JSON.parse(line.slice(5).trim());
          } catch {
            continue;
          }
          if (msg.type === 'ai_message_token') handlers.onToken?.(msg.content);
          else if (msg.type === 'model_info') handlers.onModelInfo?.(msg);
          else if (msg.type === 'edit_status') handlers.onEditStatus?.(msg.message);
          else if (msg.type === 'preview_updated') handlers.onPreviewUpdated?.(msg);
          else if (msg.type === 'done') handlers.onDone?.(msg);
          else if (msg.type === 'error') handlers.onError?.(msg.message);
        }
      }
    } catch (e) {
      if (e.name === 'AbortError') return;
      throw e;
    }
  },

  // Version artifacts (JSON)
  getAnalysis: (slug, fileKey, version) =>
    request(`/projects/${enc(slug)}/files/${enc(fileKey)}/versions/${version}/analysis`),
  getChanges: (slug, fileKey, version) =>
    request(`/projects/${enc(slug)}/files/${enc(fileKey)}/versions/${version}/changes`),
  // Bounded multi-sheet grid for the read-only spreadsheet viewer.
  getSheet: (slug, fileKey, version) =>
    request(`/projects/${enc(slug)}/files/${enc(fileKey)}/versions/${version}/sheet`),
  // How many chat edits are currently applied per artifact: { deck, report }.
  getEditCounts: (slug, fileKey, version) =>
    request(`/projects/${enc(slug)}/files/${enc(fileKey)}/versions/${version}/edits`),
  // This version's sheet/insight/chart/edit tree — powers the version's graph tab.
  getVersionGraph: (slug, fileKey, version) =>
    request(`/projects/${enc(slug)}/files/${enc(fileKey)}/versions/${version}/graph`),
  // Discard the latest chat edit for an artifact (deck | report). Returns { count }.
  undoEdit: (slug, fileKey, version, artifact) =>
    request(
      `/projects/${enc(slug)}/files/${enc(fileKey)}/versions/${version}/undo?artifact=${artifact}`,
      { method: 'POST' },
    ),
  // Discard all chat edits for an artifact (deck | report), reverting to the original.
  resetEdits: (slug, fileKey, version, artifact) =>
    request(
      `/projects/${enc(slug)}/files/${enc(fileKey)}/versions/${version}/reset?artifact=${artifact}`,
      { method: 'POST' },
    ),
  // Ensures slide PNGs exist and returns { count }.
  getSlides: (slug, fileKey, version) =>
    request(`/projects/${enc(slug)}/files/${enc(fileKey)}/versions/${version}/slides`),

  // Restyle one clicked slide element directly (design mode) — no chat prompt,
  // no LLM call, same undo stack as a chat edit.
  applyDirectStyleEdit: (slug, fileKey, version, { slideIndex, elementPath, style }) =>
    request(
      `/projects/${enc(slug)}/files/${enc(fileKey)}/versions/${version}/deck/style`,
      { method: 'POST', body: { slide_index: slideIndex, element_path: elementPath, style } },
    ),

  // Absolute URLs for the browser to load directly (iframe / img / download anchor).
  // `interactive: true` requests the click-to-select design-mode script injected
  // into the deck HTML (used by the design-mode iframe, not the default PNG view).
  deckUrl: (slug, fileKey, version, { interactive = false } = {}) =>
    `${config.apiBaseUrl}/projects/${enc(slug)}/files/${enc(fileKey)}/versions/${version}/deck${interactive ? '?interactive=1' : ''}`,
  pptxUrl: (slug, fileKey, version) =>
    `${config.apiBaseUrl}/projects/${enc(slug)}/files/${enc(fileKey)}/versions/${version}/deck.pptx`,
  slideUrl: (slug, fileKey, version, index) =>
    `${config.apiBaseUrl}/projects/${enc(slug)}/files/${enc(fileKey)}/versions/${version}/slides/${index}`,
  sourceUrl: (slug, fileKey, version, { download = false } = {}) =>
    `${config.apiBaseUrl}/projects/${enc(slug)}/files/${enc(fileKey)}/versions/${version}/source${download ? '?download=true' : ''}`,
  reportUrl: (slug, fileKey, version, { download = false } = {}) =>
    `${config.apiBaseUrl}/projects/${enc(slug)}/files/${enc(fileKey)}/versions/${version}/report.pdf${download ? '?download=true' : ''}`,
};
