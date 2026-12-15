/* The interactive parts of the Aesop page. Everything they show comes from aesop-data.js,
   which is baked from the project's own backups: no server, no model calls. Without
   JavaScript the page keeps its text, captions and the fallbacks in <noscript>. */
(function () {
  "use strict";
  var D = window.AESOP_DATA;
  var root = document.querySelector("main.content");
  if (!D || !root) return;
  root.classList.add("ae-ready");

  var still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var NS = "http://www.w3.org/2000/svg";

  function byId(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }
  function el(tag, attrs, parent) {
    var node = document.createElementNS(NS, tag);
    for (var k in attrs) node.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(node);
    return node;
  }
  function html(tag, attrs, text, parent) {
    var node = document.createElement(tag);
    for (var k in attrs) node.setAttribute(k, attrs[k]);
    if (text != null) node.textContent = text;
    if (parent) parent.appendChild(node);
    return node;
  }
  // Runs fn once, the first time the element is mostly on screen.
  function whenSeen(node, fn, threshold) {
    if (!("IntersectionObserver" in window)) { fn(); return; }
    var io = new IntersectionObserver(function (entries) {
      if (entries.some(function (e) { return e.isIntersecting; })) { io.disconnect(); fn(); }
    }, { threshold: threshold || 0.35 });
    io.observe(node);
  }
  function tween(ms, step, done) {
    if (still || ms <= 0) { step(1); if (done) done(); return; }
    var t0 = null;
    function frame(t) {
      if (t0 === null) t0 = t;
      var p = Math.min(1, (t - t0) / ms);
      step(1 - Math.pow(1 - p, 3));
      if (p < 1) requestAnimationFrame(frame); else if (done) done();
    }
    requestAnimationFrame(frame);
  }
  // A small seeded random generator, so "new dice" can replay the same story.
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* Pencil marks for the charts: a curved arrow and a loop drawn by hand. */
  function pencilArrow(x1, y1, x2, y2, bend) {
    var mx = (x1 + x2) / 2 - (y2 - y1) * bend, my = (y1 + y2) / 2 + (x2 - x1) * bend;
    var a = Math.atan2(y2 - my, x2 - mx), h = 9;
    return "M" + x1 + " " + y1 + " Q" + mx + " " + my + " " + x2 + " " + y2 +
      " M" + (x2 - h * Math.cos(a - 0.45)) + " " + (y2 - h * Math.sin(a - 0.45)) + " L" + x2 + " " + y2 +
      " L" + (x2 - h * Math.cos(a + 0.45)) + " " + (y2 - h * Math.sin(a + 0.45));
  }
  function hand(parent, x, y, text, attrs) {
    var t = el("text", Object.assign({ x: x, y: y, class: "ae-hand", "font-size": 17, fill: "#6b6f7c" }, attrs || {}), parent);
    t.textContent = text;
    return t;
  }

  /* 1 and 2. The same opening at six levels, with word cards. */
  function levels() {
    var box = byId("ae-levels");
    if (!box) return;
    var LV = ["A1", "A2", "B1", "B2", "C1", "Original"];
    var NAMES = { A1: "Beginner", A2: "Elementary", B1: "Intermediate", B2: "Upper intermediate",
      C1: "Advanced", Original: "Austen, 1813" };
    var body = box.querySelector(".ae-js");
    body.innerHTML =
      '<div class="ae-levelbar"><label class="ae-sr" for="ae-level-range">Reading level</label>' +
      '<input type="range" id="ae-level-range" min="0" max="5" step="1" value="0">' +
      '<div class="ae-ticks"></div></div>' +
      '<div class="ae-passage-wrap" style="position:relative">' +
      '<div class="ae-passage"></div><p class="ae-sr" aria-live="polite"></p>' +
      '<div class="ae-wordcard" role="dialog" aria-label="Word card" tabindex="-1" hidden></div></div>';
    var range = body.querySelector("input");
    var ticks = body.querySelector(".ae-ticks");
    var passage = body.querySelector(".ae-passage");
    var card = body.querySelector(".ae-wordcard");
    var wrap = body.querySelector(".ae-passage-wrap");
    LV.forEach(function (lv, i) {
      var b = html("button", { type: "button", class: "ae-tick", tabindex: "-1", "data-i": i,
        style: "left:" + (i * 20) + "%" }, null, ticks);
      b.innerHTML = esc(lv === "Original" ? "Original" : lv) + "<small>" + esc(NAMES[lv]) + "</small>";
      b.addEventListener("click", function () { go(i); range.focus(); });
    });

    function isHard(t) {
      return ["B1", "B2", "C1", "C2"].indexOf(t[3]) >= 0 || (t[3] === null && t[5] === "content");
    }
    function words(v) {
      return v.tokens.map(function (t) { return v.text.slice(t[0], t[1]).toLowerCase(); });
    }
    // The positions in b that are not part of the longest common run with a: what changed.
    function changed(a, b) {
      var n = a.length, m = b.length, dp = [], i, j;
      for (i = 0; i <= n; i++) dp.push(new Uint16Array(m + 1));
      for (i = n - 1; i >= 0; i--)
        for (j = m - 1; j >= 0; j--)
          dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
      var keep = {}, out = {};
      i = 0; j = 0;
      while (i < n && j < m) {
        if (a[i] === b[j]) { keep[j] = 1; i++; j++; }
        else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
        else j++;
      }
      for (j = 0; j < m; j++) if (!keep[j]) out[j] = 1;
      return out;
    }
    var cur = 0, focusAt = 0;
    function render(from) {
      var lv = LV[cur];
      var out = "";
      D.passage.forEach(function (row, pi) {
        var v = row[lv];
        var fresh = from == null ? {} : changed(words(row[LV[from]]), words(v));
        var at = 0, p = "";
        v.tokens.forEach(function (t, ti) {
          var w = v.text.slice(t[0], t[1]);
          var cls = "ae-w";
          if (isHard(t)) cls += " ae-hard";
          if (D.cards[lv + "|" + pi + "|" + w.toLowerCase()]) cls += " ae-saved";
          if (fresh[ti]) cls += " ae-new";
          p += esc(v.text.slice(at, t[0])) + '<span class="' + cls + '" data-p="' + pi + '" data-t="' + ti +
            '" tabindex="-1">' + esc(w) + "</span>";
          at = t[1];
        });
        p += esc(v.text.slice(at));
        if (v.same && lv !== "Original") p += ' <span class="ae-kept">already at ' + lv + ", kept as written</span>";
        out += "<p>" + p + "</p>";
      });
      passage.innerHTML = out;
      var spans = passage.querySelectorAll(".ae-w");
      focusAt = Math.min(focusAt, spans.length - 1);
      spans[focusAt].setAttribute("tabindex", "0");
      if (from != null) {
        setTimeout(function () {
          passage.querySelectorAll(".ae-new").forEach(function (s) { s.classList.remove("ae-new"); });
        }, 1500);
      }
      range.value = cur;
      range.setAttribute("aria-valuetext", lv + ", " + NAMES[lv]);
      if (from != null) body.querySelector(".ae-sr[aria-live]").textContent = lv + ", " + NAMES[lv] + ".";
      ticks.querySelectorAll(".ae-tick").forEach(function (b, i) {
        b.setAttribute("aria-current", i === cur ? "true" : "false");
      });
    }
    function go(i) {
      if (i === cur) return;
      var from = cur;
      cur = i;
      closeCard(false);
      if (still) { render(from); return; }
      // The old text turns away like a page, and the new one is underneath.
      wrap.querySelectorAll(".ae-leaf").forEach(function (x) { x.remove(); });
      var leaf = passage.cloneNode(true);
      leaf.className = "ae-passage ae-leaf " + (i > from ? "ae-leaf-fwd" : "ae-leaf-back");
      leaf.setAttribute("aria-hidden", "true");
      leaf.style.height = passage.offsetHeight + "px";
      leaf.querySelectorAll("[tabindex]").forEach(function (x) { x.removeAttribute("tabindex"); });
      wrap.appendChild(leaf);
      render(from);
      leaf.addEventListener("animationend", function () { leaf.remove(); });
    }
    range.addEventListener("input", function () { go(+range.value); });

    var openSpan = null;
    function openCard(span) {
      closeCard(false);
      var pi = +span.dataset.p, ti = +span.dataset.t, lv = LV[cur];
      var v = D.passage[pi][lv], t = v.tokens[ti];
      var w = v.text.slice(t[0], t[1]);
      var saved = D.cards[lv + "|" + pi + "|" + w.toLowerCase()];
      var badge = t[5] === "name" ? '<span class="ae-badge ae-badge-soft">name</span>'
        : t[3] ? '<span class="ae-badge">' + t[3] + "</span>"
        : '<span class="ae-badge ae-badge-soft">not listed</span>';
      var pos = [t[4]];
      if (t[2] && t[2] !== w.toLowerCase()) pos.push("from “" + esc(t[2]) + "”");
      var inner = '<div class="ae-wc-top"><span class="ae-wc-word">' + esc(w) + "</span>" + badge + "</div>" +
        '<p class="ae-wc-pos">' + pos.filter(Boolean).join(" · ") + "</p>";
      if (saved) {
        inner += '<p class="ae-wc-def">' + esc(saved.def) + "</p>" +
          '<p class="ae-wc-ctx"><strong>Here:</strong> ' + esc(saved.ctx) + "</p>" +
          '<p class="ae-wc-note">Saved from a reader’s click on the live site.</p>';
      } else {
        inner += '<p class="ae-wc-note">On the live site, the first click on a word asked the model to explain it ' +
          "in its sentence, and the answer was saved for later readers. No explanation was saved for this one.</p>";
      }
      inner += '<button type="button" class="ae-wc-close" aria-label="Close the word card">×</button>';
      card.innerHTML = inner;
      card.hidden = false;
      var wr = wrap.getBoundingClientRect(), sr = span.getBoundingClientRect();
      var left = Math.max(0, Math.min(sr.left - wr.left - 12, wr.width - card.offsetWidth));
      card.style.left = left + "px";
      card.style.top = (sr.bottom - wr.top + 8) + "px";
      span.classList.add("ae-open");
      openSpan = span;
      card.querySelector(".ae-wc-close").addEventListener("click", function () { closeCard(true); });
      card.focus({ preventScroll: true });
    }
    function closeCard(refocus) {
      if (!openSpan) { card.hidden = true; return; }
      card.hidden = true;
      openSpan.classList.remove("ae-open");
      if (refocus) openSpan.focus();
      openSpan = null;
    }
    passage.addEventListener("click", function (e) {
      var s = e.target.closest(".ae-w");
      if (!s) return;
      moveFocus(s, false);
      if (openSpan === s) closeCard(true); else openCard(s);
    });
    function moveFocus(s, focus) {
      var spans = Array.prototype.slice.call(passage.querySelectorAll(".ae-w"));
      spans.forEach(function (x) { x.setAttribute("tabindex", "-1"); });
      s.setAttribute("tabindex", "0");
      focusAt = spans.indexOf(s);
      if (focus) s.focus();
    }
    passage.addEventListener("keydown", function (e) {
      var s = e.target.closest(".ae-w");
      if (!s) return;
      var spans = Array.prototype.slice.call(passage.querySelectorAll(".ae-w"));
      var i = spans.indexOf(s), to = null;
      if (e.key === "ArrowRight") to = Math.min(spans.length - 1, i + 1);
      else if (e.key === "ArrowLeft") to = Math.max(0, i - 1);
      else if (e.key === "Home") to = 0;
      else if (e.key === "End") to = spans.length - 1;
      else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openCard(s); return; }
      if (to !== null) { e.preventDefault(); moveFocus(spans[to], true); }
    });
    card.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { e.preventDefault(); closeCard(true); }
    });
    document.addEventListener("click", function (e) {
      if (openSpan && !card.contains(e.target) && !e.target.closest(".ae-w")) closeCard(false);
    });
    render(null);
  }

  /* 5. One simulated reader, twelve chapters. The same steps and numbers as
     learner/services/level_filter.py and score.py. The reader is drawn as flat.py
     draws the logo's; the rest is ink. */
  var READER = {"base": "<circle r=\"168\" fill=\"#1c2232\"/><path d=\"M-128 112 L-122 70 C-112 44 -72 34 -32 31 L32 31 C72 34 112 44 122 70 L128 112 Z\" fill=\"#a8461f\"/><rect x=\"-21\" y=\"2\" width=\"42\" height=\"34\" rx=\"8\" fill=\"#d9a47c\"/><path d=\"M-34 31 Q0 56 34 31 Q0 44 -34 31 Z\" fill=\"#8a3716\"/><ellipse cx=\"-60\" cy=\"-50\" rx=\"11\" ry=\"16\" fill=\"#d9a47c\"/><ellipse cx=\"60\" cy=\"-50\" rx=\"11\" ry=\"16\" fill=\"#d9a47c\"/><ellipse cx=\"0\" cy=\"-55\" rx=\"58\" ry=\"74\" fill=\"#ecbf9a\"/><path d=\"M-62 -66 C-70 -118 -40 -150 2 -150 C46 -150 72 -120 62 -66 C58 -92 44 -104 26 -108 C8 -96 -18 -98 -38 -94 C-50 -90 -58 -80 -62 -66 Z\" fill=\"#6b4423\"/><path d=\"M3 -44 L-4 -20 L5 -19\" fill=\"none\" stroke=\"#c98d68\" stroke-width=\"3\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>", "kf-o": "<ellipse cx=\"-23\" cy=\"-50\" rx=\"9\" ry=\"7.5\" fill=\"#fff\"/><circle cx=\"-22\" cy=\"-50\" r=\"4.6\" fill=\"#33384a\"/><circle cx=\"-20.5\" cy=\"-52\" r=\"1.4\" fill=\"#fff\"/><ellipse cx=\"23\" cy=\"-50\" rx=\"9\" ry=\"7.5\" fill=\"#fff\"/><circle cx=\"24\" cy=\"-50\" r=\"4.6\" fill=\"#33384a\"/><circle cx=\"25.5\" cy=\"-52\" r=\"1.4\" fill=\"#fff\"/>", "kf-s": "<path d=\"M-32 -50 Q-23 -44 -14 -50\" fill=\"none\" stroke=\"#33384a\" stroke-width=\"3.5\" stroke-linecap=\"round\"/><path d=\"M14 -50 Q23 -44 32 -50\" fill=\"none\" stroke=\"#33384a\" stroke-width=\"3.5\" stroke-linecap=\"round\"/>", "kf-bc": "<path d=\"M-35 -66 Q-23 -73 -11 -67\" fill=\"none\" stroke=\"#6b4423\" stroke-width=\"5\" stroke-linecap=\"round\"/><path d=\"M11 -67 Q23 -73 35 -66\" fill=\"none\" stroke=\"#6b4423\" stroke-width=\"5\" stroke-linecap=\"round\"/>", "kf-bw": "<path d=\"M-36 -62 Q-24 -66 -11 -75\" fill=\"none\" stroke=\"#6b4423\" stroke-width=\"5\" stroke-linecap=\"round\"/><path d=\"M11 -75 Q24 -66 36 -62\" fill=\"none\" stroke=\"#6b4423\" stroke-width=\"5\" stroke-linecap=\"round\"/>", "kf-ms": "<path d=\"M-17 -3 Q0 9 17 -3\" fill=\"none\" stroke=\"#7a3b22\" stroke-width=\"4\" stroke-linecap=\"round\"/>", "kf-mw": "<path d=\"M-16 2 Q-8 -4 0 2 Q8 8 16 2\" fill=\"none\" stroke=\"#7a3b22\" stroke-width=\"4\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>", "kf-my": "<ellipse cx=\"0\" cy=\"4\" rx=\"10\" ry=\"14\" fill=\"#6b2a18\"/>", "kf-mh": "<path d=\"M-20 -6 Q0 22 20 -6 Z\" fill=\"#6b2a18\" stroke=\"#7a3b22\" stroke-width=\"3\" stroke-linejoin=\"round\"/><ellipse cx=\"-38\" cy=\"-18\" rx=\"10\" ry=\"6\" fill=\"#e8a17a\" opacity=\".55\"/><ellipse cx=\"38\" cy=\"-18\" rx=\"10\" ry=\"6\" fill=\"#e8a17a\" opacity=\".55\"/>", "kf-sw": "<g class=\"kf-d1\"><path d=\"M52 -110 q-7 11 -7 16 a7 7 0 0 0 14 0 q0 -5 -7 -16 z\" fill=\"#9cc7e6\" stroke=\"#6a9cc0\" stroke-width=\"1.5\"/></g><g class=\"kf-d2\"><path d=\"M-50 -100 q-7 11 -7 16 a7 7 0 0 0 14 0 q0 -5 -7 -16 z\" fill=\"#9cc7e6\" stroke=\"#6a9cc0\" stroke-width=\"1.5\"/></g>"};
  function filter() {
    var box = byId("ae-kf");
    if (!box) return;
    var P = { beta: 6, r0: 450, q: 1 }, TRUE = 62, CHAPTERS = 12, SD0 = 6, Z80 = 1.2816, TARGET = 1 / 3;
    var LEVELS = ["A1", "A2", "B1", "B2", "C1"];
    var INK = "#2a2e3a", PEN = "#6b6f7c", RUST = "#a8461f";
    var body = box.querySelector(".ae-js");
    body.innerHTML = '<div class="ae-kf-controls ae-ui">' +
      '<div class="ae-kf-seg" role="group" aria-label="The simulated reader">' +
      '<button type="button" aria-pressed="true" data-grow="0">Stays at 62</button>' +
      '<button type="button" aria-pressed="false" data-grow="1">Gets better</button></div>' +
      '<div><label for="ae-kf-err">The word check starts <output>20</output> points <span data-dir>too high</span></label>' +
      '<input type="range" id="ae-kf-err" min="-20" max="20" step="5" value="20"></div>' +
      '<button type="button" class="ae-btn" data-play>Replay</button>' +
      '<button type="button" class="ae-btn ae-btn-ghost" data-dice>New reader</button></div>' +
      '<div class="ae-kf-svg"></div><p class="ae-readout ae-ui"></p><p class="ae-sr" aria-live="polite"></p>';
    var wrap = body.querySelector(".ae-kf-svg"), range = body.querySelector("input");
    var readout = body.querySelector(".ae-readout"), live = body.querySelector("[aria-live]");
    var seed = 7, token = 0, timers = [], run = null, G, s, V = {}, grow = false;

    // The reader's real level before chapter c: fixed, or rising from 62 toward 77 with a time
    // constant of 5 chapters, like the simulation's fast risers.
    function truth(c) { return grow ? 77 - 15 * Math.exp(-c / 5) : TRUE; }

    // The version a score is served, and its level on the scale (score.version_of and text_level).
    function version(m) {
      if (m >= 90) return { name: "Original", tab: 5, level: 95 };
      var band = m < 50 ? 0 : Math.floor((m - 40) / 10), mid = 45 + 10 * band, plus = m >= mid;
      return { name: LEVELS[band] + (plus ? "+" : ""), tab: band, level: mid + (plus ? 2.5 : -2.5) };
    }
    function poisson(lam, rnd) {
      var lim = Math.exp(-lam), k = 0, p = 1;
      do { k++; p *= rnd(); } while (p > lim);
      return k - 1;
    }
    function simulate(err) {
      var rnd = mulberry32(seed), mean = TRUE + err, v = SD0 * SD0;
      var out = [{ c: 0, mean: mean, sd: SD0 }];
      for (var c = 1; c <= CHAPTERS; c++) {
        v += P.q;
        var ver = version(mean), n = 20 + Math.floor(rnd() * 61);
        var lam = Math.pow(2, (ver.level - truth(c)) / P.beta) / 3, per = [], looked = 0;
        for (var i = 0; i < n; i++) { var k = Math.min(2, poisson(lam, rnd)); per.push(k); looked += k; }
        var z = ver.level + P.beta * Math.log2(TARGET / ((looked + 0.5) / n));
        var gain = v / (v + P.r0 / n), prev = mean, prior = Math.sqrt(v);
        mean = Math.min(100, Math.max(0, mean + gain * (z - mean)));
        v *= 1 - gain;
        out.push({ c: c, mean: mean, sd: Math.sqrt(v), prev: prev, prior: prior, z: z, gain: gain,
          n: n, looked: looked, per: per, ver: ver });
      }
      return out;
    }
    function mood(looked, n) {
      var x = looked / n / TARGET;
      return x > 1.6 ? "hard" : x < 0.6 ? "easy" : "ok";
    }
    function rateText(looked, n) {
      if (!looked) return "no lookups";
      var r = looked / n;
      return r >= 1 ? r.toFixed(1) + " per paragraph" : "1 per " + (1 / r).toFixed(1) + " paragraphs";
    }

    // Two layouts: side by side, or stacked for narrow screens.
    function layout(narrow) {
      return narrow ? {
        W: 420, H: 690, rx: 92, ry: 100, rs: 0.42,
        head: [198, 50, 26], count: [198, 106, 22],
        tiles: { x: 14, y: 204, w: 16, h: 13, gx: 3.6, gy: 3.5, cols: 20 },
        gauge: { x0: 30, x1: 390, y: 330 },
        chart: { L: 42, R: 64, T: 404, B: 640, served: 392 }
      } : {
        W: 760, H: 540, rx: 122, ry: 118, rs: 0.52,
        head: [272, 40, 0], count: [272, 163, 0],
        tiles: { x: 272, y: 58, w: 20, h: 16, gx: 4, gy: 6, cols: 20 },
        gauge: { x0: 290, x1: 730, y: 212 },
        chart: { L: 46, R: 84, T: 290, B: 504, served: 278 }
      };
    }
    function X(c) { var k = G.chart; return k.L + c * (G.W - k.L - k.R) / CHAPTERS; }
    function Y(v) { var k = G.chart; return k.T + (100 - Math.max(40, Math.min(100, v))) * (k.B - k.T) / 60; }
    function GX(r) {
      var g = G.gauge, l = Math.log(Math.max(r, 1e-3)) / Math.log(3);
      return g.x0 + (Math.max(-3.5, Math.min(1, l)) + 3.5) / 4.5 * (g.x1 - g.x0);
    }

    function build() {
      wrap.innerHTML = "";
      G = layout(wrap.clientWidth > 0 && wrap.clientWidth < 560);
      s = el("svg", { viewBox: "0 0 " + G.W + " " + G.H, role: "img",
        "aria-label": "Animation of one simulated reader at level 62 over 12 chapters. Each chapter is served at " +
          "Aesop's current estimate, the reader's lookups are counted, and the estimate moves toward what they suggest." }, wrap);

      // The reader, holding the book.
      var rd = el("g", { class: "ae-kf-reader f-ok", transform: "translate(" + G.rx + " " + G.ry + ") scale(" + G.rs + ")" }, s);
      var face = READER.base;
      ["kf-o", "kf-s", "kf-bc", "kf-bw", "kf-ms", "kf-mw", "kf-my", "kf-mh", "kf-sw"].forEach(function (k) {
        face += '<g class="' + k + '">' + READER[k] + "</g>";
      });
      rd.innerHTML = face;
      var zz = el("g", { class: "kf-z" }, rd);
      [[78, -116, 30], [102, -146, 40], [130, -182, 52]].forEach(function (z, i) {
        hand(zz, z[0], z[1], i === 2 ? "Z" : "z", { "font-size": z[2], fill: i ? RUST : PEN });
      });
      var book = el("g", {}, rd);
      el("rect", { x: -188, y: 78, width: 392, height: 146, rx: 10, fill: "#f2cdb8" }, book);
      el("rect", { x: -196, y: 70, width: 392, height: 146, rx: 10, fill: "#6fa3a0", stroke: INK, "stroke-width": 5 }, book);
      V.tabs = [];
      for (var k = 0; k < 6; k++) {
        V.tabs.push(el("rect", { x: 194, y: 80 + k * 21, width: 28, height: 17, rx: 4, fill: "#f4efe2", stroke: INK, "stroke-width": 3.5 }, book));
      }
      ["M-186 74 Q-96 60 -3 80 L-3 206 Q-96 190 -186 202 Z", "M186 74 Q96 60 3 80 L3 206 Q96 190 186 202 Z"].forEach(function (d) {
        el("path", { d: d, fill: "#fffdf8", stroke: INK, "stroke-width": 4, "stroke-linejoin": "round" }, book);
      });
      [[-160, 150, -30], [-160, 170, -50], [-160, 190, -40], [30, 174, 160], [30, 192, 130]].forEach(function (l) {
        el("path", { d: "M" + l[0] + " " + l[1] + " L" + l[2] + " " + (l[1] - 2), stroke: PEN, "stroke-width": 5, "stroke-linecap": "round", opacity: 0.45 }, book);
      });
      V.chap = hand(book, -96, 128, "", { "font-size": 42, "text-anchor": "middle", fill: INK });
      V.ver = hand(book, 96, 146, "", { "font-size": 58, "text-anchor": "middle", fill: RUST });
      V.reader = rd;
      V.bubbles = el("g", {}, s);

      // What Aesop serves, and what the reader made of it.
      var h = G.head;
      V.head = hand(s, h[0], h[1], "", { "font-size": 23, fill: INK });
      V.count = hand(s, G.count[0], G.count[1], "", { "font-size": 18 });
      V.tiles = el("g", {}, s);

      // The gauge: lookups per paragraph, on a log scale, with the goal in the middle.
      var g = G.gauge, a = GX(0.2), b = GX(0.533);
      el("rect", { x: g.x0 + 4, y: g.y - 3, width: g.x1 - g.x0, height: 14, rx: 7, fill: "#f2cdb8", opacity: 0.6 }, s);
      [[g.x0, a, "#cfe3e0"], [a, b, "#f6e5b5"], [b, g.x1, "#f2cdb8"]].forEach(function (z) {
        el("rect", { x: z[0], y: g.y - 7, width: z[1] - z[0], height: 14, fill: z[2] }, s);
      });
      el("rect", { x: g.x0, y: g.y - 7, width: g.x1 - g.x0, height: 14, rx: 7, fill: "none", stroke: INK, "stroke-width": 2 }, s);
      el("path", { d: "M" + GX(TARGET) + " " + (g.y - 13) + " L" + GX(TARGET) + " " + (g.y + 13), stroke: INK, "stroke-width": 2.6, "stroke-linecap": "round" }, s);
      hand(s, g.x0, g.y + 30, "too easy", { "font-size": 17 });
      hand(s, g.x1, g.y + 30, "too hard", { "font-size": 17, "text-anchor": "end" });
      hand(s, GX(TARGET), g.y + 30, "goal: 1 lookup per 3 paragraphs", { "font-size": 16, "text-anchor": "middle", fill: INK });
      V.needle = el("g", { opacity: 0 }, s);
      el("path", { d: "M-8 -20 L8 -20 L0 -8 Z", fill: INK, stroke: INK, "stroke-width": 2, "stroke-linejoin": "round" }, V.needle);
      V.verdict = hand(V.needle, 0, -26, "", { "font-size": 18, "text-anchor": "middle", fill: INK });

      // The chart: the estimate over twelve chapters, against the reader's real level.
      var k2 = G.chart;
      LEVELS.concat("C2").forEach(function (lab, i) {
        var lo = 40 + 10 * i;
        el("rect", { x: k2.L, y: Y(lo + 10), width: G.W - k2.L - k2.R, height: Y(lo) - Y(lo + 10), fill: i % 2 ? "#f8f3ea" : "#f1e9da" }, s);
        el("text", { x: k2.L - 8, y: (Y(lo) + Y(lo + 10)) / 2 + 4, "text-anchor": "end", "font-size": 11, fill: "#5a6072" }, s).textContent = lab;
      });
      for (var c = 0; c <= CHAPTERS; c += G.W < 500 ? 4 : 2) {
        el("text", { x: X(c), y: k2.B + 18, "text-anchor": c === 0 ? "start" : c === CHAPTERS ? "end" : "middle",
          "font-size": 11, fill: "#5a6072" }, s).textContent = c === 0 ? "start" : "ch. " + c;
      }
      hand(s, k2.L - 6, k2.served, "served", { "font-size": 14, "text-anchor": "end" });
      V.served = el("g", {}, s);
      V.truth = el("path", { fill: "none", stroke: INK, "stroke-dasharray": "5 5", "stroke-width": 1.4 }, s);
      V.truthLab = hand(s, G.W - k2.R + 12, 0, "", { fill: INK, "font-size": G.W < 500 ? 14 : 17 });
      V.band = el("path", { fill: "rgba(232,161,122,0.38)" }, s);
      V.obs = el("g", {}, s);
      V.guide = el("path", { fill: "none", stroke: PEN, "stroke-width": 1.4, "stroke-dasharray": "3 4" }, s);
      V.line = el("path", { fill: "none", stroke: RUST, "stroke-width": 2.6, "stroke-linejoin": "round" }, s);
      V.dots = el("g", {}, s);
      V.notes = el("g", {}, s);
    }

    function later(ms, fn) {
      var t = token;
      timers.push(setTimeout(function () { if (t === token) fn(); }, still ? 0 : ms));
    }
    function stop() { token++; timers.forEach(clearTimeout); timers = []; V.bubbles && (V.bubbles.innerHTML = ""); }
    function setMood(m) { V.reader.setAttribute("class", "ae-kf-reader f-" + m); }

    // The chart up to chapter upto, its last point part of the way (p) from where it was.
    function chart(upto, p) {
      var pts = run.slice(0, upto + 1).map(function (q, i) {
        if (i !== upto || i === 0) return { c: q.c, m: q.mean, sd: q.sd };
        return { c: q.c, m: q.prev + (q.mean - q.prev) * p, sd: q.prior + (q.sd - q.prior) * p };
      });
      var top = pts.map(function (q) { return X(q.c) + " " + Y(q.m + Z80 * q.sd); });
      var bot = pts.slice().reverse().map(function (q) { return X(q.c) + " " + Y(q.m - Z80 * q.sd); });
      V.band.setAttribute("d", "M" + top.concat(bot).join(" L") + " Z");
      V.line.setAttribute("d", "M" + pts.map(function (q) { return X(q.c) + " " + Y(q.m); }).join(" L"));
      V.obs.innerHTML = ""; V.dots.innerHTML = "";
      pts.forEach(function (q) {
        if (q.c > 0) el("circle", { cx: X(q.c), cy: Y(run[q.c].z), r: 4.5, fill: "#fffdf8", stroke: PEN, "stroke-width": 1.6 }, V.obs);
        el("circle", { cx: X(q.c), cy: Y(q.m), r: q.c === upto ? 5.5 : 4, fill: RUST }, V.dots);
      });
    }
    function startNote() {
      var s0 = Math.round(run[0].mean), x0 = X(0), y0 = Y(s0), tx = x0 + 44, ty, tip, up = s0 >= TRUE;
      ty = up ? Math.max(G.chart.T + 16, y0 - 26) : Math.min(G.chart.B - 6, y0 + 34);
      tip = [x0 + 5, y0 + (up ? -6 : 6)];
      hand(V.notes, tx, ty, s0 === TRUE ? "word check: 62, right on" : "the word check said " + s0, { fill: INK });
      el("path", { d: pencilArrow(tx - 5, ty - 6, tip[0], tip[1], up ? -0.35 : 0.35), fill: "none", stroke: PEN,
        "stroke-width": 1.5, "stroke-linecap": "round" }, V.notes);
    }
    function serve(c) {
      var q = run[c], ver = q.ver;
      V.chap.textContent = "Ch. " + c;
      V.ver.textContent = ver.name === "Original" ? "Orig." : ver.name;
      V.tabs.forEach(function (t, i) { t.setAttribute("fill", i === ver.tab ? RUST : "#f4efe2"); });
      V.head.textContent = "";
      var t1 = el("tspan", {}, V.head); t1.textContent = "Chapter " + c;
      var t2 = el("tspan", { fill: PEN }, V.head); t2.textContent = " · Aesop serves ";
      var t3 = el("tspan", { fill: RUST }, V.head); t3.textContent = ver.name;
      if (G.head[2]) { t2.setAttribute("x", G.head[0]); t2.setAttribute("dy", G.head[2]); t2.textContent = "Aesop serves "; }
      Array.prototype.forEach.call(V.served.querySelectorAll("text"), function (t) {
        if (+t.getAttribute("data-c") === c) t.remove(); else t.setAttribute("fill", PEN);
      });
      hand(V.served, X(c), G.chart.served, ver.name === "Original" ? "Orig." : ver.name,
        { "font-size": 14, "text-anchor": "middle", fill: RUST, "data-c": c });
    }
    function tiles(c, upto) {
      var q = run[c], t = G.tiles, looked = 0;
      V.tiles.innerHTML = "";
      for (var i = 0; i < q.n; i++) {
        var x = t.x + (i % t.cols) * (t.w + t.gx), y = t.y + Math.floor(i / t.cols) * (t.h + t.gy), read = i < upto;
        el("rect", { x: x, y: y, width: t.w, height: t.h, rx: 3, fill: read ? (q.per[i] ? "#f2cdb8" : "#f6efdf") : "#fffdf8",
          stroke: read ? INK : "#cfc5ad", "stroke-width": read ? 1.4 : 1.1 }, V.tiles);
        if (read) {
          looked += q.per[i];
          for (var j = 0; j < q.per[i]; j++) {
            el("circle", { cx: x + t.w / 2 + (q.per[i] === 2 ? (j ? 4 : -4) : 0), cy: y + t.h / 2, r: 2.6, fill: RUST }, V.tiles);
          }
        }
      }
      V.count.textContent = "";
      if (!G.count[2]) V.count.setAttribute("y", t.y + Math.ceil(q.n / t.cols) * (t.h + t.gy) + 16);
      var a = el("tspan", {}, V.count); a.textContent = upto + " paragraphs read";
      var b = el("tspan", {}, V.count); b.textContent = (G.count[2] ? "" : " · ") + looked + " words looked up";
      if (G.count[2]) { b.setAttribute("x", G.count[0]); b.setAttribute("dy", G.count[2]); }
      return looked;
    }
    function bubble() {
      // from the top of the right-hand page, beside the reader's head
      var x = G.rx + (110 + Math.random() * 90) * G.rs, y = G.ry + (30 + Math.random() * 40) * G.rs;
      var outer = el("g", { transform: "translate(" + x.toFixed(1) + " " + y.toFixed(1) + ")" }, V.bubbles);
      var g = el("g", { class: "ae-kf-q" }, outer);
      el("circle", { r: 12, fill: "#fffdf8", stroke: INK, "stroke-width": 2 }, g);
      hand(g, 0, 7, "?", { "font-size": 22, "text-anchor": "middle", fill: RUST });
      setTimeout(function () { outer.remove(); }, 1100);
    }
    function needle(c) {
      var q = run[c], x = GX(q.looked / q.n), g = G.gauge, m = mood(q.looked, q.n);
      V.needle.setAttribute("opacity", 1);
      V.needle.setAttribute("transform", "translate(" + x.toFixed(1) + " " + g.y + ")");
      V.verdict.textContent = (m === "hard" ? "too hard" : m === "easy" ? "too easy" : "about right") + ": " + rateText(q.looked, q.n);
      V.verdict.setAttribute("text-anchor", x < g.x0 + 110 ? "start" : x > g.x1 - 110 ? "end" : "middle");
      V.verdict.setAttribute("x", x < g.x0 + 110 ? -10 : x > g.x1 - 110 ? 10 : 0);
    }
    // the dashed line: where the reader really is
    function drawTruth() {
      var d = "", c;
      for (c = 0; c <= CHAPTERS; c++) d += (c ? " L" : "M") + X(c) + " " + Y(truth(c)).toFixed(1);
      V.truth.setAttribute("d", d + " L" + (G.W - G.chart.R + 8) + " " + Y(truth(CHAPTERS)).toFixed(1));
      var end = Math.round(truth(CHAPTERS)), y = Y(truth(CHAPTERS)), x = G.W - G.chart.R + (G.W < 500 ? 8 : 12);
      V.truthLab.textContent = "";
      V.truthLab.setAttribute("y", y - 4);
      var a = el("tspan", { x: x }, V.truthLab); a.textContent = G.W < 500 ? "reader" : "the reader";
      var b = el("tspan", { x: x, dy: 20 }, V.truthLab); b.textContent = grow ? "62 → " + end : "62";
    }
    function settled() {
      for (var i = 0; i < run.length; i++) {
        if (run.slice(i).every(function (q) { return Math.abs(q.mean - truth(q.c)) <= 5; })) return run[i].c;
      }
      return null;
    }
    function say(c) {
      var q = run[c];
      if (!c) {
        readout.innerHTML = "Start: the word check puts the reader at <strong>" + q.mean.toFixed(0) + "</strong>, so chapter 1 is served at " +
          run[1].ver.name + ". The reader is really 62" + (grow ? ", and getting better." : ".");
        return;
      }
      readout.innerHTML = "Chapter " + c + " at <strong>" + q.ver.name + "</strong>: " + q.looked + " lookups in " + q.n +
        " paragraphs. On its own that says <strong>" + q.z.toFixed(0) + "</strong>. Aesop moves " + Math.round(q.gain * 100) +
        "% of the way, to <strong>" + q.mean.toFixed(1) + " ± " + (Z80 * q.sd).toFixed(1) + "</strong>.";
    }
    function gainNote(c) {
      var q = run[c], x = X(c), right = c < 9;
      V.notes.querySelectorAll(".kf-gain").forEach(function (n) { n.remove(); });
      var t = hand(V.notes, x + (right ? 10 : -10), Y(q.mean) + (q.z > q.mean ? 18 : -10), "moved " + Math.round(q.gain * 100) + "% of the way",
        { "font-size": 15, "text-anchor": right ? "start" : "end" });
      t.setAttribute("class", "ae-hand kf-gain");
    }
    function finish() {
      var at = settled(), last = run[CHAPTERS];
      if (Math.abs(last.mean - truth(CHAPTERS)) <= 5 && mood(last.looked, last.n) === "ok") setMood("glad");
      live.textContent = "After 12 chapters the estimate is " + last.mean.toFixed(1) + "; the reader is " +
        truth(CHAPTERS).toFixed(0) + "." +
        (at !== null ? " It stays within 5 points from chapter " + at + " on." : "");
    }
    // Everything at once, for reduced motion and after a resize.
    function whole() {
      stop();
      V.notes.innerHTML = ""; V.served.innerHTML = ""; startNote(); drawTruth();
      for (var c = 1; c <= CHAPTERS; c++) serve(c);
      tiles(CHAPTERS, run[CHAPTERS].n);
      needle(CHAPTERS);
      setMood(mood(run[CHAPTERS].looked, run[CHAPTERS].n));
      chart(CHAPTERS, 1);
      gainNote(CHAPTERS);
      say(CHAPTERS);
      finish();
    }
    function reset() {
      stop();
      run = simulate(+range.value);
      V.notes.innerHTML = ""; V.served.innerHTML = ""; V.guide.setAttribute("d", "");
      V.needle.setAttribute("opacity", 0);
      startNote();
      drawTruth();
      serve(1);
      tiles(1, 0);
      setMood("ok");
      chart(0, 1);
      say(0);
    }
    function chapter(c) {
      var q = run[c], f = c <= 3 ? 1 : 0.5, read = 1200 * f, t0 = 300 * f;
      serve(c);
      tiles(c, 0);
      V.guide.setAttribute("d", "");
      V.notes.querySelectorAll(".kf-gain").forEach(function (n) { n.remove(); });
      V.needle.setAttribute("opacity", 0.35);
      var marks = [], all = [];
      q.per.forEach(function (k, i) { if (k) all.push(i); });
      var every = Math.max(1, Math.ceil(all.length / 12));
      all.forEach(function (i, j) { if (j % every === 0) marks.push(i); });
      for (var i = 1; i <= q.n; i++) {
        (function (i) {
          later(t0 + i * read / q.n, function () {
            var looked = tiles(c, i);
            if (marks.indexOf(i - 1) >= 0) bubble();
            if (i >= 6) setMood(mood(looked, i));
          });
        })(i);
      }
      later(t0 + read + 100 * f, function () { needle(c); setMood(mood(q.looked, q.n)); });
      later(t0 + read + 600 * f, function () {
        V.guide.setAttribute("d", "M" + X(c) + " " + Y(q.prev) + " L" + X(c) + " " + Y(q.z));
        var t = token;
        tween(600 * f, function (p) { if (t === token) chart(c, p); }, function () {
          if (t !== token) return;
          gainNote(c);
          say(c);
        });
      });
      later(t0 + read + 1450 * f, function () { if (c < CHAPTERS) chapter(c + 1); else finish(); });
    }
    function play() {
      reset();
      if (still) { whole(); return; }
      later(900, function () { chapter(1); });
    }
    function label() {
      var e = +range.value;
      body.querySelector("output").textContent = Math.abs(e);
      body.querySelector("[data-dir]").textContent = e > 0 ? "too high" : e < 0 ? "too low" : "(right on)";
    }

    build();
    label();
    reset();
    range.addEventListener("input", function () { label(); play(); });
    body.querySelector("[data-play]").addEventListener("click", play);
    body.querySelector("[data-dice]").addEventListener("click", function () { seed++; play(); });
    Array.prototype.forEach.call(body.querySelectorAll("[data-grow]"), function (btn) {
      btn.addEventListener("click", function () {
        grow = btn.getAttribute("data-grow") === "1";
        Array.prototype.forEach.call(body.querySelectorAll("[data-grow]"), function (b) {
          b.setAttribute("aria-pressed", String(b === btn));
        });
        play();
      });
    });
    var narrowNow = G.W < 500;
    window.addEventListener("resize", function () {
      var n = wrap.clientWidth > 0 && wrap.clientWidth < 560;
      if (n === narrowNow) return;
      narrowNow = n;
      stop(); build(); run = simulate(+range.value); whole();
    });
    whenSeen(s, play, 0.4);
  }

  /* The book as Ask indexed it: one star per chunk, placed by its vector. */
  function galaxy() {
    var box = byId("ae-galaxy"), G = window.AESOP_GALAXY;
    if (!box || !G) return;
    var stars = G.stars;
    var picks = G.picks.slice().sort(function (a, b) { return stars[a.i].c - stars[b.i].c; });
    function later(p) {
      var s = stars[p.i], seen = {}, out = [];
      s.n.forEach(function (j) {
        var c = stars[j].c;
        if (c > s.c && !seen[c]) { seen[c] = 1; out.push(c); }
      });
      return { n: s.n.filter(function (j) { return stars[j].c > s.c; }).length, chs: out.sort(function (a, b) { return a - b; }) };
    }
    function caption(p) {
      var l = later(p), chs = l.chs.join(", ");
      return "<strong>" + esc(p.label) + "</strong> · " + (l.n
        ? l.n + " of its 8 nearest passages come later in the book (chapter" + (l.chs.length > 1 ? "s " : " ") + chs +
          "), so Ask can’t use " + (l.n > 1 ? "them" : "it") + " yet."
        : "All 8 of its nearest passages are in chapters already read.");
    }
    var body = box.querySelector(".ae-js");
    body.innerHTML =
      '<div class="ae-gx-stage"><canvas class="ae-gx-canvas" role="img" aria-label="An animation of ' + stars.length +
      " stars, one for each passage of Pride and Prejudice, placed so that passages close in meaning are close together. " +
      "The book is read chapter by chapter, stars light up as their chapter is read, and six well-known passages are " +
      'joined in turn to their nearest neighbours."></canvas>' +
      '<div class="ae-gx-hud" aria-hidden="true"><span>Read up to chapter <b>1</b></span><i></i>' +
      '<span class="ae-gx-dust">not read yet</span></div></div>' +
      '<p class="ae-gx-cap" aria-hidden="true"></p>' +
      '<ul class="ae-sr">' + picks.map(function (p) { return "<li>" + caption(p).replace(/<[^>]+>/g, "") + "</li>"; }).join("") + "</ul>";
    var canvas = body.querySelector("canvas"), ctx = canvas.getContext("2d");
    var hudNum = body.querySelector(".ae-gx-hud b"), cap = body.querySelector(".ae-gx-cap");
    var STEP = 6.5, READ = 1.6, DRAW = 0.8, RESET = 1.4, TOTAL = picks.length * STEP + RESET;
    var yaw = 0.7, pitch = 0.28, read = 1, sel = null, grow = 0, clock = 0, last = null, shown = -2;
    var W = 0, H = 0, dpr = 1, visible = false, looping = false, proj = [];
    var STOPS = [[59, 91, 146], [201, 152, 58], [168, 70, 31]];
    function color(ch, a) {
      var t = (ch - 1) / 60, k = t < 0.5 ? 0 : 1, u = t < 0.5 ? t * 2 : t * 2 - 1, A = STOPS[k], B = STOPS[k + 1];
      return "rgba(" + Math.round(A[0] + (B[0] - A[0]) * u) + "," + Math.round(A[1] + (B[1] - A[1]) * u) + "," +
        Math.round(A[2] + (B[2] - A[2]) * u) + "," + a + ")";
    }
    function size() {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      W = canvas.clientWidth;
      H = Math.round(Math.min(360, Math.max(220, W * 0.4)));
      canvas.style.height = H + "px";
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      draw();
    }
    function project() {
      var cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
      var scale = Math.min(W * 0.42, H * 0.68);
      proj = stars.map(function (s, i) {
        var x = s.p[0] * cy - s.p[2] * sy, z = s.p[0] * sy + s.p[2] * cy;
        var y = s.p[1] * cp - z * sp;
        z = s.p[1] * sp + z * cp;
        var f = 2.8 / (2.8 + z);
        return { i: i, x: W / 2 + x * f * scale, y: H / 2 + 8 - y * f * scale, z: z, f: f };
      });
    }
    function draw() {
      if (!W) return;
      project();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      if (sel !== null && grow > 0) {
        var a = proj[sel];
        stars[sel].n.forEach(function (j, k) {
          var b = proj[j], ahead = stars[j].c > read;
          ctx.setLineDash(ahead ? [3, 4] : []);
          ctx.strokeStyle = ahead ? "rgba(90,96,114,0.45)" : "rgba(168,70,31," + (0.3 + 0.55 * (1 - k / 8)) + ")";
          ctx.lineWidth = ahead ? 1 : 1.4;
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(a.x + (b.x - a.x) * grow, a.y + (b.y - a.y) * grow); ctx.stroke();
          if (ahead && grow >= 1) {
            ctx.setLineDash([]);
            ctx.strokeStyle = "rgba(90,96,114,0.6)";
            ctx.beginPath(); ctx.arc(b.x, b.y, 4, 0, 6.283); ctx.stroke();
          }
        });
        ctx.setLineDash([]);
      }
      proj.slice().sort(function (p, q) { return q.z - p.z; }).forEach(function (p) {
        var s = stars[p.i];
        if (s.c > read) {
          ctx.fillStyle = "rgba(90,96,114,0.2)";
          ctx.beginPath(); ctx.arc(p.x, p.y, 1.1 * p.f, 0, 6.283); ctx.fill();
          return;
        }
        var r = 1.4 + 1.5 * p.f;
        ctx.fillStyle = color(s.c, 0.1);
        ctx.beginPath(); ctx.arc(p.x, p.y, r * 2.1, 0, 6.283); ctx.fill();
        ctx.fillStyle = color(s.c, 0.95);
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 6.283); ctx.fill();
      });
      if (sel !== null) {
        var q = proj[sel];
        ctx.strokeStyle = "rgba(42,46,58," + Math.min(1, grow * 2) + ")"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(q.x, q.y, 6 + 4 * Math.min(1, grow * 2), 0, 6.283); ctx.stroke();
      }
    }
    function show(k) {
      if (k === shown) return;
      shown = k;
      cap.classList.add("ae-off");
      setTimeout(function () {
        cap.innerHTML = k >= 0 ? caption(picks[k]) : "";
        cap.classList.remove("ae-off");
      }, still ? 0 : 250);
    }
    function setRead(n) {
      if (n === read) return;
      read = n;
      hudNum.textContent = n;
    }
    function ease(u) { return u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2; }
    function step(c) {
      var k = Math.floor(c / STEP);
      if (k >= picks.length) {
        var u = (c - picks.length * STEP) / RESET, from = stars[picks[picks.length - 1].i].c;
        sel = null; grow = 0;
        setRead(Math.max(1, Math.round(from - (from - 1) * ease(Math.min(1, u)))));
        show(-1);
        return;
      }
      var t = c - k * STEP, to = stars[picks[k].i].c, prev = k ? stars[picks[k - 1].i].c : 1;
      if (t < READ) {
        sel = k ? picks[k - 1].i : null;
        grow = k ? Math.max(0, 1 - t / 0.4) : 0;
        setRead(Math.round(prev + (to - prev) * ease(t / READ)));
      } else {
        sel = picks[k].i;
        grow = Math.min(1, (t - READ) / DRAW);
        setRead(to);
        show(k);
      }
    }
    function loop(ts) {
      if (!visible) { looping = false; last = null; return; }
      looping = true;
      var dt = last === null ? 0 : Math.min(0.1, (ts - last) / 1000);
      last = ts;
      clock = (clock + dt) % TOTAL;
      yaw += dt * 0.09;
      step(clock);
      draw();
      requestAnimationFrame(loop);
    }
    function kick() { if (!looping && !still) requestAnimationFrame(loop); }
    if ("ResizeObserver" in window) new ResizeObserver(size).observe(canvas); else window.addEventListener("resize", size);
    if (still) {
      var k = Math.min(3, picks.length - 1);
      clock = k * STEP + READ + DRAW;
      step(clock);
      grow = 1;
      size();
      return;
    }
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (es) { visible = es[0].isIntersecting; kick(); }, { threshold: 0.05 }).observe(canvas);
    } else { visible = true; }
    size();
    kick();
  }

  /* 8. The numbers count up the first time they are seen. */
  function tiles() {
    var box = byId("ae-tiles");
    if (!box || still) return;
    var nums = Array.prototype.map.call(box.querySelectorAll("[data-to]"), function (n) {
      var o = { n: n, final: n.textContent, to: +n.dataset.to, dec: +(n.dataset.dec || 0),
        pre: n.dataset.pre || "", post: n.dataset.post || "" };
      n.setAttribute("aria-label", o.final);
      return o;
    });
    function at(o, p) {
      return o.pre + (o.to * p).toLocaleString("en-US", { minimumFractionDigits: o.dec, maximumFractionDigits: o.dec }) + o.post;
    }
    nums.forEach(function (o) { o.n.textContent = at(o, 0); });
    whenSeen(box, function () {
      nums.forEach(function (o) {
        tween(1400, function (p) { o.n.textContent = p < 1 ? at(o, p) : o.final; });
      });
    });
  }

  [levels, galaxy, filter, tiles].forEach(function (fn) {
    try { fn(); } catch (e) { if (window.console) console.error("aesop:", fn.name, e); }
  });
})();
