/* Shared script, Op Amp series v1.0.0 (op-amp-basics, dac-adc-builder).
 * Edit the copy in shared/ and run sync-shared.ps1.
 *
 * A small canvas line-chart used by every chart in the series. Colours and sizes
 * (fonts, line widths, markers, halo) come from the CSS tokens and are re-read in
 * refreshTheme(), so presentation mode enlarges them with no change here.
 *
 *   var chart = new Plot.Chart(canvas);
 *   chart.set({
 *     x: { min, max, title, fmt?, ticks?: [{ v, label }], grid?: true },
 *     y: { min, max, title, fmt? },            y2: optional right-hand axis, same shape
 *     xbands: [{ x0, x1, color, alpha?, label? }],   vertical washes
 *     hrefs:  [{ y, axis?, color?, dash?: 'dash'|'dot', label? }], horizontal reference lines
 *     vrefs:  [{ x, color?, dash?, label? }],
 *     series: [{ xs, ys, color, dash?: 'solid'|'dash'|'dot', width?: 'line'|'total',
 *                step?: true, axis?: 'y2', label?, markers?: 'circle'|'square'|'diamond' }],
 *     points: [{ x, y, axis?, shape?, filled?, color?, label? }]  current or reference points
 *   });
 * Colours are CSS custom-property names ('--series-a') or literal colours.
 */
