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
    surface: '#ffffff', text: '#1d2433', text2: '#5b6474', grid: '#e6e8ee', axis: '#9aa1ad',
    sand: '#e9c46a', shale: '#8a8f99', blue: '#257de0', orange: '#f47230', aqua: '#00a889', violet: '#6a4ce2',
    red: '#d6403a', green: '#2e9e4f', amber: '#f2a600', top: '#3a3f4b', contact: '#257de0', neutral: '#cfd3da', neutral2: '#a9aeb8',
  };
  const DARK = {
    surface: '#161b26', text: '#e8ebf1', text2: '#9aa3b2', grid: '#273042', axis: '#5d677a',
    sand: '#d9b356', shale: '#7d8492', blue: '#338ced', orange: '#e76624', aqua: '#00a888', violet: '#9887ef',
    red: '#eb6263', green: '#0aac23', amber: '#d28e05', top: '#c9cfda', contact: '#338ced', neutral: '#3a4253', neutral2: '#596276',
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
    ctx.font = font || '11px Inter, system-ui, sans-serif';
    ctx.fillText(s, x, y);
  }

  function title(ctx, s, x, y, th) {
    text(ctx, s, x, y, th.text, 'left', 'alphabetic', '600 13px Inter, system-ui, sans-serif');
  }

  /* ======================================================================== */
  /* Well log panel: GR + Vsh tracks with formation tops and contact           */
  /* ======================================================================== */
  function drawLog(canvas, R, opts, th, size) {
    th = th || currentTheme();
    const W = size ? size.w : (canvas.parentElement.clientWidth - 12) || 360;
    const H = size ? size.h : opts.height || 620;
    const ctx = setup(canvas, W, H, size && size.scale);
    ctx.fillStyle = th.surface; ctx.fillRect(0, 0, W, H);
    const g = R.grid, u = opts.units;
    const m = { l: 56, r: 10, t: 46, b: 26 };
    const litW = 26;
    const trackW = (W - m.l - m.r - litW - 16) / 2;
    const x0 = m.l, x1 = x0 + trackW + 8, x2 = x1 + trackW + 8;
    const yOf = z => m.t + ((z - g.top) / (g.base - g.top)) * (H - m.t - m.b);
    title(ctx, 'Well log & formation tops', 8, 18, th);

    // depth axis
    ctx.strokeStyle = th.grid; ctx.lineWidth = 1;
    niceTicks(u.d(g.top), u.d(g.base), 8).forEach(t => {
      const y = yOf(u.dInv(t));
      ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(W - m.r, y); ctx.stroke();
      text(ctx, fmt(t, 0), x0 - 6, y + 4, th.text2, 'right');
    });
    text(ctx, 'Depth (' + u.dl + ')', 8, H - 8, th.text2);

    // Track headers
    const grMin = 0, grMax = Math.max(150, Math.ceil(Math.max(...g.gr) / 10) * 10);
    text(ctx, 'GR (API)', x0 + trackW / 2, 34, th.text, 'center', 'alphabetic', '600 11px Inter, system-ui, sans-serif');
    text(ctx, grMin, x0, m.t - 4, th.text2, 'left');
    text(ctx, grMax, x0 + trackW, m.t - 4, th.text2, 'right');
    text(ctx, 'Vsh', x1 + trackW / 2, 34, th.text, 'center', 'alphabetic', '600 11px Inter, system-ui, sans-serif');
    text(ctx, '0', x1, m.t - 4, th.text2, 'left');
    text(ctx, '1', x1 + trackW, m.t - 4, th.text2, 'right');
    text(ctx, 'Lith', x2 + litW / 2, 34, th.text, 'center', 'alphabetic', '600 11px Inter, system-ui, sans-serif');

    // GR cutoffs
    const gx = v => x0 + ((v - grMin) / (grMax - grMin)) * trackW;
    ctx.setLineDash([3, 3]); ctx.strokeStyle = th.axis;
    [g.grClean, g.grShale].forEach(v => { ctx.beginPath(); ctx.moveTo(gx(v), m.t); ctx.lineTo(gx(v), H - m.b); ctx.stroke(); });
    ctx.setLineDash([]);

    // Vsh fill & lithology column
    for (let i = 0; i < g.z.length; i++) {
      const y = yOf(g.z[i]), h = Math.max(1, yOf(g.z[i] + g.step) - y + 0.5);
      ctx.fillStyle = g.sand[i] ? th.sand : th.neutral;
      ctx.fillRect(x1, y, g.vsh[i] * trackW, h);
      ctx.fillStyle = g.sand[i] ? th.sand : th.shale;
      ctx.fillRect(x2, y, litW, h);
    }
    // Vsh cutoff line
    const cx = x1 + opts.vshCutoff * trackW;
    ctx.setLineDash([3, 3]); ctx.strokeStyle = th.red; ctx.beginPath(); ctx.moveTo(cx, m.t); ctx.lineTo(cx, H - m.b); ctx.stroke(); ctx.setLineDash([]);

    // GR curve
    ctx.strokeStyle = th.green; ctx.lineWidth = 1.2; ctx.beginPath();
    g.z.forEach((z, i) => { const x = gx(g.gr[i]), y = yOf(z); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
    ctx.stroke();

    // frames
    ctx.strokeStyle = th.axis; ctx.lineWidth = 1;
    [[x0, trackW], [x1, trackW], [x2, litW]].forEach(([x, w]) => ctx.strokeRect(x + 0.5, m.t + 0.5, w, H - m.t - m.b));

    // tops & contact
    drawTops(ctx, R, yOf, x0, x2 + litW, th, u);
    return { yOf, m, W, H };
  }

  function drawTops(ctx, R, yOf, xa, xb, th, u, noLabels) {
    ctx.lineWidth = 1.4;
    R.zones.forEach(zn => {
      if (zn.overburden || zn.name === 'Whole interval') return;
      const y = yOf(zn.top);
      ctx.strokeStyle = th.top; ctx.beginPath(); ctx.moveTo(xa, y); ctx.lineTo(xb, y); ctx.stroke();
      if (!noLabels) {
        ctx.font = '600 10px Inter, system-ui, sans-serif';
        const w = ctx.measureText(zn.name).width;
        ctx.fillStyle = th.surface; ctx.globalAlpha = 0.85; ctx.fillRect(xa + 2, y + 1, w + 6, 13); ctx.globalAlpha = 1;
        text(ctx, zn.name, xa + 5, y + 11, th.text, 'left', 'alphabetic', '600 10px Inter, system-ui, sans-serif');
      }
    });
    const c = R.params.contact;
    if (c != null && Number.isFinite(c)) {
      const y = yOf(c);
      ctx.strokeStyle = th.contact; ctx.lineWidth = 2; ctx.setLineDash([6, 3]);
      ctx.beginPath(); ctx.moveTo(xa, y); ctx.lineTo(xb, y); ctx.stroke(); ctx.setLineDash([]);
      text(ctx, (R.params.hcType === 'oil' ? 'OWC ' : 'GWC ') + fmt(u.d(c), 1), xb - 4, y - 4, th.contact, 'right', 'alphabetic', '600 10px Inter, system-ui, sans-serif');
    }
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
    const m = { l: 92, r: 18, t: 70, b: 92 };
    const narrow = W < 620;
    const pw = W - m.l - m.r, ph = H - m.t - m.b;
    const yOf = z => m.t + ((z - g.top) / (g.base - g.top)) * ph;
    const xOf = t => m.l + (t / T.maxThrow) * pw;
    title(ctx, narrow ? 'Triangle diagram – SGR' : 'Triangle diagram – SGR along the fault (Yielding et al. 1997)', 8, 18, th);
    text(ctx, narrow ? 'Solid = FW tops · dashed = HW tops' : 'Footwall stratigraphy vs. throw · dashed = hanging-wall tops · ' + (opts.ssOnly ? 'SGR shown on sand–sand windows only' : 'SGR coloured everywhere'), 8, 34, th.text2);

    // heat map via offscreen image
    const sc = colorScale(opts.palette, opts.sgrMin, opts.sgrMax, opts.reverse, [R.params.sgrLeak, R.params.sgrGood]);
    const off = document.createElement('canvas');
    off.width = T.nT; off.height = T.n;
    const octx = off.getContext('2d');
    const img = octx.createImageData(T.nT, T.n);
    const nA = hexToRgb(th.neutral), nB = hexToRgb(th.neutral2);
    for (let i = 0; i < T.n; i++) {
      for (let j = 0; j < T.nT; j++) {
        const idx = i * T.nT + j, p = idx * 4;
        const jx = T.juxt[idx];
        if (!jx) { img.data[p + 3] = 0; continue; }
        let c;
        if (opts.ssOnly && jx !== 1) c = jx === 4 ? nB : nA;
        else c = sc(T.sgr[idx]);
        img.data[p] = c[0]; img.data[p + 1] = c[1]; img.data[p + 2] = c[2]; img.data[p + 3] = 255;
      }
    }
    octx.putImageData(img, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(off, m.l, m.t, pw, ph);

    // lithology column on the left
    const lx = m.l - 30;
    for (let i = 0; i < g.z.length; i++) {
      const y = yOf(g.z[i]), h = Math.max(1, yOf(g.z[i] + g.step) - y + 0.5);
      ctx.fillStyle = g.sand[i] ? th.sand : th.shale;
      ctx.fillRect(lx, y, 22, h);
    }
    ctx.strokeStyle = th.axis; ctx.strokeRect(lx + 0.5, m.t + 0.5, 22, ph);
    text(ctx, 'FW', lx + 11, m.t - 6, th.text2, 'center');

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
    // selected throw
    const xt = xOf(R.params.throw);
    ctx.strokeStyle = th.surface; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(xt, m.t); ctx.lineTo(xt, m.t + ph); ctx.stroke();
    ctx.strokeStyle = th.text; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(xt, m.t); ctx.lineTo(xt, m.t + ph); ctx.stroke();
    ctx.restore();
    text(ctx, 'Throw ' + fmt(u.d(R.params.throw), 0) + ' ' + u.dl, xt, m.t - 6, th.text, 'center', 'alphabetic', '600 11px Inter, system-ui, sans-serif');
    // top labels at the left of plot
    R.zones.forEach(zn => {
      if (zn.overburden || zn.name === 'Whole interval') return;
      const y = yOf(zn.top);
      ctx.font = '600 10px Inter, system-ui, sans-serif';
      const w = ctx.measureText(zn.name).width;
      ctx.fillStyle = th.surface; ctx.globalAlpha = 0.85; ctx.fillRect(m.l + 3, y - 13, w + 6, 12); ctx.globalAlpha = 1;
      text(ctx, zn.name, m.l + 6, y - 3, th.text, 'left', 'alphabetic', '600 10px Inter, system-ui, sans-serif');
    });

    // colour bar
    const cbY = H - 34, cbX = m.l, cbW = Math.min(pw, 360);
    const pal = PALETTES[opts.palette] || PALETTES.viridis;
    if (pal.discrete) {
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
    text(ctx, 'SGR', cbX + cbW + 10, cbY + 9, th.text, 'left', 'alphabetic', '600 11px Inter, system-ui, sans-serif');
    if (opts.ssOnly) {
      const lx2 = cbX + cbW + 50;
      ctx.fillStyle = th.neutral; ctx.fillRect(lx2, cbY, 12, 10); text(ctx, 'sand/shale', lx2 + 16, cbY + 9, th.text2);
      ctx.fillStyle = th.neutral2; ctx.fillRect(lx2 + 86, cbY, 12, 10); text(ctx, 'shale/shale', lx2 + 102, cbY + 9, th.text2);
    }

    return {
      hit(px, py) {
        if (px < m.l || px > m.l + pw || py < m.t || py > m.t + ph) return null;
        const z = g.top + ((py - m.t) / ph) * (g.base - g.top);
        const t = ((px - m.l) / pw) * T.maxThrow;
        const i = Math.round((z - g.top) / g.step), j = Math.round((t / T.maxThrow) * (T.nT - 1));
        const idx = i * T.nT + j;
        const jx = T.juxt[idx];
        if (!jx) return null;
        const names = ['', 'Sand / Sand', 'FW sand / HW shale', 'FW shale / HW sand', 'Shale / Shale'];
        const sgr = T.sgr[idx];
        return [
          ['Footwall depth', fmt(u.d(g.z[i]), 1) + ' ' + u.dl],
          ['Throw', fmt(u.d(T.throws[j]), 1) + ' ' + u.dl],
          ['HW depth', fmt(u.d(g.z[i] - T.throws[j]), 1) + ' ' + u.dl],
          ['Juxtaposition', names[jx]],
          ['SGR', fmt(sgr, 1) + ' %'],
          ['Seal class', FSA.sealClass(sgr, R.params)],
        ];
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
      if (b.label) text(ctx, b.label, (xa + xb) / 2, m.t + ph - 6, th.text2, 'center', 'alphabetic', '10px Inter, system-ui, sans-serif');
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
      if (l.label) text(ctx, l.label, l.right ? m.l + pw - 4 : m.l + 4, y - 3, l.color || th.text2, l.right ? 'right' : 'left', 'alphabetic', '600 10px Inter, system-ui, sans-serif');
    });
    (cfg.vLines || []).forEach(l => {
      const x = xOf(l.x);
      ctx.strokeStyle = l.color || th.axis; ctx.lineWidth = l.width || 1.2; ctx.setLineDash(l.dash || [4, 3]);
      ctx.beginPath(); ctx.moveTo(x, m.t); ctx.lineTo(x, m.t + ph); ctx.stroke(); ctx.setLineDash([]);
      if (l.label) text(ctx, l.label, x + 3, m.t + 12, l.color || th.text2, 'left', 'alphabetic', '600 10px Inter, system-ui, sans-serif');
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
        ctx.font = '600 10px Inter, system-ui, sans-serif';
        const w = ctx.measureText(mk.label).width;
        const lxp = x + 10 + w > m.l + pw ? x - 10 - w : x + 10;
        ctx.fillStyle = th.surface; ctx.globalAlpha = 0.85; ctx.fillRect(lxp - 3, y - 9, w + 6, 14); ctx.globalAlpha = 1;
        text(ctx, mk.label, lxp, y + 2, th.text, 'left', 'alphabetic', '600 10px Inter, system-ui, sans-serif');
      }
    });
    ctx.restore();

    // legend (left-aligned row under the subtitle)
    const leg = cfg.series.filter(s => s.name);
    ctx.font = '11px Inter, system-ui, sans-serif';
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

  root.Plots = { PALETTES, colorScale, LIGHT, DARK, currentTheme, drawLog, drawTriangle, drawXY, bindHover, fmt, hexToRgb };
})(typeof self !== 'undefined' ? self : this);
