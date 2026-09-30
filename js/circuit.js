/* Shared script, Op Amp series v1.0.0 (op-amp-basics, dac-adc-builder).
 * Edit the copy in shared/ and run sync-shared.ps1.
 *
 * Circuit solver by modified nodal analysis (MNA). It knows nothing about slots,
 * layouts or drawing: any user interface (today's slot builder, a future free-form
 * breadboard) edits a netlist and asks for a solution.
 *
 * Netlist: { components: [ ... ] }, node 'gnd' is the reference (0 V).
 *   { id, type: 'R',  a, b, value }            resistor (ohms)
 *   { id, type: 'C',  a, b, value }            capacitor (farads): open at DC, backward Euler in time steps
 *   { id, type: 'V',  a, b, value }            voltage source, V(a) − V(b) = value
 *   { id, type: 'W',  a, b }                   wire (a 0 V source, so its current is reported)
 *   { id, type: 'SW', a, b, closed }           switch: a wire when closed, nothing when open
 *   { id, type: 'I',  a, b, value }            current source: value amperes flow from a, through the source, into b
 *   { id, type: 'OPAMP', plus, minus, out, gain, vpos, vneg, headroom }
 *        ideal inputs (no current), output a voltage source A·(V+ − V−) clamped to
 *        [vneg + headroom, vpos − headroom]; saturation found by iteration.
 *
 * Circuit.solve(netlist, { dt, state }) → {
 *   ok, v: { node: volts }, i: { id: amperes from a to b (for OPAMP: current sourced into out) },
 *   amps: { id: { state: 'lin'|'hi'|'lo', vs, vout, want } }, floating: [node names], state
 * }
 * Pass the returned state back in (with dt, in seconds) to step a transient: capacitor
 * voltages carry over, and op amp saturation states carry over (which gives hysteresis).
 */
