/*
 * render.js — draws Chart.js charts inside an assembled deck, then signals ready.
 *
 * Runs in a plain browser (no build step). Depends on the global `Chart`
 * (Chart.js v4 UMD) and a data island at `window.__DECK_DATA`.
 *
 * Contract:
 *   - For every `.chart[data-key]` element, look up `window.__DECK_DATA[key]`.
 *   - The element's `data-type` (if present) overrides the dataset's `type`.
 *   - A <canvas> is created inside the div and a bar/line/pie chart drawn from
 *     `categories` + `series`. Animation is disabled so screenshots are stable.
 *   - Missing key -> a small "no data" note is shown; the chart still counts done.
 *   - Any slide whose content is taller/wider than the fixed frame is scaled down
 *     to fit (so nothing is clipped by the slide's `overflow:hidden`).
 *   - After every chart is constructed + slides are fit (plus one rAF tick),
 *     `window.__deckReady` is set to true. The renderer waits on that flag.
 */
(function () {
  "use strict";

  // A calm, high-contrast categorical palette (works in light backgrounds).
  var PALETTE = [
    "#2563eb", "#f59e0b", "#10b981", "#ef4444", "#8b5cf6",
    "#06b6d4", "#ec4899", "#84cc16", "#f97316", "#64748b"
  ];

  function color(i) {
    return PALETTE[i % PALETTE.length];
  }

  // rgba variant for translucent fills (bar/pie/line area).
  function withAlpha(hex, alpha) {
    var h = hex.replace("#", "");
    var r = parseInt(h.substring(0, 2), 16);
    var g = parseInt(h.substring(2, 4), 16);
    var b = parseInt(h.substring(4, 6), 16);
    return "rgba(" + r + "," + g + "," + b + "," + alpha + ")";
  }

  function showNote(div, text) {
    var note = document.createElement("div");
    note.className = "chart-nodata";
    note.textContent = text;
    note.style.display = "flex";
    note.style.alignItems = "center";
    note.style.justifyContent = "center";
    note.style.width = "100%";
    note.style.height = "100%";
    note.style.minHeight = "80px";
    note.style.color = "#94a3b8";
    note.style.font = "600 14px system-ui, sans-serif";
    div.appendChild(note);
  }

  function buildConfig(type, entry) {
    var categories = (entry && entry.categories) || [];
    var series = (entry && entry.series) || [];

    if (type === "pie" || type === "doughnut") {
      // Pie uses the first series; each category is a slice.
      var first = series[0] || { values: [] };
      return {
        type: "pie",
        data: {
          labels: categories,
          datasets: [{
            label: first.name || (entry && entry.label) || "",
            data: first.values || [],
            backgroundColor: categories.map(function (_, i) { return color(i); }),
            borderColor: "#ffffff",
            borderWidth: 1
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          plugins: {
            legend: { position: "right" },
            title: {
              display: !!(entry && entry.label),
              text: (entry && entry.label) || ""
            }
          }
        }
      };
    }

    // bar / line: one dataset per series.
    var datasets = series.map(function (s, i) {
      var c = color(i);
      var ds = {
        label: s.name || ("Series " + (i + 1)),
        data: s.values || [],
        backgroundColor: type === "line" ? withAlpha(c, 0.15) : withAlpha(c, 0.85),
        borderColor: c,
        borderWidth: 2
      };
      if (type === "line") {
        ds.fill = false;
        ds.tension = 0.25;
        ds.pointRadius = 2;
      }
      return ds;
    });

    return {
      type: type,
      data: { labels: categories, datasets: datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        scales: {
          y: { beginAtZero: true }
        },
        plugins: {
          legend: { display: datasets.length > 1, position: "top" },
          title: {
            display: !!(entry && entry.label),
            text: (entry && entry.label) || ""
          }
        }
      }
    };
  }

  // Scale one slide's content down to fit the fixed frame, if it overflows.
  //
  // Each `.slide` is a fixed 1280×720 box with `overflow:hidden`, so any content
  // the AI packs beyond that would be clipped (and lost from the screenshot + the
  // pptx). We move the slide's content into a wrapper that takes over its layout,
  // measure the real content size, and — only when it overflows — apply a uniform
  // `transform: scale()`. The `.slide` box stays exactly 1280×720 so every
  // screenshot keeps its size and 16:9 aspect; dense slides just render smaller.
  function fitSlide(slide) {
    if (!slide.firstChild) return;
    var frameW = slide.clientWidth;
    var frameH = slide.clientHeight;
    if (!frameW || !frameH) return;

    var cs = getComputedStyle(slide);
    var wrap = document.createElement("div");
    wrap.className = "slide-fit";
    // Take over the slide's own layout so wrapping doesn't change how it looks.
    wrap.style.display = cs.display === "inline" ? "block" : cs.display;
    wrap.style.flexDirection = cs.flexDirection;
    wrap.style.flexWrap = cs.flexWrap;
    wrap.style.justifyContent = cs.justifyContent;
    wrap.style.alignItems = cs.alignItems;
    wrap.style.alignContent = cs.alignContent;
    wrap.style.gap = cs.gap;
    wrap.style.padding = cs.padding;
    wrap.style.boxSizing = "border-box";
    wrap.style.width = "100%";
    wrap.style.height = "100%";
    wrap.style.transformOrigin = "top center";

    while (slide.firstChild) wrap.appendChild(slide.firstChild);
    slide.appendChild(wrap);
    // The wrapper now owns padding + layout; neutralize them on the slide.
    slide.style.padding = "0";
    slide.style.display = "block";

    // Measure true content size with content pinned to the top — flex centering
    // would otherwise push overflow above the top edge, hiding it from scrollHeight.
    var savedJustify = wrap.style.justifyContent;
    wrap.style.justifyContent = "flex-start";
    var contentH = wrap.scrollHeight;
    var contentW = wrap.scrollWidth;
    wrap.style.justifyContent = savedJustify;

    var k = 1;
    if (contentH > frameH + 1) k = frameH / contentH;
    if (contentW > frameW + 1) k = Math.min(k, frameW / contentW);
    if (k < 1) {
      wrap.style.transform = "scale(" + k + ")";
      slide.setAttribute("data-fit", k.toFixed(3));
    }
  }

  function fitSlides() {
    var slides = document.querySelectorAll(".slide");
    for (var i = 0; i < slides.length; i++) {
      try {
        fitSlide(slides[i]);
      } catch (err) {
        // Never let a fit failure block readiness — leave the slide as-is.
      }
    }
  }

  function drawAll() {
    var data = window.__DECK_DATA || {};
    var divs = document.querySelectorAll(".chart[data-key]");

    for (var i = 0; i < divs.length; i++) {
      var div = divs[i];
      var key = div.getAttribute("data-key");
      var entry = data[key];

      if (!entry) {
        showNote(div, "No data for “" + key + "”");
        continue;
      }

      // data-type on the element overrides the dataset's own type.
      var type = div.getAttribute("data-type") || entry.type || "bar";

      var canvas = document.createElement("canvas");
      // Fill the placeholder; Chart.js is responsive to the container box.
      canvas.style.display = "block";
      canvas.style.width = "100%";
      canvas.style.height = "100%";
      div.appendChild(canvas);

      try {
        // eslint-disable-next-line no-new
        new Chart(canvas.getContext("2d"), buildConfig(type, entry));
      } catch (err) {
        div.removeChild(canvas);
        showNote(div, "Chart error: " + (err && err.message ? err.message : err));
      }
    }

    // One rAF tick so chart layout/paint settles, then fit any overflowing
    // slide, then a final tick before we signal readiness for screenshotting.
    requestAnimationFrame(function () {
      fitSlides();
      requestAnimationFrame(function () {
        window.__deckReady = true;
      });
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", drawAll);
  } else {
    drawAll();
  }
})();