(function (root) {
  'use strict';

  var FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
  var MINUS = '−';

  function cssVar(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }

  function readChrome() {
    return {
      surface: cssVar('--surface'),
      text: cssVar('--text-primary'),
      text2: cssVar('--text-secondary'),
      muted: cssVar('--text-muted'),
      grid: cssVar('--grid'),
      axis: cssVar('--axis'),
      fontSmall: parseFloat(cssVar('--chart-font-small')) || 11,
      font: parseFloat(cssVar('--chart-font')) || 12,
      line: parseFloat(cssVar('--chart-line')) || 2,
      lineTotal: parseFloat(cssVar('--chart-line-total')) || 2.5,
      marker: parseFloat(cssVar('--chart-marker')) || 5,
      halo: parseFloat(cssVar('--chart-halo')) || 4
    };
  }

  function setupCanvas(canvas) {
    var dpr = window.devicePixelRatio || 1;
    var W = canvas.clientWidth, H = canvas.clientHeight;
    if (!W || !H) return null;
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    var g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { g: g, W: W, H: H };
  }

  function withAlpha(col, a) {
    var m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(col);
    if (m) {
      var h = m[1];
      if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
      var n = parseInt(h, 16);
      return 'rgba(' + (n >> 16 & 255) + ',' + (n >> 8 & 255) + ',' + (n & 255) + ',' + a + ')';
    }
    m = /^rgba?\(([^)]+)\)$/.exec(col);
    if (m) {
      var p = m[1].split(',');
      return 'rgba(' + p[0] + ',' + p[1] + ',' + p[2] + ',' + a + ')';
    }
    return col;
  }

  function niceStep(range, target) {
    var raw = range / Math.max(1, target), p = Math.pow(10, Math.floor(Math.log10(raw)));
    var f = raw / p;
    return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p;
  }

  function fmtNum(v, d) {
    var s = Math.abs(v).toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d });
    if (v < 0 && Number(Math.abs(v).toFixed(d)) !== 0) s = MINUS + s;
    return s;
  }

  function tickDecimals(step) {
    return Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
  }

  /** Split 'V_{DAC}' or 'v_o' into plain and subscript runs. */
  function parseSub(str) {
    var out = [], re = /_\{([^}]*)\}|_(.)/g, last = 0, m;
    str = String(str);
    while ((m = re.exec(str))) {
      if (m.index > last) out.push({ t: str.slice(last, m.index), sub: false });
      out.push({ t: m[1] !== undefined ? m[1] : m[2], sub: true });
      last = re.lastIndex;
    }
    if (last < str.length) out.push({ t: str.slice(last), sub: false });
    return out;
  }

  var PX = /(\d+(?:\.\d+)?)px/;
  /** A subscript is 75 % of its text, but never smaller than the tick labels
      (--chart-font-small: 11 px, 15 px when presenting), the smallest drawn text allowed. */
  function subFont(font, C) {
    var min = (C && C.fontSmall) || 11;
    return font.replace(PX, function (a, n) { return Math.max(parseFloat(n) * 0.75, min).toFixed(1) + 'px'; });
  }

  /** Width of text that may contain subscripts, in the current font. */
  function textWidth(g, str, C) {
    if (String(str).indexOf('_') < 0) return g.measureText(str).width;
    var base = g.font, small = subFont(base, C), w = 0;
    parseSub(str).forEach(function (sg) {
      g.font = sg.sub ? small : base;
      w += g.measureText(sg.t).width;
    });
    g.font = base;
    return w;
  }

  function plain(g, t, x, y, C, halo) {
    if (halo) {
      g.save();
      g.strokeStyle = C.surface;
      g.lineWidth = C.halo;
      g.lineJoin = 'round';
      g.strokeText(t, x, y);
      g.restore();
    }
    g.fillText(t, x, y);
  }

  /** Text (with optional subscripts) and an optional surface-coloured halo. */
  function drawText(g, text, x, y, C, halo) {
    text = String(text);
    if (text.indexOf('_') < 0) { plain(g, text, x, y, C, halo); return; }
    var base = g.font, small = subFont(base, C), align = g.textAlign;
    var size = parseFloat((PX.exec(base) || [0, 12])[1]);
    var segs = parseSub(text), w = 0;
    segs.forEach(function (sg) {
      g.font = sg.sub ? small : base;
      sg.w = g.measureText(sg.t).width;
      w += sg.w;
    });
    var sx = align === 'center' ? x - w / 2 : (align === 'right' || align === 'end') ? x - w : x;
    g.textAlign = 'left';
    segs.forEach(function (sg) {
      g.font = sg.sub ? small : base;
      // A sign subscript drops less, so a minus cannot read as an underscore.
      var drop = sg.sub ? (sg.t === '+' || sg.t === MINUS ? 0.1 : 0.28) : 0;
      plain(g, sg.t, sx, y + size * drop, C, halo);
      sx += sg.w;
    });
    g.font = base;
    g.textAlign = align;
  }

  /** Text with a surface-coloured halo so it stays legible over lines. */
  function haloText(g, text, x, y, C) {
    drawText(g, text, x, y, C, true);
  }

  function markerPath(g, shape, x, y, r) {
    g.beginPath();
    if (shape === 'diamond') {
      var d = r * 1.3;
      g.moveTo(x, y - d); g.lineTo(x + d, y); g.lineTo(x, y + d); g.lineTo(x - d, y); g.closePath();
    } else if (shape === 'square') {
      g.rect(x - r * 0.9, y - r * 0.9, r * 1.8, r * 1.8);
    } else if (shape === 'triangle') {
      g.moveTo(x, y - r * 1.2); g.lineTo(x + r * 1.1, y + r * 0.8); g.lineTo(x - r * 1.1, y + r * 0.8); g.closePath();
    } else {
      g.arc(x, y, r, 0, Math.PI * 2);
    }
  }

  function Chart(canvas) {
    this.canvas = canvas;
    this.spec = null;
    this.C = readChrome();
    this.cache = {};
  }

  Chart.prototype.col = function (name) {
    if (!name) return this.C.text;
    if (name.charAt(0) !== '-') return name;
    if (!(name in this.cache)) this.cache[name] = cssVar(name);
    return this.cache[name];
  };

  Chart.prototype.refreshTheme = function () {
    this.C = readChrome();
    this.cache = {};
    this.draw();
  };

  Chart.prototype.resize = function () {
    var s = setupCanvas(this.canvas);
    if (!s) return;
    this.g = s.g;
    this.W = s.W;
    this.H = s.H;
    this.draw();
  };

  Chart.prototype.set = function (spec) {
    this.spec = spec;
    this.draw();
  };

  Chart.prototype.draw = function () {
    var sp = this.spec, g = this.g, self = this;
    if (!sp || !g) return;
    var C = this.C, W = this.W, H = this.H, s = C.font / 12;
    var hasY2 = !!sp.y2;
    // Margins grow with the chart font so labels still fit when presenting.
    var m = {
      l: Math.round((sp.marginLeft || 54) * s),
      r: Math.round(((W < 420 ? 36 : 46) + (hasY2 ? 48 : 0)) * s),
      t: Math.round((sp.marginTop || 16) * s),
      b: Math.round(44 * s)
    };
    var left = m.l, right = W - m.r, top = m.t, bot = H - m.b;
    if (right - left < 40 || bot - top < 40) return;
    this.box = { left: left, right: right, top: top, bot: bot };
    var X = sp.x, Y = sp.y, Y2 = sp.y2;
    function px(v) { return left + (v - X.min) / (X.max - X.min) * (right - left); }
    function pyA(ax) {
      return function (v) { return bot - (v - ax.min) / (ax.max - ax.min) * (bot - top); };
    }
    var py = pyA(Y), py2 = hasY2 ? pyA(Y2) : py;
    this.px = px;
    this.py = py;
    var fontSmall = C.fontSmall + 'px ' + FONT, font = C.font + 'px ' + FONT, tick = 4 * s;
    var DASH = { dash: [7 * s, 5 * s], dot: [1.5 * s, 4 * s] };

    g.clearRect(0, 0, W, H);

    // Washes behind everything.
    (sp.xbands || []).forEach(function (b) {
      var xa = Math.max(left, px(b.x0)), xb = Math.min(right, px(b.x1));
      if (xb <= xa) return;
      var c = self.col(b.color || '--accent');
      g.fillStyle = withAlpha(c, b.alpha || 0.13);
      g.fillRect(xa, top, xb - xa, bot - top);
      if (b.label) {
        g.font = fontSmall;
        g.fillStyle = C.text2;
        g.textAlign = 'center';
        g.textBaseline = 'top';
        var tw = textWidth(g, b.label, C);
        if (tw < xb - xa + 40) haloText(g, b.label, Math.max(left + tw / 2 + 2, Math.min(right - tw / 2 - 2, (xa + xb) / 2)), top + 4 * s, C);
      }
    });

    // Grid and y ticks.
    var yStep = Y.step || niceStep(Y.max - Y.min, Math.max(3, Math.round((bot - top) / (46 * s))));
    var yd = tickDecimals(yStep);
    g.lineWidth = 1;
    g.font = fontSmall;
    g.textAlign = 'right';
    g.textBaseline = 'middle';
    var v0 = Math.ceil(Y.min / yStep - 1e-9) * yStep;
    for (var yv = v0; yv <= Y.max + yStep * 1e-6; yv += yStep) {
      var gy = Math.round(py(yv)) + 0.5;
      g.strokeStyle = Math.abs(yv) < yStep * 1e-6 ? C.axis : C.grid;
      g.beginPath();
      g.moveTo(left, gy);
      g.lineTo(right, gy);
      g.stroke();
      g.fillStyle = C.muted;
      g.fillText(Y.fmt ? Y.fmt(yv) : fmtNum(yv, yd), left - 6 * s, gy);
    }

    if (hasY2) {
      var y2Step = Y2.step || niceStep(Y2.max - Y2.min, Math.max(3, Math.round((bot - top) / (46 * s))));
      var y2d = tickDecimals(y2Step);
      g.textAlign = 'left';
      var w0 = Math.ceil(Y2.min / y2Step - 1e-9) * y2Step;
      for (var y2v = w0; y2v <= Y2.max + y2Step * 1e-6; y2v += y2Step) {
        var gy2 = Math.round(py2(y2v)) + 0.5;
        g.strokeStyle = C.axis;
        g.beginPath();
        g.moveTo(right, gy2);
        g.lineTo(right + tick, gy2);
        g.stroke();
        g.fillStyle = C.muted;
        g.fillText(Y2.fmt ? Y2.fmt(y2v) : fmtNum(y2v, y2d), right + 6 * s, gy2);
      }
    }

    // X ticks (explicit list or nice steps), optional vertical grid.
    var xt = [];
    if (X.ticks) {
      xt = X.ticks;
    } else {
      var xStep = X.step || niceStep(X.max - X.min, Math.max(2, Math.round((right - left) / (80 * s))));
      var xd = tickDecimals(xStep);
      var x0 = Math.ceil(X.min / xStep - 1e-9) * xStep;
      for (var xv = x0; xv <= X.max + xStep * 1e-6; xv += xStep) {
        xt.push({ v: xv, label: X.fmt ? X.fmt(xv) : fmtNum(xv, xd) });
      }
    }
    g.textAlign = 'center';
    g.textBaseline = 'top';
    xt.forEach(function (t) {
      var tx = Math.round(px(t.v)) + 0.5;
      if (tx < left - 1 || tx > right + 1) return;
      if (X.grid) {
        g.strokeStyle = C.grid;
        g.beginPath();
        g.moveTo(tx, top);
        g.lineTo(tx, bot);
        g.stroke();
      }
      g.strokeStyle = C.axis;
      g.beginPath();
      g.moveTo(tx, bot);
      g.lineTo(tx, bot + tick);
      g.stroke();
      if (t.label) {
        g.fillStyle = C.muted;
        g.fillText(t.label, tx, bot + 6 * s);
      }
    });

    // Axis lines.
    g.strokeStyle = C.axis;
    g.beginPath();
    g.moveTo(left + 0.5, top);
    g.lineTo(left + 0.5, bot);
    g.moveTo(left, Math.round(bot) + 0.5);
    g.lineTo(right, Math.round(bot) + 0.5);
    if (hasY2) {
      g.moveTo(Math.round(right) + 0.5, top);
      g.lineTo(Math.round(right) + 0.5, bot);
    }
    g.stroke();

    // Axis titles.
    g.fillStyle = C.text2;
    g.font = font;
    g.textAlign = 'center';
    g.textBaseline = 'bottom';
    if (X.title) drawText(g, X.title, (left + right) / 2, H - 2 - C.font * 0.2, C, false);
    if (Y.title) {
      g.save();
      g.translate(C.font * 0.9, (top + bot) / 2);
      g.rotate(-Math.PI / 2);
      g.textBaseline = 'middle';
      drawText(g, Y.title, 0, 0, C, false);
      g.restore();
    }
    if (hasY2 && Y2.title) {
      g.save();
      g.translate(W - C.font * 0.9, (top + bot) / 2);
      g.rotate(Math.PI / 2);
      g.textBaseline = 'middle';
      drawText(g, Y2.title, 0, 0, C, false);
      g.restore();
    }

    // Everything data-like is clipped to the plot box.
    g.save();
    g.beginPath();
    g.rect(left - 1, top - 1, right - left + 2, bot - top + 2);
    g.clip();

    (sp.vrefs || []).forEach(function (r) {
      if (r.x < X.min || r.x > X.max) return;
      var rx = Math.round(px(r.x)) + 0.5;
      g.strokeStyle = self.col(r.color || '--text-secondary');
      g.lineWidth = Math.max(1, C.line * 0.6);
      g.setLineDash(DASH[r.dash || 'dash'] || []);
      g.beginPath();
      g.moveTo(rx, top);
      g.lineTo(rx, bot);
      g.stroke();
      g.setLineDash([]);
    });

    var hrefLabels = [];
    (sp.hrefs || []).forEach(function (r) {
      var ax = r.axis === 'y2' ? Y2 : Y, f = r.axis === 'y2' ? py2 : py;
      if (r.y < ax.min || r.y > ax.max) return;
      var ry = Math.round(f(r.y)) + 0.5;
      g.strokeStyle = self.col(r.color || '--text-secondary');
      g.lineWidth = Math.max(1, C.line * 0.6);
      g.setLineDash(DASH[r.dash || 'dash'] || []);
      g.beginPath();
      g.moveTo(left, ry);
      g.lineTo(right, ry);
      g.stroke();
      g.setLineDash([]);
      if (r.label) hrefLabels.push({ text: r.label, y: ry, below: !!r.below });
    });

    (sp.series || []).forEach(function (se) {
      var xs = se.xs, ys = se.ys, n = Math.min(xs.length, ys.length);
      if (!n) return;
      var f = se.axis === 'y2' ? py2 : py;
      g.strokeStyle = self.col(se.color);
      g.lineWidth = se.width === 'total' ? C.lineTotal : (typeof se.width === 'number' ? se.width * s : C.line);
      g.lineJoin = 'round';
      g.lineCap = se.dash === 'dot' ? 'round' : (se.dash === 'dash' ? 'butt' : 'round');
      g.setLineDash(DASH[se.dash] || []);
      g.beginPath();
      var started = false, lastY = 0;
      for (var i = 0; i < n; i++) {
        var yy = ys[i];
        if (yy === null || yy === undefined || !isFinite(yy)) { started = false; continue; }
        var sx = px(xs[i]), sy = f(yy);
        if (!started) { g.moveTo(sx, sy); started = true; }
        else if (se.step) { g.lineTo(sx, lastY); g.lineTo(sx, sy); }
        else g.lineTo(sx, sy);
        lastY = sy;
      }
      if (se.step && se.stepEnd !== undefined && started) g.lineTo(px(se.stepEnd), lastY);
      g.stroke();
      g.setLineDash([]);
      if (se.markers) {
        var mr = C.marker * 0.8;
        for (var k = 0; k < n; k++) {
          if (!isFinite(ys[k])) continue;
          markerPath(g, se.markers, px(xs[k]), f(ys[k]), mr);
          g.fillStyle = se.hollow ? C.surface : self.col(se.color);
          g.fill();
          if (se.hollow) { g.lineWidth = Math.max(1.5, C.line * 0.75); g.stroke(); }
        }
      }
    });
    g.restore();

    // Reference-line labels at the left, inside the plot.
    g.font = fontSmall;
    g.fillStyle = C.text2;
    g.textAlign = 'left';
    hrefLabels.forEach(function (lb) {
      g.textBaseline = lb.below ? 'top' : 'bottom';
      haloText(g, lb.text, left + 5 * s, lb.below ? lb.y + 3 * s : lb.y - 3 * s, C);
    });

    // Points: filled for the current state, hollow for references; arrows when off scale.
    g.font = '600 ' + font;
    (sp.points || []).forEach(function (p) {
      var ax = p.axis === 'y2' ? Y2 : Y, f = p.axis === 'y2' ? py2 : py;
      var cx = px(Math.max(X.min, Math.min(X.max, p.x)));
      var offY = p.y > ax.max ? 1 : (p.y < ax.min ? -1 : 0);
      var offX = p.x > X.max ? 1 : (p.x < X.min ? -1 : 0);
      var cy = offY > 0 ? top + C.marker * 1.6 : (offY < 0 ? bot - C.marker * 1.6 : f(p.y));
      var r = C.marker, c = self.col(p.color || '--text-primary');
      g.fillStyle = C.surface;
      g.beginPath();
      g.arc(cx, cy, r + 2, 0, Math.PI * 2);
      g.fill();
      if (offY || offX) {
        // An arrow pointing at where the point would be.
        var ang = offY > 0 ? -Math.PI / 2 : offY < 0 ? Math.PI / 2 : (offX > 0 ? 0 : Math.PI);
        if (offY && offX) ang = Math.atan2(-offY, offX);
        g.save();
        g.translate(cx, cy);
        g.rotate(ang);
        g.beginPath();
        g.moveTo(r * 1.5, 0);
        g.lineTo(-r * 0.9, r * 1.1);
        g.lineTo(-r * 0.9, -r * 1.1);
        g.closePath();
        g.fillStyle = c;
        g.fill();
        g.restore();
      } else {
        markerPath(g, p.shape || 'circle', cx, cy, r);
        if (p.filled === false) {
          g.fillStyle = C.surface;
          g.fill();
          g.strokeStyle = c;
          g.lineWidth = C.line;
          g.stroke();
        } else {
          g.fillStyle = c;
          g.fill();
        }
      }
      if (p.label) {
        g.fillStyle = C.text;
        var tw = textWidth(g, p.label, C);
        var lx = cx + r + 6 * s, align = 'left';
        if (lx + tw > right - 2) { lx = cx - r - 6 * s; align = 'right'; }
        g.textAlign = align;
        g.textBaseline = cy < top + C.font * 1.5 ? 'top' : 'bottom';
        haloText(g, p.label, lx, g.textBaseline === 'top' ? cy + 2 : cy - 2, C);
      }
    });

    // Direct labels at each series' last in-range point, pushed apart vertically.
    var labels = [];
    (sp.series || []).forEach(function (se) {
      if (!se.label) return;
      var f = se.axis === 'y2' ? py2 : py;
      for (var i = Math.min(se.xs.length, se.ys.length) - 1; i >= 0; i--) {
        if (isFinite(se.ys[i]) && se.xs[i] <= X.max) {
          labels.push({ text: se.label, y: Math.max(top, Math.min(bot, f(se.ys[i]))), color: C.text2 });
          break;
        }
      }
    });
    if (labels.length) {
      labels.sort(function (a, b) { return a.y - b.y; });
      var gap = C.font + 2;
      for (var i = 1; i < labels.length; i++) {
        if (labels[i].y - labels[i - 1].y < gap) labels[i].y = labels[i - 1].y + gap;
      }
      var overflow = labels[labels.length - 1].y - bot;
      if (overflow > 0) labels.forEach(function (lb) { lb.y -= overflow; });
      g.font = font;
      g.textBaseline = 'middle';
      g.fillStyle = C.text2;
      var inside = hasY2;
      g.textAlign = inside ? 'right' : 'left';
      labels.forEach(function (lb) {
        haloText(g, lb.text, inside ? right - 4 * s : right + 6 * s, lb.y, C);
      });
    }
  };

  root.Plot = {
    Chart: Chart, niceStep: niceStep, withAlpha: withAlpha, readChrome: readChrome,
    haloText: haloText, drawText: drawText, textWidth: textWidth, cssVar: cssVar, FONT: FONT
  };
})(window);
