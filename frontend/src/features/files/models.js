// Chat model roster. Ids matching agent.CHAT_MODEL_CHOICES (backend) are
// real and selectable; the rest are shown so the picker reads like what
// people expect from a modern chat UI, but are disabled until wired up.
export const MODELS = [
  { id: 'gemini-flash', label: 'Gemini Flash', hint: 'Fast · default' },
  { id: 'gemini-pro', label: 'Gemini Pro', hint: 'Higher quality · slower' },
  { id: 'gpt-4o', label: 'GPT-4o', hint: 'Coming soon', disabled: true },
  { id: 'nemotron-3-22b', label: 'NVIDIA Nemotron 3-22B (Local)', hint: 'Coming soon', disabled: true },
  { id: 'claude-3.7', label: 'Claude 3.7 Sonnet', hint: 'Coming soon', disabled: true },
];

export const DEFAULT_MODEL = 'gemini-flash';
