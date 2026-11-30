/*
 * FaultSeal Pro – 3-D geological block diagram of the fault (no WebGL / no
 * libraries: orthographic projection + painter's algorithm on a 2-D canvas,
 * so it runs offline and inside a mobile WebView).
 *
 * Model frame (display units):
 *   X  along strike 0 … Lx
 *   Y  across strike; footwall at −Y, hanging wall at +Y
 *   Z  up; Z = 0 is the top of the depth window, Z = −Hz its base
 * The fault plane passes through (Y = 0, Z = 0) and dips toward +Y:
 *   Y = −Z / tan(dip)
 * Hanging-wall beds are the footwall beds displaced down by the throw T(x).
 */
(function (root) {
  'use strict';

  const LX = 1.6, WF = 0.75, WH_EXTRA = 0.75;

  /* ---------------- colour helpers ---------------- */
  function toRgb(c) {
    if (Array.isArray(c)) return c;
    if (c[0] === '#') { const n = parseInt(c.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
    const m = c.match(/\d+(\.\d+)?/g); return m ? m.slice(0, 3).map(Number) : [128, 128, 128];
  }
  function shade(c, k) {
    const [r, g, b] = toRgb(c);
    return `rgb(${Math.min(255, r * k) | 0},${Math.min(255, g * k) | 0},${Math.min(255, b * k) | 0})`;
  }
  const norm = v => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
  const LIGHT_DIR = norm([-0.35, 0.5, 0.85]);

  /* ---------------- model ---------------- */
  function build(R, o, th) {
    const Pl = root.Plots;
    const g = R.grid, p = R.params, A = R.allan;
    const L = A ? A.L : 3000;
    const useAllan = o.throwMode === 'allan' && !!A;
    const T = xm => (useAllan ? Math.max(0, FSA.throwAt(xm, L, p.throw, A.settings)) : p.throw);
    const nxs = useAllan ? 40 : 1;
    const xsM = Array.from({ length: nxs + 1 }, (_, i) => (i * L) / nxs);
    const Ts = xsM.map(T);
    const maxT = Math.max(...Ts);
    const tz = R.zones[R.targetIndex] || R.zones[0];

    // depth window (metres)
    let dTop = Number.isFinite(o.dTop) ? o.dTop : Math.max(g.top + maxT, tz.top - 2 * maxT);
    let dBase = Number.isFinite(o.dBase) ? o.dBase : Math.min(g.base, tz.base + maxT);
    dTop = Math.max(g.top, Math.min(dTop, g.base - 10));
    dBase = Math.min(g.base, Math.max(dBase, dTop + 10));

    const Hz = 1.0 * (o.height || 1);
    const kz = Hz / (dBase - dTop);
    const tanD = Math.tan(((o.dip || 60) * Math.PI) / 180);
    const Yp = Z => -Z / tanD;
    const Zb = -Hz;
    const WH = Yp(Zb) + WH_EXTRA;
    const xOf = xm => (xm / L) * LX;
    const zOf = d => -(d - dTop) * kz;
    const tOf = t => Math.min(Hz * 0.97, t * kz);
    const sep = o.hwMode === 'open' ? (o.open || 0) * Hz * 0.9 : 0;   // slide down-dip
    const dipR = ((o.dip || 60) * Math.PI) / 180;
    const gapY = o.hwMode === 'open' ? (o.open || 0) * 0.12 : 0;        // small opening across the fault
    const nF = norm([0, 1, 1 / tanD]);

    const inside = d => d >= g.top && d <= g.base;
    const idx = d => Math.max(0, Math.min(g.z.length - 1, Math.round((d - g.top) / g.step)));
    const litCol = d => (inside(d) ? Pl.lithColor(g, idx(d), th) : th.neutral);
    const lithLabel = d => (inside(d) ? Pl.lithName(g, idx(d)) : 'outside log');
    const zoneName = d => { const z = R.zones.find(zn => d >= zn.top && d < zn.base); return z ? z.name : '—'; };
    const fmtD = d => Pl.fmt(o.units.d(d), 1) + ' ' + o.units.dl;

    // bed runs (same lithology colour), merged below a minimum thickness
    const beds = [];
    const minTh = (dBase - dTop) / 300;
    for (let d = dTop - maxT; d < dBase; d += g.step) {
      const c = litCol(d), last = beds[beds.length - 1];
      if (last && last.color === c) last.d2 = d + g.step;
      else if (last && last.d2 - last.d1 < minTh) { last.d2 = d + g.step; last.color = c; }
      else beds.push({ d1: d, d2: d + g.step, color: c });
    }

    // fault-face colouring
    const sc = Pl.colorScale(o.palette || 'viridis', o.sgrMin ?? 0, o.sgrMax ?? 80, o.reverse, [p.sgrLeak, p.sgrGood]);
    const cJ = [th.neutral, th.orange, th.sand, th.aqua, th.neutral2];
    const grad = R.gradient, fwlUsed = p.contact != null ? p.contact : (useAllan ? A.predictedFWL : R.target.predictedFWL);
    function faultCell(d, t) {
      const i = idx(d), h = d - t;
      if (!inside(d) || !inside(h)) return { color: th.neutral, info: [['Fault plane', 'outside logged interval']] };
      const k = Math.round(t / g.step), j = i - k;
      const sgr = k === 0 ? g.vsh[i] * 100 : ((g.cum[i + 1] - g.cum[i + 1 - k]) / k) * 100;
      const fs = g.sand[i], hs = g.sand[j];
      const jx = fs && hs ? 1 : fs ? 2 : hs ? 3 : 4;
      const pc = FSA.faultPc(sgr, FSA.cAt(d, p), p.calibA);
      let color;
      if (o.faultMode === 'sgr') color = sc(sgr);
      else if (o.faultMode === 'lith') color = litCol(d);
      else if (o.faultMode === 'leak') {
        if (jx !== 1) color = jx === 4 ? th.neutral2 : th.neutral;
        else if (zoneName(d) !== tz.name) color = th.sand;
        else if (fwlUsed != null && d < fwlUsed) color = grad * (fwlUsed - d) + (p.pressureOffset || 0) >= pc ? th.red : th.green;
        else color = th.sand;
      } else color = cJ[jx];
      const names = ['', 'Reservoir / Reservoir', 'FW reservoir / HW seal', 'FW seal / HW reservoir', 'Seal / Seal'];
      return {
        color, key: (Array.isArray(color) ? color.join(',') : color),
        info: [['Fault plane depth', fmtD(d)], ['Throw', Pl.fmt(o.units.d(t), 1) + ' ' + o.units.dl], ['FW unit', zoneName(d)], ['FW lithology', lithLabel(d)],
          ['HW unit', zoneName(h)], ['HW lithology', lithLabel(h)], ['Juxtaposition', names[jx]], ['SGR', Pl.fmt(sgr, 1) + ' %'], ['Fault Pc', Pl.fmt(o.units.p(pc)) + ' ' + o.units.pl]],
      };
    }

    const fw = [], hw = [];
    const face = (normal, extra) => Object.assign({ normal, polys: [], outline: null, overlay: [] }, extra || {});
    const stripInfo = (block, d1, d2) => [['Block', block], ['Unit', zoneName((d1 + d2) / 2)], ['Lithology', lithLabel((d1 + d2) / 2)], ['Interval', fmtD(d1) + ' – ' + fmtD(d2)]];

    /* ---------- footwall ---------- */
    const fTop = face([0, 0, 1], { name: 'Footwall' });
    fTop.polys.push({ pts: [[0, -WF, 0], [LX, -WF, 0], [LX, 0, 0], [0, 0, 0]], color: litCol(dTop), info: [['Block', 'Footwall – top surface'], ['Unit', zoneName(dTop)], ['Lithology', lithLabel(dTop)]] });
    fTop.outline = fTop.polys[0].pts;
    fw.push(fTop);
    [[0, [-1, 0, 0]], [LX, [1, 0, 0]]].forEach(([x, n]) => {
      const f = face(n, { tag: x === 0 ? 'fwFront' : 'fwBack' });
      beds.forEach(b => {
        const d1 = Math.max(b.d1, dTop), d2 = Math.min(b.d2, dBase);
        if (d2 <= d1) return;
        const Z1 = zOf(d1), Z2 = zOf(d2);
        f.polys.push({ pts: [[x, -WF, Z1], [x, Yp(Z1), Z1], [x, Yp(Z2), Z2], [x, -WF, Z2]], color: b.color, info: stripInfo('Footwall', d1, d2) });
      });
      f.outline = [[x, -WF, 0], [x, 0, 0], [x, Yp(Zb), Zb], [x, -WF, Zb]];
      fw.push(f);
    });
    const fSide = face([0, -1, 0]);
    beds.forEach(b => {
      const d1 = Math.max(b.d1, dTop), d2 = Math.min(b.d2, dBase);
      if (d2 <= d1) return;
      const Z1 = zOf(d1), Z2 = zOf(d2);
      fSide.polys.push({ pts: [[0, -WF, Z1], [LX, -WF, Z1], [LX, -WF, Z2], [0, -WF, Z2]], color: b.color, info: stripInfo('Footwall', d1, d2) });
    });
    fSide.outline = [[0, -WF, 0], [LX, -WF, 0], [LX, -WF, Zb], [0, -WF, Zb]];
    fw.push(fSide);
    fw.push(face([0, 0, -1], { polys: [{ pts: [[0, -WF, Zb], [LX, -WF, Zb], [LX, Yp(Zb), Zb], [0, Yp(Zb), Zb]], color: th.neutral2 }] }));

    // footwall fault face, coloured cell columns (runs merged vertically)
    const nr = 220;
    const fFault = face(nF, { tag: 'fault', name: 'Fault plane', labelAt: [LX * 0.25, Yp(-0.06 * Hz), -0.06 * Hz] });
    for (let c = 0; c < nxs; c++) {
      const xm = (xsM[c] + xsM[c + 1]) / 2, t = T(xm), x1 = xOf(xsM[c]), x2 = xOf(xsM[c + 1]);
      let run = null;
      const flush = () => { if (run) fFault.polys.push({ pts: [[x1, Yp(run.Z1), run.Z1], [x2, Yp(run.Z1), run.Z1], [x2, Yp(run.Z2), run.Z2], [x1, Yp(run.Z2), run.Z2]], color: run.color, info: run.info }); };
      for (let r = 0; r < nr; r++) {
        const Z1 = -(r / nr) * Hz, Z2 = -((r + 1) / nr) * Hz;
        const d = dTop + ((r + 0.5) / nr) * (dBase - dTop);
        const cell = faultCell(d, t);
        if (run && run.key === cell.key) { run.Z2 = Z2; }
        else { flush(); run = { Z1, Z2, color: cell.color, key: cell.key, info: cell.info }; }
      }
      flush();
    }
    fFault.outline = [[0, 0, 0], [LX, 0, 0], [LX, Yp(Zb), Zb], [0, Yp(Zb), Zb]];
    // horizon cut-off lines on the fault plane: FW tops solid, HW tops dashed
    const tops = R.zones.filter(zn => !zn.overburden && zn.name !== 'Whole interval');
    tops.forEach(zn => {
      if (zn.top >= dTop && zn.top <= dBase) { const Z = zOf(zn.top); fFault.overlay.push({ pts: [[0, Yp(Z), Z], [LX, Yp(Z), Z]], color: th.top, width: 1.4 }); }
      const pts = xsM.map((xm, i) => { const Z = zOf(zn.top + Ts[i]); return Z <= 0 && Z >= Zb ? [xOf(xm), Yp(Z), Z] : null; }).filter(Boolean);
      if (pts.length > 1) fFault.overlay.push({ pts, color: th.top, width: 1.2, dash: [5, 4] });
    });
    if (p.contact != null && p.contact > dTop && p.contact < dBase) {
      const Zc = zOf(p.contact);
      fFault.overlay.push({ pts: [[0, Yp(Zc), Zc], [LX, Yp(Zc), Zc]], color: th.contact, width: 2.2, dash: [7, 4] });
      fw.filter(f => f.tag === 'fwFront' || f.tag === 'fwBack').forEach(f => { const x = f.tag === 'fwFront' ? 0 : LX; f.overlay.push({ pts: [[x, -WF, Zc], [x, Yp(Zc), Zc]], color: th.contact, width: 2.2, dash: [7, 4] }); });
    }
    // controlling leak point
    const lim = useAllan ? A.limiting && { x: A.limiting.x, d: A.limiting.z } : R.target.limitingDepth != null && { x: L / 2, d: R.target.limitingDepth };
    if (lim && lim.d > dTop && lim.d < dBase) { const Z = zOf(lim.d); fFault.overlay.push({ point: [xOf(lim.x), Yp(Z), Z], color: th.red, label: 'Leak point' }); }
    fw.push(fFault);

    /* ---------- hanging wall (shifted by sep along +Y) ---------- */
    const S = pt => [pt[0], pt[1] + sep * Math.cos(dipR) + gapY, pt[2] - sep * Math.sin(dipR)];
    const ts = Ts.map(tOf);
    const hTop = face([0, 0, 1], { name: 'Hanging wall' });
    for (let i = 0; i < nxs; i++) {
      const xa = xOf(xsM[i]), xb = xOf(xsM[i + 1]);
      hTop.polys.push({ pts: [[xa, Yp(-ts[i]), -ts[i]], [xb, Yp(-ts[i + 1]), -ts[i + 1]], [xb, WH, -ts[i + 1]], [xa, WH, -ts[i]]].map(S), color: litCol(dTop), info: [['Block', 'Hanging wall – top surface'], ['Unit', zoneName(dTop)], ['Lithology', lithLabel(dTop)]] });
    }
    hTop.outline = [[0, Yp(-ts[0]), -ts[0]]].concat(xsM.map((xm, i) => [xOf(xm), Yp(-ts[i]), -ts[i]]).slice(1), [[LX, WH, -ts[nxs]], [0, WH, -ts[0]]]).map(S);
    hw.push(hTop);
    [[0, [-1, 0, 0], 0], [LX, [1, 0, 0], nxs]].forEach(([x, n, ii]) => {
      const f = face(n), t = Ts[ii];
      beds.forEach(b => {
        const Z1 = Math.min(zOf(b.d1 + t), -ts[ii]), Z2 = Math.max(zOf(b.d2 + t), Zb);
        if (b.d1 < dTop - 1e-6 && b.d2 <= dTop) return;
        if (Z2 >= Z1) return;
        f.polys.push({ pts: [[x, Yp(Z1), Z1], [x, WH, Z1], [x, WH, Z2], [x, Yp(Z2), Z2]].map(S), color: b.color, info: stripInfo('Hanging wall', b.d1, b.d2) });
      });
      f.outline = [[x, Yp(-ts[ii]), -ts[ii]], [x, WH, -ts[ii]], [x, WH, Zb], [x, Yp(Zb), Zb]].map(S);
      if (p.contact != null) {
        // in the hanging wall the contact is a flat level (same depth both walls)
        const Zc = zOf(p.contact);
        if (Zc < -ts[ii] && Zc > Zb) f.overlay.push({ pts: [[x, Yp(Zc), Zc], [x, WH, Zc]].map(S), color: th.contact, width: 2.2, dash: [7, 4] });
      }
      hw.push(f);
    });
    const hSide = face([0, 1, 0]);
    beds.forEach(b => {
      if (b.d2 <= dTop) return;
      const top = [], bot = [];
      let any = false;
      xsM.forEach((xm, i) => {
        const Z1 = Math.max(Zb, Math.min(zOf(Math.max(b.d1, dTop) + Ts[i]), -ts[i])), Z2 = Math.max(Zb, zOf(b.d2 + Ts[i]));
        if (Z1 > Z2) any = true;
        top.push([xOf(xm), WH, Z1]); bot.push([xOf(xm), WH, Z2]);
      });
      if (any) hSide.polys.push({ pts: top.concat(bot.reverse()).map(S), color: b.color, info: stripInfo('Hanging wall', b.d1, b.d2) });
    });
    hSide.outline = xsM.map((xm, i) => [xOf(xm), WH, -ts[i]]).concat([[LX, WH, Zb], [0, WH, Zb]]).map(S);
    hw.push(hSide);
    hw.push(face([0, 0, -1], { polys: [{ pts: [[0, Yp(Zb), Zb], [LX, Yp(Zb), Zb], [LX, WH, Zb], [0, WH, Zb]].map(S), color: th.neutral2 }] }));
    // hanging-wall fault face (seen when the blocks are pulled apart and viewed from the footwall side)
    const hFault = face([0, -nF[1], -nF[2]]);
    for (let c = 0; c < nxs; c++) {
      const xm = (xsM[c] + xsM[c + 1]) / 2, t = T(xm), x1 = xOf(xsM[c]), x2 = xOf(xsM[c + 1]);
      beds.forEach(b => {
        const Z1 = Math.min(zOf(b.d1 + t), -tOf(t)), Z2 = Math.max(zOf(b.d2 + t), Zb);
        if (b.d2 <= dTop || Z2 >= Z1) return;
        hFault.polys.push({ pts: [[x1, Yp(Z1), Z1], [x2, Yp(Z1), Z1], [x2, Yp(Z2), Z2], [x1, Yp(Z2), Z2]].map(S), color: b.color, info: stripInfo('Hanging wall – fault face', b.d1, b.d2) });
      });
    }
    hw.push(hFault);

    // labels for formation tops on the footwall front/back edge
    const labels = tops.filter(zn => zn.top > dTop && zn.top < dBase).map(zn => ({ name: zn.name, Z: zOf(zn.top) }));
    const ve = kz / (LX / L);
    return { fw, hw, nF, labels, dTop, dBase, Hz, Zb, WH, sep, ve, L, useAllan, maxT, center: [LX / 2, (-WF + WH) / 2, -Hz / 2] };
  }

  /* ---------------- projection & drawing ---------------- */
  function render(canvas, M, view, o, th, size) {
    const Pl = root.Plots;
    const W = size ? size.w : (canvas.parentElement.clientWidth - 12) || 700;
    const H = size ? size.h : o.heightPx || 640;
    const dpr = size ? size.scale : window.devicePixelRatio || 1;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    if (!size) { canvas.style.width = W + 'px'; canvas.style.height = H + 'px'; }
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = th.surface; ctx.fillRect(0, 0, W, H);

    const yaw = (view.yaw * Math.PI) / 180, pitch = (view.pitch * Math.PI) / 180;
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const c = M.center;
    const rot = q => {
      const x = q[0] - c[0], y = q[1] - c[1], z = q[2] - c[2];
      const x1 = x * cy - y * sy, y1 = x * sy + y * cy;
      return [x1, y1 * sp + z * cp, -y1 * cp + z * sp]; // screen x, screen up, toward viewer
    };
    const rotN = n => { const x1 = n[0] * cy - n[1] * sy, y1 = n[0] * sy + n[1] * cy; return -y1 * cp + n[2] * sp; };

    // fit
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    [...M.fw, ...(o.hwMode === 'hidden' ? [] : M.hw)].forEach(f => (f.outline || f.polys[0].pts).forEach(q => {
      const r = rot(q); minX = Math.min(minX, r[0]); maxX = Math.max(maxX, r[0]); minY = Math.min(minY, r[1]); maxY = Math.max(maxY, r[1]);
    }));
    const top = 52, bot = 70;
    const sc = Math.min((W - 40) / (maxX - minX), (H - top - bot) / (maxY - minY)) * (view.zoom || 1);
    const ox = W / 2 - ((minX + maxX) / 2) * sc + (view.panX || 0), oy = top + (H - top - bot) / 2 + ((minY + maxY) / 2) * sc + (view.panY || 0);
    const P = q => { const r = rot(q); return [ox + r[0] * sc, oy - r[1] * sc, r[2]]; };

    // which block is nearer the viewer? (separating plane = fault plane)
    const viewerOnHW = rotN(M.nF) > 0;
    const blocks = o.hwMode === 'hidden' ? [M.fw] : viewerOnHW ? [M.fw, M.hw] : [M.hw, M.fw];
    const picks = [];
    const visibleTags = new Set();

    blocks.forEach(B => {
      const faces = B.filter(f => f.polys.length && rotN(f.normal) > 1e-4).map(f => {
        const pts = f.outline || f.polys[0].pts;
        const depth = pts.reduce((a, q) => a + rot(q)[2], 0) / pts.length;
        return { f, depth };
      }).sort((a, b) => a.depth - b.depth);
      faces.forEach(({ f }) => {
        if (f.tag) visibleTags.add(f.tag);
        const k = 0.74 + 0.32 * Math.max(0, f.normal[0] * LIGHT_DIR[0] + f.normal[1] * LIGHT_DIR[1] + f.normal[2] * LIGHT_DIR[2]);
        f.polys.forEach(poly => {
          const pts = poly.pts.map(P);
          const col = shade(poly.color, k);
          ctx.beginPath(); pts.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]))); ctx.closePath();
          ctx.fillStyle = col; ctx.fill();
          ctx.strokeStyle = col; ctx.lineWidth = 0.7; ctx.stroke();
          if (poly.info) picks.push({ pts, info: poly.info });
        });
        f.overlay.forEach(ov => {
          if (ov.point) {
            const q = P(ov.point);
            ctx.fillStyle = th.surface; ctx.beginPath(); ctx.arc(q[0], q[1], 7, 0, 6.283); ctx.fill();
            ctx.fillStyle = ov.color; ctx.beginPath(); ctx.arc(q[0], q[1], 5, 0, 6.283); ctx.fill();
            Pl && label(ctx, ov.label, q[0] + 10, q[1] + 4, th);
            return;
          }
          const pts = ov.pts.map(P);
          ctx.strokeStyle = ov.color; ctx.lineWidth = ov.width || 1.2; ctx.setLineDash(ov.dash || []);
          ctx.beginPath(); pts.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]))); ctx.stroke(); ctx.setLineDash([]);
        });
        if (f.outline) {
          const pts = f.outline.map(P);
          ctx.strokeStyle = th.text; ctx.globalAlpha = 0.55; ctx.lineWidth = 1.2;
          ctx.beginPath(); pts.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]))); ctx.closePath(); ctx.stroke(); ctx.globalAlpha = 1;
        }
        if (f.name) {
          let cx, cyy;
          if (f.labelAt) { const q = P(f.labelAt); cx = q[0]; cyy = q[1]; }
          else {
            const pts = (f.outline || f.polys[0].pts).map(P);
            cx = pts.reduce((a, q) => a + q[0], 0) / pts.length; cyy = pts.reduce((a, q) => a + q[1], 0) / pts.length;
          }
          label(ctx, f.name, cx, cyy, th, true);
        }
      });
    });

    // formation names along the visible footwall vertical edge
    const edgeX = visibleTags.has('fwFront') ? 0 : visibleTags.has('fwBack') ? LX : null;
    if (edgeX != null) {
      let lastY = -Infinity;
      M.labels.forEach(lb => {
        const q = P([edgeX, -WF, lb.Z]);
        if (Math.abs(q[1] - lastY) < 13) return;          // avoid overlapping names of close tops
        lastY = q[1];
        ctx.font = '600 10px Inter, system-ui, sans-serif';
        const w = ctx.measureText(lb.name).width;
        if (q[0] - 6 - w < 4) label(ctx, lb.name, q[0] + 44, q[1] - 3, th);   // no room on the left: put it on the face
        else label(ctx, lb.name, q[0] - 6, q[1] - 3, th, false, 'right');
      });
      // depth ticks
      const u = o.units;
      const ticks = niceTicks(u.d(M.dTop), u.d(M.dBase), 5);
      ticks.forEach(t => {
        const d = u.dInv(t), Z = -(d - M.dTop) * (M.Hz / (M.dBase - M.dTop));
        const q = P([edgeX, -WF, Z]);
        ctx.font = '10px Inter, system-ui, sans-serif'; ctx.textAlign = 'left';
        const s = '– ' + Math.round(t), w = ctx.measureText(s).width;
        ctx.fillStyle = th.surface; ctx.globalAlpha = 0.8; ctx.fillRect(q[0] + 2, q[1] - 6, w + 4, 12); ctx.globalAlpha = 1;
        ctx.fillStyle = th.text2; ctx.fillText(s, q[0] + 3, q[1] + 3);
      });
    }

    // titles & legend
    ctx.textAlign = 'left'; ctx.fillStyle = th.text; ctx.font = '600 13px Inter, system-ui, sans-serif';
    ctx.fillText(W < 560 ? '3-D fault block' : '3-D block diagram – fault seal', 8, 18);
    ctx.fillStyle = th.text2; ctx.font = '11px Inter, system-ui, sans-serif';
    ctx.fillText(`Window ${Pl.fmt(o.units.d(M.dTop), 0)}–${Pl.fmt(o.units.d(M.dBase), 0)} ${o.units.dl} · VE ×${Pl.fmt(M.ve, 1)} · ${M.useAllan ? 'Allan throw profile' : 'constant throw ' + Pl.fmt(o.units.d(M.maxT), 0) + ' ' + o.units.dl}`, 8, 34);
    drawLegend(ctx, o, th, 8, H - 46, W);
    return {
      hit(px, py) {
        for (let i = picks.length - 1; i >= 0; i--) if (inPoly(px, py, picks[i].pts)) return picks[i].info;
        return null;
      },
    };
  }

  function label(ctx, s, x, y, th, center, align) {
    ctx.font = (center ? '700 12px' : '600 10px') + ' Inter, system-ui, sans-serif';
    const w = ctx.measureText(s).width;
    const lx = center ? x - w / 2 : align === 'right' ? x - w : x;
    ctx.fillStyle = th.surface; ctx.globalAlpha = 0.82; ctx.fillRect(lx - 4, y - (center ? 11 : 10), w + 8, center ? 16 : 13); ctx.globalAlpha = 1;
    ctx.fillStyle = th.text; ctx.textAlign = 'left'; ctx.fillText(s, lx, y + (center ? 2 : 0));
  }

  function drawLegend(ctx, o, th, x0, y, W) {
    const Pl = root.Plots;
    let x = x0;
    const item = (c, s) => {
      ctx.font = '11px Inter, system-ui, sans-serif';
      const w = ctx.measureText(s).width;
      if (x + 18 + w > W - 8) { x = x0; y += 16; }
      ctx.fillStyle = typeof c === 'string' ? c : `rgb(${c.join(',')})`; ctx.fillRect(x, y - 9, 12, 10);
      ctx.fillStyle = th.text2; ctx.textAlign = 'left'; ctx.fillText(s, x + 16, y); x += 16 + w + 14;
    };
    ctx.fillStyle = th.text; ctx.font = '600 11px Inter, system-ui, sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('Blocks:', x, y); x += 50;
    item(th.sand, 'Sandstone'); item(th.lime, 'Porous carbonate'); item(th.limeTight, 'Tight carbonate'); item(th.shale, 'Shale');
    x = x0; y += 18;
    ctx.fillStyle = th.text; ctx.font = '600 11px Inter, system-ui, sans-serif'; ctx.fillText('Fault plane:', x, y); x += 72;
    if (o.faultMode === 'sgr') {
      const sc = Pl.colorScale(o.palette || 'viridis', o.sgrMin ?? 0, o.sgrMax ?? 80, o.reverse, [20, 40]);
      for (let k = 0; k < 160; k++) { const c = sc((o.sgrMin ?? 0) + (k / 160) * ((o.sgrMax ?? 80) - (o.sgrMin ?? 0))); ctx.fillStyle = `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`; ctx.fillRect(x + k, y - 9, 1.5, 10); }
      ctx.fillStyle = th.text2; ctx.font = '11px Inter, system-ui, sans-serif';
      ctx.fillText(`SGR ${o.sgrMin ?? 0}% → ${o.sgrMax ?? 80}%`, x + 168, y);
    } else if (o.faultMode === 'leak') { item(th.red, 'Leaks (ΔP ≥ AFPD)'); item(th.green, 'Seals'); item(th.sand, 'Res/res, other'); item(th.neutral, 'No res/res'); }
    else if (o.faultMode === 'lith') { ctx.fillStyle = th.text2; ctx.font = '11px Inter, system-ui, sans-serif'; ctx.fillText('footwall lithology', x, y); }
    else { item(th.orange, 'Reservoir/reservoir'); item(th.sand, 'FW res./HW seal'); item(th.aqua, 'FW seal/HW res.'); item(th.neutral2, 'Seal/seal'); }
    ctx.fillStyle = th.contact; ctx.fillRect(x, y - 5, 14, 2.5); ctx.fillStyle = th.text2; ctx.fillText('contact', x + 18, y);
  }

  function inPoly(x, y, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }

  function niceTicks(min, max, count) {
    const span = max - min; if (!(span > 0)) return [min];
    const step0 = span / count, mag = Math.pow(10, Math.floor(Math.log10(step0))), nrm = step0 / mag;
    const step = (nrm < 1.5 ? 1 : nrm < 3 ? 2 : nrm < 7 ? 5 : 10) * mag;
    const out = []; for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(v);
    return out;
  }

  const VIEWS = {
    oblique: { yaw: 215, pitch: 28, zoom: 1 },
    fault: null, // computed: look straight at the footwall fault face
    front: { yaw: 180, pitch: 8, zoom: 1 },
    top: { yaw: 180, pitch: 85, zoom: 1 },
  };
  function faultView(dip) { return { yaw: 180, pitch: 90 - (dip || 60), zoom: 1 }; }

  root.Block3D = { build, render, VIEWS, faultView };
})(typeof self !== 'undefined' ? self : this);
