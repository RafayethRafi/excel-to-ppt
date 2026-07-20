// Central place for build-time config read from Vite env vars.
export const config = {
  // Backend base URL — already includes the /api/v1 prefix.
  apiBaseUrl: import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8000/api/v1',
};

// Accepted upload types (mirrors backend core/constants/file_types.py).
export const ACCEPTED_EXTENSIONS = ['.xlsx', '.xls', '.csv'];
export const MAX_UPLOAD_MB = 25;
