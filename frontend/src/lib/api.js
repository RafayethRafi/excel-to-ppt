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

  // Version artifacts (JSON)
  getAnalysis: (slug, fileKey, version) =>
    request(`/projects/${enc(slug)}/files/${enc(fileKey)}/versions/${version}/analysis`),
  getChanges: (slug, fileKey, version) =>
    request(`/projects/${enc(slug)}/files/${enc(fileKey)}/versions/${version}/changes`),

  // Absolute URLs for the browser to load directly (iframe / download anchor).
  deckUrl: (slug, fileKey, version) =>
    `${config.apiBaseUrl}/projects/${enc(slug)}/files/${enc(fileKey)}/versions/${version}/deck`,
  pptxUrl: (slug, fileKey, version) =>
    `${config.apiBaseUrl}/projects/${enc(slug)}/files/${enc(fileKey)}/versions/${version}/deck.pptx`,
};
