/*
 * FaultSeal Pro – figure configurations shared by the on-screen views and the
 * report. Each builder returns a config for Plots.drawXY.
 */
(function (root) {
  'use strict';
  const f = (v, d) => Plots.fmt(v, d);

  function units(unit) {
    const ft = unit === 'ft';
    return {
      key: unit,
      d: v => (ft ? v / FSA.FT : v), dInv: v => (ft ? v * FSA.FT : v), dl: ft ? 'ft' : 'm',
      p: v => (ft ? v * FSA.PSI_PER_BAR : v), pInv: v => (ft ? v / FSA.PSI_PER_BAR : v), pl: ft ? 'psi' : 'bar',
    };
  }

  function depthAxis(R, u) {
    const g = R.grid;
    return { yRange: [g.top, g.base], depth: true, yFmtDomain: [u.d(g.top), u.d(g.base)], yInv: u.dInv, yDec: 0, yLabel: 'Depth (' + u.dl + ')' };
  }

  function topLines(R, u, th) {
    const out = [];
    R.zones.forEach(zn => { if (!zn.overburden && zn.name !== 'Whole interval') out.push({ y: zn.top, color: th.top, width: 1, label: zn.name }); });
    const t = R.target;
    if (R.params.contact != null) out.push({ y: R.params.contact, color: th.contact, width: 2, dash: [6, 3], label: (R.params.hcType === 'oil' ? 'OWC ' : 'GWC ') + f(u.d(R.params.contact), 1), right: true });
    if (t.predictedFWL != null && t.predictedFWL < R.grid.base) out.push({ y: t.predictedFWL, color: th.violet, width: 2, dash: [2, 3], label: 'Predicted FWL ' + f(u.d(t.predictedFWL), 1), right: true });
    return out;
  }

  function hoverAlong(R, u) {
    const g = R.grid, af = R.along;
    const names = { SS: 'Reservoir / Reservoir', SSh: 'FW reservoir / HW seal', ShS: 'FW seal / HW reservoir', ShSh: 'Seal / Seal' };
    return z => {
      const i = Math.round((z - g.top) / g.step);
      if (i < 0 || i >= g.z.length) return null;
      if (!af.valid[i]) return [['Depth', f(u.d(g.z[i]), 1) + ' ' + u.dl], ['', 'Above throw window']];
      const rows = [
        ['FW depth', f(u.d(g.z[i]), 1) + ' ' + u.dl],
        ['HW depth', f(u.d(af.hwDepth[i]), 1) + ' ' + u.dl],
        ['Juxtaposition', names[af.juxt[i]]],
        ['FW lithology', Plots.lithName(g, i)],
        ['HW lithology', Plots.lithName(g, i - af.k)],
        ['SGR', f(af.sgr[i], 1) + ' %'],
        ['Fault Pc (AFPD)', f(u.p(af.pc[i])) + ' ' + u.pl],
        ['HCCH supported', f(u.d(af.hcch[i])) + ' ' + u.dl],
      ];
      if (Number.isFinite(R.deltaP[i])) rows.push(['ΔP across fault', f(u.p(R.deltaP[i])) + ' ' + u.pl]);
      return rows;
    };
  }

  function ssMask(R, arr) {
    const af = R.along;
    return Array.from(arr, (v, i) => (af.valid[i] && af.juxt[i] === 'SS' ? v : NaN));
  }

  function sgrProfile(R, u, th) {
    const p = R.params;
    return Object.assign(depthAxis(R, u), {
      title: 'SGR along the fault',
      subtitle: 'Throw ' + f(u.d(p.throw), 0) + ' ' + u.dl + ' · dots = sand-on-sand windows',
      xRange: [0, 100], xLabel: 'Shale Gouge Ratio (%)', xTicks: 5,
      xBands: [
        { from: 0, to: p.sgrLeak, color: th.red, alpha: 0.10, label: 'leak' },
        { from: p.sgrLeak, to: p.sgrGood, color: th.amber, alpha: 0.10, label: 'moderate' },
        { from: p.sgrGood, to: 100, color: th.green, alpha: 0.08, label: 'seal' },
      ],
      series: [
        { name: 'SGR', x: Array.from(R.along.sgr), y: R.grid.z, color: th.blue, width: 1.5 },
        { name: 'Sand/sand', x: ssMask(R, R.along.sgr), y: R.grid.z, color: th.orange, type: 'points', r: 2 },
      ],
      hLines: topLines(R, u, th),
      hover: hoverAlong(R, u),
    });
  }

  function pressureProfile(R, u, th) {
    const t = R.target;
    const pc = Array.from(R.along.pc, v => u.p(v));
    const lo0 = u.p(0.1);
    const dp = Array.from(R.deltaP, v => (u.p(v) >= lo0 ? u.p(v) : NaN));
    const markers = [];
    if (t.limitingDepth != null) markers.push({ x: u.p(t.limitingPc), y: t.limitingDepth, color: th.red, label: 'Leak point · SGR ' + f(t.limitingSGR, 0) + '%' });
    if (t.minMarginDepth != null && R.params.contact != null) {
      const i = Math.round((t.minMarginDepth - R.grid.z[0]) / R.grid.step);
      if (Number.isFinite(R.deltaP[i])) markers.push({ x: u.p(R.deltaP[i]), y: t.minMarginDepth, color: th.orange, label: 'Min margin ' + f(u.p(t.minMargin)) + ' ' + u.pl });
    }
    const lo = u.p(0.1), hi = u.p(1000);
    return Object.assign(depthAxis(R, u), {
      title: 'ΔP across fault vs fault-rock Pc',
      subtitle: 'Target: ' + t.zone + ' · leak where ΔP ≥ AFPD',
      xRange: [lo, hi], xLog: true, xLabel: 'Pressure (' + u.pl + ', log scale)',
      xFmt: v => (v >= 1 ? f(v, 0) : String(+v.toPrecision(1))),
      series: [
        { name: 'AFPD (all)', x: pc, y: R.grid.z, color: th.blue, width: 1, dash: [3, 2] },
        { name: 'AFPD sand/sand', x: ssMask(R, pc), y: R.grid.z, color: th.blue, type: 'points', r: 2 },
        { name: 'ΔP buoyancy', x: dp, y: R.grid.z, color: th.orange, width: 2.5 },
      ],
      hLines: topLines(R, u, th),
      markers,
      hover: hoverAlong(R, u),
    });
  }

  function hcchProfile(R, u, th) {
    const t = R.target;
    const h = Array.from(R.along.hcch, v => u.d(v));
    const markers = [];
    if (t.limitingDepth != null) markers.push({ x: u.d(t.predictedFWL - t.limitingDepth), y: t.limitingDepth, color: th.red, label: 'Controls HCCH ' + f(u.d(t.predictedHCCH), 0) + ' ' + u.dl });
    return Object.assign(depthAxis(R, u), {
      title: 'Hydrocarbon column the fault can hold',
      subtitle: 'HCCH = AFPD / ((ρw − ρhc)·g) at each point',
      xRange: [u.d(1), u.d(10000)], xLog: true, xLabel: 'Supported column (' + u.dl + ', log scale)',
      xFmt: v => f(v, 0),
      series: [
        { name: 'All', x: h, y: R.grid.z, color: th.aqua, width: 1, dash: [3, 2] },
        { name: 'Sand/sand', x: ssMask(R, h), y: R.grid.z, color: th.aqua, type: 'points', r: 2 },
      ],
      hLines: topLines(R, u, th),
      markers,
      hover: hoverAlong(R, u),
    });
  }

  function sensHCCH(R, u, th) {
    const S = R.sensitivity, t = R.target;
    const x = S.map(s => u.d(s.throw)), y = S.map(s => u.d(s.hcch));
    const ymax = Math.max(10, ...y.filter(Number.isFinite)) * 1.15;
    const cur = u.d(R.params.throw);
    const hl = [];
    if (t.observedHCCH) hl.push({ y: u.d(t.observedHCCH), color: th.contact, dash: [6, 3], width: 2, label: 'Observed column ' + f(u.d(t.observedHCCH), 0) + ' ' + u.dl, right: true });
    return {
      title: 'Predicted HCCH vs throw – ' + t.zone,
      subtitle: 'Column limited by the weakest sand/sand window (fills to zone base if none)',
      xRange: [0, u.d(R.triangle.maxThrow)], yRange: [0, ymax], xLabel: 'Fault throw (' + u.dl + ')', yLabel: 'HCCH (' + u.dl + ')', yDec: 0,
      series: [{ name: 'Predicted HCCH', x, y, color: th.violet, width: 2.5 }],
      hLines: hl,
      vLines: [{ x: cur, label: 'current throw', color: th.text2 }],
      markers: [{ x: cur, y: u.d(t.predictedHCCH), color: th.violet, label: f(u.d(t.predictedHCCH), 0) + ' ' + u.dl }],
      hover: v => {
        let best = 0; S.forEach((s, i) => { if (Math.abs(u.d(s.throw) - v) < Math.abs(u.d(S[best].throw) - v)) best = i; });
        const s = S[best];
        return [['Throw', f(u.d(s.throw), 1) + ' ' + u.dl], ['Predicted HCCH', f(u.d(s.hcch), 1) + ' ' + u.dl], ['Min SS SGR', s.minSGR == null ? 'none (juxtaposition)' : f(s.minSGR, 1) + ' %']];
      },
    };
  }

  function sensSGR(R, u, th) {
    const S = R.sensitivity, p = R.params;
    const x = S.map(s => u.d(s.throw)), y = S.map(s => (s.minSGR == null ? NaN : s.minSGR));
    const yl = S.map(s => (s.limSGR == null ? NaN : s.limSGR));
    return {
      title: 'SGR vs throw – ' + R.target.zone,
      subtitle: 'Weakest window anywhere in zone, and the window that controls the column',
      xRange: [0, u.d(R.triangle.maxThrow)], yRange: [0, 100], xLabel: 'Fault throw (' + u.dl + ')', yLabel: 'Min SGR (%)', yDec: 0,
      series: [{ name: 'Min SGR in zone', x, y, color: th.blue, width: 2.5 }, { name: 'SGR at controlling leak point', x, y: yl, color: th.orange, width: 2.5 }],
      hLines: [
        { y: p.sgrLeak, color: th.red, dash: [5, 3], label: 'Leak threshold ' + p.sgrLeak + '%', right: true },
        { y: p.sgrGood, color: th.green, dash: [5, 3], label: 'Good seal ' + p.sgrGood + '%', right: true },
      ],
      vLines: [{ x: u.d(p.throw), label: 'current throw', color: th.text2 }],
      hover: v => {
        let best = 0; S.forEach((s, i) => { if (Math.abs(u.d(s.throw) - v) < Math.abs(u.d(S[best].throw) - v)) best = i; });
        const s = S[best];
        return [['Throw', f(u.d(s.throw), 1) + ' ' + u.dl], ['Min SS SGR', s.minSGR == null ? 'none' : f(s.minSGR, 1) + ' %'], ['Controlling SGR', s.limSGR == null ? 'none' : f(s.limSGR, 1) + ' %']];
      },
    };
  }

  root.Figs = { units, sgrProfile, pressureProfile, hcchProfile, sensHCCH, sensSGR };
})(typeof self !== 'undefined' ? self : this);
