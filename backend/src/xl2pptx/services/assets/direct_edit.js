/*
 * direct_edit.js — turns an already-assembled deck document into a clickable
 * "design mode" surface for the parent page, over `postMessage` only (the
 * deck is served from a different origin than the frontend, so the parent
 * cannot reach into this iframe's DOM directly).
 *
 * Only injected when the deck endpoint is requested with `?interactive=1` —
 * never baked into the artifact that Playwright screenshots into the pptx.
 *
 * Contract with the parent:
 *   → deck-edit:ready     {slideCount, slideWidth, slideHeight}  (once, on load)
 *   → deck-edit:selected  {slideIndex, elementPath, bbox, currentStyle}
 *   → deck-edit:cleared    (click on empty slide background)
 *   ← deck-edit:show-slide {slideIndex}  (pagination — hides every other slide)
 *   ← deck-edit:preview   {slideIndex, elementPath, style}  (live, no persistence)
 *
 * The assembled deck stacks every `<section class="slide">` in normal
 * document flow (`page-break-after` on `.slide` is print-only CSS, meaningless
 * on screen) — there is no built-in pagination. `deck-edit:show-slide` is how
 * the parent asks for a one-slide-at-a-time view (hiding the rest via
 * `display:none`), matching the read-only PNG carousel's UX.
 *
 * `elementPath` is an array of {tag, nthOfType} from the slide root down to the
 * clicked node. `render.js`'s `fitSlide()` unconditionally wraps every slide's
 * original children in a `div.slide-fit` before measuring/scaling them, and
 * `drawAll()` appends a `<canvas>` inside every `.chart[data-key]` div — neither
 * of those exists in the server's stored `deck_body.html`, so both are treated
 * as transparent here: skipped when walking up to resolve a target, and skipped
 * when computing tag/sibling indices, so the emitted path matches what the
 * backend will walk over the stored (wrapper-free) markup.
 */
