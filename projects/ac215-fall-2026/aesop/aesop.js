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
      '<div class="ae-wordcard" role="dialog" aria-label="Word card" tabindex="-1" hidden></div></div>' +
      '<dl class="ae-stats">' +
      '<div class="ae-stat"><dt>Words per sentence</dt><dd data-k="wps"></dd><div class="ae-bar"><span data-b="wps"></span></div></div>' +
      '<div class="ae-stat"><dt>Words above A2</dt><dd data-k="hard"></dd><div class="ae-bar"><span data-b="hard"></span></div></div>' +
      '<div class="ae-stat"><dt>Words</dt><dd data-k="words"></dd><div class="ae-bar"><span data-b="words"></span></div></div></dl>';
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
    function measure(lv) {
      var st = D.stats[lv], hard = 0;
      D.passage.forEach(function (row) { row[lv].tokens.forEach(function (t) { if (isHard(t)) hard++; }); });
      return { wps: st.words / st.sentences, hard: hard, words: st.words };
    }
    var top = { wps: 0, hard: 0, words: 0 };
    LV.forEach(function (lv) {
      var m = measure(lv);
      for (var k in top) top[k] = Math.max(top[k], m[k]);
    });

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
      var m = measure(lv);
      ["wps", "hard", "words"].forEach(function (k) {
        body.querySelector('[data-k="' + k + '"]').textContent = k === "wps" ? m[k].toFixed(1) : m[k];
        body.querySelector('[data-b="' + k + '"]').style.width = (100 * m[k] / top[k]).toFixed(1) + "%";
      });
      range.value = cur;
      range.setAttribute("aria-valuetext", lv + ", " + NAMES[lv]);
      if (from != null) body.querySelector(".ae-sr[aria-live]").textContent = lv + ": " + m.words + " words, " +
        m.wps.toFixed(1) + " words per sentence, " + m.hard + " above A2.";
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

  /* 5. The level filter on one simulated reader. The same steps as
     learner/services/level_filter.py, with the numbers it uses. */
  function filter() {
    var box = byId("ae-kf");
    if (!box) return;
    var P = { beta: 6, r0: 450, q: 1 }, TRUE = 62, CHAPTERS = 12, SD0 = 6, Z80 = 1.2816;
    var body = box.querySelector(".ae-js");
    body.innerHTML = '<div class="ae-kf-controls ae-ui">' +
      '<div><label for="ae-kf-err">The word check starts <output>20</output> points <span data-dir>too high</span></label>' +
      '<input type="range" id="ae-kf-err" min="-20" max="20" step="5" value="20"></div>' +
      '<button type="button" class="ae-btn" data-play>Replay</button>' +
      '<button type="button" class="ae-btn ae-btn-ghost" data-dice>New reader</button></div>' +
      '<div class="ae-kf-svg"></div><p class="ae-readout ae-ui"></p><p class="ae-sr" aria-live="polite"></p>';
    var W = 760, H = 300, L = 46, R = 92, T = 12, B = 34;
    function X(c) { return L + c * (W - L - R) / CHAPTERS; }
    function Y(v) { return T + (100 - Math.max(40, Math.min(100, v))) * (H - T - B) / 60; }
    var s = el("svg", { viewBox: "0 0 " + W + " " + H, role: "img",
      "aria-label": "A chart of the reader's estimated level over 12 chapters, against their true level of 62." },
      body.querySelector(".ae-kf-svg"));
    ["A1", "A2", "B1", "B2", "C1", "C2"].forEach(function (b, i) {
      var lo = 40 + 10 * i;
      el("rect", { x: L, y: Y(lo + 10), width: W - L - R, height: Y(lo) - Y(lo + 10), fill: i % 2 ? "#f8f3ea" : "#f1e9da" }, s);
      var t = el("text", { x: L - 8, y: (Y(lo) + Y(lo + 10)) / 2 + 4, "text-anchor": "end", "font-size": 11, fill: "#5a6072" }, s);
      t.textContent = b;
    });
    for (var c = 0; c <= CHAPTERS; c += 2) {
      var tx = el("text", { x: X(c), y: H - 12, "text-anchor": c === 0 ? "start" : c === CHAPTERS ? "end" : "middle",
        "font-size": 11, fill: "#5a6072" }, s);
      tx.textContent = c === 0 ? "start" : "ch. " + c;
    }
    el("line", { x1: L, x2: W - R + 8, y1: Y(TRUE), y2: Y(TRUE), stroke: "#1b1f2a", "stroke-dasharray": "5 5", "stroke-width": 1.4 }, s);
    el("image", { href: "reader.svg", x: W - R + 12, y: Y(TRUE) - 38, width: 74, height: 74 }, s);
    hand(s, W - 4, Y(TRUE) + 56, "the reader: 62", { "text-anchor": "end", fill: "#1b1f2a" });
    var band = el("path", { fill: "rgba(232,161,122,0.38)", stroke: "none" }, s);
    var obs = el("g", {}, s);
    var line = el("path", { fill: "none", stroke: "#a8461f", "stroke-width": 2.6, "stroke-linejoin": "round" }, s);
    var dots = el("g", {}, s), notes = el("g", {}, s);
    var range = body.querySelector("input"), readout = body.querySelector(".ae-readout");
    var live = body.querySelector("[aria-live]");
    var seed = 7, timer = null;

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
        var text = Math.min(97.5, Math.max(42.5, Math.floor(mean / 5) * 5 + 2.5));
        var n = 20 + Math.floor(rnd() * 61), lam = Math.pow(2, (text - TRUE) / P.beta) / 3, looked = 0;
        for (var i = 0; i < n; i++) looked += Math.min(2, poisson(lam, rnd));
        var z = text + P.beta * Math.log2((1 / 3) / ((looked + 0.5) / n)), r = P.r0 / n;
        var gain = v / (v + r);
        mean = Math.min(100, Math.max(0, mean + gain * (z - mean)));
        v *= 1 - gain;
        out.push({ c: c, mean: mean, sd: Math.sqrt(v), z: z, n: n, looked: looked, text: text });
      }
      return out;
    }
    function draw(run, upto) {
      var pts = run.slice(0, upto + 1);
      var top = pts.map(function (p) { return X(p.c) + " " + Y(p.mean + Z80 * p.sd); });
      var bot = pts.slice().reverse().map(function (p) { return X(p.c) + " " + Y(p.mean - Z80 * p.sd); });
      band.setAttribute("d", "M" + top.concat(bot).join(" L") + " Z");
      line.setAttribute("d", "M" + pts.map(function (p) { return X(p.c) + " " + Y(p.mean); }).join(" L"));
      obs.innerHTML = "";
      dots.innerHTML = "";
      pts.forEach(function (p) {
        if (p.c > 0) el("circle", { cx: X(p.c), cy: Y(p.z), r: 4, fill: "none", stroke: "#5a6072", "stroke-width": 1.4 }, obs);
        el("circle", { cx: X(p.c), cy: Y(p.mean), r: 4, fill: "#a8461f" }, dots);
      });
      var last = pts[pts.length - 1];
      readout.innerHTML = (last.c === 0
        ? "Start: the word check says <strong>" + last.mean.toFixed(0) + "</strong>."
        : "After chapter " + last.c + " (" + last.n + " paragraphs, " + last.looked + " lookups): Aesop thinks <strong>" +
          last.mean.toFixed(1) + " ± " + (Z80 * last.sd).toFixed(1) + "</strong>; the reader is 62.") +
        ' <span style="color:#5a6072">Hollow circles: what each chapter alone suggests.</span>';
    }
    // where the word check put the reader, written beside the first point
    function annotate(run) {
      notes.innerHTML = "";
      var s0 = Math.round(run[0].mean), x0 = X(0), y0 = Y(s0), tx, ty, tip;
      if (s0 >= TRUE) { tx = x0 + 44; ty = Math.max(T + 16, y0 - 26); tip = [x0 + 5, y0 - 6]; }
      else if (y0 + 34 <= H - B - 4) { tx = x0 + 44; ty = y0 + 34; tip = [x0 + 5, y0 + 6]; }
      else { tx = x0 + 74; ty = y0 + 4; tip = [x0 + 8, y0 + 1]; }
      hand(notes, tx, ty, s0 === TRUE ? "word check: 62, right on" : "the word check said " + s0, { fill: "#1b1f2a" });
      el("path", { d: pencilArrow(tx - 5, ty - 6, tip[0], tip[1], s0 >= TRUE ? -0.35 : 0.35), fill: "none", stroke: "#6b6f7c",
        "stroke-width": 1.5, "stroke-linecap": "round", "stroke-linejoin": "round" }, notes);
    }
    function settle(run) {
      for (var i = 0; i < run.length; i++) {
        if (run.slice(i).every(function (p) { return Math.abs(p.mean - TRUE) <= 5; })) return run[i].c;
      }
      return null;
    }
    function play() {
      clearInterval(timer);
      var err = +range.value, run = simulate(err);
      var k = still ? CHAPTERS : 0;
      annotate(run);
      draw(run, k);
      var done = function () {
        var at = settle(run);
        live.textContent = "After 12 chapters the estimate is " + run[CHAPTERS].mean.toFixed(1) + "; the reader is 62." +
          (at !== null ? " It stays within 5 points from chapter " + at + " on." : "");
      };
      if (still) { done(); return; }
      timer = setInterval(function () {
        k++;
        draw(run, k);
        if (k >= CHAPTERS) { clearInterval(timer); done(); }
      }, 520);
    }
    function label() {
      var e = +range.value;
      body.querySelector("output").textContent = Math.abs(e);
      body.querySelector("[data-dir]").textContent = e > 0 ? "too high" : e < 0 ? "too low" : "(right on)";
    }
    range.addEventListener("input", function () { label(); play(); });
    body.querySelector("[data-play]").addEventListener("click", play);
    body.querySelector("[data-dice]").addEventListener("click", function () { seed++; play(); });
    label();
    draw(simulate(+range.value), 0);
    annotate(simulate(+range.value));
    whenSeen(s, play, 0.5);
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