(function (root) {
  'use strict';

  var GMIN = 1e-12;       // siemens from every node to ground, so floating nodes still solve
  var MAX_ITER = 40;

  /** Dense Gaussian elimination with partial pivoting. Returns null if singular. */
  function solveLinear(A, b) {
    var n = b.length, i, j, k;
    var M = A.map(function (row) { return row.slice(); });
    var x = b.slice();
    for (k = 0; k < n; k++) {
      var p = k, max = Math.abs(M[k][k]);
      for (i = k + 1; i < n; i++) {
        var v = Math.abs(M[i][k]);
        if (v > max) { max = v; p = i; }
      }
      if (max < 1e-300) return null;
      if (p !== k) {
        var tr = M[p]; M[p] = M[k]; M[k] = tr;
        var tx = x[p]; x[p] = x[k]; x[k] = tx;
      }
      var piv = M[k][k];
      for (i = k + 1; i < n; i++) {
        var f = M[i][k] / piv;
        if (f === 0) continue;
        var Mi = M[i], Mk = M[k];
        for (j = k; j < n; j++) Mi[j] -= f * Mk[j];
        x[i] -= f * x[k];
      }
    }
    for (i = n - 1; i >= 0; i--) {
      var sum = x[i];
      for (j = i + 1; j < n; j++) sum -= M[i][j] * x[j];
      x[i] = sum / M[i][i];
    }
    return x;
  }

  function isBranch(c) {
    return c.type === 'V' || c.type === 'W' || c.type === 'OPAMP' || (c.type === 'SW' && c.closed);
  }

  function limits(c) {
    var head = c.headroom || 0;
    return { hi: c.vpos - head, lo: c.vneg + head };
  }

  /** Nodes with no conducting path to ground (op amp inputs and current sources do not count). */
  function findFloating(names, comps, dt) {
    var adj = {}, seen = { gnd: true }, queue = ['gnd'];
    function link(a, b) {
      (adj[a] = adj[a] || []).push(b);
      (adj[b] = adj[b] || []).push(a);
    }
    comps.forEach(function (c) {
      if (c.type === 'R' || c.type === 'V' || c.type === 'W' || (c.type === 'SW' && c.closed)) link(c.a, c.b);
      else if (c.type === 'C' && dt) link(c.a, c.b);
      else if (c.type === 'OPAMP') link(c.out, 'gnd');
    });
    while (queue.length) {
      var nd = queue.shift();
      (adj[nd] || []).forEach(function (nb) {
        if (!seen[nb]) { seen[nb] = true; queue.push(nb); }
      });
    }
    return names.filter(function (nm) { return !seen[nm]; });
  }

  function solve(netlist, opts) {
    opts = opts || {};
    var dt = opts.dt || 0;
    var prev = opts.state || {};
    var prevCaps = prev.caps || {}, prevAmps = prev.amps || {};
    var comps = netlist.components.filter(function (c) { return !c.disabled; });

    // Index the nodes.
    var index = {}, names = [];
    function addNode(nm) {
      if (nm === undefined || nm === null || nm === 'gnd') return;
      if (!(nm in index)) { index[nm] = names.length; names.push(nm); }
    }
    comps.forEach(function (c) {
      if (c.type === 'OPAMP') { addNode(c.plus); addNode(c.minus); addNode(c.out); }
      else { addNode(c.a); addNode(c.b); }
    });
    function ix(nm) { return nm === 'gnd' || nm === undefined || nm === null ? -1 : index[nm]; }

    var N = names.length;
    var branches = comps.filter(isBranch);
    var bIndex = {};
    branches.forEach(function (c, k) { bIndex[c.id] = N + k; });
    var size = N + branches.length;

    var amps = {};
    comps.forEach(function (c) { if (c.type === 'OPAMP') amps[c.id] = prevAmps[c.id] || 'lin'; });

    function assemble() {
      var A = [], z = [], r, q;
      for (r = 0; r < size; r++) {
        var row = new Array(size);
        for (q = 0; q < size; q++) row[q] = 0;
        A.push(row);
        z.push(0);
      }
      for (r = 0; r < N; r++) A[r][r] += GMIN;
      function G(a, b, gval) {
        var i = ix(a), j = ix(b);
        if (i >= 0) A[i][i] += gval;
        if (j >= 0) A[j][j] += gval;
        if (i >= 0 && j >= 0) { A[i][j] -= gval; A[j][i] -= gval; }
      }
      function inject(nm, cur) {
        var i = ix(nm);
        if (i >= 0) z[i] += cur;
      }
      comps.forEach(function (c) {
        var i, j, k;
        switch (c.type) {
          case 'R':
            G(c.a, c.b, 1 / Math.max(1e-9, c.value));
            break;
          case 'C':
            if (dt) {
              var gc = c.value / dt, vp = prevCaps[c.id] || 0;
              G(c.a, c.b, gc);
              inject(c.a, gc * vp);
              inject(c.b, -gc * vp);
            }
            break;
          case 'I':
            inject(c.a, -c.value);
            inject(c.b, c.value);
            break;
          case 'V': case 'W': case 'SW':
            if (!isBranch(c)) break;
            i = ix(c.a); j = ix(c.b); k = bIndex[c.id];
            if (i >= 0) { A[i][k] += 1; A[k][i] += 1; }
            if (j >= 0) { A[j][k] -= 1; A[k][j] -= 1; }
            z[k] = c.type === 'V' ? c.value : 0;
            break;
          case 'OPAMP':
            var o = ix(c.out), p = ix(c.plus), n = ix(c.minus), lim = limits(c);
            k = bIndex[c.id];
            if (o >= 0) { A[o][k] += 1; A[k][o] += 1; }
            if (amps[c.id] === 'lin') {
              if (p >= 0) A[k][p] -= c.gain;
              if (n >= 0) A[k][n] += c.gain;
              z[k] = 0;
            } else {
              z[k] = amps[c.id] === 'hi' ? lim.hi : lim.lo;
            }
            break;
        }
      });
      return solveLinear(A, z);
    }

    var x = null;
    function V(nm) {
      var i = ix(nm);
      return i >= 0 ? x[i] : 0;
    }

    for (var iter = 0; iter < MAX_ITER; iter++) {
      x = assemble();
      if (!x) break;
      var changed = false;
      comps.forEach(function (c) {
        if (c.type !== 'OPAMP') return;
        var st = amps[c.id], lim = limits(c);
        var want = c.gain * (V(c.plus) - V(c.minus)), vo = V(c.out), ns = st;
        // Leaving a limit always goes back through the linear state: with negative
        // feedback, jumping straight to the other limit can bounce for ever.
        if (st === 'lin') {
          if (vo > lim.hi) ns = 'hi';
          else if (vo < lim.lo) ns = 'lo';
        } else if (st === 'hi') {
          if (want < lim.hi) ns = 'lin';
        } else if (want > lim.lo) {
          ns = 'lin';
        }
        if (ns !== st) { amps[c.id] = ns; changed = true; }
      });
      if (!changed) break;
    }

    var out = { ok: !!x, v: { gnd: 0 }, i: {}, amps: {}, floating: [], state: { caps: {}, amps: amps } };
    if (!x) return out;

    names.forEach(function (nm) { out.v[nm] = V(nm); });
    comps.forEach(function (c) {
      switch (c.type) {
        case 'R':
          out.i[c.id] = (V(c.a) - V(c.b)) / Math.max(1e-9, c.value);
          break;
        case 'C':
          var vc = V(c.a) - V(c.b);
          out.i[c.id] = dt ? c.value / dt * (vc - (prevCaps[c.id] || 0)) : 0;
          out.state.caps[c.id] = dt ? vc : (prevCaps[c.id] || 0);
          break;
        case 'I':
          out.i[c.id] = c.value;
          break;
        case 'V': case 'W': case 'SW':
          out.i[c.id] = isBranch(c) ? x[bIndex[c.id]] : 0;
          break;
        case 'OPAMP':
          var vs = V(c.plus) - V(c.minus);
          out.i[c.id] = -x[bIndex[c.id]];
          out.amps[c.id] = { state: amps[c.id], vs: vs, vout: V(c.out), want: c.gain * vs };
          break;
      }
    });
    out.floating = findFloating(names, comps, dt);
    return out;
  }

  /** Copy of a netlist, so callers can change values without touching the original. */
  function clone(netlist) {
    return { components: netlist.components.map(function (c) { return Object.assign({}, c); }) };
  }

  function find(netlist, id) {
    for (var i = 0; i < netlist.components.length; i++) {
      if (netlist.components[i].id === id) return netlist.components[i];
    }
    return null;
  }

  root.Circuit = { solve: solve, clone: clone, find: find, solveLinear: solveLinear, GMIN: GMIN };
})(window);