(function () {
  "use strict";

  // Kebab-case CSS property names throughout — CSSStyleDeclaration supports
  // named (bracket) get/set with the real CSS property string, so no
  // camelCase translation is needed, and these strings match verbatim the
  // backend's PROPERTY_VALIDATORS keys and the wire JSON `style` dict.
  var ALLOWED_STYLE_PROPS = [
    "font-size", "font-weight", "color", "background-color", "text-align", "width", "height"
  ];

  function isTransparentWrapper(el) {
    return el.classList && el.classList.contains("slide-fit");
  }

  // Walk from `el` toward `slide`, treating slide-fit wrappers as if they
  // weren't there (both as a stop point and when found along the way).
  function effectiveParent(el) {
    var p = el.parentElement;
    while (p && isTransparentWrapper(p)) p = p.parentElement;
    return p;
  }

  function resolveClickTarget(target, slide) {
    var el = target;
    // A click on a chart's canvas (injected by render.js) means "the chart".
    var chartHost = el.closest(".chart[data-key]");
    if (chartHost && slide.contains(chartHost)) return chartHost;
    // Never select the slide-fit wrapper itself or the slide root.
    while (el && el !== slide && isTransparentWrapper(el)) el = el.parentElement;
    if (el === slide) return null;
    return el;
  }

  function nthOfType(el, parent) {
    var tag = el.tagName;
    var n = 1;
    var sib = parent.firstElementChild;
    // `fitSlide()` makes the wrapper `.slide`'s ONE AND ONLY direct child —
    // every real element ends up one level deeper than in the stored
    // `deck_body.html`. So when counting siblings at `parent`'s level, if the
    // very first candidate is itself the wrapper, descend into ITS first
    // child instead — that's where `parent`'s real (stored-markup) children
    // actually live. (Mirrors the equivalent jump `resolvePath()` already
    // does below.) Skipping the wrapper as a *candidate* while still walking
    // `nextElementSibling` — the previous version of this function — silently
    // undercounts, since the wrapper has no siblings of its own to reach past.
    if (sib && isTransparentWrapper(sib)) sib = sib.firstElementChild;
    while (sib && sib !== el) {
      if (!isTransparentWrapper(sib) && sib.tagName === tag) n++;
      sib = sib.nextElementSibling;
    }
    return n;
  }

  function computeElementPath(target, slide) {
    var path = [];
    var el = target;
    while (el && el !== slide) {
      var parent = effectiveParent(el);
      if (!parent) return null;
      path.unshift({ tag: el.tagName.toLowerCase(), nth_of_type: nthOfType(el, parent) });
      el = parent === slide ? slide : parent;
      if (el === slide) break;
    }
    return path;
  }

  function computeSlideIndex(slide) {
    var slides = document.querySelectorAll(".slide");
    for (var i = 0; i < slides.length; i++) {
      if (slides[i] === slide) return i;
    }
    return -1;
  }

  function readCurrentStyle(el) {
    var cs = getComputedStyle(el);
    var out = {};
    ALLOWED_STYLE_PROPS.forEach(function (prop) {
      out[prop] = cs[prop];
    });
    return out;
  }

  function post(message) {
    window.parent.postMessage(message, "*");
  }

  function markSelected(el) {
    var prev = document.querySelector("[data-deck-edit-selected]");
    if (prev) prev.removeAttribute("data-deck-edit-selected");
    if (el) el.setAttribute("data-deck-edit-selected", "");
  }

  function showSlide(index) {
    var slides = document.querySelectorAll(".slide");
    for (var i = 0; i < slides.length; i++) {
      slides[i].style.display = i === index ? "" : "none";
    }
    // A slide switch invalidates any hover/selection markers left on the
    // (now hidden) previous slide.
    document.querySelectorAll("[data-deck-edit-hover],[data-deck-edit-selected]").forEach(function (n) {
      n.removeAttribute("data-deck-edit-hover");
      n.removeAttribute("data-deck-edit-selected");
    });
  }

  window.addEventListener("load", function () {
    var slides = document.querySelectorAll(".slide");
    if (!slides.length) return;
    // `.slide`'s own box is a fixed configured px size (fitSlide() only
    // scales its content wrapper, never the slide box itself), so this is a
    // stable, un-scaled reference size for the parent to fit its viewport to.
    var rect = slides[0].getBoundingClientRect();
    post({ type: "deck-edit:ready", slideCount: slides.length, slideWidth: rect.width, slideHeight: rect.height });
    showSlide(0);
  });


  document.addEventListener(
    "mouseover",
    function (ev) {
      var slide = ev.target.closest(".slide");
      if (!slide) return;
      var target = resolveClickTarget(ev.target, slide);
      document.querySelectorAll("[data-deck-edit-hover]").forEach(function (n) {
        n.removeAttribute("data-deck-edit-hover");
      });
      if (target) target.setAttribute("data-deck-edit-hover", "");
    },
    true
  );

  document.addEventListener(
    "click",
    function (ev) {
      var slide = ev.target.closest(".slide");
      if (!slide) return;
      ev.preventDefault();
      var target = resolveClickTarget(ev.target, slide);
      if (!target) {
        markSelected(null);
        post({ type: "deck-edit:cleared" });
        return;
      }
      var elementPath = computeElementPath(target, slide);
      if (!elementPath || !elementPath.length) {
        post({ type: "deck-edit:cleared" });
        return;
      }
      markSelected(target);
      var rect = target.getBoundingClientRect();
      post({
        type: "deck-edit:selected",
        slideIndex: computeSlideIndex(slide),
        elementPath: elementPath,
        bbox: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
        currentStyle: readCurrentStyle(target),
      });
    },
    true
  );

  // Resolve an element path back to a live node, for applying a live preview.
  function resolvePath(slideIndex, elementPath) {
    var slides = document.querySelectorAll(".slide");
    var slide = slides[slideIndex];
    if (!slide) return null;
    var el = slide;
    for (var i = 0; i < elementPath.length; i++) {
      var seg = elementPath[i];
      var count = 0;
      var found = null;
      var child = el.firstElementChild;
      // Descend through any slide-fit wrapper transparently.
      if (child && isTransparentWrapper(child) && el === slide) child = child.firstElementChild;
      while (child) {
        if (!isTransparentWrapper(child) && child.tagName.toLowerCase() === seg.tag) {
          count++;
          if (count === seg.nth_of_type) {
            found = child;
            break;
          }
        }
        child = child.nextElementSibling;
      }
      if (!found) return null;
      el = found;
    }
    return el;
  }

  window.addEventListener("message", function (ev) {
    if (ev.source !== window.parent) return;
    var msg = ev.data;
    if (!msg) return;
    if (msg.type === "deck-edit:show-slide") {
      showSlide(msg.slideIndex);
      return;
    }
    if (msg.type !== "deck-edit:preview") return;
    var el = resolvePath(msg.slideIndex, msg.elementPath);
    if (!el) return;
    Object.keys(msg.style || {}).forEach(function (prop) {
      if (ALLOWED_STYLE_PROPS.indexOf(prop) !== -1) el.style[prop] = msg.style[prop];
    });
  });
})();
