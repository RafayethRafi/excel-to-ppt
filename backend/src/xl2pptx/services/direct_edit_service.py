"""Apply a direct-manipulation style edit to one slide element: no LLM call, just
a precise source-string splice, then the same re-render/repack/snapshot tail
`deck_edit_service.apply_deck_edit` runs after its rewrite step.

Element addressing has no LLM prompt dependency: the design prompt guarantees
only `.slide` and `.chart[data-key]` are stable, so a clicked element is
addressed by a structural path (tag + nth-of-type per level from the slide
down) computed client-side (`assets/direct_edit.js`) and re-resolved here
against the same stored `deck_body.html` the client's path was computed from
(the client transparently skips the `.slide-fit` wrapper and chart `<canvas>`
that `render.js` only ever adds in the browser, so the path lines up with the
wrapper-free markup stored on disk).

The resolver is a stdlib `html.parser.HTMLParser` walk rather than a DOM
library (no lxml/BeautifulSoup dependency exists in this backend today): it
locates the exact source-offset span of one specific start tag and splices a
merged `style="..."` attribute into just that span, leaving every other byte
of the ~240KB assembled document — including every `.chart[data-key]`
placeholder — untouched.
"""

from __future__ import annotations

import re
from html.parser import HTMLParser
from pathlib import Path
from typing import Callable

from xl2pptx.core.exceptions import ElementNotFoundError, ValidationError
from xl2pptx.core.logging_config import get_logger
from xl2pptx.services import (
    deck_assembly_service,
    deck_edit_service,
    edit_history_service,
    html_render_service,
    pptx_export_service,
    preview_service,
)
from xl2pptx.storage import paths
from xl2pptx.storage.manifests import read_file_manifest

logger = get_logger(__name__)

_ASSET_PATH = Path(__file__).parent / "assets" / "direct_edit.js"

_VOID_ELEMENTS = {
    "area", "base", "br", "col", "embed", "hr", "img", "input",
    "link", "meta", "param", "source", "track", "wbr",
}

_FONT_SIZE_RE = re.compile(r"^(?:[6-9]|[1-9]\d|1\d\d|200)(?:px|pt)$")
_COLOR_RE = re.compile(r"^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$")
_SIZE_PX_RE = re.compile(r"^([1-9]\d{0,3})px$")
_SIZE_PCT_RE = re.compile(r"^(?:[1-9]\d?|100)%$")
_FONT_WEIGHT_VALUES = {"normal", "bold", "100", "200", "300", "400", "500", "600", "700", "800", "900"}
_TEXT_ALIGN_VALUES = {"left", "center", "right", "justify"}


def _validate_size(value: str) -> bool:
    m = _SIZE_PX_RE.fullmatch(value)
    if m:
        return int(m.group(1)) <= 2000
    return bool(_SIZE_PCT_RE.fullmatch(value))


# Property NAMES are only ever taken from these keys — a client-supplied
# property string is never trusted, closing the injection vector at the name
# channel as well as the value channel.
PROPERTY_VALIDATORS: dict[str, Callable[[str], bool]] = {
    "font-size": lambda v: bool(_FONT_SIZE_RE.fullmatch(v)),
    "font-weight": lambda v: v in _FONT_WEIGHT_VALUES,
    "color": lambda v: bool(_COLOR_RE.fullmatch(v)),
    "background-color": lambda v: bool(_COLOR_RE.fullmatch(v)),
    "text-align": lambda v: v in _TEXT_ALIGN_VALUES,
    "width": _validate_size,
    "height": _validate_size,
}


def sanitize_style(style: dict[str, str]) -> dict[str, str]:
    """Reject any property not in `PROPERTY_VALIDATORS`; each value must fully
    match its grammar (never a partial match), so `url()`/`;`-breakout/etc. is
    impossible — nothing here is ever string-concatenated raw into CSS."""
    if not style:
        raise ValidationError("No style properties provided.")
    sanitized: dict[str, str] = {}
    for prop, value in style.items():
        validator = PROPERTY_VALIDATORS.get(prop)
        if validator is None:
            raise ValidationError(f"Unsupported style property: {prop!r}")
        if not isinstance(value, str) or not validator(value):
            raise ValidationError(f"Invalid value for {prop!r}: {value!r}")
        sanitized[prop] = value
    return sanitized


class _Node:
    __slots__ = ("tag", "start_offset", "starttag_text", "children")

    def __init__(self, tag: str, start_offset: int, starttag_text: str):
        self.tag = tag
        self.start_offset = start_offset
        self.starttag_text = starttag_text
        self.children: list["_Node"] = []


class _TreeParser(HTMLParser):
    """Builds a minimal element tree (tags only, no text nodes) with each
    node's exact start-tag source span, so an edit can be a precise splice."""

    def __init__(self, source: str):
        super().__init__(convert_charrefs=True)
        self._source = source
        self._line_offsets = self._compute_line_offsets(source)
        self.roots: list[_Node] = []
        self._stack: list[_Node] = []

    @staticmethod
    def _compute_line_offsets(source: str) -> list[int]:
        offsets = [0]
        for line in source.splitlines(keepends=True):
            offsets.append(offsets[-1] + len(line))
        return offsets

    def _offset(self) -> int:
        lineno, col = self.getpos()
        return self._line_offsets[lineno - 1] + col

    def _record(self, tag: str, push: bool) -> None:
        node = _Node(tag, self._offset(), self.get_starttag_text() or "")
        if self._stack:
            self._stack[-1].children.append(node)
        else:
            self.roots.append(node)
        if push and tag not in _VOID_ELEMENTS:
            self._stack.append(node)

    def handle_starttag(self, tag, attrs):  # noqa: D102
        self._record(tag, push=True)

    def handle_startendtag(self, tag, attrs):  # noqa: D102
        self._record(tag, push=False)

    def handle_endtag(self, tag):  # noqa: D102
        for i in range(len(self._stack) - 1, -1, -1):
            if self._stack[i].tag == tag:
                del self._stack[i:]
                return
        # Stray/mismatched close tag on otherwise-malformed input — ignore.


