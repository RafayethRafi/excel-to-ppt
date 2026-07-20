"""Export per-slide PNG bytes into a full-bleed, image-slide ``.pptx``.

Each PNG becomes one blank slide with the image stretched edge-to-edge. The
presentation's slide size is set from the source pixel dimensions at 96 dpi so
the deck's aspect ratio (16:9 by default) is preserved exactly.
"""

from __future__ import annotations

from io import BytesIO
from pathlib import Path

from xl2pptx.core.config import settings
from xl2pptx.core.exceptions import ConversionError
from xl2pptx.core.logging_config import get_logger

logger = get_logger(__name__)

# 96 dpi -> EMU per pixel (914400 EMU per inch / 96 px per inch). Exact integer.
_EMU_PER_PX = 9525


def pngs_to_pptx(
    pngs: list[bytes],
    out_path,
    *,
    width_px: int | None = None,
    height_px: int | None = None,
) -> int:
    """Write ``pngs`` as full-bleed image slides to ``out_path``.

    Args:
        pngs: PNG image bytes, one per slide, in order.
        out_path: destination ``.pptx`` path (``str`` or ``pathlib.Path``);
            parent directories are created as needed.
        width_px/height_px: slide pixel size (default ``settings.SLIDE_WIDTH/HEIGHT``);
            converted to inches at 96 dpi for the slide dimensions.

    Returns:
        The number of slides written.

    Raises:
        ConversionError: if there are no images or the export fails.
    """
    if not pngs:
        raise ConversionError("No slide images to export to PPTX")

    w_px = width_px or settings.SLIDE_WIDTH
    h_px = height_px or settings.SLIDE_HEIGHT

    try:
        from pptx import Presentation
        from pptx.util import Emu

        slide_width = Emu(w_px * _EMU_PER_PX)
        slide_height = Emu(h_px * _EMU_PER_PX)

        prs = Presentation()
        # Default python-pptx template is 4:3 — set the size ourselves.
        prs.slide_width = slide_width
        prs.slide_height = slide_height

        blank_layout = prs.slide_layouts[6]  # index 6 == blank
        origin = Emu(0)

        for png in pngs:
            slide = prs.slides.add_slide(blank_layout)
            slide.shapes.add_picture(
                BytesIO(png),
                origin,
                origin,
                width=slide_width,
                height=slide_height,
            )

        out = Path(out_path)
        out.parent.mkdir(parents=True, exist_ok=True)
        prs.save(str(out))

        count = len(prs.slides)
        logger.info("Wrote %d-slide PPTX to %s", count, out)
        return count
    except ConversionError:
        raise
    except Exception as exc:  # noqa: BLE001 - normalize every failure mode
        raise ConversionError(f"PPTX export failed: {exc}") from exc
