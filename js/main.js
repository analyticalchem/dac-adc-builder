/*
 * DAC/ADC Builder: wires the build stages, the DAC controls, the converters and
 * the views.
 *
 * Stage 1: the DAC alone; the bits are yours.
 * Stage 2: a comparator, a clock, a gate and a counter are added, and the counter sets
 *   the bits (staircase ADC). There is no inverter: Vref takes the sign that lets the
 *   DAC's output reach vi (see newConverter).
 * Stage 3: an oscillator and register set them instead (successive approximation).
 * Only Run moves anything on its own, and Pause (the same button) stops it.
 */
(function () {
  'use strict';

  var P = window.Page, D = window.DAC, ADC = window.ADC;
  var fmt = P.fmt, fmtS = P.fmtSigned, fmtSI = P.fmtSI, NB = P.NB;
  var THEME_KEY = 'dac-adc-builder-theme';
  var STAGE_TEXT = {
    1: 'The DAC on its own. Tick bits, or move the Digital value slider, and watch v_{DAC} step by ΔV. The switches with 1s carry current into S; all of it flows on through R_f.',
    2: 'A comparator compares the DAC output with the analog input v_i, and a clock, a gate and a counter set the bits. While the comparator is high the gate passes clock pulses and the count climbs; when the guess reaches v_i the comparator goes low and the gate closes.',
    3: 'An oscillator and a successive-approximation register replace the clock, gate and counter. Each clock step tries one bit, from the MSB down, and decides it at once: kept if the comparator is high (the guess still falls short of v_i), dropped if it is low. Every step is a new guess, and n bits take n steps.'
  };

  function $(id) { return document.getElementById(id); }
  function rich(target, str) { P.setRich(typeof target === 'string' ? $(target) : target, str); }
  function each(sel, fn) { Array.prototype.forEach.call(document.querySelectorAll(sel), fn); }
  function volts(v) { return fmtS(v, 2) + NB + 'V'; }
  function maxCode() { return Math.pow(2, cfg.n) - 1; }
  function sup(k) { return String(k).split('').map(function (d) { return '⁰¹²³⁴⁵⁶⁷⁸⁹'[+d]; }).join(''); }

  var cfg = D.defaults();
  // The full scale, cfg.vmax, is the setting. Rf follows it, so the largest digital value
  // gives −Vmax and each step is ΔV = Vmax/(2ⁿ − 1), the resolution; the op
  // amps' output limit follows it too (their supply is ±(Vmax + 1 V), see dac.js).
  rescale();
  var conv = null, running = false, timer = null;
  var hl = { hover: null, focus: null };
  var stairCache = { key: null, data: null };

  var dacView = new window.DacSchematic($('dac'), {
    onBit: function (k) { setCode(cfg.code ^ (1 << k), true); },
    onHover: function (k) { hl.hover = k; showHighlight(); }
  });
  var blocks = new window.BlockDiagram($('blocks'));
  var stair = new window.Plot.Chart($('stair'));
  var convChart = new window.Plot.Chart($('conv'));

  // --- state changes --------------------------------------------------------------

  /** Called whenever the stage, vi or a DAC setting changes. */
  function newConverter() {
    stop();
    // There is no inverter, so while converting, Vref takes the sign that lets the DAC's
    // output reach vi: negative for a positive vi. The DAC alone (stage 1) keeps it positive.
    cfg.refSign = cfg.stage >= 2 ? D.refSignFor(cfg.vi) : 1;
    conv = cfg.stage === 2 ? new ADC.Staircase(cfg, cfg.vi) : cfg.stage === 3 ? new ADC.SAR(cfg, cfg.vi) : null;
  }

  /** The bits are yours only in stage 1; the converters set them after that. */
  function setCode(code) {
    if (cfg.stage >= 2) return;
    cfg.code = Math.max(0, Math.min(maxCode(), code));
    render();
  }

  /** Rf, in units of R, for the chosen full scale, number of bits and reference. */
  function rescale() { cfg.rf = D.rfForFullScale(cfg, cfg.vmax); }

  function settingsChanged() {
    rescale();
    cfg.code = Math.min(cfg.code, maxCode());
    newConverter();
    render();
  }

  /** The code on the DAC now: the latest guess, or the result once the conversion is done. */
  function presentCode() {
    if (cfg.stage >= 2 && conv) return conv.done ? conv.result() : conv.history[conv.history.length - 1].code;
    return cfg.code;
  }

  // --- controls -----------------------------------------------------------------

  function buildBits() {
    var box = $('bits');
    Array.prototype.slice.call(box.querySelectorAll('.bit-check')).forEach(function (el) { box.removeChild(el); });
    // Alphabetical, A (the least significant bit) first.
    for (var k = 0; k < cfg.n; k++) {
      (function (k) {
        var lab = document.createElement('label'), inp = document.createElement('input');
        var name = document.createElement('span'), r = document.createElement('span');
        lab.className = 'bit-check';
        lab.setAttribute('data-bit', k);
        inp.type = 'checkbox';
        inp.id = 'bit-' + k;
        name.className = 'bit-name';
        name.textContent = D.LETTERS[k] + (k === cfg.n - 1 ? ' (MSB)' : k === 0 ? ' (LSB)' : '');
        r.className = 'bit-r';
        var w = D.weight(cfg.n, k);
        r.textContent = (w === Math.round(w) ? w : fmt(w, 1)) + 'R';
        lab.appendChild(inp);
        lab.appendChild(name);
        lab.appendChild(r);
        box.appendChild(lab);
        inp.addEventListener('change', function () {
          setCode(inp.checked ? cfg.code | (1 << k) : cfg.code & ~(1 << k));
        });
        // Pointing at a bit, here or on the drawing, highlights it in both; leaving clears it.
        lab.addEventListener('pointerenter', function () { hl.hover = k; showHighlight(); });
        lab.addEventListener('pointerleave', function () { hl.hover = null; showHighlight(); });
        // Keyboard focus highlights it too; a click's focus does not, so the highlight
        // never stays behind once the pointer has left.
        inp.addEventListener('focus', function () { hl.focus = inp.matches(':focus-visible') ? k : null; showHighlight(); });
        inp.addEventListener('blur', function () { hl.focus = null; showHighlight(); });
      })(k);
    }
  }

  function highlighted() { return hl.hover !== null ? hl.hover : hl.focus; }

  /** The same bit highlighted in DAC Setup and on the drawing (or neither). */
  function showHighlight() {
    var k = highlighted();
    each('.bit-check', function (el) { el.classList.toggle('is-hl', k !== null && +el.getAttribute('data-bit') === k); });
    dacView.setHighlight(k);
  }

  $('code').addEventListener('input', function () { setCode(+$('code').value); });
  $('count-up').addEventListener('click', function () { setCode(cfg.code + 1); });
  $('count-down').addEventListener('click', function () { setCode(cfg.code - 1); });

  each('button[data-n]', function (chip) {
    chip.addEventListener('click', function () {
      var n = +chip.getAttribute('data-n');
      if (n === cfg.n) return;
      // Keep the same fraction of full scale when the number of bits changes.
      cfg.code = Math.round(cfg.code / maxCode() * (Math.pow(2, n) - 1));
      cfg.n = n;
      buildBits();
      settingsChanged();
    });
  });

  // cfg.vref is the size; the sign comes from cfg.refSign (the slider runs negative while it is −1).
  $('vref').addEventListener('input', function () { cfg.vref = Math.abs(+$('vref').value); settingsChanged(); });
  $('vmax').addEventListener('input', function () { cfg.vmax = +$('vmax').value; settingsChanged(); });

  $('vi').addEventListener('input', function () {
    cfg.vi = +$('vi').value;
    newConverter();
    render();
  });
  each('button[data-vi]', function (chip) {
    chip.addEventListener('click', function () {
      cfg.vi = +chip.getAttribute('data-vi');
      newConverter();
      render();
    });
  });

  each('button[data-stage]', function (chip) {
    chip.addEventListener('click', function () {
      cfg.stage = +chip.getAttribute('data-stage');
      newConverter();
      render();
      layout();
    });
  });

  // --- the clock ------------------------------------------------------------------

  function tick() {
    if (!conv) return;
    conv.tick();
    if (conv.done) stop();
    render();
  }

  function stop() {
    running = false;
    clearInterval(timer);
    timer = null;
    $('run').textContent = 'Run';
  }

  $('step').addEventListener('click', function () { stop(); tick(); });
  // An action toggle: the label names the next action; no aria-pressed.
  $('run').addEventListener('click', function () {
    if (!conv) return;
    if (running) { stop(); return; }
    if (conv.done) conv.reset();
    running = true;
    $('run').textContent = 'Pause';
    timer = setInterval(tick, 500 / cfg.speed);
    render();
  });
  $('reset').addEventListener('click', function () { if (conv) { stop(); conv.reset(); render(); } });
  $('speed').addEventListener('change', function () {
    cfg.speed = +$('speed').value;
    if (running) { clearInterval(timer); timer = setInterval(tick, 500 / cfg.speed); }
  });

  // --- rendering ----------------------------------------------------------------

  function stairData() {
    var key = [cfg.n, cfg.vref, cfg.refSign, cfg.vmax, cfg.rf].join('|');
    if (stairCache.key === key) return stairCache.data;
    var xs = [], ys = [], ideal = [], lim = D.limit(cfg);
    for (var c = 0; c <= maxCode(); c++) {
      xs.push(c);
      ys.push(D.evaluate(cfg, c, false).vdac);
      ideal.push(Math.max(-lim, Math.min(lim, D.ideal(cfg, c))));
    }
    stairCache = { key: key, data: { xs: xs, ys: ys, ideal: ideal } };
    return stairCache.data;
  }

  function renderDac() {
    var code = presentCode(), e = D.evaluate(cfg, code, false);
    dacView.render(cfg, {
      code: code, vdac: e.vdac, currents: e.currents, locked: cfg.stage >= 2,
      hl: highlighted()
    });
  }

  function syncControls(code) {
    var locked = cfg.stage >= 2, n = cfg.n, setter = cfg.stage === 2 ? 'counter' : 'register';
    for (var k = 0; k < n; k++) {
      var inp = $('bit-' + k);
      inp.checked = !!((code >> k) & 1);
      inp.disabled = locked;
      inp.title = locked ? 'The ' + setter + ' sets the bits in this stage' : '';
    }
    $('code').max = maxCode();
    $('code').value = code;
    $('code').disabled = locked;
    $('count-up').disabled = locked || code >= maxCode();
    $('count-down').disabled = locked || code <= 0;
    $('code').setAttribute('aria-valuetext', code + ', bits ' + D.word(code, n));
    $('code-num').disabled = locked;
    $('code-sub').textContent = 'Bits ' + D.word(code, n) + ' in binary, most significant first · ' + (locked ? 'the ' + setter + ' sets the bits in this stage' : 'sets all the bits at once');
    rich('bits-sub', locked ? 'The bits follow the ' + setter + ' in this stage; go back to stage 1 to set them yourself.'
      : 'Tick a bit to close its switch: 1 puts V_{ref} on its resistor, 0 leaves it open. A is the least significant bit.');

    each('button[data-n]', function (chip) { chip.setAttribute('aria-pressed', String(+chip.getAttribute('data-n') === n)); });
    // Vref shows its sign here too: while a positive vi is being converted the slider and
    // typing box run from −10 to −1 V (the range first, so the value is not clamped).
    var neg = cfg.refSign < 0;
    $('vref').min = neg ? -10 : 1;
    $('vref').max = neg ? -1 : 10;
    $('vref').value = D.vrefOf(cfg);
    $('vref').setAttribute('aria-valuetext', fmt(D.vrefOf(cfg), 1) + ' V');
    rich('vref-sub', neg
      ? 'V_{ref} is made negative, ' + volts(D.vrefOf(cfg)) + ', while v_i is positive, so the DAC\'s output is positive too'
      : 'The voltage of a 1; 5 V at the start. A positive v_i makes it negative in stages 2 and 3');
    $('vmax').value = cfg.vmax;
    $('vmax').setAttribute('aria-valuetext', fmt(cfg.vmax, 2) + ' V');
    rich('vmax-sub', 'The op amps run from ±(V_{max} + 1 V) = ±' + fmt(D.supply(cfg), 1) + ' V, so their outputs reach ±V_{max}.');

    // The stages fill like a progress bar, each in its own colour: the present one is pressed,
    // the ones before it are filled as built (said in words, too, for screen readers).
    each('button[data-stage]', function (chip) {
      var s = +chip.getAttribute('data-stage');
      chip.setAttribute('aria-pressed', String(s === cfg.stage));
      chip.classList.toggle('is-built', s < cfg.stage);
      chip.querySelector('.stage-built').textContent = s < cfg.stage ? ' (built)' : '';
    });
    rich('stage-sub', STAGE_TEXT[cfg.stage]);
    // Stage 1 is the DAC alone: no converter, and its values are on the drawing and in DAC Setup.
    $('adc-row').hidden = cfg.stage < 2;
    $('conv-card').hidden = cfg.stage < 2;
    $('log-card').hidden = cfg.stage < 2;
    $('vi').value = cfg.vi;
    $('vi').setAttribute('aria-valuetext', fmt(cfg.vi, 2) + ' V');
    each('button[data-vi]', function (chip) { chip.setAttribute('aria-pressed', String(Math.abs(+chip.getAttribute('data-vi') - cfg.vi) < 1e-9)); });
    rich('conv-sub', cfg.stage === 2 ? 'Clock one step at a time, or Run. The counter starts from 0 after Reset.'
      : 'Clock one step at a time, or Run. Each step tries one bit and keeps or drops it.');
    $('step').disabled = !conv || conv.done;
  }

  function renderStair(code) {
    var d = stairData(), n = cfg.n, max = maxCode(), ticks = [];
    // Label every value when there is room; on a narrow chart, every few.
    var every = Math.max(1, Math.pow(2, n - 4)) * ($('stair').clientWidth < 420 ? 3 : 1);
    for (var c = 0; c <= max; c += every) ticks.push({ v: c + 0.5, label: String(c) });
    // The output runs away from 0 in Vref's opposite sign: down with Vref positive, up with it negative.
    var ax = axisFor(cfg.vmax), s = D.outSign(cfg), sg = s < 0 ? '−' : '+';
    stair.set({
      x: { min: 0, max: max + 1, title: 'Digital value', ticks: ticks },
      y: s < 0 ? { min: -ax.top, max: 1, step: ax.step, title: 'v_{DAC} (V)' } : { min: -1, max: ax.top, step: ax.step, title: 'v_{DAC} (V)' },
      hrefs: [{ y: s * D.limit(cfg), label: 'op amp limit, ' + sg + 'V_{max}' }],
      series: [{ xs: d.xs, ys: d.ys, color: '--series-c', width: 'total', step: true, stepEnd: max + 1, label: 'v_{DAC}' }],
      points: [{ x: code + 0.5, y: d.ys[code], filled: true, label: D.word(code, n) }]
    });
    rich('stair-sub', 'v_{DAC} for all ' + (max + 1) + ' digital values, ' + fmtSI(D.lsb(cfg), 'V', 4) + ' per step, ' +
      (s < 0 ? 'down' : 'up') + ' to ' + sg + 'V_{max} = ' + volts(s * cfg.vmax) + (s > 0 ? ' (V_{ref} is negative while v_i is positive).' : '.'));
  }

  /** A voltage axis that holds v (plus 1 V of room) in whole steps. */
  function axisFor(v) {
    var step = v <= 4 ? 1 : v <= 8 ? 2 : v <= 16 ? 4 : 5;
    return { step: step, top: Math.ceil((v + 1) / step) * step };
  }

  function convSeries() {
    return conv ? conv.history.map(function (h) { return { step: h.step, code: h.code, vdac: h.vdac, phase: h.phase }; }) : [];
  }

  function renderConv() {
    if (cfg.stage < 2) return;
    var pts = convSeries(), n = cfg.n, ticks = null;
    // Successive approximation: one step per bit, labelled with the bit it tries (MSB first).
    var xmax = cfg.stage === 2 ? Math.max(maxCode() + 1, 2) : n + 1;
    if (cfg.stage === 3) {
      ticks = [{ v: 0.5, label: 'start' }];
      for (var i = 1; i <= n; i++) ticks.push({ v: i + 0.5, label: D.LETTERS[n - i] });
    }
    var xs = pts.map(function (p) { return p.step; }), ys = pts.map(function (p) { return p.vdac; });
    // The guess has v_i's sign, so the axis runs from 0 towards it.
    var ax = axisFor(Math.max(cfg.vmax, Math.abs(cfg.vi))), s = D.outSign(cfg);
    convChart.set({
      x: { min: 0, max: xmax, title: cfg.stage === 2 ? 'Clock pulses' : 'Clock steps, by the bit tried', ticks: ticks },
      y: s > 0 ? { min: 0, max: ax.top, step: ax.step, title: 'Guess, v_{DAC} (V)' } : { min: -ax.top, max: 0, step: ax.step, title: 'Guess, v_{DAC} (V)' },
      series: [
        { xs: [0, xmax], ys: [cfg.vi, cfg.vi], color: '--series-b', dash: 'dash', label: 'v_i' },
        { xs: xs, ys: ys, color: '--series-c', width: 'total', step: true, markers: 'circle', stepEnd: pts.length ? pts[pts.length - 1].step + 1 : 0 }
      ],
      // The filled dot is the present code: the latest guess, then the result. If the last
      // bit tried is dropped, the result sits one step back from the last guess.
      points: pts.length ? [{ x: pts[pts.length - 1].step + 0.5, y: stairData().ys[presentCode()], filled: true, label: D.word(presentCode(), n) }] : []
    });
    rich('conv-chart-sub', cfg.stage === 2 ? 'The staircase ' + (s > 0 ? 'climbs' : 'falls') + ' one step per clock pulse until it reaches v_i.'
      : 'One new guess per clock step, MSB first; the filled dot marks the latest guess, then the result.');
  }

  function table(t, caption, heads, rows, currentRow) {
    t.textContent = '';
    t.createCaption().textContent = caption;
    t.caption.className = 'visually-hidden';
    var hr = t.createTHead().insertRow();
    heads.forEach(function (h, i) {
      var th = document.createElement('th');
      th.scope = 'col';
      rich(th, h);
      if (h.indexOf('Action') === 0 || h.indexOf('Comparator') === 0) th.className = 'text';
      hr.appendChild(th);
    });
    var body = t.createTBody();
    rows.forEach(function (r, i) {
      var tr = body.insertRow();
      if (i === currentRow) tr.className = 'is-current';
      r.forEach(function (c, j) {
        var td = tr.insertCell();
        rich(td, c);
        if (heads[j].indexOf('Action') === 0 || heads[j].indexOf('Comparator') === 0) td.className = 'text';
      });
    });
  }

  function renderTables(code) {
    var d = stairData(), n = cfg.n, rows = [];
    for (var c = 0; c <= maxCode(); c++) {
      rows.push([D.word(c, n), String(c), fmtS(d.ys[c], 3), c ? fmtS(d.ys[c] - d.ys[c - 1], 3) : '—']);
    }
    table($('stair-table'), 'DAC output for every digital value', ['Bits', 'Value', 'v_{DAC} (V)', 'Step (V)'], rows, code);

    if (cfg.stage < 2 || !conv) return;
    var log = [], stairs = cfg.stage === 2;
    conv.history.forEach(function (h) {
      log.push([String(h.step), stairs ? '' : (h.phase || '—'), h.word, fmtS(h.vdac, 3),
        fmtS(h.cmp, 1) + ' V, ' + (h.high ? 'high' : 'low'), h.text]);
    });
    var heads = [stairs ? 'Pulse' : 'Step', 'Bit tried', 'Bits', 'v_{DAC} (V)', 'Comparator output', 'Action'];
    if (stairs) { heads.splice(1, 1); log.forEach(function (r) { r.splice(1, 1); }); }
    table($('log-table'), 'Conversion steps', heads, log, log.length - 1);
    rich('log-sub', stairs ? 'One row per clock pulse that passes the gate.' : 'One row per clock step: it tries one bit and keeps or drops it.');
  }

  /**
   * The readouts, now that there is no Results panel: the sentence under the DAC drawing
   * (every stage); in the converter stages, the status line in the Converter panel and the
   * sentence under the ADC diagram. Every value is also on the drawings, in DAC Setup
   * (bits, digital value, step size, Vref) or in the Step Log.
   */
  function renderReadouts(code) {
    var n = cfg.n, adc = cfg.stage >= 2, e = D.evaluate(cfg, code, adc, cfg.vi), lsb = D.lsb(cfg);
    var active = [];
    for (var k = n - 1; k >= 0; k--) if ((code >> k) & 1) active.push(D.LETTERS[k]);
    $('dac-live').textContent = 'Value ' + code + ', bits ' + D.word(code, n) + ': switches ' + (active.length ? active.join(', ') : 'none') + ' closed, ' +
      fmtSI(e.iSum, 'A', 3) + ' into S, vDAC = ' + volts(e.vdac) + '.';
    if (!adc) return e;

    // A status region: written only when the verdict changes, never on every clock step.
    // The finished conversion also says how far the result is from vi (the old Error tile).
    var level, msg;
    if (!conv || !conv.done) {
      level = 'warning';
      msg = running ? '▲ Converting…' : '▲ Ready: clock a step or Run to convert v_i = ' + volts(cfg.vi);
    } else {
      var res = conv.result(), vres = D.evaluate(cfg, res, true, cfg.vi).vdac, err = cfg.vi - vres;
      level = conv.over ? 'warning' : 'ok';
      msg = conv.over ? '▲ Over range: v_i is beyond the DAC\'s full scale, so the counter stops at ' + D.word(res, n)
        : '✓ Conversion complete: ' + D.word(res, n) + ' = ' + res + ' (' + volts(vres) + ') after ' +
          conv.clocks + (cfg.stage === 2 ? ' clock pulses' : ' clock steps') + '; v_i − result = ' + fmtS(err, 2) + NB + 'V' +
          (Math.abs(err) < lsb ? ', within one step' : '');
    }
    var v = $('verdict');
    if (v.dataset.msg !== msg) {
      v.dataset.msg = msg;
      v.dataset.level = level;
      rich(v, msg);
    }

    var h = conv ? conv.history[conv.history.length - 1] : null;
    $('blocks-live').textContent = 'Bits ' + D.word(code, n) + ', vDAC = ' + volts(e.vdac) + ' on the comparator\'s ' +
      (D.dacOnPlus(cfg) ? '+' : '−') + ' input, vi = ' + volts(cfg.vi) + ' on its ' + (D.dacOnPlus(cfg) ? '−' : '+') +
      ', comparator ' + (e.high ? 'high' : 'low') + ' (' + volts(e.cmp) + ')' + (h ? '. ' + P.plainText(h.text) + '.' : '.');
    return e;
  }

  function renderBlocks(code, e) {
    if (cfg.stage < 2) return;
    var h = conv ? conv.history[conv.history.length - 1] : null;
    blocks.render({
      stage: cfg.stage, word: D.word(code, cfg.n), vdac: e.vdac, dacOnPlus: D.dacOnPlus(cfg), vi: cfg.vi, cmp: e.cmp, high: e.high,
      gateOpen: conv && conv.gateOpen, clocks: conv ? conv.clocks : 0, phase: cfg.stage !== 3 || !h ? '' : conv.done ? 'result' : h.phase ? 'tried ' + h.phase : '',
      done: conv && conv.done
    });
  }

  /** The resolution in DAC Setup: ΔV = Vmax/(2ⁿ − 1) for this DAC, and for other numbers of bits. */
  var RES_BITS = [2, 3, 4, 6, 8, 10, 12, 16];
  function renderScale() {
    var vmax = cfg.vmax, n = cfg.n, dv = D.resolution(vmax, n), vt = fmtSI(vmax, 'V', 4, { trim: true });
    rich('res-result', 'ΔV = V_{max}/(2' + sup(n) + ' − 1) = ' + vt + ' / ' + (Math.pow(2, n) - 1).toLocaleString() + ' = ' + fmtSI(dv, 'V', 4));
    var rows = RES_BITS.map(function (b) {
      return [String(b), Math.pow(2, b).toLocaleString(), fmtSI(D.resolution(vmax, b), 'V', 4)];
    });
    table($('res-table'), 'Step size for other numbers of bits at this full scale, this DAC\'s row marked',
      ['Bits, n', 'Values, 2ⁿ', 'Step, ΔV'], rows, RES_BITS.indexOf(n));
  }

  function render() {
    var code = presentCode();
    syncControls(code);
    renderDac();
    showHighlight();
    var e = renderReadouts(code);
    renderBlocks(code, e);
    renderStair(code);
    renderConv();
    renderTables(code);
    renderScale();
    P.syncFields();
    // A stage change can reveal the block diagram or resize the DAC drawing; size their text and
    // scroll boxes now rather than waiting for the resize observer's next frame. The DAC drawing
    // spaces its supply labels by that text size, so redraw it once if the size changed.
    var u0 = $('dac')._schU;
    window.Schem.fitAll();
    if ($('dac')._schU !== u0) { renderDac(); showHighlight(); window.Schem.fitAll(); }
  }

  // --- typing boxes beside the sliders ----------------------------------------------

  function field(id, o) {
    o.toReal = o.toReal || Number;
    o.toSlider = o.toSlider || Number;
    P.numberField($(id), $(id + '-num'), o);
  }
  function dec(d) { return function (v) { return P.fmtEntry(v, { decimals: d }); }; }
  field('code', {
    read: function () { return presentCode(); },
    commit: function (v) { setCode(Math.round(v), true); },
    format: dec(0), min: 0, get max() { return maxCode(); }, unit: ''
  });
  field('vref', {
    read: function () { return D.vrefOf(cfg); },
    commit: function (v) { cfg.vref = Math.abs(v); settingsChanged(); },
    format: dec(2), get min() { return cfg.refSign < 0 ? -10 : 1; }, get max() { return cfg.refSign < 0 ? -1 : 10; }, unit: 'V'
  });
  // Vmax is kept exactly, so a typed 12.34 V is not rounded to the slider's step.
  field('vmax', { read: function () { return cfg.vmax; }, commit: function (v) { cfg.vmax = v; settingsChanged(); }, format: dec(2), min: 1, max: 20, unit: 'V' });
  field('vi', {
    read: function () { return cfg.vi; },
    commit: function (v) { cfg.vi = v; newConverter(); render(); },
    format: dec(2), min: -20, max: 20, unit: 'V'
  });

  // --- layout and theme ---------------------------------------------------------

  function layout() {
    renderDac();   // its supply labels are spaced by the drawn text size, which follows the width
    showHighlight();
    window.Schem.fitAll();
    stair.resize();
    convChart.resize();
    renderStair(presentCode());   // the tick spacing depends on the chart's width
    renderConv();
  }

  function refresh() {
    stair.refreshTheme();
    convChart.refreshTheme();
  }

  P.init({ themeKey: THEME_KEY, refresh: refresh, layout: layout });

  buildBits();
  render();
  layout();
  P.start();

  // Debugging handle for console checks.
  window.app = {
    cfg: cfg, converter: function () { return conv; },
    render: render, tick: tick, setStage: function (s) { cfg.stage = s; newConverter(); render(); layout(); }
  };
})();
