"""Regression test for the direct-manipulation editor's element-addressing
scheme across `render.js`'s slide-fit wrapper.

`render.js`'s `fitSlide()` makes a `div.slide-fit` the ONE AND ONLY direct
child of every `.slide`, so every real element sits one DOM level deeper in
a live browser than in the stored `deck_body.html`. The client-side path
computation (`assets/direct_edit.js`) has to account for that, or a path
computed from a genuine click won't resolve against the server's copy of the
markup — which is exactly what happened once: `nthOfType()` skipped the
wrapper as a *candidate match* but never descended into its children,
undercounting anything that wasn't literally the first top-level child of
its slide (a real click on real AI-generated content, not a contrived case).

This loads a real, fully-assembled deck (real `render.js`, real
`direct_edit.js` — not a hand-simplified fixture that skips the wrapper
entirely) in a real headless browser, clicks a deliberately NOT-first-child,
nested element, captures the path the injected script actually computes, and
feeds it into the real Python resolver — proving the two sides agree on
addressing, not just that either one independently "looks right."
"""

from __future__ import annotations

from xl2pptx.services import deck_assembly_service, direct_edit_service

# Mirrors the real shape that broke: a title block (first top-level child)
# and a metadata grid (second top-level child) containing several items —
# the target is nested inside the metadata grid and is NOT the first child
# at any level, so a wrapper-unaware path miscount silently points at the
# wrong node (or nothing at all) instead of the one that was clicked.
DECK_BODY = """
<section class="slide">
  <div>
    <h1>Title</h1>
    <p>Subtitle</p>
  </div>
  <div class="meta-grid">
    <div class="meta-item"><span>Label 1</span><span>Val 1</span></div>
    <div class="meta-item"><span>Label 2</span><span>Val 2</span></div>
    <div class="meta-item"><span>Label 3</span><span id="target">Val 3</span></div>
  </div>
</section>
"""


async def test_click_path_survives_render_js_wrapper():
    from playwright.async_api import async_playwright

    full_html = deck_assembly_service.build_deck_html(DECK_BODY, {}, title="Regression fixture")
    interactive_html = direct_edit_service.make_interactive_html(full_html)

    # Capture what the injected script posts. It only ever calls
    # `window.parent.postMessage(...)`, and since this loads as a plain
    # top-level page (not a real iframe), `window.parent === window` — so a
    # plain `message` listener sees every post. Spliced into the document
    # itself (rather than via Playwright's `add_init_script`) so it's in
    # place before `direct_edit.js`'s own script runs, regardless of any
    # init-script/`set_content` timing quirks.
    capture_script = (
        "<script>window.__posted = [];"
        "window.addEventListener('message', function (e) { window.__posted.push(e.data); });"
        "</script>"
    )
    interactive_html = interactive_html.replace("<body>", "<body>" + capture_script, 1)

    async with async_playwright() as p:
        browser = await p.chromium.launch()
        page = await browser.new_page()
        await page.set_content(interactive_html, wait_until="load")
        await page.wait_for_function("window.__deckReady === true")

        # Precondition check: render.js really did wrap the slide's content —
        # if this ever stops being true, the test below would pass for the
        # wrong reason (not exercising the bug's precondition at all).
        wrapped = await page.eval_on_selector(
            ".slide",
            "el => el.children.length === 1 && el.children[0].classList.contains('slide-fit')",
        )
        assert wrapped, "render.js did not wrap the slide as expected — fixture/test is stale"

        target = page.locator("#target")
        box = await target.bounding_box()
        await page.mouse.click(box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)
        await page.wait_for_timeout(100)

        posted = await page.evaluate("window.__posted")
        await browser.close()

    selections = [m for m in posted if m.get("type") == "deck-edit:selected"]
    assert selections, f"no deck-edit:selected message was posted; got {posted}"
    msg = selections[-1]

    # The path the browser computed must resolve, server-side, against the
    # ORIGINAL (pre-render.js) deck_body.html to the exact element clicked —
    # not a 409 (ElementNotFoundError), and not some other node.
    resolved = direct_edit_service._resolve_element(DECK_BODY, msg["slideIndex"], msg["elementPath"])
    assert 'id="target"' in resolved.starttag_text, (
        f"path {msg['elementPath']} resolved to {resolved.starttag_text!r}, "
        "not the #target element that was actually clicked"
    )
