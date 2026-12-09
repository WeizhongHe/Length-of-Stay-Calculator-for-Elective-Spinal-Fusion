/* Page logic for the M1s research calculator. All computation is local (m1s_core.js); nothing is stored or sent. */
(function () {
  "use strict";
  var P = window.M1S_PARAMS, C = window.M1SCore, V = C.VERTEBRAE;
  var NS = "http://www.w3.org/2000/svg";
  function $(id) { return document.getElementById(id); }
  var age = $("age"), slider = $("age-slider"), upper = $("upper"), lower = $("lower"), spine = $("spine");
  var out = $("out"), prompt = $("prompt");
  var AMIN = parseInt(age.min, 10), AMAX = parseInt(age.max, 10);
  var REGION = { cervical: "Cervical", lumbosacral: "Lumbar or lumbosacral", thor_multi: "Thoracic, or more than one region" };
  var LEVELS = { "1": "1", "2": "2", "3+": "≥3" };
  var APPROACH = { posterior: "posterior only", anterior: "anterior or lateral only", combined: "combined approach" };
  var REGION_START = { 1: "Cervical", 8: "Thoracic", 20: "Lumbar", 25: "Sacrum" };
  var RING = 2 * Math.PI * 36;
  var pending = null, hover = null, btns = [];

  function fmt(x, d) { return x.toFixed(d); }
  function intOrNull(s) { return s === "" ? null : parseInt(s, 10); }

  /* ---------- spine diagram, built from the same vertebra list the model code uses */
  function width(i) {
    if (i === 0) return 70;                    // occiput
    if (i <= 7) return 40 + 2 * i;             // C1–C7
    if (i <= 19) return 56 + 2 * (i - 8);      // T1–T12
    if (i <= 24) return 80 + 3 * (i - 20);     // L1–L5
    return 86;                                 // S1
  }
  V.forEach(function (name, i) {
    var row = document.createElement("div");
    row.className = "vrow" + (REGION_START[i] ? " gap" : "");
    var lab = document.createElement("span");
    lab.className = "rl";
    lab.textContent = REGION_START[i] || "";
    var b = document.createElement("button");
    b.type = "button";
    b.className = "vb" + (i === 0 ? " occ" : "") + (i === V.length - 1 ? " sac" : "");
    b.textContent = name;
    b.dataset.i = String(i);
    b.style.width = width(i) + "px";
    b.setAttribute("aria-label", name);
    b.setAttribute("aria-pressed", "false");
    row.appendChild(lab);
    row.appendChild(b);
    spine.appendChild(row);
    btns.push(b);
  });

  /* First click marks one end, second click the other end (in either order). */
  spine.addEventListener("click", function (e) {
    var b = e.target.closest ? e.target.closest(".vb") : null;
    if (!b) return;
    var i = parseInt(b.dataset.i, 10);
    if (pending === null) {
      pending = i; upper.value = ""; lower.value = "";
    } else if (i === pending) {
      pending = null;
    } else {
      upper.value = String(Math.min(i, pending));
      lower.value = String(Math.max(i, pending));
      pending = null; hover = null;
    }
    update();
  });
  spine.addEventListener("mouseover", function (e) {
    var b = e.target.closest ? e.target.closest(".vb") : null;
    hover = b ? parseInt(b.dataset.i, 10) : null;
    if (pending !== null) paint();
  });
  spine.addEventListener("mouseleave", function () { hover = null; if (pending !== null) paint(); });

  var HINT = $("spine-hint").textContent;
  function paint() {
    $("spine-hint").textContent = pending === null ? HINT : V[pending] + " marked. Click the other end of the fusion.";
    var u = intOrNull(upper.value), l = intOrNull(lower.value);
    var a = null, z = null, preview = false, ends = [];
    if (pending !== null) {
      ends = [pending];
      if (hover !== null && hover !== pending) { a = Math.min(pending, hover); z = Math.max(pending, hover); preview = true; }
    } else {
      if (u !== null) ends.push(u);
      if (l !== null) ends.push(l);
      if (u !== null && l !== null && l > u) { a = u; z = l; }
    }
    btns.forEach(function (b, i) {
      var end = ends.indexOf(i) >= 0, inside = a !== null && i >= a && i <= z && !end;
      b.classList.toggle("in", inside && !preview);
      b.classList.toggle("pre", inside && preview);
      b.classList.toggle("end", end);
      b.classList.toggle("pend", pending === i);
      b.setAttribute("aria-pressed", end ? "true" : "false");
    });
  }

  /* ---------- 80% prediction interval on a day axis */
  function el(tag, attrs, parent) {
    var e = document.createElementNS(NS, tag);
    Object.keys(attrs).forEach(function (k) { e.setAttribute(k, attrs[k]); });
    parent.appendChild(e);
    return e;
  }
  function drawInterval(r) {
    var g = $("pi-chart");
    while (g.firstChild) g.removeChild(g.firstChild);
    var lo = r.pi80[0], hi = r.pi80[1], M = 5;
    [5, 10, 15, 20, 30, 40, 60, 80, 100, 150, 200].some(function (m) { M = m; return m >= hi * 1.05; });
    var step = M <= 5 ? 1 : M <= 10 ? 2 : M <= 20 ? 5 : M <= 40 ? 10 : M <= 100 ? 20 : 50;
    var x0 = 10, x1 = 310, y = 18;
    function X(v) { return x0 + (x1 - x0) * Math.min(v, M) / M; }
    for (var t = 0; t <= M + 1e-9; t += step) {
      el("line", { x1: X(t), x2: X(t), y1: y - 12, y2: y + 12, "class": "c-grid" }, g);
      el("text", { x: X(t), y: 46, "text-anchor": "middle", "class": "c-tick" }, g).textContent = String(t);
    }
    el("line", { x1: x0, x2: x1, y1: y, y2: y, "class": "c-axis" }, g);
    var label = "80% prediction interval " + fmt(lo, 1) + "–" + fmt(hi, 1) + " days; predicted stay " + fmt(r.point, 1) + " days";
    var band = el("rect", { x: X(lo), y: y - 7, width: Math.max(X(hi) - X(lo), 2), height: 14, rx: 4, "class": "c-band" }, g);
    var pt = el("circle", { cx: X(r.point), cy: y, r: 6.5, "class": "c-pt" }, g);
    el("title", {}, band).textContent = label;
    el("title", {}, pt).textContent = label;
    g.setAttribute("aria-label", label);
  }

  /* ---------- inputs */
  function ageValue() {
    if (age.validity && age.validity.badInput) return NaN;
    var s = age.value.trim();
    if (s === "") return null;
    var a = Number(s);
    return Number.isInteger(a) && a >= AMIN && a <= AMAX ? a : NaN;
  }
  function radio(name) {
    var r = document.querySelector('input[name="' + name + '"]:checked');
    return r ? r.value : "";
  }

  function update() {
    var a = ageValue(), ageOk = typeof a === "number" && a === a;
    $("age-msg").hidden = !(typeof a === "number" && a !== a);
    if (ageOk) slider.value = String(a);
    slider.classList.toggle("unset", !ageOk);
    var sex = radio("sex"), appr = radio("approach");
    document.querySelectorAll(".seg label, .opt").forEach(function (lb) {
      var i = lb.querySelector("input");
      lb.classList.toggle("on", !!(i && i.checked));
    });

    var u = intOrNull(upper.value), l = intOrNull(lower.value), scope = null, msg = "";
    if (u !== null && l !== null) {
      scope = C.deriveScope(u, l);
      if (scope === null) msg = "The lower end of the fusion must be below the upper end.";
    }
    $("scope-msg").textContent = msg;
    $("scope-msg").hidden = !msg;
    if (scope) {
      $("d-region").textContent = REGION[scope.region];
      $("d-levels").textContent = LEVELS[scope.levels];
      $("d-extent").textContent = V[u] + "–" + V[l] + ", " + scope.joints + (scope.joints === 1 ? " joint" : " joints");
      $("d-codes").textContent = scope.codes.join(", ");
    }
    $("derived").hidden = !scope;
    paint();

    var have = { age: ageOk, sex: sex !== "", upper: u !== null && (l === null || scope !== null),
                 lower: l !== null && (u === null || scope !== null), approach: appr !== "" };
    var n = Object.keys(have).filter(function (k) { return have[k]; }).length;
    document.querySelectorAll(".todo li").forEach(function (li) { li.classList.toggle("ok", have[li.dataset.k]); });
    $("prog-n").textContent = String(n);
    $("prog-bar").style.strokeDashoffset = String(RING * (1 - n / 5));
    $("prog-bar").classList.toggle("zero", n === 0);
    $("sec-patient").classList.toggle("done", have.age && have.sex);
    $("sec-fusion").classList.toggle("done", scope !== null);
    $("sec-approach").classList.toggle("done", have.approach);

    if (!(n === 5 && scope !== null)) {
      out.hidden = true; prompt.hidden = false; document.body.dataset.state = "incomplete";
      showMini();
      return;
    }
    var r = C.predict(P, { age: a, male: parseInt(sex, 10), region: scope.region, levels: scope.levels, approach: appr });
    $("r-point").textContent = fmt(r.point, 1);
    $("r-pi").textContent = fmt(r.pi80[0], 1) + "–" + fmt(r.pi80[1], 1);
    $("r-p6").textContent = fmt(r.pGe6 * 100, 0) + "%";
    $("p6-fill").style.width = (r.pGe6 * 100).toFixed(1) + "%";
    $("r-summary").textContent = (sex === "1" ? "Male" : "Female") + ", " + a + " years · " + V[u] + "–" + V[l] + " · " + APPROACH[appr];
    drawInterval(r);
    $("m-point").textContent = $("r-point").textContent;
    $("m-pi").textContent = $("r-pi").textContent;
    $("m-p6").textContent = $("r-p6").textContent;
    out.hidden = false; prompt.hidden = true; document.body.dataset.state = "complete";
    showMini();
  }

  /* Narrow screens: a bottom bar repeats the result while the result card is out of view. */
  var resultInView = true;
  function showMini() { $("mini").hidden = !(document.body.dataset.state === "complete" && !resultInView); }
  if ("IntersectionObserver" in window) {
    new IntersectionObserver(function (es) { resultInView = es[0].isIntersecting; showMini(); }, { threshold: 0.2 }).observe($("result"));
  }

  slider.value = String(Math.round((AMIN + AMAX) / 2));
  $("prog-bar").style.strokeDasharray = String(RING);
  slider.addEventListener("input", function () { age.value = slider.value; update(); });
  age.addEventListener("input", update);
  age.addEventListener("change", update);
  [upper, lower].forEach(function (s) { s.addEventListener("change", function () { pending = null; update(); }); });
  document.querySelectorAll('input[type="radio"]').forEach(function (r) { r.addEventListener("change", update); });
  update();
  document.body.dataset.ready = "1";
})();
