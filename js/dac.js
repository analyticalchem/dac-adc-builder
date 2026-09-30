/*
 * The weighted-resistor DAC, and the circuit the ADCs add around it
 * (pure functions, no DOM). Every output comes from the shared solver
 * (js/circuit.js), so the DAC and the comparator are the same op amp model.
 *
 *   Vref ─ switch A ─ 40R ─┐
 *        ─ switch B ─ 20R ─┤            (bit k gets 5R · 2^(n−1−k): A is the LSB)
 *        ─ switch C ─ 10R ─┼── S ──|−\── vDAC ──|+\ comparator
 *        ─ switch D ─  5R ─┘   Rf  |+/          |−/── vi (negative)
 *
 * There is no inverter. With Vref positive the DAC's output runs from 0 to −Vmax, which
 * suits a negative vi: vDAC goes to the comparator's +, vi to its −. For a positive vi the
 * page makes Vref negative (cfg.refSign = −1), so the output runs from 0 to +Vmax, and the
 * inputs swap (vi on +, vDAC on −). Either way the comparator is high while the guess has
 * not reached vi, so the gate is open while it is high.
 * A closed switch is a 1 (the bit at Vref, 5 V), an open one a 0 (no current).
 * The op amps run from ±(Vmax + 1 V) with 1 V of headroom, so their outputs reach ±Vmax,
 * the full scale: ±15 V at the start.
 */
(function (root) {
  'use strict';

  var CKT = root.Circuit;
  var R_UNIT = 10e3;          // R in the drawing, in ohms, for the current readouts
  var HEADROOM = 1, GAIN = 1e5;
  var LETTERS = 'ABCDEFGH';

  function defaults() {
    return { n: 4, vref: 5, refSign: 1, vmax: 15, rf: 8, tol: 0, seed: 1, code: 10, stage: 1, vi: 5.1, speed: 1 };
  }

  /** Vref's sign for converting vi: negative for a positive vi, so the DAC's output can reach it. */
  function refSignFor(vi) { return vi > 0 ? -1 : 1; }
  /** The reference as used (cfg.vref is its size, from the slider; cfg.refSign its sign). */
  function vrefOf(cfg) { return cfg.vref * (cfg.refSign || 1); }
  /** The sign of the DAC's output: opposite to Vref's (it is an inverting amplifier). */
  function outSign(cfg) { return -(cfg.refSign || 1); }

  /** The op amps' output limit follows the full scale, and their supply sits 1 V beyond it. */
  function limit(cfg) { return cfg.vmax; }
  function supply(cfg) { return cfg.vmax + HEADROOM; }

  /** Resistor for bit k (0 = LSB), in units of R: 5R for the MSB, doubling below it. */
  function weight(n, k) { return 5 * Math.pow(2, n - 1 - k); }

  /** Small repeatable pseudo-random numbers (mulberry32), so "new resistors" is reproducible. */
  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** Actual resistor values in ohms, each off by up to ±tol %. Index n is Rf. */
  function resistors(cfg) {
    var r = rng(cfg.seed * 7919 + cfg.n), out = [];
    for (var k = 0; k < cfg.n; k++) out.push(weight(cfg.n, k) * R_UNIT * (1 + cfg.tol / 100 * (2 * r() - 1)));
    out.push(cfg.rf * R_UNIT * (1 + cfg.tol / 100 * (2 * r() - 1)));
    return out;
  }

  function bits(code, n) {
    var b = [];
    for (var k = 0; k < n; k++) b.push((code >> k) & 1);
    return b;
  }

  function word(code, n) {
    var s = '';
    for (var k = n - 1; k >= 0; k--) s += (code >> k) & 1;
    return s;
  }

  /** The DAC alone, or with the comparator and the analog input vi (withAdc). */
  function netlist(cfg, code, withAdc, vi) {
    var res = resistors(cfg), b = bits(code, cfg.n), c = [];
    c.push({ id: 'Vref', type: 'V', a: 'ref', b: 'gnd', value: vrefOf(cfg) });
    for (var k = 0; k < cfg.n; k++) {
      c.push({ id: 'S' + k, type: 'SW', a: 'ref', b: 'x' + k, closed: !!b[k] });
      c.push({ id: 'R' + k, type: 'R', a: 'x' + k, b: 'n', value: res[k] });
    }
    c.push({ id: 'Rf', type: 'R', a: 'n', b: 'dac', value: res[cfg.n] });
    c.push({ id: 'U1', type: 'OPAMP', plus: 'gnd', minus: 'n', out: 'dac', gain: GAIN, vpos: supply(cfg), vneg: -supply(cfg), headroom: HEADROOM });
    if (withAdc) {
      // The comparator (open loop), wired so it is high while the guess has not reached vi.
      c.push({ id: 'Vi', type: 'V', a: 'vi', b: 'gnd', value: vi });
      c.push({
        id: 'U2', type: 'OPAMP', plus: dacOnPlus(cfg) ? 'dac' : 'vi', minus: dacOnPlus(cfg) ? 'vi' : 'dac', out: 'cmp',
        gain: GAIN, vpos: supply(cfg), vneg: -supply(cfg), headroom: HEADROOM
      });
    }
    return { components: c };
  }

  /** vDAC goes to the comparator's + while the DAC's output is negative, to its − while positive. */
  function dacOnPlus(cfg) { return outSign(cfg) < 0; }

  /**
   * Solve for one code: { vdac, currents: [A per bit], iSum } and, with the comparator,
   * cmp and high (true while the guess, vDAC, has not reached vi).
   */
  function evaluate(cfg, code, withAdc, vi) {
    var sol = CKT.solve(netlist(cfg, code, withAdc, vi));
    var cur = [];
    for (var k = 0; k < cfg.n; k++) cur.push(sol.i['R' + k] || 0);
    var out = { ok: sol.ok, vdac: sol.v.dac, currents: cur, iSum: cur.reduce(function (a, b) { return a + b; }, 0) };
    if (withAdc) {
      out.cmp = sol.v.cmp;
      out.high = sol.v.cmp > 0;
    }
    return out;
  }

  /** Ideal output for a code (exact weights, infinite gain, no limits). */
  function ideal(cfg, code) {
    var s = 0, b = bits(code, cfg.n);
    for (var k = 0; k < cfg.n; k++) if (b[k]) s += vrefOf(cfg) / weight(cfg.n, k);
    return -cfg.rf * s;
  }

  /** One LSB: the step between adjacent codes, Vref·Rf / R_LSB. */
  function lsb(cfg) { return cfg.vref * cfg.rf / weight(cfg.n, 0); }

  /** Rf (in units of R) that gives a chosen full-scale output. */
  function rfForFullScale(cfg, vmax) {
    return vmax * weight(cfg.n, 0) / (cfg.vref * (Math.pow(2, cfg.n) - 1));
  }

  /** The resolution (step size): ΔV = Vmax / (2^n − 1). */
  function resolution(vmax, n) { return vmax / (Math.pow(2, n) - 1); }

  root.DAC = {
    R_UNIT: R_UNIT, HEADROOM: HEADROOM, LETTERS: LETTERS, limit: limit, supply: supply,
    refSignFor: refSignFor, vrefOf: vrefOf, outSign: outSign, dacOnPlus: dacOnPlus,
    defaults: defaults, weight: weight, resistors: resistors, bits: bits, word: word,
    netlist: netlist, evaluate: evaluate, ideal: ideal, lsb: lsb, rfForFullScale: rfForFullScale, resolution: resolution
  };
})(window);
