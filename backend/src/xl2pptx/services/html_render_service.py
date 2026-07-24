"""Render an assembled deck (HTML string) to a list of per-slide PNG bytes.

Uses headless Chromium via async Playwright. The deck is loaded with
``page.set_content`` (all scripts are inlined by ``assemble.build_deck_html``, so
there are no external requests to wait on), the page's ``window.__deckReady`` flag
is awaited so charts have finished drawing, and each ``.slide`` element is
screenshotted in document order.
"""

from __future__ import annotations

from xl2pptx.core.config import settings
from xl2pptx.core.exceptions import ConversionError
from xl2pptx.core.logging_config import get_logger

logger = get_logger(__name__)


async def render_slides_to_png(html: str) -> list[bytes]:
    """Render ``html`` and return one PNG (bytes) per ``.slide``, in order.

    Raises:
        ConversionError: on any render failure (browser launch, timeout waiting
            for charts, missing slides, screenshot error).
    """
    # Imported lazily so importing this module does not require Playwright to be
    # installed (e.g. during static checks / unit tests that stub the renderer).
    from playwright.async_api import async_playwright

    width = settings.SLIDE_WIDTH
    height = settings.SLIDE_HEIGHT

    try:
        async with async_playwright() as p:
            browser = await p.chromium.launch(headless=True)
            try:
                context = await browser.new_context(
                    viewport={"width": width, "height": height},
                    device_scale_factor=settings.RENDER_SCALE,
                )
                page = await context.new_page()

                # Everything is inlined, so "load" is enough to run the scripts.
                await page.set_content(html, wait_until="load")

                # Charts draw asynchronously; render.js sets this once all are done.
                await page.wait_for_function(
                    "window.__deckReady === true",
                    timeout=settings.RENDER_TIMEOUT_MS,
                )

                slides = await page.query_selector_all(".slide")
                if not slides:
                    raise ConversionError(
                        "Rendered deck contains no '.slide' elements to screenshot"
                    )

                pngs: list[bytes] = []
                for element in slides:
                    pngs.append(await element.screenshot(type="png"))

                logger.info("Rendered %d slide(s) to PNG", len(pngs))
                return pngs
            finally:
                await browser.close()
    except ConversionError:
        raise
    except Exception as exc:  # noqa: BLE001 - normalize every failure mode
        raise ConversionError(f"HTML render failed: {exc}") from exc


async def render_html_to_pdf(html: str, *, print_background: bool = True) -> bytes:
    """Render a self-contained ``html`` document to PDF bytes (headless Chromium).

    Used for the analysis + change report — an ordinary flowing A4 document (page
    size + margins come from the document's own ``@page`` CSS), not a fixed-size
    slide deck. Everything must be inlined (no external requests to wait on).

    Raises:
        ConversionError: on any render failure.
    """
    from playwright.async_api import async_playwright

    try:
        async with async_playwright() as p:
            browser = await p.chromium.launch(headless=True)
            try:
                page = await browser.new_page()
                await page.set_content(html, wait_until="load")
                # `prefer_css_page_size` lets the document's @page rule drive size.
                pdf_bytes = await page.pdf(
                    print_background=print_background,
                    prefer_css_page_size=True,
                )
                logger.info("Rendered report HTML to PDF (%d bytes)", len(pdf_bytes))
                return pdf_bytes
            finally:
                await browser.close()
    except Exception as exc:  # noqa: BLE001 - normalize every failure mode
        raise ConversionError(f"HTML→PDF render failed: {exc}") from exc