def _has_slide_class(node: _Node) -> bool:
    m = re.search(r'class\s*=\s*(["\'])(.*?)\1', node.starttag_text, re.IGNORECASE | re.DOTALL)
    if not m:
        return False
    return "slide" in m.group(2).split()


def _find_child(node: _Node, tag: str, nth_of_type: int) -> _Node | None:
    count = 0
    for child in node.children:
        if child.tag == tag:
            count += 1
            if count == nth_of_type:
                return child
    return None


def _resolve_element(body_html: str, slide_index: int, element_path: list[dict]) -> _Node:
    tree = _TreeParser(body_html)
    tree.feed(body_html)
    tree.close()

    slide_nodes = [n for n in tree.roots if _has_slide_class(n)]
    if slide_index < 0 or slide_index >= len(slide_nodes):
        raise ElementNotFoundError("That slide could not be found.")

    node = slide_nodes[slide_index]
    for seg in element_path:
        nxt = _find_child(node, seg["tag"], seg["nth_of_type"])
        if nxt is None:
            raise ElementNotFoundError()
        node = nxt
    return node


_STYLE_ATTR_RE = re.compile(r'\sstyle\s*=\s*(".*?"|\'.*?\')', re.IGNORECASE | re.DOTALL)


def _parse_style_decl(raw: str) -> dict[str, str]:
    decl: dict[str, str] = {}
    for part in raw.split(";"):
        if ":" not in part:
            continue
        key, _, value = part.partition(":")
        key = key.strip()
        if key:
            decl[key] = value.strip()
    return decl


def _merge_style_attr(starttag_text: str, sanitized: dict[str, str]) -> str:
    m = _STYLE_ATTR_RE.search(starttag_text)
    existing = _parse_style_decl(m.group(1)[1:-1]) if m else {}
    existing.update(sanitized)
    new_value = "; ".join(f"{k}: {v}" for k, v in existing.items())
    new_value_escaped = new_value.replace("&", "&amp;").replace('"', "&quot;")

    if m:
        return starttag_text[: m.start()] + f' style="{new_value_escaped}"' + starttag_text[m.end() :]

    insert_at = len(starttag_text) - (2 if starttag_text.endswith("/>") else 1)
    return starttag_text[:insert_at] + f' style="{new_value_escaped}"' + starttag_text[insert_at:]


def make_interactive_html(html: str) -> str:
    """Inject the click/select/preview script (+ hover/selection CSS) just
    before `</body>` — editor-only, serve-time-only; never touches the
    artifact that gets screenshotted into the pptx."""
    script = _ASSET_PATH.read_text(encoding="utf-8")
    style = (
        "<style>"
        "[data-deck-edit-hover]{outline:2px dashed #2563eb;outline-offset:1px;cursor:pointer;}"
        "[data-deck-edit-selected]{outline:2px solid #2563eb;outline-offset:1px;}"
        "</style>\n"
    )
    payload = f"{style}<script>{script}</script>\n"
    idx = html.lower().rfind("</body>")
    if idx == -1:
        return html + payload
    return html[:idx] + payload + html[idx:]


async def apply_direct_style_edit(
    project_slug: str,
    file_key: str,
    version: int,
    slide_index: int,
    element_path: list[dict],
    style: dict[str, str],
    *,
    user_id: str | None = None,
    username: str | None = None,
) -> dict:
    """Splice a sanitized style patch into one element's start tag, re-render,
    and snapshot — the exact same tail `apply_deck_edit` runs after its LLM
    rewrite, just with a code-only (no Gemini call) source of the new body."""
    sanitized = sanitize_style(style)

    body = deck_edit_service.load_editable_body(project_slug, file_key, version)
    chart_data = deck_edit_service.load_chart_data(project_slug, file_key, version)

    node = _resolve_element(body, slide_index, element_path)
    new_starttag = _merge_style_attr(node.starttag_text, sanitized)
    new_body = body[: node.start_offset] + new_starttag + body[node.start_offset + len(node.starttag_text) :]

    manifest = read_file_manifest(paths.file_manifest_path(project_slug, file_key))
    display_name = manifest.display_name if manifest else file_key
    full_html = deck_assembly_service.build_deck_html(
        new_body, chart_data, title=f"{display_name} v{version}"
    )

    pngs = await html_render_service.render_slides_to_png(full_html)

    ed = paths.edited_dir(project_slug, file_key, version)
    ed.mkdir(parents=True, exist_ok=True)
    (ed / "deck_body.html").write_text(new_body, encoding="utf-8")
    (ed / "deck.html").write_text(full_html, encoding="utf-8")
    pptx_export_service.pngs_to_pptx(pngs, ed / "deck.pptx")
    preview_service.save_slides(project_slug, file_key, version, pngs, to_edited=True)
    edit_history_service.snapshot_after_edit(
        project_slug, file_key, version, "deck",
        user_id=user_id, username=username, source="direct",
    )

    logger.info("Applied direct style edit to %s/v%d (%d slides)", file_key, version, len(pngs))
    return {"artifact": "deck", "file_key": file_key, "version": version}
