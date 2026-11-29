/*
 * FaultSeal Pro – calculation engine (pure JavaScript, no DOM).
 *
 * Works in the browser (window.FSA) and in Node (require) so it can be unit
 * tested and later reused unchanged inside a mobile (Capacitor / React Native
 * WebView) shell.
 *
 * Methods
 * -------
 *  Vshale from GR  : linear IGR, Larionov (Tertiary & older rocks), Clavier, Stieber
 *  Shale Gouge Ratio (Yielding et al. 1997; Yielding 2002):
 *        SGR = Σ(Vsh_i · Δz_i) / Throw × 100 %
 *     i.e. the average shale fraction of the beds that have slipped past a
 *     point on the fault plane.
 *  Fault-rock threshold capillary pressure (Yielding 2002; Bretan, Yielding &
 *  Jones 2003 calibration of the Yielding SGR method):
 *        log10(AFPD [bar]) = SGR / a − C        (a = 27)
 *        C = 0.50  (max burial < 3.0 km)
 *            0.25  (3.0 – 3.5 km)
 *            0.00  (> 3.5 km)
 *  Buoyancy pressure / cross-fault ΔP at height h above the free-water level:
 *        ΔP = (ρw − ρhc) · g · h  (+ optional aquifer pressure offset)
 *  Hydrocarbon column height the fault can hold at a point:
 *        HCCH = AFPD / ((ρw − ρhc) · g)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.FSA = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const G = 9.80665;          // m/s²
  const FT = 0.3048;          // m per ft
  const PSI_PER_BAR = 14.5038;
  const NULLS = [-999.25, -999, -9999, -99999];

  /* ------------------------------------------------------------------ */
  /* Parsing                                                             */
  /* ------------------------------------------------------------------ */

  function splitLine(line) {
    const l = line.trim();
    if (l.includes(',')) return l.split(',').map(s => s.trim());
    if (l.includes(';')) return l.split(';').map(s => s.trim());
    if (l.includes('\t')) return l.split('\t').map(s => s.trim());
    return l.split(/\s+/);
  }

  function isNum(s) { return s !== '' && s != null && isFinite(Number(s)); }

  /** Parse delimited text (comma, semicolon, tab or whitespace). */
  function parseDelimited(text) {
    const lines = text.split(/\r?\n/).filter(l => l.trim() && !/^\s*#/.test(l));
    if (!lines.length) return { headers: [], rows: [] };
    const first = splitLine(lines[0]);
    const hasHeader = first.some(c => !isNum(c));
    const headers = hasHeader ? first.map(h => h.replace(/^"|"$/g, '')) : first.map((_, i) => 'COL' + (i + 1));
    const rows = (hasHeader ? lines.slice(1) : lines).map(splitLine);
    return { headers, rows };
  }

  /** Minimal LAS 2.0 reader: returns curve mnemonics and data columns. */
  function parseLAS(text) {
    const lines = text.split(/\r?\n/);
    let section = '';
    const mnems = [];
    const data = [];
    let nullValue = -999.25;
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith('#')) continue;
      if (line.startsWith('~')) { section = line[1].toUpperCase(); continue; }
      if (section === 'W' && /^NULL\s*\./i.test(line)) {
        const m = line.match(/^NULL\s*\.\S*\s+([-\d.eE+]+)/i);
        if (m) nullValue = Number(m[1]);
      } else if (section === 'C') {
        const m = line.match(/^([^.\s]+)\s*\./);
        if (m) mnems.push(m[1].toUpperCase());
      } else if (section === 'A') {
        data.push(...line.split(/\s+/).map(Number));
      }
    }
    const n = mnems.length;
    const curves = {};
    mnems.forEach(m => (curves[m] = []));
    for (let i = 0; i + n <= data.length; i += n) {
      for (let j = 0; j < n; j++) curves[mnems[j]].push(data[i + j]);
    }
    return { mnemonics: mnems, curves, nullValue };
  }

  const DEPTH_KEYS = ['DEPT', 'DEPTH', 'MD', 'TVD', 'TVDSS', 'Z', 'DEPTH_M', 'DEPTH_FT'];
  const GR_KEYS = ['GR', 'GAMMA', 'GAMMARAY', 'GAMMA_RAY', 'SGR', 'CGR', 'GRC', 'GR_EDTC', 'HGR'];

  function pickKey(keys, wanted, fallbackIdx) {
    const up = keys.map(k => k.toUpperCase().replace(/[\s()[\]]/g, ''));
    for (const w of wanted) {
      const i = up.findIndex(k => k === w || k.startsWith(w + '_') || k.startsWith(w + '.'));
      if (i >= 0) return i;
    }
    for (const w of wanted) {
      const i = up.findIndex(k => k.includes(w));
      if (i >= 0) return i;
    }
    return fallbackIdx;
  }

  function isNull(v, nullValue) {
    return !isFinite(v) || v === nullValue || NULLS.includes(v);
  }

  /**
   * Parse a well file (LAS or CSV/TXT) into {depth[], gr[], source}.
   * Rows with null values are dropped; result sorted by depth.
   */
  const EXTRA_KEYS = {
    RHOB: ['RHOB', 'RHOZ', 'DEN', 'ZDEN', 'DENS', 'RHO', 'BDEN', 'DENSITY'],
    NPHI: ['NPHI', 'TNPH', 'NPOR', 'CNC', 'CNCF', 'NPHI_LS', 'NEU', 'NEUT', 'PHIN', 'CN', 'NEUTRON'],
    PEF: ['PEF', 'PEFZ', 'PE', 'PEF8', 'PDPE', 'PHOTOELECTRIC'],
    DT: ['DT', 'DTC', 'DTCO', 'AC', 'DT24', 'DTP', 'SONIC', 'DT4P'],
  };

  /** Find a curve by mnemonic; returns -1 if none (no fallback for optional curves). */
  function findCurve(keys, wanted, used) {
    const up = keys.map(k => k.toUpperCase().replace(/[\s()[\]]/g, ''));
    for (const w of wanted) {
      const i = up.findIndex((k, j) => !used.includes(j) && (k === w || k.startsWith(w + '_') || k.startsWith(w + '.')));
      if (i >= 0) return i;
    }
    return -1;
  }

  /** Put optional curves into standard units: RHOB g/cc, NPHI v/v (limestone units), DT us/ft. */
  function normaliseCurve(name, arr) {
    const med = percentile(arr.filter(Number.isFinite), 0.5);
    if (!Number.isFinite(med)) return arr;
    if (name === 'RHOB' && med > 100) return arr.map(v => v / 1000);       // kg/m3
    if (name === 'NPHI' && med > 1.5) return arr.map(v => v / 100);        // percent
    if (name === 'DT' && med > 250) return arr.map(v => v / 3.28084);      // us/m
    return arr;
  }

  /**
   * Parse a well file (LAS or CSV/TXT) into {depth[], gr[], logs{RHOB,NPHI,PEF,DT}, format}.
   * Rows with null depth/GR are dropped; null values in optional curves become NaN.
   */
  function parseWellData(text, filename) {
    let keys, cols, nullValue = -999.25, kind;
    const looksLAS = /~A/i.test(text) && /~C/i.test(text);
    if (looksLAS || /\.las$/i.test(filename || '')) {
      const las = parseLAS(text);
      nullValue = las.nullValue; keys = las.mnemonics; kind = 'LAS';
      cols = keys.map(k => las.curves[k]);
    } else {
      const { headers, rows } = parseDelimited(text);
      keys = headers; kind = 'CSV';
      cols = headers.map((_, j) => rows.map(r => Number(r[j])));
    }
    const di = pickKey(keys, DEPTH_KEYS, 0);
    const gi = pickKey(keys, GR_KEYS, 1);
    const used = [di, gi];
    const found = {};
    for (const [name, wanted] of Object.entries(EXTRA_KEYS)) {
      const j = findCurve(keys, wanted, used);
      if (j >= 0) { found[name] = j; used.push(j); }
    }
    const depth = cols[di] || [], gr = cols[gi] || [];
    const rows = [];
    for (let i = 0; i < depth.length; i++) {
      if (isNull(depth[i], nullValue) || isNull(gr[i], nullValue)) continue;
      const ex = {};
      for (const [name, j] of Object.entries(found)) { const v = cols[j][i]; ex[name] = isNull(v, nullValue) ? NaN : v; }
      rows.push([depth[i], gr[i], ex]);
    }
    rows.sort((a, b) => a[0] - b[0]);
    if (rows.length < 10) throw new Error('Could not find at least 10 valid Depth/GR samples in the file.');
    const logs = {};
    for (const name of Object.keys(found)) {
      const arr = normaliseCurve(name, rows.map(r => r[2][name]));
      if (arr.filter(Number.isFinite).length >= 10) logs[name] = arr;
    }
    const names = [keys[di], keys[gi]].concat(Object.keys(logs).map(n => keys[found[n]]));
    return { depth: rows.map(r => r[0]), gr: rows.map(r => r[1]), logs, format: kind + ' (' + names.join(', ') + ')' };
  }

  /** Parse formation tops: "name,depth" per line (either column order). */
  function parseTops(text) {
    const { rows, headers } = parseDelimited(text);
    const all = headers.some(h => isNum(h)) ? [headers, ...rows] : rows;
    const tops = [];
    for (const r of all) {
      if (r.length < 2) continue;
      const numIdx = r.findIndex(isNum);
      if (numIdx < 0) continue;
      const name = r.filter((_, i) => i !== numIdx).join(' ').replace(/^"|"$/g, '').trim() || 'Top';
      tops.push({ name, depth: Number(r[numIdx]) });
    }
    return tops.sort((a, b) => a.depth - b.depth);
  }

  /* ------------------------------------------------------------------ */
  /* Petrophysics                                                        */
  /* ------------------------------------------------------------------ */

  function percentile(arr, p) {
    const s = arr.filter(Number.isFinite).slice().sort((a, b) => a - b);
    if (!s.length) return NaN;
    const idx = (s.length - 1) * p;
    const lo = Math.floor(idx), hi = Math.ceil(idx);
    return s[lo] + (s[hi] - s[lo]) * (idx - lo);
  }

  function autoGRLimits(gr) {
    return { grClean: Math.round(percentile(gr, 0.05)), grShale: Math.round(percentile(gr, 0.95)) };
  }

  const VSH_METHODS = {
    linear: i => i,
    larionovTertiary: i => 0.083 * (Math.pow(2, 3.7 * i) - 1),
    larionovOlder: i => 0.33 * (Math.pow(2, 2 * i) - 1),
    clavier: i => 1.7 - Math.sqrt(Math.max(0, 3.38 - Math.pow(i + 0.7, 2))),
    stieber: i => i / (3 - 2 * i),
  };

  function computeVsh(gr, grClean, grShale, method) {
    const f = VSH_METHODS[method] || VSH_METHODS.linear;
    const span = grShale - grClean || 1;
    return gr.map(g => {
      const igr = Math.min(1, Math.max(0, (g - grClean) / span));
      return Math.min(1, Math.max(0, f(igr)));
    });
  }

  /** Resample (depth, values) to a uniform grid by linear interpolation. */
  function resample(depth, values, step) {
    const top = depth[0], base = depth[depth.length - 1];
    const n = Math.floor((base - top) / step) + 1;
    const z = new Array(n), v = new Array(n);
    let j = 0;
    for (let i = 0; i < n; i++) {
      const zi = top + i * step;
      while (j < depth.length - 2 && depth[j + 1] < zi) j++;
      const z0 = depth[j], z1 = depth[j + 1];
      const t = z1 === z0 ? 0 : Math.min(1, Math.max(0, (zi - z0) / (z1 - z0)));
      z[i] = zi;
      v[i] = values[j] + (values[j + 1] - values[j]) * t;
    }
    return { z, v };
  }

  /** Resample a curve that may contain NaN (NaN where either neighbour is NaN). */
  function resampleNaN(depth, values, z) {
    const out = new Array(z.length);
    let j = 0;
    for (let i = 0; i < z.length; i++) {
      while (j < depth.length - 2 && depth[j + 1] < z[i]) j++;
      const z0 = depth[j], z1 = depth[j + 1];
      const t = z1 === z0 ? 0 : Math.min(1, Math.max(0, (z[i] - z0) / (z1 - z0)));
      const a = values[j], b = values[j + 1];
      out[i] = Number.isFinite(a) && Number.isFinite(b) ? a + (b - a) * t : t < 0.5 ? (Number.isFinite(a) ? a : NaN) : (Number.isFinite(b) ? b : NaN);
    }
    return out;
  }

  function medianStep(depth) {
    const d = [];
    for (let i = 1; i < depth.length; i++) d.push(depth[i] - depth[i - 1]);
    return percentile(d.filter(x => x > 0), 0.5);
  }


  /* ------------------------------------------------------------------ */
  /* Lithology: sandstone / limestone / dolomite for clean (low-GR) rock  */
  /* ------------------------------------------------------------------ */

  const LITH = { SHALE: 0, SAND: 1, LIME: 2, DOLO: 3 };
  const LITH_NAMES = ['Shale', 'Sandstone', 'Limestone', 'Dolomite'];
  // Matrix constants (fresh-water filtrate): density g/cc, sonic us/ft
  const MATRIX = { 1: { rho: 2.65, dt: 55.5 }, 2: { rho: 2.71, dt: 47.6 }, 3: { rho: 2.87, dt: 43.5 } };
  const RHO_F = 1.0, DT_F = 189;

  /** PEF thresholds (b/e): sandstone ≈ 1.8, dolomite ≈ 3.1, limestone ≈ 5.1. */
  function lithFromPEF(pef, p) {
    if (!Number.isFinite(pef)) return -1;
    return pef < p.pefSandMax ? LITH.SAND : pef < p.pefDoloMax ? LITH.DOLO : LITH.LIME;
  }

  /** Apparent matrix density from density–neutron (neutron in limestone units). */
  function rhoMaa(rhob, nphi) {
    if (!Number.isFinite(rhob) || !Number.isFinite(nphi)) return NaN;
    const phiD = (2.71 - rhob) / (2.71 - RHO_F);
    const phi = Math.min(0.45, Math.max(0, (phiD + nphi) / 2));
    return (rhob - phi * RHO_F) / (1 - phi);
  }
  function lithFromND(rhob, nphi) {
    const r = rhoMaa(rhob, nphi);
    if (!Number.isFinite(r)) return -1;
    return r < 2.68 ? LITH.SAND : r < 2.78 ? LITH.LIME : LITH.DOLO;
  }

  /** Density–sonic: choose the matrix whose density and sonic porosities agree best. */
  function lithFromDS(rhob, dt) {
    if (!Number.isFinite(rhob) || !Number.isFinite(dt)) return -1;
    let best = -1, err = Infinity;
    for (const k of [1, 2, 3]) {
      const m = MATRIX[k];
      const e = Math.abs((m.rho - rhob) / (m.rho - RHO_F) - (dt - m.dt) / (DT_F - m.dt));
      if (e < err) { err = e; best = k; }
    }
    return best;
  }

  /** Porosity for a clean sample of known lithology from the best available logs. */
  function porosity(lith, rhob, nphi, dt) {
    const m = MATRIX[lith] || MATRIX[1];
    const phiD = Number.isFinite(rhob) ? (m.rho - rhob) / (m.rho - RHO_F) : NaN;
    let phiN = NaN;
    if (Number.isFinite(nphi)) phiN = lith === LITH.SAND ? nphi + 0.04 * (1 - nphi) : lith === LITH.DOLO ? (nphi - 0.02) / 1.2 : nphi;
    let phi;
    if (Number.isFinite(phiD) && Number.isFinite(phiN)) phi = Math.sqrt((phiD * phiD + phiN * phiN) / 2);
    else if (Number.isFinite(phiD)) phi = phiD;
    else if (Number.isFinite(dt)) phi = (dt - m.dt) / (DT_F - m.dt);
    else phi = phiN;
    return Number.isFinite(phi) ? Math.min(0.5, Math.max(0, phi)) : NaN;
  }

  /** Classify every sample. Returns {lith[], phi[], method, available, agreement}. */
  function classifyLithology(logs, vsh, p) {
    const n = vsh.length;
    const has = k => logs && logs[k] && logs[k].some(Number.isFinite);
    const avail = { PEF: has('PEF'), ND: has('RHOB') && has('NPHI'), DS: has('RHOB') && has('DT') };
    const lith = new Uint8Array(n), phi = new Float64Array(n).fill(NaN);
    const any = avail.PEF || avail.ND || avail.DS;
    let agree = 0, voted = 0;
    const method = p.lithMethod || 'auto';
    for (let i = 0; i < n; i++) {
      if (vsh[i] >= p.vshCutoff) { lith[i] = LITH.SHALE; continue; }
      const L = logs || {};
      const v = { PEF: avail.PEF ? lithFromPEF(L.PEF[i], p) : -1, ND: avail.ND ? lithFromND(L.RHOB[i], L.NPHI[i]) : -1, DS: avail.DS ? lithFromDS(L.RHOB[i], L.DT[i]) : -1 };
      let c = -1;
      if (method === 'gr' || !any) c = LITH.SAND;
      else if (method !== 'auto') c = v[method];
      else {
        const votes = [v.PEF, v.ND, v.DS].filter(x => x > 0);
        if (votes.length) {
          const cnt = {}; votes.forEach(x => (cnt[x] = (cnt[x] || 0) + 1));
          const max = Math.max(...Object.values(cnt));
          const top = Object.keys(cnt).filter(k => cnt[k] === max).map(Number);
          c = top.length === 1 ? top[0] : [v.PEF, v.ND, v.DS].find(x => top.includes(x));
          if (votes.length > 1) { voted++; if (max === votes.length) agree++; }
        }
      }
      lith[i] = c > 0 ? c : LITH.SAND;
      if (logs) phi[i] = porosity(lith[i], L.RHOB && L.RHOB[i], L.NPHI && L.NPHI[i], L.DT && L.DT[i]);
    }
    return { lith, phi, available: avail, method: !any ? 'gr' : method, agreement: voted ? agree / voted : null };
  }

  /** Is a clean sample reservoir? Sandstone always; carbonates by the user's rule. */
  function isReservoir(lith, phi, p) {
    if (lith === LITH.SHALE) return false;
    if (lith === LITH.SAND) return true;
    if (p.carbRule === 'reservoir') return true;
    if (p.carbRule === 'tight') return false;
    return Number.isFinite(phi) ? phi >= p.carbPhiCut : true;   // 'porosity'
  }

  /* ------------------------------------------------------------------ */
  /* Fault seal equations                                                */
  /* ------------------------------------------------------------------ */

  /** Burial-depth constant C of the Yielding/Bretan SGR–pressure calibration. */
  function burialConstant(depthM) {
    if (depthM < 3000) return 0.5;
    if (depthM <= 3500) return 0.25;
    return 0;
  }

  /** Fault-zone threshold capillary pressure (bar) from SGR (%). */
  function faultPc(sgrPct, C, a) {
    return Math.pow(10, sgrPct / (a || 27) - C);
  }

  /** Buoyancy pressure gradient in bar/m for densities in g/cc. */
  function buoyancyGradient(rhoW, rhoHC) {
    return ((rhoW - rhoHC) * 1000 * G) / 1e5;
  }

  function sealClass(sgr, p) {
    if (!Number.isFinite(sgr)) return 'n/a';
    if (sgr < p.sgrLeak) return 'Leaking';
    if (sgr < p.sgrGood) return 'Moderate';
    return 'Sealing';
  }

  /* ------------------------------------------------------------------ */
  /* Model building                                                      */
  /* ------------------------------------------------------------------ */

  const DEFAULTS = {
    step: 0.5,              // m – resampling interval
    grClean: null, grShale: null,
    vshMethod: 'linear',
    vshCutoff: 0.40,        // clean rock if Vsh < cutoff
    lithMethod: 'auto',     // auto | PEF | ND | DS | gr
    carbRule: 'porosity',   // reservoir | tight | porosity
    carbPhiCut: 0.08,       // carbonate reservoir if porosity ≥ this
    pefSandMax: 2.5, pefDoloMax: 4.0,
    throw: 50,              // m
    maxThrow: null,         // m – triangle range (default 2× throw)
    nThrow: 160,
    rhoW: 1.05, rhoHC: 0.25, // g/cc
    hcType: 'gas',
    contact: null,          // m (FWL / HWC); null = predict from SGR
    pressureOffset: 0,      // bar – extra aquifer ΔP across fault
    burialMode: 'auto',     // auto (point depth) | fixed
    burialDepth: null,      // m – max burial when fixed
    calibA: 27,
    calibC: null,           // override constant C
    sgrLeak: 20, sgrGood: 40,
    targetZone: null,       // zone name
    allan: null,            // Allan diagram settings (see ALLAN_DEFAULTS)
  };

  function buildGrid(well, p) {
    const step = p.step || Math.max(0.1, medianStep(well.depth));
    const r = resample(well.depth, well.gr, step);
    const lim = autoGRLimits(r.v);
    const grClean = p.grClean != null ? p.grClean : lim.grClean;
    const grShale = p.grShale != null ? p.grShale : lim.grShale;
    const vsh = computeVsh(r.v, grClean, grShale, p.vshMethod);
    const cum = new Float64Array(vsh.length + 1);
    for (let i = 0; i < vsh.length; i++) cum[i + 1] = cum[i] + vsh[i];
    const logs = {};
    for (const [k, arr] of Object.entries(well.logs || {})) logs[k] = resampleNaN(well.depth, arr, r.z);
    const L = classifyLithology(logs, vsh, p);
    // "sand" = reservoir-quality rock (sandstone, or carbonate passing the user's rule)
    const sand = vsh.map((v, i) => isReservoir(L.lith[i], L.phi[i], p));
    return { z: r.z, gr: r.v, vsh, cum, sand, lith: L.lith, phi: L.phi, logs, lithInfo: L, step, grClean, grShale, top: r.z[0], base: r.z[r.z.length - 1] };
  }

  function buildZones(tops, grid) {
    const sorted = (tops || []).filter(t => Number.isFinite(t.depth)).slice().sort((a, b) => a.depth - b.depth);
    const zones = [];
    if (!sorted.length || sorted[0].depth > grid.top) {
      zones.push({ name: sorted.length ? 'Above ' + sorted[0].name : 'Whole interval', top: grid.top, base: sorted.length ? sorted[0].depth : grid.base, overburden: !!sorted.length });
    }
    sorted.forEach((t, i) => {
      zones.push({ name: t.name, top: t.depth, base: i + 1 < sorted.length ? sorted[i + 1].depth : grid.base });
    });
    return zones.filter(zn => zn.base > grid.top && zn.top < grid.base);
  }

  function cAt(depth, p) {
    if (p.calibC != null && p.calibC !== '') return Number(p.calibC);
    const d = p.burialMode === 'fixed' && p.burialDepth ? p.burialDepth : depth;
    return burialConstant(d);
  }

  /** SGR along the fault strip for one throw (footwall reference frame). */
  function alongFault(grid, throwM, p) {
    const n = grid.z.length;
    const k = Math.max(0, Math.round(throwM / grid.step));
    const grad = buoyancyGradient(p.rhoW, p.rhoHC);
    const out = { k, throw: throwM, sgr: new Float64Array(n), hwDepth: new Float64Array(n), valid: new Uint8Array(n), juxt: new Array(n), pc: new Float64Array(n), hcch: new Float64Array(n) };
    for (let i = 0; i < n; i++) {
      const j = i - k;
      if (j < 0) { out.sgr[i] = NaN; out.pc[i] = NaN; out.hcch[i] = NaN; out.hwDepth[i] = NaN; out.juxt[i] = null; continue; }
      const sgr = k === 0 ? grid.vsh[i] * 100 : ((grid.cum[i + 1] - grid.cum[i + 1 - k]) / k) * 100;
      out.valid[i] = 1;
      out.sgr[i] = sgr;
      out.hwDepth[i] = grid.z[j];
      const fs = grid.sand[i], hs = grid.sand[j];
      out.juxt[i] = fs && hs ? 'SS' : fs ? 'SSh' : hs ? 'ShS' : 'ShSh';
      out.pc[i] = faultPc(sgr, cAt(grid.z[i], p), p.calibA);
      out.hcch[i] = out.pc[i] / grad;
    }
    return out;
  }

  function idxRange(grid, top, base) {
    const i0 = Math.max(0, Math.ceil((top - grid.top) / grid.step - 1e-9));
    const i1 = Math.min(grid.z.length - 1, Math.floor((base - grid.top) / grid.step - 1e-9));
    return [i0, i1];
  }

  /** Seal analysis for one reservoir zone at one throw. */
  function analyzeZone(grid, af, zone, p) {
    const grad = buoyancyGradient(p.rhoW, p.rhoHC);
    const [i0, i1] = idxRange(grid, zone.top, zone.base);
    let crestIdx = -1, sandCount = 0, n = 0;
    const counts = { SS: 0, SSh: 0, ShS: 0, ShSh: 0 };
    let minSGR = Infinity, minSGRDepth = NaN, sumSGR = 0, nSGR = 0;
    let fwl = Infinity, limIdx = -1;
    const leakPts = [];
    for (let i = i0; i <= i1; i++) {
      n++;
      if (grid.sand[i]) { sandCount++; if (crestIdx < 0) crestIdx = i; }
      if (!af.valid[i]) continue;
      counts[af.juxt[i]]++;
      if (af.juxt[i] === 'SS') {
        leakPts.push(i);
        sumSGR += af.sgr[i]; nSGR++;
        if (af.sgr[i] < minSGR) { minSGR = af.sgr[i]; minSGRDepth = grid.z[i]; }
        const cand = grid.z[i] + af.hcch[i];
        if (cand < fwl) { fwl = cand; limIdx = i; }
      }
    }
    const nValid = counts.SS + counts.SSh + counts.ShS + counts.ShSh;
    const lc = [0, 0, 0, 0]; let tight = 0;
    for (let i = i0; i <= i1; i++) { lc[grid.lith[i]]++; if (grid.lith[i] >= 2 && !grid.sand[i]) tight++; }
    const res = {
      zone: zone.name, top: zone.top, base: zone.base,
      lithology: { shale: n ? lc[0] / n : 0, sand: n ? lc[1] / n : 0, lime: n ? lc[2] / n : 0, dolo: n ? lc[3] / n : 0, tightCarb: n ? tight / n : 0 },
      netToGross: n ? sandCount / n : 0,
      crest: crestIdx >= 0 ? grid.z[crestIdx] : null,
      juxtaposition: Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, nValid ? v / nValid : 0])),
      nLeakPoints: leakPts.length,
      minSGR: nSGR ? minSGR : null, minSGRDepth: nSGR ? minSGRDepth : null,
      meanSGR: nSGR ? sumSGR / nSGR : null,
      gradient: grad,
    };
    if (crestIdx < 0) { res.status = 'No reservoir'; return res; }

    if (limIdx >= 0) {
      res.predictedFWL = fwl;
      res.limitingDepth = grid.z[limIdx];
      res.limitingSGR = af.sgr[limIdx];
      res.limitingPc = af.pc[limIdx];
      res.limitingHWDepth = af.hwDepth[limIdx];
      res.fillsZone = fwl >= zone.base;
      res.predictedHCCH = Math.min(fwl, zone.base) - res.crest;
      res.sealType = 'Membrane (fault-rock) seal';
    } else {
      res.predictedFWL = null;
      res.fillsZone = true;
      res.predictedHCCH = zone.base - res.crest;
      res.sealType = 'Juxtaposition seal (no sand–sand windows)';
    }
    // ΔP across the fault at each leak point for the contact used
    const contact = p.contact != null && Number.isFinite(p.contact) ? p.contact : null;
    const fwlUsed = contact != null ? contact : (res.predictedFWL != null ? res.predictedFWL : zone.base);
    res.contactUsed = fwlUsed;
    res.contactSource = contact != null ? 'Observed (user input)' : res.predictedFWL != null ? 'Predicted from SGR' : 'Zone base (spill-limited)';
    let minMargin = Infinity, marginDepth = NaN;
    for (const i of leakPts) {
      if (grid.z[i] >= fwlUsed) continue;
      const dp = grad * (fwlUsed - grid.z[i]) + (p.pressureOffset || 0);
      const m = af.pc[i] - dp;
      if (m < minMargin) { minMargin = m; marginDepth = grid.z[i]; }
    }
    res.minMargin = Number.isFinite(minMargin) ? minMargin : null;
    res.minMarginDepth = Number.isFinite(minMargin) ? marginDepth : null;
    res.maxDeltaP = Math.max(0, grad * (fwlUsed - res.crest) + (p.pressureOffset || 0));
    if (contact != null && contact <= res.crest) {
      res.observedHCCH = 0;
      res.status = 'Water-bearing (contact above crest)';
    } else if (contact != null) {
      res.observedHCCH = Math.max(0, contact - res.crest);
      if (res.minMargin == null) res.status = res.predictedFWL == null ? 'Sealing (juxtaposition)' : 'Sealing';
      else if (res.minMargin < -0.05) res.status = 'Leaking – fault cannot hold observed column';
      else if (res.minMargin < 0.1 * Math.max(0.5, res.maxDeltaP)) res.status = 'At capacity';
      else res.status = 'Sealing';
    } else {
      res.status = res.predictedFWL == null ? 'Juxtaposition sealed' : (res.minSGR < p.sgrLeak ? 'Fault-rock limited (low SGR window)' : 'Fault-rock seal');
    }
    return res;
  }

  /** Triangle (juxtaposition / SGR) matrix: rows = depth, cols = throw. */
  function buildTriangle(grid, p) {
    const maxT = p.maxThrow || Math.max(2 * p.throw, 10);
    const nT = p.nThrow;
    const n = grid.z.length;
    const throws = Array.from({ length: nT }, (_, j) => (j * maxT) / (nT - 1));
    const sgr = new Float32Array(n * nT).fill(NaN);
    const juxt = new Uint8Array(n * nT); // 0 invalid, 1 SS, 2 SSh, 3 ShS, 4 ShSh
    for (let j = 0; j < nT; j++) {
      const k = Math.round(throws[j] / grid.step);
      for (let i = k; i < n; i++) {
        const v = k === 0 ? grid.vsh[i] * 100 : ((grid.cum[i + 1] - grid.cum[i + 1 - k]) / k) * 100;
        sgr[i * nT + j] = v;
        const fs = grid.sand[i], hs = grid.sand[i - k];
        juxt[i * nT + j] = fs && hs ? 1 : fs ? 2 : hs ? 3 : 4;
      }
    }
    return { throws, maxThrow: maxT, nT, n, sgr, juxt };
  }

  /** Sensitivity: predicted HCCH and min SGR for the target zone vs throw. */
  function throwSensitivity(grid, zone, p, throws) {
    return throws.map(t => {
      const af = alongFault(grid, t, p);
      const r = analyzeZone(grid, af, zone, Object.assign({}, p, { contact: null }));
      return { throw: t, minSGR: r.minSGR, limSGR: r.limitingSGR != null ? r.limitingSGR : null, hcch: r.predictedHCCH, juxtSeal: r.predictedFWL == null };
    });
  }


  /* ------------------------------------------------------------------ */
  /* Allan (fault-plane) diagram                                         */
  /* ------------------------------------------------------------------ */

  const ALLAN_DEFAULTS = {
    length: 3000,         // m – fault length along strike
    profile: 'elliptical',// constant | elliptical | linear | custom
    tipThrow: 10,         // m – throw at the fault tips
    custom: null,         // [{x, t}] in metres (profile = custom)
    structure: 'dome',    // flat | dome | tilted
    dip: 2,               // degrees – along-strike dip of the footwall horizons
    nx: 240,
  };

  /** Throw at distance x along strike. Max throw = the well throw (well at mid-fault). */
  function throwAt(x, L, Tmax, a) {
    if (a.profile === 'custom' && a.custom && a.custom.length) {
      const c = a.custom.slice().sort((p, q) => p.x - q.x);
      if (x <= c[0].x) return c[0].t;
      for (let i = 1; i < c.length; i++) if (x <= c[i].x) {
        const f = (x - c[i - 1].x) / (c[i].x - c[i - 1].x || 1);
        return c[i - 1].t + (c[i].t - c[i - 1].t) * f;
      }
      return c[c.length - 1].t;
    }
    const u = Math.min(1, Math.max(0, x / L));
    const tip = Math.min(a.tipThrow || 0, Tmax);
    let shape = 1;
    if (a.profile === 'elliptical') shape = Math.sqrt(Math.max(0, 1 - Math.pow(2 * u - 1, 2)));
    else if (a.profile === 'linear') shape = 1 - Math.abs(2 * u - 1);
    return tip + (Tmax - tip) * shape;
  }

  /** Depth shift of the footwall horizons along strike (structural relief). */
  function reliefAt(x, L, a) {
    const t = Math.tan(((a.dip || 0) * Math.PI) / 180);
    if (a.structure === 'dome') return Math.abs(x - L / 2) * t;
    if (a.structure === 'tilted') return x * t;
    return 0;
  }

  /**
   * Fault-plane juxtaposition / SGR grid. For a point (x, z) on the fault:
   *   footwall stratigraphic depth  s_fw = z − relief(x)
   *   hanging-wall strat. depth     s_hw = s_fw − throw(x)
   *   SGR = mean Vsh over [s_hw, s_fw]  (Yielding et al. 1997)
   */
  function buildAllan(grid, zones, p, target, tIdx) {
    const a = Object.assign({}, ALLAN_DEFAULTS, p.allan || {});
    const L = a.length > 0 ? a.length : 3000;
    const nx = a.nx;
    const xs = Array.from({ length: nx }, (_, j) => (j + 0.5) * (L / nx));
    const T = xs.map(x => Math.max(0, throwAt(x, L, p.throw, a)));
    const D = xs.map(x => reliefAt(x, L, a));
    const dMin = Math.min(...D), dMax = Math.max(...D);
    const zTop = grid.top + dMin, zBase = grid.base + dMax;
    const dz = Math.max(grid.step, (zBase - zTop) / 900);
    const nz = Math.floor((zBase - zTop) / dz) + 1;
    const n = grid.z.length;
    const zoneOf = new Int16Array(n).fill(-1);
    zones.forEach((zn, k) => { const [i0, i1] = idxRange(grid, zn.top, zn.base); for (let i = i0; i <= i1; i++) zoneOf[i] = k; });

    const juxt = new Uint8Array(nz * nx), sgr = new Float32Array(nz * nx).fill(NaN);
    const fwIdx = new Int32Array(nz * nx).fill(-1), hwIdx = new Int32Array(nz * nx).fill(-1);
    const grad = buoyancyGradient(p.rhoW, p.rhoHC);
    const tz = zones[tIdx];
    let fwl = Infinity, lim = null, crest = Infinity, nSS = 0, nT = 0, minSGR = Infinity;
    for (let j = 0; j < nx; j++) {
      const k = Math.round(T[j] / grid.step);
      for (let r = 0; r < nz; r++) {
        const z = zTop + r * dz;
        const i = Math.round((z - D[j] - grid.top) / grid.step);
        const h = i - k;
        if (i < 0 || i >= n || h < 0) continue;
        const idx = r * nx + j;
        const v = k === 0 ? grid.vsh[i] * 100 : ((grid.cum[i + 1] - grid.cum[i + 1 - k]) / k) * 100;
        const fs = grid.sand[i], hs = grid.sand[h];
        const jx = fs && hs ? 1 : fs ? 2 : hs ? 3 : 4;
        juxt[idx] = jx; sgr[idx] = v; fwIdx[idx] = i; hwIdx[idx] = h;
        if (zoneOf[i] === tIdx && tz && !tz.overburden) {
          nT++;
          if (fs && z < crest) crest = z;
          if (jx === 1) {
            nSS++;
            if (v < minSGR) minSGR = v;
            const pc = faultPc(v, cAt(z, p), p.calibA);
            const cand = z + pc / grad;
            if (cand < fwl) { fwl = cand; lim = { x: xs[j], z, sgr: v, pc, throw: T[j], hwDepth: grid.z[h] }; }
          }
        }
      }
    }
    const res = {
      settings: a, L, xs, throws: T, relief: D, zTop, zBase, dz, nz, nx, juxt, sgr, fwIdx, hwIdx, zoneOf,
      crest: Number.isFinite(crest) ? crest : null,
      ssFraction: nT ? nSS / nT : 0,
      minSGR: nSS ? minSGR : null,
      limiting: lim,
      predictedFWL: lim ? fwl : null,
    };
    if (res.crest != null && tz) {
      const deepest = tz.base + dMax;
      res.predictedHCCH = Math.min(lim ? fwl : deepest, deepest) - res.crest;
      res.sealType = lim ? 'Membrane (fault-rock) seal' : 'Juxtaposition seal';
    }
    return res;
  }

  /**
   * Full analysis.
   * @param well   {depth[], gr[]}  depth in metres
   * @param tops   [{name, depth}]  metres
   * @param params see DEFAULTS
   */
  function analyze(well, tops, params) {
    const p = Object.assign({}, DEFAULTS, params || {});
    if (!(p.throw > 0)) throw new Error('Fault throw must be greater than zero.');
    if (!(p.rhoW > p.rhoHC)) throw new Error('Water density must be greater than hydrocarbon density.');
    const grid = buildGrid(well, p);
    if (p.throw >= grid.base - grid.top) throw new Error('Fault throw is larger than the logged interval.');
    const zones = buildZones(tops, grid);
    const af = alongFault(grid, p.throw, p);
    // Each zone is screened without a contact; the observed contact (if any) is
    // applied to the target reservoir only.
    const noContact = Object.assign({}, p, { contact: null });
    const zoneResults = zones.map(zn => analyzeZone(grid, af, zn, noContact));

    // Target zone: user choice, else zone containing the contact, else first zone with sand-sand windows
    let tIdx = zones.findIndex(zn => zn.name === p.targetZone);
    if (tIdx < 0 && p.contact != null) tIdx = zones.findIndex(zn => p.contact > zn.top && p.contact <= zn.base && !zn.overburden);
    if (tIdx < 0) {
      let best = -1;
      zoneResults.forEach((r, i) => { if (!zones[i].overburden && r.nLeakPoints > 0 && (best < 0 || r.netToGross > zoneResults[best].netToGross)) best = i; });
      tIdx = best;
    }
    if (tIdx < 0) tIdx = zoneResults.findIndex(r => r.crest != null);
    if (tIdx < 0) tIdx = 0;
    zoneResults[tIdx] = analyzeZone(grid, af, zones[tIdx], p);
    const target = zoneResults[tIdx];

    const tri = buildTriangle(grid, p);
    const sensThrows = Array.from({ length: 41 }, (_, j) => (j * tri.maxThrow) / 40).slice(1);
    const sensitivity = throwSensitivity(grid, zones[tIdx], p, sensThrows);

    // ΔP profile across fault for the target zone
    const grad = buoyancyGradient(p.rhoW, p.rhoHC);
    const dp = new Float64Array(grid.z.length).fill(NaN);
    const fwlUsed = target.contactUsed;
    if (fwlUsed != null && target.crest != null) {
      for (let i = 0; i < grid.z.length; i++) {
        const z = grid.z[i];
        if (z >= target.crest && z <= Math.min(fwlUsed, zones[tIdx].base)) dp[i] = grad * (fwlUsed - z) + (p.pressureOffset || 0);
      }
    }

    // Overall fault-strip statistics (all depths)
    const counts = { SS: 0, SSh: 0, ShS: 0, ShSh: 0 };
    let lo = 0, mid = 0, hi = 0, nv = 0;
    for (let i = 0; i < grid.z.length; i++) {
      if (!af.valid[i]) continue;
      counts[af.juxt[i]]++; nv++;
      const c = sealClass(af.sgr[i], p);
      if (c === 'Leaking') lo++; else if (c === 'Moderate') mid++; else hi++;
    }
    const stats = {
      juxtaposition: Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, nv ? v / nv : 0])),
      sgrClass: { Leaking: nv ? lo / nv : 0, Moderate: nv ? mid / nv : 0, Sealing: nv ? hi / nv : 0 },
      minSGR: Math.min(...Array.from(af.sgr).filter(Number.isFinite)),
      maxSGR: Math.max(...Array.from(af.sgr).filter(Number.isFinite)),
    };

    const allan = buildAllan(grid, zones, p, target, tIdx);

    return { params: p, grid, zones, along: af, zoneResults, targetIndex: tIdx, target, triangle: tri, sensitivity, deltaP: dp, gradient: grad, stats, allan };
  }

  /* ------------------------------------------------------------------ */
  /* Demo data – synthetic Nile Delta style well (for testing only)       */
  /* ------------------------------------------------------------------ */

  function demoData() {
    let seed = 20261127;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    const tops = [
      { name: 'Kafr El Sheikh Fm', depth: 2000 },
      { name: 'Abu Madi Fm', depth: 2150 },
      { name: 'Qawasim Fm', depth: 2390 },
      { name: 'Sidi Salim Fm', depth: 2540 },
    ];
    // Lithology recipe per zone: [probability of sand, mean bed thickness m]
    const recipe = [[0.08, 4], [0.10, 4], [0.72, 9], [0.45, 6], [0.25, 5]];
    const depth = [], gr = [];
    let z = 1950, bedBase = z, isSand = false, zoneIdx = 0;
    while (z <= 2650) {
      zoneIdx = tops.filter(t => t.depth <= z).length;
      if (z >= bedBase) {
        const [ps, th] = recipe[zoneIdx];
        isSand = rnd() < ps;
        bedBase = z + th * (0.4 + rnd() * 1.2) * (isSand ? 1.2 : 0.8);
      }
      const base = isSand ? 38 + 10 * rnd() : 112 + 18 * rnd();
      depth.push(Math.round(z * 10) / 10);
      gr.push(Math.round((base + 4 * (rnd() - 0.5)) * 10) / 10);
      z += 0.5;
    }
    return { well: { depth, gr }, tops, contact: 2232, throw: 60, hcType: 'gas', rhoW: 1.05, rhoHC: 0.23 };
  }


  /** Synthetic Western-Desert-style mixed carbonate/clastic well with GR, RHOB, NPHI, PEF, DT. */
  function demoCarbonate() {
    let seed = 7730411;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    const tops = [
      { name: 'Abu Roash D', depth: 3120 },
      { name: 'Abu Roash E', depth: 3262 },
      { name: 'Abu Roash F', depth: 3352 },
      { name: 'Abu Roash G', depth: 3368 },
      { name: 'Bahariya', depth: 3480 },
    ];
    // per zone: probabilities [sand, lime, dolo, shale], mean bed thickness, porous-lime chance
    const recipe = [
      [[0.05, 0.25, 0, 0.70], 5, 0.3],   // overburden (Abu Roash C)
      [[0.03, 0.72, 0.05, 0.20], 7, 0.35], // AR-D limestone
      [[0.30, 0.10, 0, 0.60], 4, 0.3],   // AR-E shale with sand streaks
      [[0.00, 0.92, 0, 0.08], 6, 0.05],  // AR-F tight limestone
      [[0.50, 0.06, 0, 0.44], 5, 0.4],   // AR-G sand/shale
      [[0.58, 0.00, 0, 0.42], 6, 0.4],   // Bahariya
    ];
    const depth = [], gr = [], rhob = [], nphi = [], pef = [], dt = [];
    let z = 3080, bedBase = z, lith = 0, phi = 0;
    while (z <= 3560) {
      const zi = tops.filter(t => t.depth <= z).length;
      if (z >= bedBase) {
        const [pr, th, porous] = recipe[zi];
        const r = rnd();
        lith = r < pr[0] ? 1 : r < pr[0] + pr[1] ? 2 : r < pr[0] + pr[1] + pr[2] ? 3 : 0;
        phi = lith === 1 ? 0.13 + 0.10 * rnd() : lith >= 2 ? (rnd() < porous ? 0.10 + 0.08 * rnd() : 0.02 + 0.04 * rnd()) : 0;
        bedBase = z + th * (0.4 + rnd() * 1.2);
      }
      const e = () => rnd() - 0.5;
      let g, rb, nn, pe, d;
      if (lith === 0) { g = 105 + 25 * rnd(); rb = 2.50 + 0.06 * e(); nn = 0.33 + 0.06 * e(); pe = 3.2 + 0.3 * e(); d = 100 + 10 * e(); }
      else {
        const m = MATRIX[lith];
        g = lith === 1 ? 32 + 14 * rnd() : 18 + 16 * rnd();       // both low GR
        rb = m.rho - phi * (m.rho - RHO_F) + 0.02 * e();
        nn = (lith === 1 ? phi - 0.04 * (1 - phi) : lith === 3 ? 0.02 + 1.2 * phi : phi) + 0.015 * e();
        pe = (lith === 1 ? 1.85 : lith === 2 ? 5.05 : 3.1) + 0.25 * e();
        d = m.dt + phi * (DT_F - m.dt) + 2 * e();
      }
      depth.push(Math.round(z * 10) / 10); gr.push(+g.toFixed(1)); rhob.push(+rb.toFixed(3)); nphi.push(+nn.toFixed(3)); pef.push(+pe.toFixed(2)); dt.push(+d.toFixed(1));
      z += 0.5;
    }
    return { well: { depth, gr, logs: { RHOB: rhob, NPHI: nphi, PEF: pef, DT: dt } }, tops, contact: 3412, throw: 45, hcType: 'oil', rhoW: 1.08, rhoHC: 0.76, target: 'Abu Roash G' };
  }

  return {
    G, FT, PSI_PER_BAR, DEFAULTS,
    parseDelimited, parseLAS, parseWellData, parseTops,
    percentile, autoGRLimits, computeVsh, resample, VSH_METHODS,
    burialConstant, faultPc, buoyancyGradient, sealClass,
    buildGrid, buildZones, alongFault, analyzeZone, buildTriangle, throwSensitivity, analyze,
    ALLAN_DEFAULTS, throwAt, reliefAt, buildAllan, cAt,
    LITH, LITH_NAMES, MATRIX, lithFromPEF, lithFromND, lithFromDS, rhoMaa, porosity, classifyLithology, isReservoir, normaliseCurve,
    demoData, demoCarbonate,
  };
});
