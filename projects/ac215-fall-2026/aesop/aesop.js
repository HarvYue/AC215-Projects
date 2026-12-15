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

  /* 3. What Elizabeth thinks of Darcy, with no chapter past the reader's place. */
  function timeline() {
    var box = byId("ae-timeline");
    if (!box) return;
    var body = box.querySelector(".ae-js");
    body.innerHTML =
      '<div class="ae-tl-controls ae-ui">' +
      '<button type="button" class="ae-step" data-d="-1" aria-label="One chapter back">‹</button>' +
      '<label class="ae-tl-label" for="ae-tl-range">Read up to chapter <output for="ae-tl-range">3</output></label>' +
      '<input type="range" id="ae-tl-range" min="1" max="61" step="1" value="3">' +
      '<button type="button" class="ae-step" data-d="1" aria-label="One chapter on">›</button></div>' +
      '<div class="ae-strip" aria-hidden="true"></div><div class="ae-legend ae-ui" aria-hidden="true"></div>' +
      '<div class="ae-tl-cards"><div class="ae-tl-now" aria-live="polite"></div>' +
      '<div class="ae-tl-next" aria-hidden="true"><div class="ae-ghost" style="width:80%"></div>' +
      '<div class="ae-ghost" style="width:95%"></div><div class="ae-ghost" style="width:60%"></div><p></p></div></div>';
    var range = body.querySelector("input"), out = body.querySelector("output");
    var strip = body.querySelector(".ae-strip"), legend = body.querySelector(".ae-legend");
    var now = body.querySelector(".ae-tl-now"), next = body.querySelector(".ae-tl-next");
    var cells = D.darcy.map(function () { return html("span", {}, null, strip); });
    var KIND = { none: "not met yet", acquaintance: "an acquaintance", suitor: "a suitor", spouse: "her husband" };
    var COLOR = { none: "#3a4560", acquaintance: "#c3c9d7", suitor: "#e8a17a", spouse: "#f3c9a8" };
    function show(n) {
      range.value = n;
      out.textContent = n;
      var seen = {};
      cells.forEach(function (c, i) {
        var k = D.darcy[i].kind || "none";
        c.className = i < n ? "ae-k-" + k : "";
        if (i === n - 1) c.classList.add("ae-here");
        if (i < n) seen[k] = 1;
      });
      legend.innerHTML = ["none", "acquaintance", "suitor", "spouse"].filter(function (k) { return seen[k]; })
        .map(function (k) { return '<span><i style="background:' + COLOR[k] + '"></i>' + KIND[k] + "</span>"; })
        .join("") + '<span><i style="background:repeating-linear-gradient(135deg,#2c3650 0 3px,#252f45 3px 6px)"></i>not read yet</span>';
      var v = null;
      for (var i = n - 1; i >= 0; i--) if (D.darcy[i].view) { v = D.darcy[i]; break; }
      now.innerHTML = v
        ? '<p class="ae-tl-ch ae-ui">Elizabeth on Mr. Darcy, after chapter ' + n + "</p><blockquote>“" + esc(v.view) +
          '”</blockquote><span class="ae-tl-kind ae-ui">To her, he is ' + KIND[v.kind] + "</span>"
        : '<p class="ae-tl-ch ae-ui">Elizabeth on Mr. Darcy, after chapter ' + n +
          "</p><blockquote>She has not met him yet.</blockquote>";
      next.hidden = n === 61;
      next.querySelector("p").textContent = n === 60 ? "Chapter 61: not read yet" : "Chapters " + (n + 1) + "–61: not read yet";
    }
    range.addEventListener("input", function () { show(+range.value); });
    body.querySelectorAll(".ae-step").forEach(function (b) {
      b.addEventListener("click", function () { show(Math.max(1, Math.min(61, +range.value + +b.dataset.d))); });
    });
    show(3);
  }

  /* 4. The links Aesop found in the book before rewriting it. */
  function arcs() {
    var box = byId("ae-arcs");
    if (!box) return;
    var body = box.querySelector(".ae-js");
    var KINDS = { callback: "Callbacks", foreshadow: "Foreshadowing", repeat: "Repeated lines" };
    var count = { callback: 0, foreshadow: 0, repeat: 0 };
    D.links.forEach(function (l) { count[l.kind]++; });
    body.innerHTML = '<div class="ae-chips" role="group" aria-label="Show links of one kind">' +
      '<button type="button" class="ae-chip" data-k="all" aria-pressed="true">All ' + D.links.length + "</button>" +
      Object.keys(KINDS).map(function (k) {
        return '<button type="button" class="ae-chip" data-k="' + k + '" aria-pressed="false">' + KINDS[k] + " " + count[k] + "</button>";
      }).join("") + '</div><div class="ae-arcs-svg"></div><div class="ae-panel" aria-live="polite"></div>';
    var panel = body.querySelector(".ae-panel");
    var W = 760, H = 250, BASE = 222, X0 = 18, X1 = 742;
    function X(ch) { return X0 + (ch - 1) * (X1 - X0) / 60; }
    var s = el("svg", { viewBox: "0 0 " + W + " " + H, role: "group",
      "aria-label": "Arcs over the 61 chapters of Pride and Prejudice, one for each link. Tab to an arc to read it." },
      body.querySelector(".ae-arcs-svg"));
    el("line", { x1: X0, x2: X1, y1: BASE, y2: BASE, stroke: "#c9bfa9", "stroke-width": 1.5 }, s);
    for (var ch = 1; ch <= 61; ch++) {
      var major = ch === 1 || (ch % 10 === 0 && ch < 60) || ch === 61;
      el("line", { x1: X(ch), x2: X(ch), y1: BASE, y2: BASE + (major ? 7 : 3), stroke: "#c9bfa9" }, s);
      if (major) {
        var t = el("text", { x: X(ch), y: BASE + 20, "text-anchor": "middle", "font-size": 11, fill: "#5a6072" }, s);
        t.textContent = ch === 1 ? "Ch. 1" : ch;
      }
    }
    var groups = [];
    var order = D.links.map(function (l, i) { return i; }).sort(function (a, b) {
      function span(l) { return l.spans[l.spans.length - 1].ch - l.spans[0].ch; }
      return span(D.links[b]) - span(D.links[a]);
    });
    order.forEach(function (i) {
      var l = D.links[i];
      var chs = l.spans.map(function (x) { return x.ch; });
      var g = el("g", { class: "ae-arc ae-" + l.kind, tabindex: 0, role: "button",
        "aria-label": KINDS[l.kind].replace(/s$/, "") + ", chapters " + chs.join(", ") }, s);
      for (var k = 0; k + 1 < l.spans.length; k++) {
        var a = X(l.spans[k].ch), b = X(l.spans[k + 1].ch), d;
        if (a === b) d = "M" + a + " " + BASE + " C" + (a - 9) + " " + (BASE - 26) + " " + (a + 9) + " " + (BASE - 26) + " " + a + " " + BASE;
        else {
          var rx = (b - a) / 2, ry = Math.min(rx * 0.9, BASE - 12);
          d = "M" + a + " " + BASE + " A" + rx + " " + ry + " 0 0 1 " + b + " " + BASE;
        }
        el("path", { d: d, class: "ae-hit" }, g);
        el("path", { d: d }, g);
      }
      l.spans.forEach(function (x) { el("circle", { cx: X(x.ch), cy: BASE, r: 3, fill: "#1c2232" }, g); });
      g.addEventListener("mouseenter", function () { pick(g, l, true); });
      g.addEventListener("focus", function () { pick(g, l, true); });
      g.addEventListener("click", function () { pick(g, l, true); });
      g.addEventListener("mouseleave", function () { unpick(); });
      g.addEventListener("blur", function () { unpick(); });
      groups.push({ g: g, l: l });
    });
    function pick(g, l) {
      groups.forEach(function (x) {
        x.g.classList.toggle("ae-dim", x.g !== g);
        x.g.classList.toggle("ae-on", x.g === g);
      });
      panel.innerHTML = '<p><span class="ae-kindtag ae-' + l.kind + '">' + KINDS[l.kind].replace(/s$/, "") + "</span></p>" +
        l.spans.map(function (x) {
          return "<p><strong>Chapter " + x.ch + ":</strong> <span class=\"ae-quote\">“" + esc(x.text) + "…”</span></p>";
        }).join("") + '<p class="ae-note">' + esc(l.note) + "</p>";
    }
    function unpick() { groups.forEach(function (x) { x.g.classList.remove("ae-dim", "ae-on"); }); }
    panel.innerHTML = '<p class="ae-note">Point at or tap an arc, or tab to one, to read both ends of the link.</p>';
    body.querySelectorAll(".ae-chip").forEach(function (b) {
      b.addEventListener("click", function () {
        body.querySelectorAll(".ae-chip").forEach(function (c) { c.setAttribute("aria-pressed", c === b ? "true" : "false"); });
        groups.forEach(function (x) {
          x.g.style.display = b.dataset.k === "all" || b.dataset.k === x.l.kind ? "" : "none";
        });
      });
    });
    // The arcs draw themselves in, the first time they are seen.
    if (!still) {
      var solid = s.querySelectorAll(".ae-arc:not(.ae-repeat) path:not(.ae-hit)");
      solid.forEach(function (p) {
        var len = p.getTotalLength();
        p.style.strokeDasharray = len;
        p.style.strokeDashoffset = len;
      });
      whenSeen(s, function () {
        solid.forEach(function (p, i) {
          p.style.transition = "stroke-dashoffset 1.1s ease " + (i * 0.045).toFixed(2) + "s";
          p.style.strokeDashoffset = 0;
          p.addEventListener("transitionend", function () { p.style.strokeDasharray = ""; p.style.transition = ""; }, { once: true });
        });
      });
    }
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
    var W = 760, H = 300, L = 46, R = 14, T = 12, B = 34;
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
    el("line", { x1: L, x2: W - R, y1: Y(TRUE), y2: Y(TRUE), stroke: "#1b1f2a", "stroke-dasharray": "5 5", "stroke-width": 1.4 }, s);
    var tl = el("text", { x: W - R - 4, y: Y(TRUE) - 7, "text-anchor": "end", "font-size": 11, fill: "#1b1f2a" }, s);
    tl.textContent = "true level, 62";
    var band = el("path", { fill: "rgba(232,161,122,0.38)", stroke: "none" }, s);
    var obs = el("g", {}, s);
    var line = el("path", { fill: "none", stroke: "#a8461f", "stroke-width": 2.6, "stroke-linejoin": "round" }, s);
    var dots = el("g", {}, s);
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
    whenSeen(s, play, 0.5);
  }

  /* 6. The 17 models on one chart. */
  function arena() {
    var box = byId("ae-arena");
    if (!box) return;
    var METRIC = { score: "Overall score", lostInfo: "Keeps the information", changedFacts: "Keeps the facts", level: "Hits the level" };
    var XS = { usd: "Cost to rewrite the 15 test windows (US$, log scale)", seconds: "Median seconds per call (log scale)" };
    var DOM = { usd: [0.02, 1.6], seconds: [2.5, 50] };
    var VC = { Google: "#3b5b92", Anthropic: "#a8461f", OpenAI: "#2f7d6b", xAI: "#6b7180", "Open weights": "#b08a2e" };
    var body = box.querySelector(".ae-js");
    body.innerHTML = '<div class="ae-row"><div class="ae-chips" role="group" aria-label="What to compare">' +
      Object.keys(METRIC).map(function (k, i) {
        return '<button type="button" class="ae-chip" data-m="' + k + '" aria-pressed="' + (i === 0) + '">' + METRIC[k] + "</button>";
      }).join("") + '</div><div class="ae-chips" role="group" aria-label="Against">' +
      '<button type="button" class="ae-chip" data-x="usd" aria-pressed="true">Cost</button>' +
      '<button type="button" class="ae-chip" data-x="seconds" aria-pressed="false">Speed</button></div></div>' +
      '<div class="ae-arena-svg"></div><div class="ae-vendors ae-ui">' +
      Object.keys(VC).map(function (v) { return '<span><i style="background:' + VC[v] + '"></i>' + v + "</span>"; }).join("") +
      '</div><div class="ae-panel" aria-live="polite"></div>';
    var W = 760, H = 380, L = 54, R = 18, T = 16, B = 46, YLO = 0.5, YHI = 0.9;
    var s = el("svg", { viewBox: "0 0 " + W + " " + H, role: "group",
      "aria-label": "Scatter chart of 17 models: quality against cost or speed. Tab to a point to read its numbers." },
      body.querySelector(".ae-arena-svg"));
    var grid = el("g", {}, s), front = el("path", { fill: "none", stroke: "#a8461f", "stroke-width": 1.5, "stroke-dasharray": "6 5", opacity: 0.8 }, s);
    var labels = el("g", {}, s), pts = el("g", {}, s);
    var xLabel = el("text", { x: (L + W - R) / 2, y: H - 8, "text-anchor": "middle", "font-size": 12, fill: "#5a6072" }, s);
    var yLabel = el("text", { x: 14, y: (T + H - B) / 2, "text-anchor": "middle", "font-size": 12, fill: "#5a6072",
      transform: "rotate(-90 14 " + (T + H - B) / 2 + ")" }, s);
    var panel = body.querySelector(".ae-panel");
    var state = { m: "score", x: "usd" };
    function name(m) { return m.name.replace(/^(xai|openai)\//, ""); }
    function px(v) { var d = DOM[state.x]; return L + (Math.log(v) - Math.log(d[0])) / (Math.log(d[1]) - Math.log(d[0])) * (W - L - R); }
    function py(v) { return T + (YHI - Math.max(YLO, Math.min(YHI, v))) / (YHI - YLO) * (H - T - B); }
    function axes() {
      grid.innerHTML = "";
      for (var v = YLO; v <= YHI + 1e-9; v += 0.1) {
        el("line", { x1: L, x2: W - R, y1: py(v), y2: py(v), stroke: "#ece4d3" }, grid);
        el("text", { x: L - 8, y: py(v) + 4, "text-anchor": "end", "font-size": 11, fill: "#5a6072" }, grid).textContent = v.toFixed(1);
      }
      (state.x === "usd" ? [0.03, 0.1, 0.3, 1] : [3, 5, 10, 20, 40]).forEach(function (v) {
        el("line", { x1: px(v), x2: px(v), y1: T, y2: H - B, stroke: "#ece4d3" }, grid);
        el("text", { x: px(v), y: H - B + 16, "text-anchor": "middle", "font-size": 11, fill: "#5a6072" }, grid)
          .textContent = state.x === "usd" ? "$" + v : v + " s";
      });
      xLabel.textContent = XS[state.x];
      yLabel.textContent = METRIC[state.m] + " (0 to 1)";
    }
    var dots = D.models.map(function (m) {
      var g = el("g", {}, pts);
      if (m.chosen) el("circle", { r: 12, fill: "none", stroke: "#a8461f", "stroke-width": 2 }, g);
      var c = el("circle", { r: 7, fill: VC[m.vendor], stroke: "#fffdf8", "stroke-width": 1.5, class: "ae-dot", tabindex: 0 }, g);
      c.addEventListener("mouseenter", function () { info(m); });
      c.addEventListener("focus", function () { info(m); });
      c.addEventListener("click", function () { info(m); });
      return { m: m, g: g, c: c, x: null, y: null };
    });
    function info(m) {
      panel.innerHTML = "<p><strong>" + esc(name(m)) + "</strong> · " + m.vendor +
        (m.chosen ? ' · <strong style="color:#a8461f">chosen for production</strong>' : "") + "</p>" +
        "<p>Overall " + m.score.toFixed(2) + " · keeps the information " + m.lostInfo.toFixed(2) + " · keeps the facts " +
        m.changedFacts.toFixed(2) + " · hits the level " + m.level.toFixed(2) + "</p>" +
        "<p>$" + m.usd.toFixed(2) + " for the 15 windows · " + m.seconds + " s a call</p>";
    }
    function frontier() {
      var list = D.models.slice().sort(function (a, b) { return a[state.x] - b[state.x]; });
      var best = -1, keep = [];
      list.forEach(function (m) { if (m[state.m] > best + 1e-9) { best = m[state.m]; keep.push(m); } });
      return keep;
    }
    function update(animate) {
      axes();
      var keep = frontier();
      var d = "";
      keep.forEach(function (m, i) {
        var x = px(m[state.x]), y = py(m[state.m]);
        d += i === 0 ? "M" + x + " " + y : " H" + x + " V" + y;
      });
      front.setAttribute("d", d);
      labels.innerHTML = "";
      var named = keep.filter(function (m) { return !m.chosen; });
      named.forEach(function (m) {
        var x = px(m[state.x]), y = py(m[state.m]), right = x > W - 200;
        el("text", { x: x + (right ? -11 : 11), y: y - 10, "text-anchor": right ? "end" : "start",
          "font-size": 11.5, fill: "#1b1f2a" }, labels).textContent = name(m);
      });
      D.models.forEach(function (m) {
        var x = px(m[state.x]), y = py(m[state.m]);
        if (m.chosen) {
          el("text", { x: Math.min(x, W - R - 70), y: y + 30, "text-anchor": "middle", "font-size": 12,
            "font-weight": 700, fill: "#a8461f" }, labels).textContent = name(m) + " (chosen)";
        } else if (m[state.m] < YLO) {
          el("text", { x: x + 11, y: y - 6, "font-size": 11, fill: "#5a6072" }, labels)
            .textContent = name(m) + " \u2193 " + m[state.m].toFixed(2);
        }
      });
      dots.forEach(function (o) {
        var v = o.m[state.m];
        o.c.setAttribute("aria-label", name(o.m) + ", " + o.m.vendor + ": " + METRIC[state.m].toLowerCase() + " " + v.toFixed(2) +
          ", $" + o.m.usd.toFixed(2) + " for the test, " + o.m.seconds + " seconds a call" + (o.m.chosen ? ", chosen" : ""));
        var nx = px(o.m[state.x]), ny = py(v);
        var fx = o.x === null || !animate ? nx : o.x, fy = o.y === null || !animate ? ny : o.y;
        tween(animate ? 600 : 0, function (p) {
          o.g.setAttribute("transform", "translate(" + (fx + (nx - fx) * p) + " " + (fy + (ny - fy) * p) + ")");
        });
        o.x = nx; o.y = ny;
        o.g.querySelectorAll("circle").forEach(function (c) { c.setAttribute("opacity", v < YLO ? 0.55 : 1); });
      });
    }
    body.querySelectorAll("[data-m],[data-x]").forEach(function (b) {
      b.addEventListener("click", function () {
        var key = b.dataset.m ? "m" : "x";
        state[key] = b.dataset[key];
        body.querySelectorAll(b.dataset.m ? "[data-m]" : "[data-x]").forEach(function (c) {
          c.setAttribute("aria-pressed", c === b ? "true" : "false");
        });
        update(true);
      });
    });
    update(false);
    info(D.models.filter(function (m) { return m.chosen; })[0]);
  }

  /* 7. One request through the services. */
  function requestPath() {
    var box = byId("ae-arch");
    if (!box) return;
    var N = {
      reader: [70, 140, "Reader", "a browser"],
      web: [210, 140, "web", "Next.js"],
      identity: [350, 48, "identity", "accounts, tokens"],
      text: [350, 140, "text", "books, rewrites"],
      valkey: [490, 48, "Valkey", "locks, kept rows"],
      postgres: [490, 140, "Postgres", "rewrites, job queue"],
      worker: [490, 232, "rewrite-worker", "runs the jobs"],
      llm: [630, 232, "llm gateway", "every model call"],
      vertex: [630, 140, "Vertex AI", "Gemini, classifier"]
    };
    var EDGES = [["reader", "web"], ["web", "identity"], ["web", "text"], ["text", "valkey"], ["text", "postgres"],
      ["postgres", "worker"], ["worker", "llm"], ["llm", "vertex"]];
    var SCENES = {
      miss: {
        label: "First reader at this level",
        steps: [
          [["reader", "web", "identity", "web", "text"], "A reader opens a chapter that nobody has read at their level yet, say A2+."],
          [["text", "valkey"], "text takes a lock, so the chapter is rewritten once however many readers ask."],
          [["text", "postgres", "worker"], "It queues a job, and rewrite-worker claims it."],
          [["worker", "llm", "vertex", "llm", "worker"], "Each window of about 700 words goes through the gateway to Gemini, and the tuned classifier checks its level."],
          [["worker", "postgres"], "The rewritten paragraphs are saved for every later reader."],
          [["postgres", "text", "web", "reader"], "The reader’s page fills in as the windows finish."]
        ]
      },
      hit: {
        label: "Already rewritten",
        steps: [
          [["reader", "web", "identity", "web"], "The next reader opens the same chapter; web trades their session for a two-minute token."],
          [["web", "text"], "text picks the version for their level."],
          [["text", "valkey", "text"], "The rewrite is already there, kept in Valkey or Postgres."],
          [["text", "web", "reader"], "The page arrives rewritten. No model was called, and it cost nothing."]
        ]
      }
    };
    var body = box.querySelector(".ae-js");
    body.innerHTML = '<div class="ae-chips" role="group" aria-label="Which request">' +
      '<button type="button" class="ae-chip" data-s="miss" aria-pressed="true">' + SCENES.miss.label + "</button>" +
      '<button type="button" class="ae-chip" data-s="hit" aria-pressed="false">' + SCENES.hit.label + "</button></div>" +
      '<div class="ae-arch-svg"></div><ol class="ae-steps"></ol>';
    var s = el("svg", { viewBox: "0 0 700 270", role: "img",
      "aria-label": "Diagram: reader, web, identity, text, Valkey, Postgres, rewrite-worker, the llm gateway and Vertex AI. The steps are listed below." },
      body.querySelector(".ae-arch-svg"));
    var edges = {};
    EDGES.forEach(function (e) {
      var a = N[e[0]], b = N[e[1]];
      edges[e[0] + ">" + e[1]] = edges[e[1] + ">" + e[0]] = el("line", { x1: a[0], y1: a[1], x2: b[0], y2: b[1], class: "ae-edge" }, s);
    });
    var nodes = {};
    Object.keys(N).forEach(function (k) {
      var n = N[k], g = el("g", { class: "ae-node" }, s);
      el("rect", { x: n[0] - 58, y: n[1] - 24, width: 116, height: 48, rx: 10 }, g);
      el("text", { x: n[0], y: n[1] - 3, "text-anchor": "middle" }, g).textContent = n[2];
      el("text", { x: n[0], y: n[1] + 13, "text-anchor": "middle", class: "ae-sub" }, g).textContent = n[3];
      nodes[k] = g;
    });
    var pulse = el("circle", { r: 7, class: "ae-pulse", opacity: 0 }, s);
    var list = body.querySelector(".ae-steps");
    var run = 0, scene = "miss";

    function clear() {
      Object.keys(nodes).forEach(function (k) { nodes[k].classList.remove("ae-lit"); });
      Object.keys(edges).forEach(function (k) { edges[k].classList.remove("ae-lit"); });
      pulse.setAttribute("opacity", 0);
    }
    function light(path) {
      path.forEach(function (k, i) {
        nodes[k].classList.add("ae-lit");
        if (i) edges[path[i - 1] + ">" + k].classList.add("ae-lit");
      });
    }
    function show(name) {
      scene = name;
      var steps = SCENES[name].steps;
      list.innerHTML = steps.map(function (st) { return "<li>" + esc(st[1]) + "</li>"; }).join("");
      var items = list.querySelectorAll("li");
      clear();
      var me = ++run;
      if (still) {
        steps.forEach(function (st) { light(st[0]); });
        items.forEach(function (li) { li.classList.add("ae-lit"); });
        return;
      }
      var si = 0;
      function step() {
        if (me !== run) return;
        if (si >= steps.length) { pulse.setAttribute("opacity", 0); return; }
        items.forEach(function (li, i) { li.classList.toggle("ae-lit", i === si); });
        var path = steps[si][0];
        Object.keys(nodes).forEach(function (k) { nodes[k].classList.remove("ae-lit"); });
        Object.keys(edges).forEach(function (k) { edges[k].classList.remove("ae-lit"); });
        nodes[path[0]].classList.add("ae-lit");
        pulse.setAttribute("opacity", 1);
        var hop = 1;
        function move() {
          if (me !== run) return;
          if (hop >= path.length) { si++; setTimeout(step, 650); return; }
          var a = N[path[hop - 1]], b = N[path[hop]];
          edges[path[hop - 1] + ">" + path[hop]].classList.add("ae-lit");
          tween(520, function (p) {
            pulse.setAttribute("cx", a[0] + (b[0] - a[0]) * p);
            pulse.setAttribute("cy", a[1] + (b[1] - a[1]) * p);
          }, function () {
            nodes[path[hop]].classList.add("ae-lit");
            hop++;
            move();
          });
        }
        pulse.setAttribute("cx", N[path[0]][0]);
        pulse.setAttribute("cy", N[path[0]][1]);
        move();
      }
      step();
    }
    body.querySelectorAll("[data-s]").forEach(function (b) {
      b.addEventListener("click", function () {
        body.querySelectorAll("[data-s]").forEach(function (c) { c.setAttribute("aria-pressed", c === b ? "true" : "false"); });
        show(b.dataset.s);
      });
    });
    list.innerHTML = SCENES.miss.steps.map(function (st) { return "<li>" + esc(st[1]) + "</li>"; }).join("");
    whenSeen(s, function () { show(scene); }, 0.5);
  }

  /* The book as Ask indexed it: one star per chunk, placed by its vector. */
  function galaxy() {
    var box = byId("ae-galaxy"), G = window.AESOP_GALAXY;
    if (!box || !G) return;
    var stars = G.stars;
    var body = box.querySelector(".ae-js");
    body.innerHTML =
      '<div class="ae-gx-controls ae-ui">' +
      '<div class="ae-gx-read"><label for="ae-gx-range">Read up to chapter <output>12</output></label>' +
      '<input type="range" id="ae-gx-range" min="1" max="61" step="1" value="12"></div>' +
      '<label class="ae-sr" for="ae-gx-pick">Jump to a passage</label>' +
      '<select id="ae-gx-pick" class="ae-select"><option value="">Jump to a passage…</option>' +
      G.picks.map(function (p, k) { return '<option value="' + k + '">' + esc(p.label) + "</option>"; }).join("") +
      '</select><button type="button" class="ae-chip" data-spin aria-pressed="' + (!still) + '">Spin</button></div>' +
      '<canvas class="ae-gx-canvas" tabindex="0" role="img" aria-label="' + stars.length + ' stars, one for each passage of ' +
      'Pride and Prejudice. Passages close together are close in meaning. Arrow keys turn it."></canvas>' +
      '<div class="ae-gx-legend ae-ui" aria-hidden="true"><span>Chapter 1</span><i></i><span>61</span>' +
      '<span class="ae-gx-dust">not read yet</span></div>' +
      '<div class="ae-panel ae-gx-panel" aria-live="polite"></div>';
    var canvas = body.querySelector("canvas"), ctx = canvas.getContext("2d");
    var range = body.querySelector("input"), out = body.querySelector("output");
    var pick = body.querySelector("select"), spinBtn = body.querySelector("[data-spin]");
    var panel = body.querySelector(".ae-gx-panel");
    var yaw = 0.7, pitch = 0.32, read = 12, sel = G.picks[0].i, spin = !still, drag = null;
    var W = 0, H = 0, dpr = 1, visible = false, looping = false, proj = [];
    var STOPS = [[143, 176, 232], [243, 239, 230], [232, 112, 58]];
    function color(ch, a) {
      var t = (ch - 1) / 60, k = t < 0.5 ? 0 : 1, u = t < 0.5 ? t * 2 : t * 2 - 1, A = STOPS[k], B = STOPS[k + 1];
      return "rgba(" + Math.round(A[0] + (B[0] - A[0]) * u) + "," + Math.round(A[1] + (B[1] - A[1]) * u) + "," +
        Math.round(A[2] + (B[2] - A[2]) * u) + "," + a + ")";
    }
    function size() {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      W = canvas.clientWidth;
      H = Math.round(Math.max(260, W * 0.6));
      canvas.style.height = H + "px";
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      draw();
    }
    function project() {
      var cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch), scale = Math.min(W, H) * 0.62;
      proj = stars.map(function (s, i) {
        var x = s.p[0] * cy - s.p[2] * sy, z = s.p[0] * sy + s.p[2] * cy;
        var y = s.p[1] * cp - z * sp;
        z = s.p[1] * sp + z * cp;
        var f = 2.8 / (2.8 + z);
        return { i: i, x: W / 2 + x * f * scale, y: H / 2 - y * f * scale, z: z, f: f };
      });
    }
    function draw() {
      if (!W) return;
      project();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, W, H);
      if (sel !== null) {
        var a = proj[sel];
        stars[sel].n.forEach(function (j, k) {
          if (stars[j].c > read) return;
          var b = proj[j];
          ctx.strokeStyle = "rgba(232,161,122," + (0.25 + 0.6 * (1 - k / 8)) + ")";
          ctx.lineWidth = 1.4;
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        });
      }
      proj.slice().sort(function (p, q) { return q.z - p.z; }).forEach(function (p) {
        var s = stars[p.i];
        if (s.c > read) {
          ctx.fillStyle = "rgba(195,201,215,0.16)";
          ctx.beginPath(); ctx.arc(p.x, p.y, 1.1 * p.f, 0, 6.283); ctx.fill();
          return;
        }
        var r = 1.5 + 1.7 * p.f;
        ctx.fillStyle = color(s.c, 0.16);
        ctx.beginPath(); ctx.arc(p.x, p.y, r * 2.6, 0, 6.283); ctx.fill();
        ctx.fillStyle = color(s.c, 0.95);
        ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, 6.283); ctx.fill();
      });
      if (sel !== null) {
        var q = proj[sel];
        ctx.strokeStyle = "#fffdf8"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(q.x, q.y, 9, 0, 6.283); ctx.stroke();
      }
    }
    function loop() {
      if (!visible || !(spin || drag)) { looping = false; return; }
      looping = true;
      if (spin && !drag) yaw += 0.0022;
      draw();
      requestAnimationFrame(loop);
    }
    function kick() { if (!looping) loop(); }
    function short(t, n) { return t.length <= n ? t : t.slice(0, n).replace(/\s+\S*$/, "") + "…"; }
    function info() {
      if (sel === null) {
        panel.innerHTML = '<p class="ae-note">Click or tap a star to see the passages closest to it in meaning.</p>';
        return;
      }
      var s = stars[sel];
      var seen = s.n.filter(function (j) { return stars[j].c <= read; }).slice(0, 5);
      var hidden = s.n.filter(function (j) { return stars[j].c > read; }).length;
      panel.innerHTML = "<p><strong>Chapter " + s.c + ":</strong> <span class=\"ae-quote\">" + esc(s.t) + "</span></p>" +
        (seen.length ? "<p class=\"ae-gx-sub\">Closest in meaning, among the chapters you have read:</p><ol class=\"ae-gx-list\">" +
          seen.map(function (j) {
            return "<li><strong>Ch. " + stars[j].c + "</strong> " + esc(short(stars[j].t, 110)) +
              ' <span class="ae-gx-sim">' + s.s[s.n.indexOf(j)].toFixed(2) + "</span></li>";
          }).join("") + "</ol>" : "") +
        (hidden ? '<p class="ae-note">' + hidden + " of its 8 nearest passages are in chapters you have not read, so Ask cannot use them.</p>" : "");
    }
    function setRead(n) {
      read = n;
      range.value = n;
      out.textContent = n;
      if (sel !== null && stars[sel].c > read) sel = null;
      info();
      draw();
    }
    function stopSpin() { spin = false; spinBtn.setAttribute("aria-pressed", "false"); }
    range.addEventListener("input", function () { setRead(+range.value); });
    pick.addEventListener("change", function () {
      if (pick.value === "") return;
      var p = G.picks[+pick.value];
      sel = p.i;
      setRead(Math.max(read, stars[p.i].c));
    });
    spinBtn.addEventListener("click", function () {
      spin = !spin;
      spinBtn.setAttribute("aria-pressed", String(spin));
      kick();
    });
    canvas.addEventListener("pointerdown", function (e) {
      drag = { x: e.clientX, y: e.clientY, yaw: yaw, pitch: pitch, moved: 0 };
      canvas.setPointerCapture(e.pointerId);
      kick();
    });
    canvas.addEventListener("pointermove", function (e) {
      if (!drag) return;
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.moved = Math.max(drag.moved, Math.abs(dx) + Math.abs(dy));
      if (drag.moved > 4) stopSpin();
      yaw = drag.yaw + dx * 0.008;
      pitch = Math.max(-1.3, Math.min(1.3, drag.pitch + dy * 0.008));
      if (still) draw();
    });
    canvas.addEventListener("pointerup", function (e) {
      if (drag && drag.moved <= 4) {
        var r = canvas.getBoundingClientRect(), mx = e.clientX - r.left, my = e.clientY - r.top, best = null, bd = 18 * 18;
        proj.forEach(function (p) {
          if (stars[p.i].c > read) return;
          var d = (p.x - mx) * (p.x - mx) + (p.y - my) * (p.y - my);
          if (d < bd) { bd = d; best = p.i; }
        });
        if (best !== null) { sel = best; pick.value = ""; info(); }
        draw();
      }
      drag = null;
    });
    canvas.addEventListener("keydown", function (e) {
      var d = { ArrowLeft: [-0.15, 0], ArrowRight: [0.15, 0], ArrowUp: [0, -0.15], ArrowDown: [0, 0.15] }[e.key];
      if (!d) return;
      e.preventDefault();
      stopSpin();
      yaw += d[0];
      pitch = Math.max(-1.3, Math.min(1.3, pitch + d[1]));
      draw();
    });
    if ("ResizeObserver" in window) new ResizeObserver(size).observe(canvas); else window.addEventListener("resize", size);
    if ("IntersectionObserver" in window) {
      new IntersectionObserver(function (es) { visible = es[0].isIntersecting; kick(); }, { threshold: 0.05 }).observe(canvas);
    } else { visible = true; }
    size();
    info();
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

  [levels, galaxy, timeline, arcs, filter, arena, requestPath, tiles].forEach(function (fn) {
    try { fn(); } catch (e) { if (window.console) console.error("aesop:", fn.name, e); }
  });
})();
