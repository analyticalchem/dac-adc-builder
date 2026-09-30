/*
 * The two ADCs built around the DAC (pure logic, no DOM). Each clock step solves
 * the whole circuit (DAC and comparator) with the shared solver, and the comparator's
 * output decides what happens next. The guess is vDAC, which has vi's sign (Vref is
 * made negative for a positive vi), so the wording below is by size: "reached vi" means
 * the guess is as far from 0 as vi. The comparator is high until then.
 *
 * Staircase ADC: the counter counts up while the comparator is high (the guess has not
 *   reached vi) and the gate passes clock pulses; when the guess reaches vi the
 *   comparator flips, the gate closes and the count is the answer: the first code that
 *   reaches vi.
 * Successive approximation: the register tries one bit per clock step, from the MSB
 *   down, and decides it on the same step from the comparator, as a real SAR does on
 *   each clock edge: start at 0 and guess half the range; too small, keep the bit and
 *   add half the previous step; too large, drop it and add half. Every step is a new
 *   guess (each trial has a different lowest bit set), n steps in all. The result, the
 *   largest code that falls short of vi, is the register after the last decision.
 * History entries: { step, phase (the bit tried, SAR only), code, word, vdac (the guess), cmp, high, text }
 */
(function (root) {
  'use strict';

  var DAC = root.DAC, P = root.Page;

  function volts(v) { return P.fmt(v, 2) + P.NB + 'V'; }

  function Converter(cfg, vi) {
    this.cfg = cfg;
    this.vi = vi;
  }

  Converter.prototype.eval = function (code) {
    return DAC.evaluate(this.cfg, code, true, this.vi);
  };

  Converter.prototype.push = function (phase, code, e, text) {
    this.history.push({
      step: this.history.length, phase: phase, code: code, word: DAC.word(code, this.cfg.n),
      vdac: e.vdac, cmp: e.cmp, high: e.high, text: text
    });
  };

  // --- staircase -------------------------------------------------------------------

  function Staircase(cfg, vi) {
    Converter.call(this, cfg, vi);
    this.kind = 'staircase';
    this.reset();
  }
  Staircase.prototype = Object.create(Converter.prototype);

  Staircase.prototype.reset = function () {
    this.code = 0;
    this.clocks = 0;
    this.done = false;
    this.over = false;
    this.history = [];
    var e = this.eval(0), w = DAC.word(0, this.cfg.n);
    this.push('', 0, e, 'Reset: the counter starts at ' + w + ' (' + volts(e.vdac) + ')');
    if (!e.high) {
      this.done = true;
      this.history[0].text += '. The guess already reaches v_i, so the gate is closed from the start';
    }
    this.gateOpen = !this.done;
  };

  Staircase.prototype.tick = function () {
    if (this.done) return false;
    var max = Math.pow(2, this.cfg.n) - 1;
    this.code++;
    this.clocks++;
    var e = this.eval(this.code), w = DAC.word(this.code, this.cfg.n), text;
    if (!e.high) {
      this.done = true;
      text = 'Count up to ' + w + ' (' + volts(e.vdac) + '), which reaches v_i: the comparator flips and the gate closes';
    } else if (this.code >= max) {
      this.done = true;
      this.over = true;
      text = 'Count up to ' + w + ' (' + volts(e.vdac) + '), still short of v_i: the counter is full, over range';
    } else {
      text = 'Count up to ' + w + ' (' + volts(e.vdac) + '), still short of v_i, so the gate stays open';
    }
    this.gateOpen = !this.done;
    this.push('', this.code, e, text);
    return true;
  };

  Staircase.prototype.result = function () { return this.code; };

  // --- successive approximation ----------------------------------------------------

  function SAR(cfg, vi) {
    Converter.call(this, cfg, vi);
    this.kind = 'sar';
    this.reset();
  }
  SAR.prototype = Object.create(Converter.prototype);

  SAR.prototype.reset = function () {
    this.reg = 0;
    this.bit = this.cfg.n - 1;
    this.done = false;
    this.clocks = 0;
    this.history = [];
    this.push('', 0, this.eval(0), 'Start at ' + DAC.word(0, this.cfg.n) + ' (0 V)');
  };

  /** One clock step: try the next bit down and decide it at once, so each step is a new guess. */
  SAR.prototype.tick = function () {
    if (this.done) return false;
    var n = this.cfg.n, letter = DAC.LETTERS[this.bit];
    this.clocks++;
    var trial = this.reg + Math.pow(2, this.bit), e = this.eval(trial);
    var text = (this.bit === n - 1 ? 'Guess half the range: try ' : 'Add half of the previous step: try ') +
      DAC.word(trial, n) + ' (' + volts(e.vdac) + ')';
    if (e.high) {
      this.reg = trial;
      text += ', which falls short of v_i: too small, keep ' + letter;
    } else {
      text += ', which reaches v_i: too large, drop ' + letter;
    }
    this.bit--;
    if (this.bit < 0) {
      this.done = true;
      text += '. All ' + n + ' bits decided: the result is ' + DAC.word(this.reg, n);
    }
    this.push(letter, trial, e, text);
    return true;
  };

  SAR.prototype.result = function () { return this.reg; };

  root.ADC = { Staircase: Staircase, SAR: SAR };
})(window);
