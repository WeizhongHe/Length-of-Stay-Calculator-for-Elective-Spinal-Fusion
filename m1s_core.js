/*
 * M1s research calculator — computation core (no I/O, no network).
 * Works in the browser (window.M1SCore) and in Node (module.exports) so the same code can be tested.
 * Model parameters are loaded separately from m1s_params.js, generated from the frozen M1s.json.
 */
(function (root) {
  "use strict";

  var VERTEBRAE = ["Occiput", "C1", "C2", "C3", "C4", "C5", "C6", "C7",
    "T1", "T2", "T3", "T4", "T5", "T6", "T7", "T8", "T9", "T10", "T11", "T12",
    "L1", "L2", "L3", "L4", "L5", "S1"];

  // Joint i connects VERTEBRAE[i] and VERTEBRAE[i + 1]; ICD-10-PCS groups its fusion codes as follows.
  function jointGroup(i) {
    var a = VERTEBRAE[i], b = VERTEBRAE[i + 1];
    if (a === "Occiput") return "OC";             // 0RG0 occipital-cervical joint
    if (a === "C7") return "CT";                  // 0RG4 cervicothoracic joint
    if (a === "T12") return "TL";                 // 0RGA thoracolumbar joint
    if (a === "L5") return "LS";                  // 0SG3 lumbosacral joint
    if (a[0] === "C" && b[0] === "C") return "C"; // 0RG1 / 0RG2
    if (a[0] === "T" && b[0] === "T") return "T"; // 0RG6 / 0RG7 / 0RG8
    if (a[0] === "L" && b[0] === "L") return "L"; // 0SG0 / 0SG1
    throw new Error("unmapped joint " + a + "-" + b);
  }

  function groupCode(group, n) {
    switch (group) {
      case "OC": return "0RG0";
      case "C": return n === 1 ? "0RG1" : "0RG2";
      case "CT": return "0RG4";
      case "T": return n === 1 ? "0RG6" : (n <= 7 ? "0RG7" : "0RG8");
      case "TL": return "0RGA";
      case "L": return n === 1 ? "0SG0" : "0SG1";
      case "LS": return "0SG3";
    }
    throw new Error("unknown group " + group);
  }

  // Same constants as scripts/spine_los_extract_20261205.py (LEVEL_LB and region sets).
  var LEVEL_LB = { "0RG0": 1, "0RG1": 1, "0RG2": 2, "0RG4": 1, "0RG6": 1, "0RG7": 2, "0RG8": 8, "0RGA": 1, "0SG0": 1, "0SG1": 2, "0SG3": 1 };
  var CERV = ["0RG0", "0RG1", "0RG2", "0RG4"], THOR = ["0RG6", "0RG7", "0RG8", "0RGA"], LUMB = ["0SG0", "0SG1", "0SG3"];

  /* upper, lower: indices into VERTEBRAE (upper above lower). Returns the model's region and levels. */
  function deriveScope(upper, lower) {
    if (!(Number.isInteger(upper) && Number.isInteger(lower)) || upper < 0 || lower >= VERTEBRAE.length || lower <= upper) {
      return null;
    }
    var counts = {}, order = [];
    for (var i = upper; i < lower; i++) {
      var g = jointGroup(i);
      if (!(g in counts)) { counts[g] = 0; order.push(g); }
      counts[g] += 1;
    }
    var codes = order.map(function (g) { return groupCode(g, counts[g]); });
    var has = function (set) { return codes.some(function (c) { return set.indexOf(c) >= 0; }); };
    var cerv = has(CERV), thor = has(THOR), lumb = has(LUMB);
    var nreg = (cerv ? 1 : 0) + (thor ? 1 : 0) + (lumb ? 1 : 0);
    var region = nreg > 1 ? "thor_multi" : (cerv ? "cervical" : (lumb ? "lumbosacral" : "thor_multi"));
    var lb = codes.reduce(function (s, c) { return s + LEVEL_LB[c]; }, 0);
    var levels = lb === 1 ? "1" : (lb === 2 ? "2" : "3+");
    return { joints: lower - upper, codes: codes, region: region, levels: levels, lowerBound: lb };
  }

  function rcsTerm(x, k) {
    var t1 = k[0], t2 = k[1], t3 = k[2];
    var p = function (u) { return u > 0 ? u * u * u : 0; };
    return (p(x - t1) - p(x - t2) * (t3 - t1) / (t3 - t2) + p(x - t3) * (t2 - t1) / (t3 - t2)) / ((t3 - t1) * (t3 - t1));
  }

  /* x: {age, male (0/1), region, levels, approach}; P: parameters from M1s.json. */
  function linearPredictor(P, x) {
    var lp = P.beta[0];
    for (var j = 0; j < P.names.length; j++) {
      var name = P.names[j], v;
      if (name === "age") v = x.age;
      else if (name === "age'") v = rcsTerm(x.age, P.knots.age);
      else if (name === "male") v = x.male;
      else {
        var parts = name.split("=");
        if (parts.length !== 2 || !(parts[0] in x)) throw new Error("unsupported term " + name);
        v = x[parts[0]] === parts[1] ? 1 : 0;
      }
      lp += P.beta[j + 1] * v;
    }
    return lp;
  }

  // numpy.interp semantics (xp increasing); values outside the range take the end values.
  function interp(x, xp, fp, left, right) {
    var n = xp.length;
    if (x < xp[0]) return left;
    if (x > xp[n - 1]) return right;
    if (x === xp[n - 1]) return fp[n - 1];
    var lo = 0, hi = n - 1;
    while (hi - lo > 1) { var mid = (lo + hi) >> 1; if (xp[mid] <= x) lo = mid; else hi = mid; }
    var slope = (fp[lo + 1] - fp[lo]) / (xp[lo + 1] - xp[lo]); // same operation order as numpy's arr_interp
    return slope * (x - xp[lo]) + fp[lo];
  }

  function predict(P, x) {
    var lp = linearPredictor(P, x);
    var F = interp(Math.log(6) - lp, P.resid_q, P.q_levels, 0.0, 1.0);
    var pge6 = Math.min(Math.max(1 - F, 0), 1);
    return {
      lp: lp,
      point: Math.exp(lp),
      pi80: [Math.exp(lp - P.z80 * P.sd), Math.exp(lp + P.z80 * P.sd)],
      pGe6: pge6
    };
  }

  var api = { VERTEBRAE: VERTEBRAE, deriveScope: deriveScope, rcsTerm: rcsTerm, linearPredictor: linearPredictor, interp: interp, predict: predict };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.M1SCore = api;
})(typeof window !== "undefined" ? window : this);
