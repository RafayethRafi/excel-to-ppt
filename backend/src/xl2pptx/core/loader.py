"""YAML prompt loader (ported from the Growvana pattern).

Prompts live as `.yml` files under `llm/prompts/`, grouped per workflow in
subfolders — the name passed to `load_prompt` is the path under `llm/prompts/`
without the extension, so subfolders use a slash (e.g. `"deck/insights"`).
Each file holds top-level string keys (typically `system_prompt` and
`user_prompt` as block scalars). Callers interpolate placeholders themselves
with `str.format(...)` — no templating engine. Files are cached.
"""

from functools import lru_cache
from pathlib import Path

import yaml

PROMPTS_DIR = Path(__file__).resolve().parent.parent / "llm" / "prompts"


@lru_cache(maxsize=128)
def _load_yaml_file(path_str: str) -> dict:
    with open(path_str, encoding="utf-8") as f:
        return yaml.safe_load(f) or {}


def load_prompt(name: str, key: str) -> str:
    """Return prompts[key] from llm/prompts/{name}.yml.

    Raises FileNotFoundError if the file is missing, KeyError (with the
    available keys) if the key is absent.
    """
    path = PROMPTS_DIR / f"{name}.yml"
    if not path.exists():
        raise FileNotFoundError(f"Prompt file not found: {path}")
    prompts = _load_yaml_file(str(path))
    if key not in prompts:
        raise KeyError(f"Key '{key}' not in {path.name}; available: {list(prompts)}")
    return prompts[key]
