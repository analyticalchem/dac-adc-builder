/*
 * Weighted-resistor DAC schematic (inline SVG), for n bits:
 * Vref feeds one switch and resistor per bit (A, the LSB, at the top with the
 * largest resistor), the resistors meet at the summing point S, and Rf closes the
 * loop around an inverting op amp, whose supply pins show where the full scale comes in:
 * ±(Vmax + 1 V), so its output reaches ±Vmax. Clicking a switch toggles its bit (the bit
 * tick boxes are the keyboard route). The drawing's height grows with n.
 */
(function (root) {
  'use strict';

  var S = root.Schem, P = root.Page, D = root.DAC;
  var BUS_L = 90, BUS_R = 370, ROW0 = 92, ROW_H = 64, OA_X = 470, OA_W = 120, OA_H = 120, OUT_X = 640, OUT_T = 690;

  function DacSchematic(svg, handlers) {
    this.svg = svg;
    this.handlers = handlers || {};
  }

  function rText(mult) {
    return (Math.abs(mult - Math.round(mult)) < 1e-9 ? P.fmt(mult, 0) : P.fmt(mult, 2)) + 'R';
  }

  /**
   * cfg: DAC settings; info: { code, vdac, currents, locked (bits set by a counter),
   *   hl (bit index or null) }
   */
  DacSchematic.prototype.render = function (cfg, info) {
    var svg = this.svg, self = this, n = cfg.n;
    Array.prototype.slice.call(svg.childNodes).forEach(function (nd) {
      if (nd.nodeName !== 'title' && nd.nodeName !== 'desc') svg.removeChild(nd);
    });
    var rows = [];
    for (var j = 0; j < n; j++) rows.push(ROW0 + j * ROW_H);
    var yMid = (rows[0] + rows[n - 1]) / 2;
    var oaY = yMid + OA_H * 0.26, fbY = ROW0 - 46;
    // Room for the two supply-pin label lines under the op amp. Drawn text is held at a readable
    // screen size (--sch-u, set by Schem.fit), so the line gap grows when the drawing is small.
    var fs = Math.max(13, 12 * (svg._schU || 1)), gap = Math.max(18, fs * 1.3);
    var H = Math.max(rows[n - 1] + 44, oaY + 80 + gap + fs * 0.6 + 6);
    svg.setAttribute('viewBox', '0 0 720 ' + Math.round(H));
    var g0 = S.group(svg, 'dac');
    var bits = D.bits(info.code, n);

    // Vref and the left bus.
    S.terminal(g0, 34, yMid);
    S.text(g0, 34, yMid - 22, 'V_{ref}', { anchor: 'middle', cls: 'sch-strong' });
    S.text(g0, 34, yMid + 24, P.fmt(D.vrefOf(cfg), 1) + P.NB + 'V', { anchor: 'middle', cls: 'sch-value' });
    S.wire(g0, [[40, yMid], [BUS_L, yMid]]);
    S.wire(g0, [[BUS_L, rows[0]], [BUS_L, rows[n - 1]]]);
    S.wire(g0, [[BUS_R, rows[0]], [BUS_R, rows[n - 1]]]);

    rows.forEach(function (y, k) {
      var on = !!bits[k], letter = D.LETTERS[k];
      var gp = S.group(g0, (info.locked ? '' : 'clickable ') + 'bit' + (info.hl === k ? ' is-hl' : ''), { 'data-bit': k });
      S.hit(gp, 100, y - 22, 240, 44);
      S.switchH(gp, BUS_L, 210, y, on);
      // Below the switch, so the open blade never crosses it.
      S.text(gp, 150, y + 20, letter + ' = ' + (on ? '1' : '0'), { anchor: 'middle', cls: 'sch-strong' });
      S.resistor(gp, 210, y, BUS_R - 30, y, { len: 50 });
      S.wire(gp, [[BUS_R - 30, y], [BUS_R, y]]);
      S.text(gp, 280, y - 18, rText(D.weight(n, k)), { anchor: 'middle' });
      S.text(gp, 280, y + 19, on ? P.fmtSI(info.currents[k], 'A', 3) : 'no current', { anchor: 'middle', cls: 'sch-value' });
      if (y !== yMid) {
        S.dot(g0, BUS_L, y);
        S.dot(g0, BUS_R, y);
      }
      if (!info.locked) {
        gp.addEventListener('click', function () { if (self.handlers.onBit) self.handlers.onBit(k); });
      }
      gp.addEventListener('pointerenter', function () { if (self.handlers.onHover) self.handlers.onHover(k); });
      gp.addEventListener('pointerleave', function () { if (self.handlers.onHover) self.handlers.onHover(null); });
    });
    if (n % 2 === 1) { S.dot(g0, BUS_L, yMid); S.dot(g0, BUS_R, yMid); }

    // Summing point, op amp and feedback resistor.
    var pins = S.opamp(S.group(g0), OA_X, oaY, OA_W, OA_H);
    S.wire(g0, [[BUS_R, yMid], pins.minus]);
    S.dot(g0, 420, yMid);
    S.text(g0, 428, yMid - 14, 'S', { cls: 'sch-strong' });
    S.wire(g0, [[420, yMid], [420, fbY], [480, fbY]]);
    S.resistor(g0, 480, fbY, 600, fbY, { len: 56 });
    S.wire(g0, [[600, fbY], [OUT_X, fbY], [OUT_X, oaY]]);
    S.text(g0, 540, fbY - 20, 'R_f = ' + rText(cfg.rf), { anchor: 'middle' });
    S.wire(g0, [pins.plus, [OA_X - 24, pins.plus[1]], [OA_X - 24, pins.plus[1] + 8]]);
    S.ground(g0, OA_X - 24, pins.plus[1] + 8, { lead: 0 });

    S.wire(g0, [pins.out, [OUT_T - 6, oaY]]);
    S.dot(g0, OUT_X, oaY);
    S.terminal(g0, OUT_T, oaY);
    S.text(g0, OUT_T, oaY - 24, 'v_{DAC}', { anchor: 'middle', cls: 'sch-strong' });
    S.text(g0, OUT_T, oaY + 26, P.fmtSigned(info.vdac, 2) + P.NB + 'V', { anchor: 'middle' });

    // Supply pins (dashed, as on the op amp symbol): this is where the full scale is applied.
    // The op amp runs from ±(Vmax + 1 V), so its output reaches ±Vmax. The pins leave the
    // triangle 20 units in from its left edge; the labels sit to their right, clear of the
    // feedback wire at OUT_X. Above the op amp there is room for one line (the feedback
    // resistor is close with few bits), so the supply's value goes under the lower pin.
    var px = OA_X + 20, topY = oaY - OA_H / 2 + (px - OA_X) / OA_W * (OA_H / 2), botY = 2 * oaY - topY;
    var sup = S.group(g0, 'supply');
    S.wire(sup, [[px, topY], [px, topY - 28]], 'sch-dash');
    S.dot(sup, px, topY - 30, 4.5);
    S.text(sup, px + 10, topY - 30, '+(V_{max} + 1 V)', { cls: 'sch-value' });
    S.wire(sup, [[px, botY], [px, botY + 28]], 'sch-dash');
    S.dot(sup, px, botY + 30, 4.5);
    S.text(sup, px + 10, botY + 30, '−(V_{max} + 1 V)', { cls: 'sch-value' });
    S.text(sup, px + 10, botY + 30 + gap, 'supply ±' + P.fmt(D.supply(cfg), 1) + P.NB + 'V', { cls: 'sch-value' });
  };

  /** Highlight one bit's branch (or none) without rebuilding the drawing under the pointer. */
  DacSchematic.prototype.setHighlight = function (k) {
    Array.prototype.forEach.call(this.svg.querySelectorAll('g.bit'), function (gp) {
      gp.classList.toggle('is-hl', k !== null && k !== undefined && +gp.getAttribute('data-bit') === k);
    });
  };

  root.DacSchematic = DacSchematic;
})(window);
