/*
 * FaultSeal Pro – canvas plotting (no external libraries, works offline and
 * inside a mobile WebView). Every draw function takes an explicit theme so the
 * same code renders the on-screen (light/dark) figures and the always-light
 * report figures.
 */
(function (root) {
  'use strict';

  /* ---------------- Colour palettes for the triangle (SGR) plot ---------------- */
  const PALETTES = {
    viridis: { name: 'Viridis', stops: ['#440154', '#482878', '#3e4989', '#31688e', '#26828e', '#1f9e89', '#35b779', '#6ece58', '#b5de2b', '#fde725'] },
    cividis: { name: 'Cividis (colour-blind safe)', stops: ['#00224e', '#123570', '#3b496c', '#575d6d', '#707173', '#8a8779', '#a69d75', '#c4b56c', '#e4cf5b', '#fee838'] },
    magma: { name: 'Magma', stops: ['#000004', '#180f3d', '#440f76', '#721f81', '#9e2f7f', '#cd4071', '#f1605d', '#fd9668', '#feca8d', '#fcfdbf'] },
    inferno: { name: 'Inferno', stops: ['#000004', '#1b0c41', '#4a0c6b', '#781c6d', '#a52c60', '#cf4446', '#ed6925', '#fb9b06', '#f7d13d', '#fcffa4'] },
    plasma: { name: 'Plasma', stops: ['#0d0887', '#46039f', '#7201a8', '#9c179e', '#bd3786', '#d8576b', '#ed7953', '#fb9f3a', '#fdca26', '#f0f921'] },
    leakseal: { name: 'Leak → Seal (Red-Yellow-Green)', stops: ['#a50026', '#d73027', '#f46d43', '#fdae61', '#fee08b', '#d9ef8b', '#a6d96a', '#66bd63', '#1a9850', '#006837'] },
    spectral: { name: 'Spectral', stops: ['#9e0142', '#d53e4f', '#f46d43', '#fdae61', '#fee08b', '#e6f598', '#abdda4', '#66c2a5', '#3288bd', '#5e4fa2'] },
    blues: { name: 'Blues', stops: ['#f7fbff', '#deebf7', '#c6dbef', '#9ecae1', '#6baed6', '#4292c6', '#2171b5', '#08519c', '#08306b'] },
    earth: { name: 'Earth (sand → shale)', stops: ['#f6e8b1', '#e9cf7f', '#d4ad5b', '#b88a46', '#97703f', '#76593a', '#574634', '#3b342c'] },
    greys: { name: 'Greyscale (print)', stops: ['#f5f5f5', '#d9d9d9', '#bdbdbd', '#969696', '#737373', '#525252', '#252525'] },
    classes: { name: 'SGR classes (Leak / Moderate / Seal)', discrete: true, stops: ['#d6403a', '#f2a600', '#2e9e4f'] },
  };

  function hexToRgb(h) {
    const n = parseInt(h.slice(1), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  /** Returns f(value) -> [r,g,b] for the selected palette. */
  function colorScale(key, vmin, vmax, reverse, thresholds) {
    const pal = PALETTES[key] || PALETTES.viridis;
    const stops = pal.stops.map(hexToRgb);
    if (reverse) stops.reverse();
    if (pal.discrete) {
      const [lk, gd] = thresholds || [20, 40];
      return v => (v < lk ? stops[0] : v < gd ? stops[1] : stops[2]);
    }
    const n = stops.length - 1;
    return v => {
      let t = (v - vmin) / (vmax - vmin || 1);
      t = Math.min(1, Math.max(0, t)) * n;
      const i = Math.min(n - 1, Math.floor(t)), f = t - i;
      const a = stops[i], b = stops[i + 1];
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
    };
  }
  const rgb = c => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;

  /* ---------------- Theme ---------------- */
  const LIGHT = {
    surface: '#ffffff', surface2: '#f4f4f5', text: '#18181b', text2: '#71717a', grid: '#ececef', axis: '#a1a1aa', cursor: '#18181b',
    sand: '#e9c46a', shale: '#8a8f99', lime: '#7fb2e5', limeTight: '#3f6fa8', dolo: '#a98bd6', blue: '#257de0', orange: '#f47230', aqua: '#00a889', violet: '#6a4ce2',
    red: '#d6403a', green: '#2e9e4f', amber: '#f2a600', top: '#3f3f46', contact: '#257de0', neutral: '#d4d4d8', neutral2: '#a1a1aa',
  };
  const DARK = {
    surface: '#161619', surface2: '#1e1e22', text: '#f4f4f5', text2: '#a1a1aa', grid: '#26262b', axis: '#52525b', cursor: '#f4f4f5',
    sand: '#d9b356', shale: '#7d8492', lime: '#6aa3dc', limeTight: '#3b6aa3', dolo: '#9a7ccf', blue: '#338ced', orange: '#e76624', aqua: '#00a888', violet: '#9887ef',
    red: '#eb6263', green: '#0aac23', amber: '#d28e05', top: '#d4d4d8', contact: '#338ced', neutral: '#3f3f46', neutral2: '#5b5b66',
  };
  function currentTheme() {
    return document.documentElement.getAttribute('data-theme') === 'dark' ? DARK : LIGHT;
  }

  /* ---------------- Canvas helpers ---------------- */
  function setup(canvas, w, h, scale) {
    const dpr = scale || window.devicePixelRatio || 1;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    if (!scale) { canvas.style.width = w + 'px'; canvas.style.height = h + 'px'; }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return ctx;
  }

  function niceTicks(min, max, count) {
    const span = max - min;
    if (!(span > 0)) return [min];
    const step0 = span / (count || 5);
    const mag = Math.pow(10, Math.floor(Math.log10(step0)));
    const norm = step0 / mag;
    const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
    const out = [];
    for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-6; v += step) out.push(+v.toFixed(10));
    return out;
  }

  function fmt(v, d) {
    if (!Number.isFinite(v)) return '–';
    const a = Math.abs(v);
    if (d != null) return v.toFixed(d);
    return a >= 1000 ? v.toFixed(0) : a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : v.toFixed(2);
  }

  function tickFmt(v) { return Number.isInteger(v) ? String(v) : String(+v.toPrecision(3)); }

  function text(ctx, s, x, y, color, align, base, font) {
    ctx.fillStyle = color;
    ctx.textAlign = align || 'left';
    ctx.textBaseline = base || 'alphabetic';
    ctx.font = font || '11px Geist, system-ui, sans-serif';
    ctx.fillText(s, x, y);
  }

  function title(ctx, s, x, y, th) {
    text(ctx, s, x, y, th.text, 'left', 'alphabetic', '600 13px Geist, system-ui, sans-serif');
  }

  /* ======================================================================== */
  /* Well log panel: GR + Vsh tracks with formation tops and contact           */
  /* ======================================================================== */
  /** Colour of the lithology column for sample i. */
  function lithColor(g, i, th) {
    const l = g.lith ? g.lith[i] : (g.sand[i] ? 1 : 0);
    if (l === 0) return th.shale;
    if (l === 1) return th.sand;
    if (l === 3) return g.sand[i] ? th.dolo : th.limeTight;
    return g.sand[i] ? th.lime : th.limeTight;
  }

  /** Lithology label of grid sample i (e.g. "Limestone, tight, φ 4%"). */
  function lithName(g, i) {
    if (i == null || i < 0 || !g.lith) return '—';
    const l = g.lith[i];
    let s = FSA.LITH_NAMES[l];
    if (l >= 2 && !g.sand[i]) s += ', tight';
    if (l > 0 && Number.isFinite(g.phi[i])) s += ', φ ' + Math.round(g.phi[i] * 100) + '%';
    return s;
  }

  function drawLog(canvas, R, opts, th, size) {
    th = th || currentTheme();
    const W = size ? size.w : (canvas.parentElement.clientWidth - 12) || 360;
    const H = size ? size.h : opts.height || 620;
    const ctx = setup(canvas, W, H, size && size.scale);
    ctx.fillStyle = th.surface; ctx.fillRect(0, 0, W, H);
    const g = R.grid, u = opts.units, L = g.logs || {};
    const has = k => L[k] && L[k].some(Number.isFinite);
    const m = { l: 56, r: 10, t: 76, b: 26 };
    const litW = 26;
    const tracks = ['GR', 'VSH'];
    if (has('RHOB') || has('NPHI')) tracks.push('ND');
    if (has('PEF')) tracks.push('PEF');
    if (has('DT')) tracks.push('DT');
    const trackW = (W - m.l - m.r - litW - 8 * tracks.length) / tracks.length;
    const tx = k => m.l + k * (trackW + 8);
    const xLit = tx(tracks.length);
    const yOf = z => m.t + ((z - g.top) / (g.base - g.top)) * (H - m.t - m.b);
    const y0 = m.t, y1 = H - m.b;
    title(ctx, 'Well logs, lithology & formation tops', 8, 18, th);
    const bold = '600 11px Geist, system-ui, sans-serif';

    // depth grid
    ctx.strokeStyle = th.grid; ctx.lineWidth = 1;
    niceTicks(u.d(g.top), u.d(g.base), 8).forEach(t => {
      const y = yOf(u.dInv(t));
      ctx.beginPath(); ctx.moveTo(m.l, y); ctx.lineTo(W - m.r, y); ctx.stroke();
      text(ctx, fmt(t, 0), m.l - 6, y + 4, th.text2, 'right');
    });
    text(ctx, 'Depth (' + u.dl + ')', 8, H - 8, th.text2);

    const curve = (arr, x0, lo, hi, color, dash, width) => {
      ctx.save(); ctx.beginPath(); ctx.rect(x0, y0, trackW, y1 - y0); ctx.clip();
      ctx.strokeStyle = color; ctx.lineWidth = width || 1.2; ctx.setLineDash(dash || []); ctx.beginPath();
      let pen = false;
      g.z.forEach((z, i) => {
        const v = arr[i];
        if (!Number.isFinite(v)) { pen = false; return; }
        const x = x0 + ((v - lo) / (hi - lo)) * trackW, y = yOf(z);
        pen ? ctx.lineTo(x, y) : ctx.moveTo(x, y); pen = true;
      });
      ctx.stroke(); ctx.setLineDash([]); ctx.restore();
    };
    const header = (x0, name, lo, hi, color, row) => {
      const yy = row ? 60 : 40;
      text(ctx, name, x0 + trackW / 2, yy, color || th.text, 'center', 'alphabetic', bold);
      text(ctx, String(lo), x0, yy + 9, th.text2, 'left', 'alphabetic', '9px Geist, system-ui, sans-serif');
      text(ctx, String(hi), x0 + trackW, yy + 9, th.text2, 'right', 'alphabetic', '9px Geist, system-ui, sans-serif');
    };
    const vline = (x, color) => { ctx.setLineDash([3, 3]); ctx.strokeStyle = color; ctx.beginPath(); ctx.moveTo(x, y0); ctx.lineTo(x, y1); ctx.stroke(); ctx.setLineDash([]); };

    tracks.forEach((t, k) => {
      const x0 = tx(k);
      if (t === 'GR') {
        const grMax = Math.max(150, Math.ceil(Math.max(...g.gr) / 10) * 10);
        header(x0, 'GR (API)', 0, grMax, th.green);
        const gx = v => x0 + (v / grMax) * trackW;
        vline(gx(g.grClean), th.axis); vline(gx(g.grShale), th.axis);
        curve(g.gr, x0, 0, grMax, th.green);
      } else if (t === 'VSH') {
        header(x0, 'Vsh', 0, 1);
        for (let i = 0; i < g.z.length; i++) {
          const y = yOf(g.z[i]), h = Math.max(1, yOf(g.z[i] + g.step) - y + 0.5);
          ctx.fillStyle = g.lith && g.lith[i] ? lithColor(g, i, th) : th.neutral;
          ctx.fillRect(x0, y, g.vsh[i] * trackW, h);
        }
        vline(x0 + opts.vshCutoff * trackW, th.red);
      } else if (t === 'ND') {
        if (has('RHOB')) { header(x0, 'RHOB (g/cc)', 1.95, 2.95, th.red); curve(L.RHOB, x0, 1.95, 2.95, th.red); }
        if (has('NPHI')) { header(x0, 'NPHI (v/v, LS)', 0.45, -0.15, th.blue, 1); curve(L.NPHI, x0, 0.45, -0.15, th.blue, [4, 2]); }
      } else if (t === 'PEF') {
        header(x0, 'PEF (b/e)', 0, 10, th.violet);
        const px = v => x0 + (v / 10) * trackW;
        vline(px(R.params.pefSandMax), th.sand); vline(px(R.params.pefDoloMax), th.lime);
        text(ctx, 'Ss', px(1.0), 68, th.text2, 'center', 'alphabetic', '9px Geist, system-ui, sans-serif');
        text(ctx, 'Ls', px(6.5), 68, th.text2, 'center', 'alphabetic', '9px Geist, system-ui, sans-serif');
        curve(L.PEF, x0, 0, 10, th.violet);
      } else if (t === 'DT') {
        header(x0, 'DT (µs/ft)', 140, 40, th.orange);
        curve(L.DT, x0, 140, 40, th.orange);
      }
      ctx.strokeStyle = th.axis; ctx.lineWidth = 1; ctx.strokeRect(x0 + 0.5, y0 + 0.5, trackW, y1 - y0);
    });

    // lithology column
    text(ctx, 'Lith', xLit + litW / 2, 40, th.text, 'center', 'alphabetic', bold);
    for (let i = 0; i < g.z.length; i++) {
      const y = yOf(g.z[i]), h = Math.max(1, yOf(g.z[i] + g.step) - y + 0.5);
      ctx.fillStyle = lithColor(g, i, th);
      ctx.fillRect(xLit, y, litW, h);
    }
    ctx.strokeStyle = th.axis; ctx.strokeRect(xLit + 0.5, y0 + 0.5, litW, y1 - y0);

    drawTops(ctx, R, yOf, m.l, xLit + litW, th, u);
    return { yOf, m, W, H };
  }

  /* ======================================================================== */
  /* Lithology crossplot (density–neutron, or PEF–density / sonic–density)      */
  /* ======================================================================== */
  function crossplotConfig(R, th) {
    const g = R.grid, L = g.logs || {};
    const has = k => L[k] && L[k].some(Number.isFinite);
    const clean = (arr, l) => Array.from(g.z, (_, i) => (g.lith[i] === l ? arr[i] : NaN));
    const series = (xs, ys) => [
      { name: 'Sandstone', x: clean(xs, 1), y: clean(ys, 1), color: th.sand, type: 'points', r: 2.2 },
      { name: 'Limestone', x: clean(xs, 2), y: clean(ys, 2), color: th.lime, type: 'points', r: 2.2 },
      { name: 'Dolomite', x: clean(xs, 3), y: clean(ys, 3), color: th.dolo, type: 'points', r: 2.2 },
      { name: 'Shale', x: clean(xs, 0), y: clean(ys, 0), color: th.shale, type: 'points', r: 1.6 },
    ];
    const phis = Array.from({ length: 41 }, (_, k) => k * 0.01);
    if (has('RHOB') && has('NPHI')) {
      const line = (name, n, rho, color) => ({ name: '', x: phis.map(n), y: phis.map(rho), color, width: 1.5, dash: [5, 3] });
      return {
        title: 'Density–neutron crossplot', subtitle: 'Neutron in limestone units · dashed: Ss / Ls / Dol lines (fresh water)',
        xRange: [-0.15, 0.45], yRange: [1.95, 2.95], depth: true, xLabel: 'NPHI (v/v, limestone units)', yLabel: 'RHOB (g/cc)', yDec: 2,
        series: series(L.NPHI, L.RHOB).concat([
          line('', f => f - 0.04 * (1 - f), f => 2.65 - 1.65 * f, th.sand),
          line('', f => f, f => 2.71 - 1.71 * f, th.lime),
          line('', f => 0.02 + 1.2 * f, f => 2.87 - 1.87 * f, th.dolo),
        ]),
      };
    }
    if (has('PEF') && has('RHOB')) {
      return {
        title: 'PEF–density crossplot', subtitle: 'Sandstone ≈ 1.8 · dolomite ≈ 3.1 · limestone ≈ 5.1 b/e',
        xRange: [0, 7], yRange: [1.95, 2.95], depth: true, xLabel: 'PEF (b/e)', yLabel: 'RHOB (g/cc)', yDec: 2,
        series: series(L.PEF, L.RHOB),
        vLines: [{ x: R.params.pefSandMax, color: th.sand }, { x: R.params.pefDoloMax, color: th.lime }],
      };
    }
    if (has('DT') && has('RHOB')) {
      const line = (dt, rho, color) => ({ name: '', x: phis.map(f => dt + f * (189 - dt)), y: phis.map(f => rho - f * (rho - 1)), color, width: 1.5, dash: [5, 3] });
      return {
        title: 'Sonic–density crossplot', subtitle: 'Dashed: Wyllie Ss / Ls / Dol lines',
        xRange: [40, 130], yRange: [1.95, 2.95], depth: true, xLabel: 'DT (µs/ft)', yLabel: 'RHOB (g/cc)', yDec: 2,
        series: series(L.DT, L.RHOB).concat([line(55.5, 2.65, th.sand), line(47.6, 2.71, th.lime), line(43.5, 2.87, th.dolo)]),
      };
    }
    return null;
  }

  function drawTops(ctx, R, yOf, xa, xb, th, u, noLabels) {
    ctx.lineWidth = 1.4;
    R.zones.forEach(zn => {
      if (zn.overburden || zn.name === 'Whole interval') return;
      const y = yOf(zn.top);
      ctx.strokeStyle = th.top; ctx.beginPath(); ctx.moveTo(xa, y); ctx.lineTo(xb, y); ctx.stroke();
      if (!noLabels) {
        ctx.font = '600 10px Geist, system-ui, sans-serif';
        const w = ctx.measureText(zn.name).width;
        ctx.fillStyle = th.surface; ctx.globalAlpha = 0.85; ctx.fillRect(xa + 2, y + 1, w + 6, 13); ctx.globalAlpha = 1;
        text(ctx, zn.name, xa + 5, y + 11, th.text, 'left', 'alphabetic', '600 10px Geist, system-ui, sans-serif');
      }
    });
    const c = R.params.contact;
    if (c != null && Number.isFinite(c)) {
      const y = yOf(c);
      ctx.strokeStyle = th.contact; ctx.lineWidth = 2; ctx.setLineDash([6, 3]);
      ctx.beginPath(); ctx.moveTo(xa, y); ctx.lineTo(xb, y); ctx.stroke(); ctx.setLineDash([]);
      text(ctx, (R.params.hcType === 'oil' ? 'OWC ' : 'GWC ') + fmt(u.d(c), 1), xb - 4, y - 4, th.contact, 'right', 'alphabetic', '600 10px Geist, system-ui, sans-serif');
    }
  }

  const triCache = new WeakMap();
  const FORM_COLORS = {
    light: ['#9cc3e4', '#e8c27e', '#a7cfa4', '#dea594', '#b9b0dc', '#86c9c2', '#ead889', '#b3bfcd', '#d1ab86', '#9fd0e8'],
    dark: ['#4f7aa0', '#a5823f', '#5f8c5c', '#9a6153', '#736a9b', '#3f8780', '#a39446', '#6b7787', '#8c6a48', '#4f8ba6'],
  };
  function formColor(R, zi, th) {
    const zn = R.zones[zi];
    if (!zn || zn.overburden) return th.neutral;
    const pal = th.surface === LIGHT.surface ? FORM_COLORS.light : FORM_COLORS.dark;
    const k = R.zones.slice(0, zi).filter(z => !z.overburden).length;
    return pal[k % pal.length];
  }
  function zoneIndexAt(R, z) {
    for (let k = R.zones.length - 1; k >= 0; k--) if (z >= R.zones[k].top) return k;
    return 0;
  }
  function cJxColors(th) { return [null, th.orange, th.sand, th.aqua, th.neutral2]; }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function colLayout(narrow) {
    const x0 = narrow ? 56 : 58, uw = narrow ? 30 : 64, jw = narrow ? 9 : 12, vw = narrow ? 0 : 46, gap = 4;
    const c = { x0, uw, jw, vw, fw: x0, hw: x0 + uw + gap, jx: x0 + 2 * (uw + gap) };
    c.vf = c.jx + jw + gap; c.vh = c.vf + (vw ? vw + gap : 0);
    c.end = vw ? c.vh + vw : c.jx + jw;
    c.dragA = c.hw; c.dragB = c.hw + uw;
    return c;
  }
  /** FW and HW unit columns, juxtaposition strip and Vsh columns. HW columns are shifted down by the throw t. */
  function drawColumns(ctx, R, c, t, yOf, m, ph, th, cJx) {
    const g = R.grid, n = g.z.length, k = Math.round(t / g.step);
    const yTop = m.t, yBot = m.t + ph;
    const clipY = (a, b) => [Math.max(yTop, a), Math.min(yBot, b)];
    const font = '600 10px Geist, system-ui, sans-serif';
    const hdr = [[c.fw, c.uw, 'FW'], [c.hw, c.uw, 'HW'], [c.jx, c.jw, 'Jx']];
    if (c.vw) hdr.push([c.vf, c.vw, 'Vsh FW'], [c.vh, c.vw, 'Vsh HW']);
    hdr.forEach(([x, w, s]) => text(ctx, s, x + w / 2, m.t - 8, th.text2, 'center', 'alphabetic', font));
    // empty hanging-wall area above its shifted top
    ctx.fillStyle = th.grid;
    [[c.hw, c.uw], c.vw ? [c.vh, c.vw] : null].forEach(a => { if (a) { const [y1, y2] = clipY(yTop, yOf(g.top + t)); if (y2 > y1) ctx.fillRect(a[0], y1, a[1], y2 - y1); } });
    // unit columns, one rectangle per zone
    const unitCol = (x, dz) => R.zones.forEach((zn, zi) => {
      const [y1, y2] = clipY(yOf(zn.top + dz), yOf(zn.base + dz));
      if (y2 <= y1) return;
      ctx.fillStyle = formColor(R, zi, th); ctx.fillRect(x, y1, c.uw, y2 - y1);
      ctx.strokeStyle = th.surface; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, y1 + 0.5); ctx.lineTo(x + c.uw, y1 + 0.5); ctx.stroke();
      if (y2 - y1 >= 13 && !zn.overburden) {
        ctx.save(); ctx.beginPath(); ctx.rect(x, y1, c.uw, y2 - y1); ctx.clip();
        ctx.font = font; let s = zn.name;
        if (ctx.measureText(s).width > c.uw - 6) {
          const words = s.replace(/\b(Fm|Formation|Mbr|Member|Gp|Group)\b\.?/gi, '').trim().split(/[\s_-]+/).filter(Boolean);
          s = words.length > 1 ? words.map(w => /^[A-Z0-9]{1,3}$/.test(w) ? w : w[0].toUpperCase()).join('') : words[0] || s;
          while (s.length > 3 && ctx.measureText(s).width > c.uw - 6) s = s.slice(0, -1);
        }
        text(ctx, s, x + 3, Math.min(y2 - 3, y1 + 12), th.surface === LIGHT.surface ? '#18181b' : '#f4f4f5', 'left', 'alphabetic', font);
        ctx.restore();
      }
    });
    unitCol(c.fw, 0); unitCol(c.hw, t);
    // juxtaposition strip at throw t (footwall frame)
    for (let i = k; i < n; i++) {
      const fs = g.sand[i], hs = g.sand[i - k];
      const jx = fs && hs ? 1 : fs ? 2 : hs ? 3 : 4;
      const y = yOf(g.z[i]), h = Math.max(1, yOf(g.z[i] + g.step) - y + 0.5);
      ctx.fillStyle = cJx[jx]; ctx.fillRect(c.jx, y, c.jw, h);
    }
    // Vsh columns, bars coloured by lithology
    if (c.vw) {
      const vcol = (x, dz) => {
        for (let i = 0; i < n; i++) {
          const y = yOf(g.z[i] + dz); if (y > yBot || y < yTop - 2) continue;
          const h = Math.max(1, yOf(g.z[i] + g.step + dz) - y + 0.5);
          ctx.fillStyle = lithColor(g, i, th);
          ctx.fillRect(x, y, Math.max(1, g.vsh[i] * c.vw), Math.min(h, yBot - y));
        }
        const xc = x + (R.params.vshCutoff || 0.4) * c.vw;
        ctx.strokeStyle = th.red; ctx.globalAlpha = 0.6; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(xc + 0.5, yTop); ctx.lineTo(xc + 0.5, yBot); ctx.stroke(); ctx.globalAlpha = 1;
      };
      vcol(c.vf, 0); vcol(c.vh, t);
    }
    // tops: FW tops on FW columns, HW tops (shifted by the throw) on HW columns
    R.zones.forEach(zn => {
      if (zn.overburden || zn.name === 'Whole interval') return;
      ctx.strokeStyle = th.top; ctx.lineWidth = 1;
      const yf = yOf(zn.top);
      ctx.beginPath(); ctx.moveTo(c.fw, yf); ctx.lineTo(c.fw + c.uw, yf); if (c.vw) { ctx.moveTo(c.vf, yf); ctx.lineTo(c.vf + c.vw, yf); } ctx.stroke();
      const yh = yOf(zn.top + t);
      if (yh >= yTop && yh <= yBot) {
        ctx.setLineDash([4, 3]);
        ctx.beginPath(); ctx.moveTo(c.hw, yh); ctx.lineTo(c.hw + c.uw, yh); if (c.vw) { ctx.moveTo(c.vh, yh); ctx.lineTo(c.vh + c.vw, yh); } ctx.stroke();
        ctx.setLineDash([]);
      }
    });
    ctx.strokeStyle = th.axis; ctx.lineWidth = 1;
    [[c.fw, c.uw], [c.hw, c.uw], [c.jx, c.jw]].concat(c.vw ? [[c.vf, c.vw], [c.vh, c.vw]] : []).forEach(([x, w]) => ctx.strokeRect(x + 0.5, yTop + 0.5, w - 1, ph));
    // drag handle on the hanging-wall column
    const hy = Math.max(yTop + 2, Math.min(yBot - 18, yOf(g.top + t) + 4));
    const hx = c.hw + c.uw / 2 - 11;
    ctx.fillStyle = th.cursor || th.text; roundRect(ctx, hx, hy, 22, 14, 4); ctx.fill();
    ctx.strokeStyle = th.surface; ctx.lineWidth = 1.4;
    ctx.beginPath(); for (let q = 0; q < 3; q++) { ctx.moveTo(hx + 6, hy + 4 + q * 3); ctx.lineTo(hx + 16, hy + 4 + q * 3); } ctx.stroke();
  }
  function colHit(R, c, t, px, zFW, u) {
    const g = R.grid;
    const inHW = (px >= c.hw && px <= c.hw + c.uw) || (c.vw && px >= c.vh && px <= c.vh + c.vw);
    const inJx = px >= c.jx && px <= c.jx + c.jw;
    const zs = inHW ? zFW - t : zFW;            // stratigraphic depth of the sample under the pointer
    if (zs < g.top || zs > g.base) return null;
    const i = Math.max(0, Math.min(g.z.length - 1, Math.round((zs - g.top) / g.step)));
    const zn = R.zones[zoneIndexAt(R, zs)];
    const rows = [
      ['Column', inJx ? 'Juxtaposition at this throw' : inHW ? 'Hanging wall (moved by throw)' : 'Footwall'],
      ['Throw', fmt(u.d(t), 1) + ' ' + u.dl],
      ['Unit', zn ? zn.name : '—'],
      [inHW ? 'HW depth (before faulting)' : 'FW depth', fmt(u.d(zs), 1) + ' ' + u.dl],
      ['Lithology', lithName(g, i)],
      ['Vsh', fmt(g.vsh[i], 2)],
    ];
    if (inJx) {
      const j = i - Math.round(t / g.step);
      if (j >= 0) {
        const fs = g.sand[i], hs = g.sand[j];
        rows.push(['Against (HW)', lithName(g, j)]);
        rows.push(['Juxtaposition', fs && hs ? 'Reservoir / Reservoir' : fs ? 'FW reservoir / HW seal' : hs ? 'FW seal / HW reservoir' : 'Seal / Seal']);
      }
    }
    if (inHW) rows.push(['Tip', 'drag up / down to change the throw']);
    return rows;
  }

  /* ======================================================================== */
  /* Triangle (juxtaposition / SGR) diagram                                    */
  /* ======================================================================== */
  function drawTriangle(canvas, R, opts, th, size) {
    th = th || currentTheme();
    const W = size ? size.w : (canvas.parentElement.clientWidth - 12) || 600;
    const H = size ? size.h : opts.height || 620;
    const ctx = setup(canvas, W, H, size && size.scale);
    ctx.fillStyle = th.surface; ctx.fillRect(0, 0, W, H);
    const g = R.grid, T = R.triangle, u = opts.units;
    const narrow = W < 620;
    const tx = opts.throwLine != null && Number.isFinite(opts.throwLine) ? Math.max(0, Math.min(T.maxThrow, opts.throwLine)) : R.params.throw;
    // Stratigraphic columns (throw explorer): FW units | HW units | juxtaposition | FW Vsh | HW Vsh
    const cols = opts.columns ? colLayout(narrow) : null;
    const m = { l: cols ? cols.end + 14 : 92, r: 18, t: 70, b: 92 };
    const pw = W - m.l - m.r, ph = H - m.t - m.b;
    const yOf = z => m.t + ((z - g.top) / (g.base - g.top)) * ph;
    const xOf = t => m.l + (t / T.maxThrow) * pw;
    const jMode = opts.triMode === 'juxt';
    title(ctx, jMode ? (narrow ? 'Juxtaposition triangle' : 'Juxtaposition triangle diagram (Knipe 1997)') : narrow ? 'Triangle diagram – SGR' : 'Triangle diagram – SGR along the fault (Yielding et al. 1997)', 8, 18, th);
    text(ctx, narrow ? 'Solid = FW tops · dashed = HW tops' : 'Footwall stratigraphy vs. throw · dashed = hanging-wall tops · ' + (jMode ? 'coloured by juxtaposition' : opts.ssOnly ? 'SGR on reservoir/reservoir windows only' : 'SGR coloured everywhere'), 8, 34, th.text2);

    // heat map via offscreen image (cached per result + colour settings, so dragging the throw is cheap)
    const sc = colorScale(opts.palette, opts.sgrMin, opts.sgrMax, opts.reverse, [R.params.sgrLeak, R.params.sgrGood]);
    const cacheKey = [opts.palette, opts.reverse, opts.sgrMin, opts.sgrMax, opts.ssOnly, opts.triMode, th.surface].join('|');
    let off = triCache.get(R);
    if (!off || off.key !== cacheKey) {
    off = document.createElement('canvas');
    off.key = cacheKey;
    off.width = T.nT; off.height = T.n;
    const octx = off.getContext('2d');
    const img = octx.createImageData(T.nT, T.n);
    const nA = hexToRgb(th.neutral), nB = hexToRgb(th.neutral2);
    const cJx = [null, hexToRgb(th.orange), hexToRgb(th.sand), hexToRgb(th.aqua), hexToRgb(th.neutral2)];
    for (let i = 0; i < T.n; i++) {
      for (let j = 0; j < T.nT; j++) {
        const idx = i * T.nT + j, p = idx * 4;
        const jx = T.juxt[idx];
        if (!jx) { img.data[p + 3] = 0; continue; }
        let c;
        if (jMode) c = cJx[jx];
        else if (opts.ssOnly && jx !== 1) c = jx === 4 ? nB : nA;
        else c = sc(T.sgr[idx]);
        img.data[p] = c[0]; img.data[p + 1] = c[1]; img.data[p + 2] = c[2]; img.data[p + 3] = 255;
      }
    }
    octx.putImageData(img, 0, 0);
    triCache.set(R, off);
    }
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(off, m.l, m.t, pw, ph);

    // lithology column on the left, or the full set of stratigraphic columns
    let lx = m.l - 30;
    if (cols) { drawColumns(ctx, R, cols, tx, yOf, m, ph, th, cJxColors(th)); lx = cols.x0; }
    else {
      for (let i = 0; i < g.z.length; i++) {
        const y = yOf(g.z[i]), h = Math.max(1, yOf(g.z[i] + g.step) - y + 0.5);
        ctx.fillStyle = lithColor(g, i, th);
        ctx.fillRect(lx, y, 22, h);
      }
      ctx.strokeStyle = th.axis; ctx.strokeRect(lx + 0.5, m.t + 0.5, 22, ph);
      text(ctx, 'FW', lx + 11, m.t - 6, th.text2, 'center');
    }

    // axes
    ctx.strokeStyle = th.axis; ctx.lineWidth = 1;
    ctx.strokeRect(m.l + 0.5, m.t + 0.5, pw, ph);
    niceTicks(u.d(g.top), u.d(g.base), 8).forEach(t => {
      const y = yOf(u.dInv(t));
      text(ctx, fmt(t, 0), lx - 6, y + 4, th.text2, 'right');
    });
    niceTicks(0, u.d(T.maxThrow), 6).forEach(t => {
      const x = xOf(u.dInv(t));
      ctx.strokeStyle = th.axis; ctx.beginPath(); ctx.moveTo(x, m.t + ph); ctx.lineTo(x, m.t + ph + 4); ctx.stroke();
      text(ctx, fmt(t, 0), x, m.t + ph + 16, th.text2, 'center');
    });
    text(ctx, 'Fault throw (' + u.dl + ')', m.l + pw / 2, m.t + ph + 32, th.text, 'center');
    ctx.save(); ctx.translate(14, m.t + ph / 2); ctx.rotate(-Math.PI / 2);
    text(ctx, 'Footwall depth (' + u.dl + ')', 0, 0, th.text, 'center'); ctx.restore();

    // tops: footwall horizontal, hanging wall diagonal
    ctx.save(); ctx.beginPath(); ctx.rect(m.l, m.t, pw, ph); ctx.clip();
    R.zones.forEach(zn => {
      if (zn.overburden || zn.name === 'Whole interval') return;
      ctx.strokeStyle = th.surface; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(m.l, yOf(zn.top)); ctx.lineTo(m.l + pw, yOf(zn.top)); ctx.stroke();
      ctx.strokeStyle = th.top; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(m.l, yOf(zn.top)); ctx.lineTo(m.l + pw, yOf(zn.top)); ctx.stroke();
      ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.moveTo(xOf(0), yOf(zn.top)); ctx.lineTo(xOf(T.maxThrow), yOf(zn.top + T.maxThrow)); ctx.stroke();
      ctx.setLineDash([]);
    });
    const c = R.params.contact;
    if (c != null && Number.isFinite(c)) {
      ctx.strokeStyle = th.contact; ctx.lineWidth = 2; ctx.setLineDash([6, 3]);
      ctx.beginPath(); ctx.moveTo(m.l, yOf(c)); ctx.lineTo(m.l + pw, yOf(c)); ctx.stroke(); ctx.setLineDash([]);
    }
    // model throw (faint) and explorer throw (cursor)
    if (Math.abs(tx - R.params.throw) > 1e-6) {
      const xm = xOf(R.params.throw);
      ctx.strokeStyle = th.text; ctx.globalAlpha = 0.45; ctx.lineWidth = 1; ctx.setLineDash([2, 3]);
      ctx.beginPath(); ctx.moveTo(xm, m.t); ctx.lineTo(xm, m.t + ph); ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
    }
    const xt = xOf(tx);
    ctx.strokeStyle = th.surface; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(xt, m.t); ctx.lineTo(xt, m.t + ph); ctx.stroke();
    ctx.strokeStyle = th.cursor || th.text; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(xt, m.t); ctx.lineTo(xt, m.t + ph); ctx.stroke();
    ctx.restore();
    // cursor handle + label
    const lab = 'Throw ' + fmt(u.d(tx), u.d(tx) < 20 ? 1 : 0) + ' ' + u.dl;
    ctx.font = '600 11px Geist, system-ui, sans-serif';
    const lw = ctx.measureText(lab).width + 14;
    const lxx = Math.max(m.l, Math.min(m.l + pw - lw, xt - lw / 2));
    ctx.fillStyle = th.cursor || th.text; roundRect(ctx, lxx, m.t - 22, lw, 18, 5); ctx.fill();
    text(ctx, lab, lxx + lw / 2, m.t - 9, th.surface, 'center', 'alphabetic', '600 11px Geist, system-ui, sans-serif');
    // top labels at the left of plot
    R.zones.forEach(zn => {
      if (zn.overburden || zn.name === 'Whole interval') return;
      const y = yOf(zn.top);
      ctx.font = '600 10px Geist, system-ui, sans-serif';
      const w = ctx.measureText(zn.name).width;
      ctx.fillStyle = th.surface; ctx.globalAlpha = 0.85; ctx.fillRect(m.l + 3, y - 13, w + 6, 12); ctx.globalAlpha = 1;
      text(ctx, zn.name, m.l + 6, y - 3, th.text, 'left', 'alphabetic', '600 10px Geist, system-ui, sans-serif');
    });

    // colour bar
    const cbY = H - 34, cbX = m.l, cbW = Math.max(80, Math.min(pw - 44, 360));
    const pal = PALETTES[opts.palette] || PALETTES.viridis;
    if (jMode) {
      let lx2 = cbX;
      [[th.orange, 'Reservoir/reservoir'], [th.sand, 'FW res./HW seal'], [th.aqua, 'FW seal/HW res.'], [th.neutral2, 'Seal/seal']].forEach(([c, lab]) => {
        ctx.fillStyle = c; ctx.fillRect(lx2, cbY, 12, 10);
        text(ctx, lab, lx2 + 16, cbY + 9, th.text2); lx2 += 16 + ctx.measureText(lab).width + 14;
      });
      return triHit();
    } else if (pal.discrete) {
      const labs = ['Leak  < ' + R.params.sgrLeak + '%', 'Moderate', 'Seal  ≥ ' + R.params.sgrGood + '%'];
      const segW = cbW / 3;
      [5, 30, 60].forEach((v, k) => {
        const cl = sc(k === 0 ? R.params.sgrLeak - 1 : k === 1 ? (R.params.sgrLeak + R.params.sgrGood) / 2 : R.params.sgrGood + 1);
        ctx.fillStyle = rgb(cl); ctx.fillRect(cbX + k * segW + 1, cbY, segW - 2, 10);
        text(ctx, labs[k], cbX + k * segW + segW / 2, cbY + 24, th.text2, 'center');
      });
    } else {
      for (let k = 0; k < cbW; k++) {
        ctx.fillStyle = rgb(sc(opts.sgrMin + (k / cbW) * (opts.sgrMax - opts.sgrMin)));
        ctx.fillRect(cbX + k, cbY, 1.5, 10);
      }
      niceTicks(opts.sgrMin, opts.sgrMax, 5).forEach(v => {
        const x = cbX + ((v - opts.sgrMin) / (opts.sgrMax - opts.sgrMin)) * cbW;
        text(ctx, v + '%', x, cbY + 24, th.text2, 'center');
      });
      // threshold markers
      [R.params.sgrLeak, R.params.sgrGood].forEach(v => {
        if (v < opts.sgrMin || v > opts.sgrMax) return;
        const x = cbX + ((v - opts.sgrMin) / (opts.sgrMax - opts.sgrMin)) * cbW;
        ctx.strokeStyle = th.text; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(x, cbY - 3); ctx.lineTo(x, cbY + 13); ctx.stroke();
      });
    }
    text(ctx, 'SGR', cbX + cbW + 10, cbY + 9, th.text, 'left', 'alphabetic', '600 11px Geist, system-ui, sans-serif');
    if (opts.ssOnly) {
      const lx2 = cbX + cbW + 50;
      ctx.fillStyle = th.neutral; ctx.fillRect(lx2, cbY, 12, 10); text(ctx, 'sand/shale', lx2 + 16, cbY + 9, th.text2);
      ctx.fillStyle = th.neutral2; ctx.fillRect(lx2 + 86, cbY, 12, 10); text(ctx, 'shale/shale', lx2 + 102, cbY + 9, th.text2);
    }

    return triHit();
    function triHit() { return {
      geom: { l: m.l, t: m.t, pw, ph, maxThrow: T.maxThrow, zTop: g.top, zBase: g.base, cols, tx },
      hit(px, py) {
        if (cols && py >= m.t && py <= m.t + ph && px >= cols.x0 && px <= cols.end) return colHit(R, cols, tx, px, (py - m.t) / ph * (g.base - g.top) + g.top, u);
        if (px < m.l || px > m.l + pw || py < m.t || py > m.t + ph) return null;
        const z = g.top + ((py - m.t) / ph) * (g.base - g.top);
        const t = ((px - m.l) / pw) * T.maxThrow;
        const i = Math.round((z - g.top) / g.step), j = Math.round((t / T.maxThrow) * (T.nT - 1));
        const idx = i * T.nT + j;
        const jx = T.juxt[idx];
        if (!jx) return null;
        const names = ['', 'Reservoir / Reservoir', 'FW reservoir / HW seal', 'FW seal / HW reservoir', 'Seal / Seal'];
        const sgr = T.sgr[idx];
        return [
          ['Footwall depth', fmt(u.d(g.z[i]), 1) + ' ' + u.dl],
          ['Throw', fmt(u.d(T.throws[j]), 1) + ' ' + u.dl],
          ['HW depth', fmt(u.d(g.z[i] - T.throws[j]), 1) + ' ' + u.dl],
          ['Juxtaposition', names[jx]],
          ['FW lithology', lithName(g, i)],
          ['HW lithology', lithName(g, i - Math.round(T.throws[j] / g.step))],
          ['SGR', fmt(sgr, 1) + ' %'],
          ['Seal class', FSA.sealClass(sgr, R.params)],
        ];
      },
    }; }
  }


  /* ======================================================================== */
  /* Allan diagram (fault-plane juxtaposition, Allan 1989)                     */
  /* ======================================================================== */
  function drawAllan(canvas, R, opts, th, size) {
    th = th || currentTheme();
    const W = size ? size.w : (canvas.parentElement.clientWidth - 12) || 700;
    const H = size ? size.h : opts.height || 640;
    const ctx = setup(canvas, W, H, size && size.scale);
    ctx.fillStyle = th.surface; ctx.fillRect(0, 0, W, H);
    const A = R.allan, g = R.grid, p = R.params, u = opts.units;
    const narrow = W < 620;
    const m = { l: 62, r: 16, t: 58, b: 84 };
    const stripH = 86, gap = 26;
    const pw = W - m.l - m.r;
    const sy0 = m.t, my0 = m.t + stripH + gap, ph = H - my0 - m.b;
    const xOf = x => m.l + (x / A.L) * pw;
    const yOf = z => my0 + ((z - A.zTop) / (A.zBase - A.zTop)) * ph;
    const mode = opts.mode || 'juxt';
    title(ctx, narrow ? 'Allan diagram' : 'Allan diagram – fault-plane juxtaposition (Allan 1989)', 8, 18, th);
    text(ctx, (narrow ? '' : 'Footwall view along strike · solid = FW tops · dashed = HW tops · ') + ({ juxt: 'coloured by juxtaposition', sgr: 'coloured by SGR', leak: 'coloured by leak risk' })[mode], 8, 34, th.text2);

    // ---- throw profile strip
    const tMax = Math.max(...A.throws) * 1.15 || 1;
    const tyOf = t => sy0 + stripH - (t / tMax) * stripH;
    ctx.strokeStyle = th.grid; ctx.lineWidth = 1;
    niceTicks(0, u.d(tMax), 3).forEach(t => {
      const y = tyOf(u.dInv(t));
      ctx.beginPath(); ctx.moveTo(m.l, y); ctx.lineTo(m.l + pw, y); ctx.stroke();
      text(ctx, tickFmt(t), m.l - 6, y + 4, th.text2, 'right');
    });
    ctx.fillStyle = th.violet; ctx.globalAlpha = 0.15; ctx.beginPath(); ctx.moveTo(xOf(A.xs[0]), tyOf(0));
    A.xs.forEach((x, j) => ctx.lineTo(xOf(x), tyOf(A.throws[j]))); ctx.lineTo(xOf(A.xs[A.nx - 1]), tyOf(0)); ctx.fill(); ctx.globalAlpha = 1;
    ctx.strokeStyle = th.violet; ctx.lineWidth = 2; ctx.beginPath();
    A.xs.forEach((x, j) => (j ? ctx.lineTo(xOf(x), tyOf(A.throws[j])) : ctx.moveTo(xOf(x), tyOf(A.throws[j])))); ctx.stroke();
    ctx.strokeStyle = th.axis; ctx.strokeRect(m.l + 0.5, sy0 + 0.5, pw, stripH);
    text(ctx, 'Throw (' + u.dl + ')', m.l + 4, sy0 + 12, th.text2);
    text(ctx, 'well', xOf(A.L / 2), sy0 - 4, th.text2, 'center');
    ctx.setLineDash([3, 3]); ctx.strokeStyle = th.text2; ctx.beginPath(); ctx.moveTo(xOf(A.L / 2), sy0); ctx.lineTo(xOf(A.L / 2), my0 + ph); ctx.stroke(); ctx.setLineDash([]);

    // ---- fault-plane image
    const sc = colorScale(opts.palette, opts.sgrMin, opts.sgrMax, opts.reverse, [p.sgrLeak, p.sgrGood]);
    const cJ = [null, hexToRgb(th.orange), hexToRgb(th.sand), hexToRgb(th.aqua), hexToRgb(th.neutral2)];
    const nA = hexToRgb(th.neutral), nB = hexToRgb(th.neutral2);
    const red = hexToRgb(th.red), green = hexToRgb(th.green), pale = hexToRgb(th.sand);
    const grad = R.gradient, fwlUsed = p.contact != null ? p.contact : A.predictedFWL;
    const off = document.createElement('canvas'); off.width = A.nx; off.height = A.nz;
    const octx = off.getContext('2d'); const img = octx.createImageData(A.nx, A.nz);
    for (let r = 0; r < A.nz; r++) {
      const z = A.zTop + r * A.dz;
      for (let j = 0; j < A.nx; j++) {
        const idx = r * A.nx + j, q = idx * 4, jx = A.juxt[idx];
        if (!jx) continue;
        let c;
        if (mode === 'juxt') c = cJ[jx];
        else if (mode === 'sgr') c = opts.ssOnly && jx !== 1 ? (jx === 4 ? nB : nA) : sc(A.sgr[idx]);
        else {
          if (jx !== 1) c = jx === 4 ? nB : nA;
          else if (A.zoneOf[A.fwIdx[idx]] !== R.targetIndex) c = pale;
          else if (fwlUsed != null && z < fwlUsed) {
            const pc = FSA.faultPc(A.sgr[idx], FSA.cAt(z, p), p.calibA);
            c = grad * (fwlUsed - z) + (p.pressureOffset || 0) >= pc ? red : green;
          } else c = pale;
        }
        img.data[q] = c[0]; img.data[q + 1] = c[1]; img.data[q + 2] = c[2]; img.data[q + 3] = 255;
      }
    }
    octx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(off, m.l, my0, pw, ph);

    // axes
    ctx.strokeStyle = th.axis; ctx.lineWidth = 1; ctx.strokeRect(m.l + 0.5, my0 + 0.5, pw, ph);
    niceTicks(u.d(A.zTop), u.d(A.zBase), 8).forEach(t => text(ctx, tickFmt(t), m.l - 6, yOf(u.dInv(t)) + 4, th.text2, 'right'));
    niceTicks(0, u.d(A.L), narrow ? 4 : 7).forEach(t => {
      const x = xOf(u.dInv(t));
      ctx.beginPath(); ctx.moveTo(x, my0 + ph); ctx.lineTo(x, my0 + ph + 4); ctx.stroke();
      text(ctx, tickFmt(t), x, my0 + ph + 16, th.text2, 'center');
    });
    text(ctx, 'Distance along fault strike (' + u.dl + ')', m.l + pw / 2, my0 + ph + 32, th.text, 'center');
    ctx.save(); ctx.translate(13, my0 + ph / 2); ctx.rotate(-Math.PI / 2); text(ctx, 'Depth (' + u.dl + ')', 0, 0, th.text, 'center'); ctx.restore();

    // horizons
    ctx.save(); ctx.beginPath(); ctx.rect(m.l, my0, pw, ph); ctx.clip();
    const line = (fn, dash, color, w) => {
      ctx.strokeStyle = color; ctx.lineWidth = w; ctx.setLineDash(dash); ctx.beginPath();
      A.xs.forEach((x, j) => (j ? ctx.lineTo(xOf(x), yOf(fn(j))) : ctx.moveTo(xOf(0), yOf(fn(j)))));
      ctx.lineTo(xOf(A.L), yOf(fn(A.nx - 1))); ctx.stroke(); ctx.setLineDash([]);
    };
    R.zones.forEach(zn => {
      if (zn.overburden || zn.name === 'Whole interval') return;
      line(j => zn.top + A.relief[j], [], th.surface, 3);
      line(j => zn.top + A.relief[j], [], th.top, 1.3);
      line(j => zn.top + A.relief[j] + A.throws[j], [5, 4], th.top, 1.2);
    });
    if (p.contact != null) {
      ctx.strokeStyle = th.contact; ctx.lineWidth = 2; ctx.setLineDash([6, 3]);
      ctx.beginPath(); ctx.moveTo(m.l, yOf(p.contact)); ctx.lineTo(m.l + pw, yOf(p.contact)); ctx.stroke(); ctx.setLineDash([]);
      text(ctx, (p.hcType === 'oil' ? 'OWC ' : 'GWC ') + fmt(u.d(p.contact), 1), m.l + pw - 4, yOf(p.contact) - 4, th.contact, 'right', 'alphabetic', '600 10px Geist, system-ui, sans-serif');
    }
    if (A.predictedFWL != null) {
      ctx.strokeStyle = th.violet; ctx.lineWidth = 2; ctx.setLineDash([2, 3]);
      ctx.beginPath(); ctx.moveTo(m.l, yOf(A.predictedFWL)); ctx.lineTo(m.l + pw, yOf(A.predictedFWL)); ctx.stroke(); ctx.setLineDash([]);
      text(ctx, 'Predicted FWL ' + fmt(u.d(A.predictedFWL), 1), m.l + pw - 4, yOf(A.predictedFWL) + 12, th.violet, 'right', 'alphabetic', '600 10px Geist, system-ui, sans-serif');
    }
    if (A.limiting) {
      const x = xOf(A.limiting.x), y = yOf(A.limiting.z);
      ctx.fillStyle = th.surface; ctx.beginPath(); ctx.arc(x, y, 8, 0, 6.283); ctx.fill();
      ctx.fillStyle = th.red; ctx.beginPath(); ctx.arc(x, y, 6, 0, 6.283); ctx.fill();
      const lab = 'Leak point · SGR ' + fmt(A.limiting.sgr, 0) + '%';
      ctx.font = '600 10px Geist, system-ui, sans-serif';
      const w = ctx.measureText(lab).width, lx = x + 12 + w > m.l + pw ? x - 12 - w : x + 12;
      ctx.fillStyle = th.surface; ctx.globalAlpha = 0.85; ctx.fillRect(lx - 3, y - 9, w + 6, 14); ctx.globalAlpha = 1;
      text(ctx, lab, lx, y + 2, th.text, 'left', 'alphabetic', '600 10px Geist, system-ui, sans-serif');
    }
    ctx.restore();
    // FW top labels (at the well)
    R.zones.forEach(zn => {
      if (zn.overburden || zn.name === 'Whole interval') return;
      const y = yOf(zn.top + A.relief[Math.floor(A.nx / 2)]);
      if (y < my0 || y > my0 + ph) return;
      ctx.font = '600 10px Geist, system-ui, sans-serif';
      const w = ctx.measureText(zn.name).width;
      ctx.fillStyle = th.surface; ctx.globalAlpha = 0.85; ctx.fillRect(m.l + 3, y - 13, w + 6, 12); ctx.globalAlpha = 1;
      text(ctx, zn.name, m.l + 6, y - 3, th.text, 'left', 'alphabetic', '600 10px Geist, system-ui, sans-serif');
    });

    // legend
    const ly = H - 26;
    let lx = m.l;
    const item = (c, lab) => {
      ctx.fillStyle = typeof c === 'string' ? c : rgb(c); ctx.fillRect(lx, ly - 9, 12, 10);
      text(ctx, lab, lx + 16, ly, th.text2); lx += 16 + ctx.measureText(lab).width + 14;
    };
    if (mode === 'juxt') { item(th.orange, 'Reservoir/reservoir'); item(th.sand, 'FW res./HW seal'); item(th.aqua, 'FW seal/HW res.'); item(th.neutral2, 'Seal/seal'); }
    else if (mode === 'leak') { item(th.red, 'Leaks (ΔP ≥ AFPD)'); item(th.green, 'Seals (ΔP < AFPD)'); item(th.sand, 'Res./res., other zone or below FWL'); item(th.neutral, 'No res./res.'); }
    else {
      const cbW = Math.min(260, pw - 60);
      for (let k = 0; k < cbW; k++) { ctx.fillStyle = rgb(sc(opts.sgrMin + (k / cbW) * (opts.sgrMax - opts.sgrMin))); ctx.fillRect(lx + k, ly - 9, 1.5, 10); }
      text(ctx, opts.sgrMin + '%', lx, ly + 14, th.text2, 'left'); text(ctx, opts.sgrMax + '%', lx + cbW, ly + 14, th.text2, 'right');
      text(ctx, 'SGR', lx + cbW + 8, ly, th.text, 'left', 'alphabetic', '600 11px Geist, system-ui, sans-serif');
    }

    return {
      hit(px, py) {
        if (px < m.l || px > m.l + pw || py < my0 || py > my0 + ph) return null;
        const j = Math.min(A.nx - 1, Math.floor(((px - m.l) / pw) * A.nx));
        const r = Math.round(((py - my0) / ph) * (A.zBase - A.zTop) / A.dz);
        const idx = r * A.nx + j, jx = A.juxt[idx];
        const z = A.zTop + r * A.dz;
        const rows = [['Distance', fmt(u.d(A.xs[j]), 0) + ' ' + u.dl], ['Depth', fmt(u.d(z), 1) + ' ' + u.dl], ['Throw', fmt(u.d(A.throws[j]), 1) + ' ' + u.dl]];
        if (!jx) return rows.concat([['', 'Outside logged interval']]);
        const zn = k => (k >= 0 && R.zones[A.zoneOf[k]] ? R.zones[A.zoneOf[k]].name : '—');
        const names = ['', 'Reservoir / Reservoir', 'FW reservoir / HW seal', 'FW seal / HW reservoir', 'Seal / Seal'];
        const pc = FSA.faultPc(A.sgr[idx], FSA.cAt(z, p), p.calibA);
        return rows.concat([['FW unit', zn(A.fwIdx[idx])], ['HW unit', zn(A.hwIdx[idx])], ['Juxtaposition', names[jx]], ['FW lithology', lithName(g, A.fwIdx[idx])], ['HW lithology', lithName(g, A.hwIdx[idx])], ['SGR', fmt(A.sgr[idx], 1) + ' %'], ['Fault Pc', fmt(u.p(pc)) + ' ' + u.pl]]);
      },
    };
  }

  /* ======================================================================== */
  /* Generic XY plot (depth on Y when cfg.depth = true)                        */
  /* ======================================================================== */
  function drawXY(canvas, cfg, th, size) {
    th = th || currentTheme();
    const W = size ? size.w : (canvas.parentElement.clientWidth - 12) || 360;
    const H = size ? size.h : cfg.height || 420;
    const ctx = setup(canvas, W, H, size && size.scale);
    ctx.fillStyle = th.surface; ctx.fillRect(0, 0, W, H);
    const m = Object.assign({ l: 58, r: 16, t: 72, b: 46 }, cfg.margin || {});
    const pw = W - m.l - m.r, ph = H - m.t - m.b;
    const [xmin, xmax] = cfg.xRange, [ymin, ymax] = cfg.yRange;
    const lx = v => (cfg.xLog ? Math.log10(Math.max(v, xmin)) : v);
    const xOf = v => m.l + ((lx(v) - lx(xmin)) / (lx(xmax) - lx(xmin))) * pw;
    const yOf = cfg.depth ? v => m.t + ((v - ymin) / (ymax - ymin)) * ph : v => m.t + ph - ((v - ymin) / (ymax - ymin)) * ph;
    title(ctx, cfg.title, 8, 18, th);
    if (cfg.subtitle) text(ctx, cfg.subtitle, 8, 34, th.text2);

    // shaded bands (vertical, x-ranges)
    (cfg.xBands || []).forEach(b => {
      ctx.fillStyle = b.color; ctx.globalAlpha = b.alpha || 0.12;
      const xa = xOf(Math.max(b.from, xmin)), xb = xOf(Math.min(b.to, xmax));
      ctx.fillRect(xa, m.t, xb - xa, ph); ctx.globalAlpha = 1;
      if (b.label) text(ctx, b.label, (xa + xb) / 2, m.t + ph - 6, th.text2, 'center', 'alphabetic', '10px Geist, system-ui, sans-serif');
    });

    // grid + ticks
    ctx.lineWidth = 1;
    const xt = cfg.xLog ? logTicks(xmin, xmax) : niceTicks(xmin, xmax, cfg.xTicks || 5);
    xt.forEach(v => {
      const x = xOf(v);
      ctx.strokeStyle = th.grid; ctx.beginPath(); ctx.moveTo(x, m.t); ctx.lineTo(x, m.t + ph); ctx.stroke();
      text(ctx, cfg.xFmt ? cfg.xFmt(v) : tickFmt(v), x, m.t + ph + 15, th.text2, 'center');
    });
    niceTicks(cfg.yFmtDomain ? cfg.yFmtDomain[0] : ymin, cfg.yFmtDomain ? cfg.yFmtDomain[1] : ymax, cfg.yTicks || 7).forEach(v => {
      const y = yOf(cfg.yInv ? cfg.yInv(v) : v);
      ctx.strokeStyle = th.grid; ctx.beginPath(); ctx.moveTo(m.l, y); ctx.lineTo(m.l + pw, y); ctx.stroke();
      text(ctx, cfg.yDec != null ? fmt(v, cfg.yDec) : tickFmt(v), m.l - 6, y + 4, th.text2, 'right');
    });
    ctx.strokeStyle = th.axis; ctx.strokeRect(m.l + 0.5, m.t + 0.5, pw, ph);
    text(ctx, cfg.xLabel, m.l + pw / 2, H - 12, th.text, 'center');
    ctx.save(); ctx.translate(13, m.t + ph / 2); ctx.rotate(-Math.PI / 2); text(ctx, cfg.yLabel, 0, 0, th.text, 'center'); ctx.restore();

    ctx.save(); ctx.beginPath(); ctx.rect(m.l, m.t, pw, ph); ctx.clip();
    // horizontal reference lines
    (cfg.hLines || []).forEach(l => {
      const y = yOf(l.y);
      ctx.strokeStyle = l.color || th.top; ctx.lineWidth = l.width || 1.2; ctx.setLineDash(l.dash || []);
      ctx.beginPath(); ctx.moveTo(m.l, y); ctx.lineTo(m.l + pw, y); ctx.stroke(); ctx.setLineDash([]);
      if (l.label) text(ctx, l.label, l.right ? m.l + pw - 4 : m.l + 4, y - 3, l.color || th.text2, l.right ? 'right' : 'left', 'alphabetic', '600 10px Geist, system-ui, sans-serif');
    });
    (cfg.vLines || []).forEach(l => {
      const x = xOf(l.x);
      ctx.strokeStyle = l.color || th.axis; ctx.lineWidth = l.width || 1.2; ctx.setLineDash(l.dash || [4, 3]);
      ctx.beginPath(); ctx.moveTo(x, m.t); ctx.lineTo(x, m.t + ph); ctx.stroke(); ctx.setLineDash([]);
      if (l.label) text(ctx, l.label, x + 3, m.t + 12, l.color || th.text2, 'left', 'alphabetic', '600 10px Geist, system-ui, sans-serif');
    });
    // series
    cfg.series.forEach(s => {
      ctx.strokeStyle = s.color; ctx.fillStyle = s.color; ctx.lineWidth = s.width || 2;
      ctx.setLineDash(s.dash || []);
      if (s.type === 'points') {
        for (let i = 0; i < s.x.length; i++) {
          if (!Number.isFinite(s.x[i]) || !Number.isFinite(s.y[i])) continue;
          ctx.beginPath(); ctx.arc(xOf(s.x[i]), yOf(s.y[i]), s.r || 2.2, 0, 6.283); ctx.fill();
        }
      } else if (s.type === 'fill') {
        ctx.globalAlpha = s.alpha || 0.18; ctx.beginPath();
        let open = false;
        const flush = (iEnd, iStart) => {
          ctx.lineTo(xOf(s.base != null ? s.base : xmin), yOf(s.y[iEnd]));
          ctx.lineTo(xOf(s.base != null ? s.base : xmin), yOf(s.y[iStart]));
          ctx.closePath();
        };
        let start = 0;
        for (let i = 0; i < s.x.length; i++) {
          const ok = Number.isFinite(s.x[i]) && Number.isFinite(s.y[i]);
          if (ok && !open) { ctx.moveTo(xOf(s.x[i]), yOf(s.y[i])); open = true; start = i; }
          else if (ok) ctx.lineTo(xOf(s.x[i]), yOf(s.y[i]));
          else if (open) { flush(i - 1, start); open = false; }
        }
        if (open) flush(s.x.length - 1, start);
        ctx.fill(); ctx.globalAlpha = 1;
      } else {
        ctx.beginPath();
        let pen = false;
        for (let i = 0; i < s.x.length; i++) {
          const ok = Number.isFinite(s.x[i]) && Number.isFinite(s.y[i]);
          if (!ok) { pen = false; continue; }
          const x = xOf(Math.min(Math.max(s.x[i], cfg.xLog ? xmin : -1e12), 1e12)), y = yOf(s.y[i]);
          pen ? ctx.lineTo(x, y) : ctx.moveTo(x, y); pen = true;
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);
    });
    (cfg.markers || []).forEach(mk => {
      const x = xOf(mk.x), y = yOf(mk.y);
      ctx.fillStyle = th.surface; ctx.beginPath(); ctx.arc(x, y, 7, 0, 6.283); ctx.fill();
      ctx.fillStyle = mk.color; ctx.beginPath(); ctx.arc(x, y, 5, 0, 6.283); ctx.fill();
      if (mk.label) {
        ctx.font = '600 10px Geist, system-ui, sans-serif';
        const w = ctx.measureText(mk.label).width;
        const lxp = x + 10 + w > m.l + pw ? x - 10 - w : x + 10;
        ctx.fillStyle = th.surface; ctx.globalAlpha = 0.85; ctx.fillRect(lxp - 3, y - 9, w + 6, 14); ctx.globalAlpha = 1;
        text(ctx, mk.label, lxp, y + 2, th.text, 'left', 'alphabetic', '600 10px Geist, system-ui, sans-serif');
      }
    });
    ctx.restore();

    // legend (left-aligned row under the subtitle)
    const leg = cfg.series.filter(s => s.name);
    ctx.font = '11px Geist, system-ui, sans-serif';
    const total = leg.reduce((a, s) => a + 32 + ctx.measureText(s.name).width, 0);
    let lxp = m.l, ly = total > W - m.l - m.r ? m.t - 26 : m.t - 12;
    leg.forEach(s => {
      const w = ctx.measureText(s.name).width;
      if (lxp + 20 + w > W - m.r) { lxp = m.l; ly += 14; }
      ctx.strokeStyle = s.color; ctx.fillStyle = s.color; ctx.lineWidth = 2; ctx.setLineDash(s.dash || []);
      if (s.type === 'points') { ctx.beginPath(); ctx.arc(lxp + 7, ly - 4, 3, 0, 6.283); ctx.fill(); }
      else if (s.type === 'fill') { ctx.globalAlpha = 0.35; ctx.fillRect(lxp, ly - 9, 14, 10); ctx.globalAlpha = 1; }
      else { ctx.beginPath(); ctx.moveTo(lxp, ly - 4); ctx.lineTo(lxp + 14, ly - 4); ctx.stroke(); }
      ctx.setLineDash([]);
      text(ctx, s.name, lxp + 18, ly, th.text, 'left');
      lxp += 18 + w + 14;
    });

    return {
      hit(px, py) {
        if (px < m.l || px > m.l + pw || py < m.t || py > m.t + ph || !cfg.hover) return null;
        const v = cfg.depth ? ymin + ((py - m.t) / ph) * (ymax - ymin) : (cfg.xLog ? Math.pow(10, lx(xmin) + ((px - m.l) / pw) * (lx(xmax) - lx(xmin))) : xmin + ((px - m.l) / pw) * (xmax - xmin));
        return cfg.hover(v);
      },
    };
  }

  function logTicks(min, max) {
    const out = [];
    for (let e = Math.floor(Math.log10(min)); e <= Math.ceil(Math.log10(max)); e++) {
      const v = Math.pow(10, e);
      if (v >= min * 0.999 && v <= max * 1.001) out.push(v);
    }
    return out;
  }

  /* ---------------- Tooltip binding ---------------- */
  function bindHover(canvas, getHit) {
    const tip = document.getElementById('tooltip');
    const move = e => {
      const r = canvas.getBoundingClientRect();
      const pt = e.touches ? e.touches[0] : e;
      const h = getHit() && getHit().hit(pt.clientX - r.left, pt.clientY - r.top);
      if (!h) { tip.hidden = true; return; }
      tip.innerHTML = h.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join('');
      tip.hidden = false;
      const tw = tip.offsetWidth, thh = tip.offsetHeight;
      let x = pt.clientX + 14, y = pt.clientY + 14;
      if (x + tw > window.innerWidth - 8) x = pt.clientX - tw - 14;
      if (y + thh > window.innerHeight - 8) y = pt.clientY - thh - 14;
      tip.style.left = x + 'px'; tip.style.top = y + 'px';
    };
    canvas.addEventListener('mousemove', move);
    canvas.addEventListener('touchmove', move, { passive: true });
    canvas.addEventListener('mouseleave', () => (tip.hidden = true));
    canvas.addEventListener('touchend', () => (tip.hidden = true));
  }

  root.Plots = { formColor, PALETTES, colorScale, LIGHT, DARK, currentTheme, drawLog, drawTriangle, drawAllan, drawXY, crossplotConfig, lithColor, lithName, bindHover, fmt, hexToRgb };
})(typeof self !== 'undefined' ? self : this);
