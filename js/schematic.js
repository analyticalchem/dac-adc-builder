/* Shared script, Op Amp series v1.0.0 (op-amp-basics, dac-adc-builder).
 * Edit the copy in shared/ and run sync-shared.ps1.
 *
 * Builders for circuit drawings in inline SVG: wires, junction dots, terminals,
 * resistors, capacitors, ground, switches, sources, the op amp symbol, and blocks
 * for block diagrams. Everything is styled by the .schem rules in styles.css
 * (colours from tokens, constant screen-width strokes), so drawings follow the
 * theme and presentation mode without any colour in this file. Exposes window.Schem.
 */
(function (root) {
  'use strict';

  var NS = 'http://www.w3.org/2000/svg';

  function el(tag, attrs, parent) {
    var e = document.createElementNS(NS, tag);
    if (attrs) {
      for (var k in attrs) {
        if (attrs[k] !== null && attrs[k] !== undefined) e.setAttribute(k, attrs[k]);
      }
    }
    if (parent) parent.appendChild(e);
    return e;
  }

  function clear(node) {
    while (node.firstChild) node.removeChild(node.firstChild);
  }

  function group(parent, cls, attrs) {
    attrs = attrs || {};
    if (cls) attrs['class'] = cls;
    return el('g', attrs, parent);
  }

  function pathD(pts) {
    var d = 'M' + pts[0][0] + ' ' + pts[0][1];
    for (var i = 1; i < pts.length; i++) d += ' L' + pts[i][0] + ' ' + pts[i][1];
    return d;
  }

  function wire(parent, pts, cls) {
    return el('path', { d: pathD(pts), 'class': 'sch-wire' + (cls ? ' ' + cls : '') }, parent);
  }

  function part(parent, d, cls) {
    return el('path', { d: d, 'class': 'sch-part' + (cls ? ' ' + cls : '') }, parent);
  }

  function dot(parent, x, y, r) {
    return el('circle', { cx: x, cy: y, r: r || 4, 'class': 'sch-dot' }, parent);
  }

  function terminal(parent, x, y, r) {
    return el('circle', { cx: x, cy: y, r: r || 5.5, 'class': 'sch-term' }, parent);
  }

  /**
   * Text with simple subscripts: 'R_f', 'V_{DAC}', 'v_o'. A subscript is 75 % size and
   * drops by 0.3 of its own size (a + or − subscript by less); the following text
   * rises back to the baseline. fitSubs() then holds the subscript at a readable screen
   * size. Unchanged strings are skipped, so callers may set text every frame.
   */
  function setText(t, str) {
    str = String(str);
    if (t._text === str) return t;
    t._text = str;
    clear(t);
    var re = /_\{([^}]*)\}|_(.)/g, last = 0, m, rise = null;
    function span(s, isSub) {
      if (!s) return;
      var ts = el('tspan', null, t);
      if (isSub) {
        // A sign subscript drops less, so a minus cannot read as an underscore.
        var sign = s === '+' || s === '−';
        ts.setAttribute('class', sign ? 'sch-sub sch-sgn' : 'sch-sub');
        ts.setAttribute('font-size', '75%');
        ts.setAttribute('dy', sign ? '0.13em' : '0.3em');
        rise = sign ? '-0.1em' : '-0.225em';
      } else if (rise) {
        ts.setAttribute('class', 'sch-rise');
        ts.setAttribute('dy', rise);
        rise = null;
      }
      ts.textContent = s;
    }
    while ((m = re.exec(str))) {
      span(str.slice(last, m.index), false);
      span(m[1] !== undefined ? m[1] : m[2], true);
      last = re.lastIndex;
    }
    span(str.slice(last), false);
    fitSubs(t);
    return t;
  }

  // --- readable text at any size ---------------------------------------------------
  // Text is drawn in viewBox units, so it shrinks with the drawing. fit() sets --sch-u
  // (viewBox units per CSS px) on each .schem SVG; the CSS uses it to hold labels at
  // --chart-font or more on screen, and fitSubs() holds subscripts at --chart-font-small
  // or more (11 px, 15 px when presenting), the smallest drawn text allowed. A drawing
  // inside .visual-scroll has a min-width (page.css), so on a narrow screen it keeps a
  // readable scale and scrolls sideways; its box is a named, focusable region only then.

  function subMin() {
    return parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--chart-font-small')) || 11;
  }

  /** Size one text element's subscripts and make the following text rise by exactly the drop. */
  function fitSubs(t) {
    if (!t.isConnected || !t.querySelector('.sch-sub')) return;
    var svg = t.ownerSVGElement, F = parseFloat(getComputedStyle(t).fontSize);
    if (!svg || !F) return;
    var min = subMin() * (svg._schU || 1), drop = 0;
    Array.prototype.forEach.call(t.children, function (ts) {
      if (ts.classList.contains('sch-sub')) {
        var S = Math.max(0.75 * F, min);
        drop = S * (ts.classList.contains('sch-sgn') ? 0.13 : 0.3);
        ts.setAttribute('font-size', S.toFixed(2));
        ts.setAttribute('dy', drop.toFixed(2));
      } else if (ts.classList.contains('sch-rise')) {
        ts.setAttribute('dy', (-drop).toFixed(2));
        drop = 0;
      }
    });
  }

  function svgName(svg) {
    var ids = (svg.getAttribute('aria-labelledby') || '').split(/\s+/), t = ids[0] && document.getElementById(ids[0]);
    return t ? t.textContent.trim() : 'Drawing';
  }

  function fit(svg) {
    if (!svg) return;
    var vb = svg.viewBox && svg.viewBox.baseVal, r = svg.getBoundingClientRect();
    if (!vb || !vb.width || !r.width) return;
    var u = 1 / Math.min(r.width / vb.width, r.height / vb.height || Infinity);
    if (Math.abs((svg._schU || 0) - u) > 1e-3) {
      svg._schU = u;
      svg.style.setProperty('--sch-u', u.toFixed(4));
    }
    Array.prototype.forEach.call(svg.querySelectorAll('text'), fitSubs);
    var box = svg.parentElement;
    if (box && box.classList.contains('visual-scroll')) {
      var scrolls = box.scrollWidth > box.clientWidth + 1;
      if (scrolls !== box._scrolls) {
        box._scrolls = scrolls;
        if (scrolls) {
          box.tabIndex = 0;
          box.setAttribute('role', 'region');
          box.setAttribute('aria-label', svgName(svg) + ', scrolls sideways');
        } else {
          box.removeAttribute('tabindex');
          box.removeAttribute('role');
          box.removeAttribute('aria-label');
        }
      }
    }
  }

  var ro = root.ResizeObserver ? new root.ResizeObserver(function (entries) {
    entries.forEach(function (e) {
      fit(e.target.tagName.toLowerCase() === 'svg' ? e.target : e.target.querySelector('svg.schem'));
    });
  }) : null;

  /** Watch every .schem drawing on the page (called once at load; safe to call again). */
  function fitAll() {
    Array.prototype.forEach.call(document.querySelectorAll('svg.schem'), function (svg) {
      if (!svg._schWatched && ro) {
        svg._schWatched = true;
        ro.observe(svg);
        if (svg.parentElement.classList.contains('visual-scroll')) ro.observe(svg.parentElement);
      }
      fit(svg);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fitAll);
  else fitAll();

  function text(parent, x, y, str, o) {
    o = o || {};
    var t = el('text', {
      x: x, y: y,
      'text-anchor': o.anchor || 'start',
      'dominant-baseline': o.baseline || 'middle',
      'class': o.cls || null
    }, parent);
    return setText(t, str);
  }

  /** Zigzag resistor between two points (6 half-waves in the middle `len` units). */
  function resistor(parent, x1, y1, x2, y2, o) {
    o = o || {};
    var gg = group(parent, o.cls);
    var dx = x2 - x1, dy = y2 - y1, L = Math.sqrt(dx * dx + dy * dy);
    var ux = dx / L, uy = dy / L, nx = -uy, ny = ux;
    var zl = Math.min(o.len || 48, L * 0.8), amp = o.amp || 8, start = (L - zl) / 2, n = 6;
    var pts = [[x1, y1], [x1 + ux * start, y1 + uy * start]];
    for (var i = 0; i < n; i++) {
      var sd = start + zl * (i + 0.5) / n, a = (i % 2 ? 1 : -1) * amp;
      pts.push([x1 + ux * sd + nx * a, y1 + uy * sd + ny * a]);
    }
    pts.push([x1 + ux * (start + zl), y1 + uy * (start + zl)], [x2, y2]);
    part(gg, pathD(pts));
    return gg;
  }

  /** Capacitor: two plates across the line between the points. */
  function capacitor(parent, x1, y1, x2, y2, o) {
    o = o || {};
    var gg = group(parent, o.cls);
    var dx = x2 - x1, dy = y2 - y1, L = Math.sqrt(dx * dx + dy * dy);
    var ux = dx / L, uy = dy / L, nx = -uy, ny = ux;
    var gap = o.gap || 9, half = o.half || 15, mid = L / 2;
    var a = [x1 + ux * (mid - gap / 2), y1 + uy * (mid - gap / 2)];
    var b = [x1 + ux * (mid + gap / 2), y1 + uy * (mid + gap / 2)];
    wire(gg, [[x1, y1], a], 'sch-part');
    wire(gg, [b, [x2, y2]], 'sch-part');
    wire(gg, [[a[0] + nx * half, a[1] + ny * half], [a[0] - nx * half, a[1] - ny * half]], 'sch-part');
    wire(gg, [[b[0] + nx * half, b[1] + ny * half], [b[0] - nx * half, b[1] - ny * half]], 'sch-part');
    return gg;
  }

  /** Ground (circuit common): a short lead and a triangle. */
  function ground(parent, x, y, o) {
    o = o || {};
    var gg = group(parent, o.cls);
    var lead = o.lead === undefined ? 12 : o.lead, w = o.w || 12, h = o.h || 15;
    if (lead) wire(gg, [[x, y], [x, y + lead]]);
    el('path', {
      d: 'M' + (x - w) + ' ' + (y + lead) + ' L' + (x + w) + ' ' + (y + lead) + ' L' + x + ' ' + (y + lead + h) + ' Z',
      'class': 'sch-part sch-fill'
    }, gg);
    return gg;
  }

  /**
   * Op amp triangle with its left edge at x, vertical centre y and apex at x + w.
   * Returns pin positions: minus (upper input), plus (lower input), out, top and
   * bottom (supply pins on the sloping edges).
   */
  function opamp(parent, x, y, w, h, o) {
    o = o || {};
    var gg = group(parent, o.cls);
    el('path', {
      d: 'M' + x + ' ' + (y - h / 2) + ' L' + (x + w) + ' ' + y + ' L' + x + ' ' + (y + h / 2) + ' Z',
      'class': 'sch-part sch-fill'
    }, gg);
    var dyIn = h * 0.26, sz = Math.max(5, h * 0.04), sx = x + h * 0.11;
    var minusFirst = o.plusOnTop ? 1 : -1;
    // Input signs drawn as strokes so they stay crisp at any size.
    wire(gg, [[sx - sz, y + minusFirst * dyIn], [sx + sz, y + minusFirst * dyIn]], 'sch-part');
    wire(gg, [[sx - sz, y - minusFirst * dyIn], [sx + sz, y - minusFirst * dyIn]], 'sch-part');
    wire(gg, [[sx, y - minusFirst * dyIn - sz], [sx, y - minusFirst * dyIn + sz]], 'sch-part');
    return {
      group: gg,
      minus: [x, y + minusFirst * dyIn],
      plus: [x, y - minusFirst * dyIn],
      out: [x + w, y],
      top: [x + w / 2, y - h / 4],
      bottom: [x + w / 2, y + h / 4]
    };
  }

  /** Single-pole switch from (x1, y) to (x2, y): contact dots and a blade. */
  function switchH(parent, x1, x2, y, closed, o) {
    o = o || {};
    var gg = group(parent, o.cls);
    var a = x1 + (x2 - x1) * 0.25, b = x2 - (x2 - x1) * 0.25;
    wire(gg, [[x1, y], [a, y]]);
    wire(gg, [[b, y], [x2, y]]);
    dot(gg, a, y, 3.5);
    dot(gg, b, y, 3.5);
    var len = b - a;
    if (closed) {
      wire(gg, [[a, y], [b, y - 2]], 'sch-part');
    } else {
      var ang = -0.5;
      wire(gg, [[a, y], [a + len * Math.cos(ang), y + len * Math.sin(ang)]], 'sch-part');
    }
    return gg;
  }

  /** Current source: a circle with an arrow pointing from (x1, y1) towards (x2, y2). */
  function isource(parent, x1, y1, x2, y2, o) {
    o = o || {};
    var gg = group(parent, o.cls);
    var dx = x2 - x1, dy = y2 - y1, L = Math.sqrt(dx * dx + dy * dy);
    var ux = dx / L, uy = dy / L, nx = -uy, ny = ux, r = o.r || 15;
    var cx = (x1 + x2) / 2, cy = (y1 + y2) / 2;
    wire(gg, [[x1, y1], [cx - ux * r, cy - uy * r]]);
    wire(gg, [[cx + ux * r, cy + uy * r], [x2, y2]]);
    el('circle', { cx: cx, cy: cy, r: r, 'class': 'sch-part sch-fill' }, gg);
    var t = r * 0.62, hw = r * 0.34;
    wire(gg, [[cx - ux * t, cy - uy * t], [cx + ux * t, cy + uy * t]], 'sch-part');
    wire(gg, [
      [cx + ux * (t - hw) + nx * hw, cy + uy * (t - hw) + ny * hw],
      [cx + ux * t, cy + uy * t],
      [cx + ux * (t - hw) - nx * hw, cy + uy * (t - hw) - ny * hw]
    ], 'sch-part');
    return gg;
  }

  /** A labelled block for block diagrams; lines is an array of strings. */
  function block(parent, x, y, w, h, lines, o) {
    o = o || {};
    var gg = group(parent, o.cls);
    el('rect', { x: x, y: y, width: w, height: h, rx: 4, 'class': 'sch-part sch-fill' }, gg);
    var n = lines.length, lh = o.lineHeight || 19;
    lines.forEach(function (ln, i) {
      text(gg, x + w / 2, y + h / 2 + (i - (n - 1) / 2) * lh, ln, { anchor: 'middle', cls: o.textCls || null });
    });
    return gg;
  }

  /** AND-style gate outline with its flat side at x, centre y. */
  function gate(parent, x, y, w, h, o) {
    o = o || {};
    var gg = group(parent, o.cls);
    var r = h / 2;
    el('path', {
      d: 'M' + x + ' ' + (y - r) + ' L' + (x + w - r) + ' ' + (y - r) +
        ' A' + r + ' ' + r + ' 0 0 1 ' + (x + w - r) + ' ' + (y + r) + ' L' + x + ' ' + (y + r) + ' Z',
      'class': 'sch-part sch-fill'
    }, gg);
    return gg;
  }

  /** Filled arrow head at (x, y) pointing along angle a (radians). */
  function arrow(parent, x, y, a, size) {
    size = size || 9;
    var p1 = [x - size * Math.cos(a) + size * 0.55 * Math.sin(a), y - size * Math.sin(a) - size * 0.55 * Math.cos(a)];
    var p2 = [x - size * Math.cos(a) - size * 0.55 * Math.sin(a), y - size * Math.sin(a) + size * 0.55 * Math.cos(a)];
    return el('path', { d: pathD([[x, y], p1, p2]) + ' Z', 'class': 'sch-dot' }, parent);
  }

  /** Invisible rectangle that widens a pointer target. */
  function hit(parent, x, y, w, h) {
    return el('rect', { x: x, y: y, width: w, height: h, 'class': 'sch-hit' }, parent);
  }

  root.Schem = {
    el: el, clear: clear, group: group, wire: wire, part: part, dot: dot, terminal: terminal,
    text: text, setText: setText, resistor: resistor, capacitor: capacitor, ground: ground,
    opamp: opamp, switchH: switchH, isource: isource, block: block, gate: gate, arrow: arrow, hit: hit,
    fit: fit, fitAll: fitAll
  };
})(window);
