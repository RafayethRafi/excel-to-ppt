// Thin client over the xl2pptx backend HTTP API. The backend is filesystem-first
// and single-user (no auth), so requests carry no Authorization header. The base
// URL includes /api/v1. Deck HTML and .pptx downloads are loaded directly by the
// browser via absolute URLs (deckUrl / pptxUrl) — never fetched through JS.

import { config } from '../config/index.js';

async function request(path, { method = 'GET', body, isForm = false } = {}) {
  const headers = {};
  let payload = body;
  if (body && !isForm) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(`${config.apiBaseUrl}${path}`, { method, headers, body: payload });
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
  // Projects
  listProjects: () => request('/projects'),
  createProject: ({ name, description }) =>
    request('/projects', { method: 'POST', body: { name, description } }),
  getProject: (slug) => request(`/projects/${enc(slug)}`),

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
  // SSE streaming turn. Calls the on* handlers as frames arrive; resolves when done.
  streamChat: async (slug, { question, target }, handlers = {}) => {
    const res = await fetch(`${config.apiBaseUrl}/projects/${enc(slug)}/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question, target }),
    });
    if (!res.ok || !res.body) {
      throw new Error(`chat stream failed (${res.status})`);
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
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
        else if (msg.type === 'edit_status') handlers.onEditStatus?.(msg.message);
        else if (msg.type === 'preview_updated') handlers.onPreviewUpdated?.(msg);
        else if (msg.type === 'done') handlers.onDone?.(msg);
        else if (msg.type === 'error') handlers.onError?.(msg.message);
      }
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

  // Absolute URLs for the browser to load directly (iframe / img / download anchor).
  deckUrl: (slug, fileKey, version) =>
    `${config.apiBaseUrl}/projects/${enc(slug)}/files/${enc(fileKey)}/versions/${version}/deck`,
  pptxUrl: (slug, fileKey, version) =>
    `${config.apiBaseUrl}/projects/${enc(slug)}/files/${enc(fileKey)}/versions/${version}/deck.pptx`,
  slideUrl: (slug, fileKey, version, index) =>
    `${config.apiBaseUrl}/projects/${enc(slug)}/files/${enc(fileKey)}/versions/${version}/slides/${index}`,
  sourceUrl: (slug, fileKey, version, { download = false } = {}) =>
    `${config.apiBaseUrl}/projects/${enc(slug)}/files/${enc(fileKey)}/versions/${version}/source${download ? '?download=true' : ''}`,
  reportUrl: (slug, fileKey, version, { download = false } = {}) =>
    `${config.apiBaseUrl}/projects/${enc(slug)}/files/${enc(fileKey)}/versions/${version}/report.pdf${download ? '?download=true' : ''}`,
};
