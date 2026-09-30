/*
 * "ADC" block diagram (inline SVG, 660 × 270).
 * Stage 2 puts a comparator after the DAC and a clock, a gate and a counter before it
 * (the staircase ADC), with the comparator output running back to the gate; stage 3
 * swaps those for an oscillator and a successive-approximation register. There is no
 * inverter: the DAC's output has vi's sign (Vref is made negative for a positive vi), and
 * the comparator's inputs swap with it (vDAC on + for a negative vi, on − for a positive
 * one), so the comparator is high until the guess reaches vi. Live values are written
 * into the blocks; the same values are in the page's readouts and step log.
 */
(function (root) {
  'use strict';

  var S = root.Schem, P = root.Page;
  var MID = 140;

  function BlockDiagram(svg) {
    this.svg = svg;
  }

  function volts(v) { return P.fmt(v, 2) + P.NB + 'V'; }

  /**
   * info: { stage, word, vdac (the DAC output, with vi's sign), dacOnPlus (vDAC on the
   *   comparator's + input), vi, cmp, high, gateOpen, clocks, phase (register note), done }
   */
  BlockDiagram.prototype.render = function (info) {
    var svg = this.svg, st = info.stage;
    Array.prototype.slice.call(svg.childNodes).forEach(function (nd) {
      if (nd.nodeName !== 'title' && nd.nodeName !== 'desc') svg.removeChild(nd);
    });
    var g = S.group(svg, 'blocks');
    function arrowRight(x1, x2, y) {
      S.wire(g, [[x1, y], [x2 - 2, y]]);
      S.arrow(g, x2, y, 0, 8);
    }

    var x = 16, dacX, digitalRight;
    if (st === 2) {
      S.block(g, x, MID - 26, 76, 52, ['Clock']);
      S.text(g, x + 38, MID + 44, info.clocks + ' pulses', { anchor: 'middle', cls: 'sch-value' });
      arrowRight(x + 76, 124, MID);
      S.gate(g, 124, MID, 70, 56);
      S.text(g, 152, MID, 'Gate', { anchor: 'middle' });
      S.text(g, 152, MID + 46, info.gateOpen ? 'open' : 'closed', { anchor: 'middle', cls: 'sch-value' });
      arrowRight(194, 222, MID);
      S.block(g, 222, MID - 36, 112, 72, ['n-bit counter', info.word], { textCls: 'sch-strong' });
      // Reset switch to ground.
      S.wire(g, [[278, MID + 36], [278, MID + 72]]);
      S.switchH(g, 222, 278, MID + 72, false);
      S.ground(g, 222, MID + 72, { lead: 8 });
      S.text(g, 288, MID + 72, 'Reset', { cls: 'sch-small' });
      digitalRight = 334;
    } else {
      S.block(g, x, MID - 26, 100, 52, ['Oscillator']);
      arrowRight(x + 100, 142, MID);
      S.block(g, 142, MID - 40, 180, 80, ['Successive-approx.', 'register', info.word + (info.phase ? '  (' + info.phase + ')' : '')], { lineHeight: 20 });
      digitalRight = 322;
    }

    dacX = digitalRight + 30;
    arrowRight(digitalRight, dacX, MID);
    S.block(g, dacX, MID - 36, 100, 72, ['n-bit DAC', volts(info.vdac)]);

    // Comparator, straight from the DAC: vDAC on + and vi on − while the output is negative,
    // swapped while it is positive, so it is high until the guess reaches vi either way.
    var cx = dacX + 160;
    var pins = S.opamp(S.group(g), cx, MID + 90 * 0.26, 86, 90, { plusOnTop: info.dacOnPlus });
    S.wire(g, [[dacX + 100, MID], [cx, MID]]);
    S.text(g, dacX + 130, MID - 14, 'v_{DAC}', { anchor: 'middle', cls: 'sch-small' });
    var viPin = info.dacOnPlus ? pins.minus : pins.plus;
    S.wire(g, [viPin, [cx - 22, viPin[1]], [cx - 22, 236]]);
    S.terminal(g, cx - 22, 242);
    S.text(g, cx - 34, 250, 'v_i = ' + volts(info.vi), { anchor: 'end', cls: 'sch-strong' });
    var outX = pins.out[0];
    S.wire(g, [pins.out, [outX + 22, pins.out[1]]]);
    // The comparator's state and voltage (the old Results tile showed the voltage).
    S.text(g, cx + 43, MID + 90, (info.high ? 'output high, ' : 'output low, ') + P.fmtSigned(info.cmp, 1) + P.NB + 'V', { anchor: 'middle', cls: 'sch-value' });

    // Feedback from the comparator to the gate or the register, over the top.
    var back = st === 2 ? 159 : 232;
    S.wire(g, [[outX + 22, pins.out[1]], [outX + 22, 34], [back, 34], [back, st === 2 ? MID - 30 : MID - 42]]);
    S.arrow(g, back, st === 2 ? MID - 28 : MID - 40, Math.PI / 2, 8);
    S.text(g, (outX + 22 + back) / 2, 22, st === 2 ? 'high keeps the gate open' : 'high: keep the bit · low: drop it', { anchor: 'middle', cls: 'sch-small' });
  };

  root.BlockDiagram = BlockDiagram;
})(window);
