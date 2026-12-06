/*
 * FaultSeal Pro – UI controller.
 */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const f = (v, d) => Plots.fmt(v, d);
  const STORE = 'faultseal-pro-v1';

  const state = {
    well: null,          // {depth[m], gr[], format, name}
    tops: [],            // [{name, depth}] in display units
    result: null,
    hits: {},
    tab: 'dash',
    prefs: { triMode: 'sgr', palette: 'viridis', reverse: false, sgrMin: 0, sgrMax: 80, ssOnly: false, columns: true, theme: null },
    tx: null,            // throw explorer value (m); null = model throw
  };

  /* ---------------- helpers ---------------- */
  const unit = () => $('depthUnit').value;
  const U = () => Figs.units(unit());
  const num = id => { const v = $(id).value.trim(); return v === '' ? null : Number(v); };

  function toast(msg, err) {
    const t = $('toast');
    t.textContent = msg; t.className = 'toast' + (err ? ' err' : ''); t.hidden = false;
    clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), err ? 5000 : 2600);
  }

  const icon = (name, cls) => `<svg class="ic${cls ? ' ' + cls : ''}"><use href="#i-${name}"/></svg>`;

  function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }

  /* ---------------- tops table ---------------- */
  function renderTops() {
    const tb = $('topsTable').querySelector('tbody');
    tb.innerHTML = '';
    state.tops.forEach((t, i) => {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td><input value="${esc(t.name)}" data-i="${i}" data-k="name" aria-label="Formation name" /></td>
        <td><input type="number" step="any" value="${t.depth}" data-i="${i}" data-k="depth" aria-label="Top depth" /></td>
        <td><button class="del" data-del="${i}" title="Remove" aria-label="Remove top">${icon('trash-2')}</button></td>`;
      tb.appendChild(tr);
    });
    refreshTargetSelect();
  }

  function refreshTargetSelect() {
    const sel = $('targetZone'), cur = sel.value;
    sel.innerHTML = '<option value="">Auto-select</option>' + state.tops.filter(t => t.name).map(t => `<option>${esc(t.name)}</option>`).join('');
    if ([...sel.options].some(o => o.value === cur)) sel.value = cur;
  }

  $('topsTable').addEventListener('input', e => {
    const el = e.target; if (!el.dataset.k) return;
    const t = state.tops[+el.dataset.i];
    t[el.dataset.k] = el.dataset.k === 'depth' ? Number(el.value) : el.value;
    if (el.dataset.k === 'name') refreshTargetSelect();
    schedule();
  });
  $('topsTable').addEventListener('click', e => {
    const b = e.target.closest('[data-del]'); if (!b) return;
    state.tops.splice(+b.dataset.del, 1); renderTops(); schedule();
  });
  $('btnAddTop').onclick = () => {
    const last = state.tops[state.tops.length - 1];
    state.tops.push({ name: 'New Fm', depth: last ? +(last.depth + 50).toFixed(1) : 0 });
    renderTops();
  };

  /* ---------------- file loading ---------------- */
  function readFile(file) {
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsText(file); });
  }

  async function loadWellFile(file) {
    try {
      const txt = await readFile(file);
      const w = FSA.parseWellData(txt, file.name);
      const k = $('fileUnit').value === 'ft' ? FSA.FT : 1;
      state.well = { depth: w.depth.map(d => d * k), gr: w.gr, logs: w.logs || {}, format: w.format, name: file.name };
      if (!$('wellName').value) $('wellName').value = file.name.replace(/\.[^.]+$/, '');
      // GR limits auto
      $('grClean').value = ''; $('grShale').value = '';
      updateWellStatus();
      toast('Loaded ' + w.depth.length + ' samples from ' + file.name);
      run();
    } catch (err) { toast(err.message, true); }
  }

  function updateWellStatus() {
    const w = state.well, u = U(), el = $('wellStatus');
    if (!w) { el.textContent = 'No well loaded.'; el.className = 'status-line'; return; }
    el.className = 'status-line ok';
    el.textContent = `${w.name} · ${w.depth.length} samples · ${f(u.d(w.depth[0]), 1)}–${f(u.d(w.depth[w.depth.length - 1]), 1)} ${u.dl} · ${w.format}`;
  }

  $('fileWell').onchange = e => e.target.files[0] && loadWellFile(e.target.files[0]);
  const drop = $('dropWell');
  ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => e.dataTransfer.files[0] && loadWellFile(e.dataTransfer.files[0]));

  $('fileTops').onchange = async e => {
    const file = e.target.files[0]; if (!file) return;
    try {
      const tops = FSA.parseTops(await readFile(file));
      if (!tops.length) throw new Error('No "name, depth" rows found in the tops file.');
      state.tops = tops; renderTops(); toast(tops.length + ' formation tops imported'); run();
    } catch (err) { toast(err.message, true); }
  };

  /* ---------------- demo ---------------- */
  function loadDemo(kind) {
    const carb = kind === 'carbonate';
    const d = carb ? FSA.demoCarbonate() : FSA.demoData();
    $('depthUnit').value = 'm'; setUnitLabels();
    state.well = { depth: d.well.depth, gr: d.well.gr, logs: d.well.logs || {}, format: carb ? 'Synthetic demo (DEPTH, GR, RHOB, NPHI, PEF, DT)' : 'Synthetic demo (DEPTH, GR)', name: carb ? 'DEMO-2 carbonate (synthetic)' : 'DEMO-1 (synthetic)' };
    state.tops = d.tops.map(t => ({ ...t }));
    $('wellName').value = state.well.name;
    $('faultName').value = 'F1 – bounding normal fault';
    $('field').value = carb ? 'Demo – Western Desert style' : 'Demo – Nile Delta style';
    $('throw').value = d.throw; $('maxThrow').value = '';
    $('hcType').value = d.hcType; $('rhoHC').value = d.rhoHC; $('rhoW').value = d.rhoW;
    $('hasContact').checked = true; $('contact').value = d.contact; toggleContact();
    $('grClean').value = ''; $('grShale').value = '';
    $('lithMethod').value = 'auto'; $('carbRule').value = 'porosity'; $('carbPhiCut').value = 8;
    $('alLength').value = 3000; $('alProfile').value = 'elliptical'; $('alTip').value = 10;
    $('alStructure').value = 'dome'; $('alDip').value = 3; $('alCustomWrap').hidden = true;
    renderTops(); $('targetZone').value = d.target || ''; updateWellStatus();
    toast('Demo well loaded – synthetic data for testing only');
    run();
    closeMenu();
  }
  $('btnDemo').onclick = () => loadDemo('clastic');
  $('btnDemo2').onclick = () => loadDemo('clastic');
  document.querySelectorAll('[data-demo]').forEach(b => (b.onclick = () => loadDemo(b.dataset.demo)));

  /* ---------------- units ---------------- */
  function setUnitLabels() {
    const u = U();
    document.querySelectorAll('.uD').forEach(s => (s.textContent = u.dl));
    document.querySelectorAll('.uP').forEach(s => (s.textContent = u.pl));
    $('fileUnit').value = u.key;
  }
  let lastUnit = 'm';
  $('depthUnit').onchange = () => {
    const to = unit();
    if (to === lastUnit) return;
    const kd = to === 'ft' ? 1 / FSA.FT : FSA.FT;
    const kp = to === 'ft' ? FSA.PSI_PER_BAR : 1 / FSA.PSI_PER_BAR;
    ['throw', 'maxThrow', 'contact', 'step', 'burialDepth', 'alLength', 'alTip', 'b3Top', 'b3Base'].forEach(id => { const v = num(id); if (v != null) $(id).value = +(v * kd).toFixed(2); });
    const p = num('pOffset'); if (p != null) $('pOffset').value = +(p * kp).toFixed(3);
    state.tops.forEach(t => (t.depth = +(t.depth * kd).toFixed(1)));
    $('alCustom').value = $('alCustom').value.split(/\r?\n/).map(l => { const r = l.split(/[,;\s\t]+/).filter(Boolean).map(Number); return r.length >= 2 && r.every(Number.isFinite) ? +(r[0] * kd).toFixed(1) + ', ' + +(r[1] * kd).toFixed(1) : l; }).join('\n');
    lastUnit = to;
    setUnitLabels(); renderTops(); updateWellStatus(); run();
  };

  /* ---------------- fluids ---------------- */
  $('hcType').onchange = () => {
    const t = $('hcType').value;
    if (t === 'gas') $('rhoHC').value = 0.23;
    if (t === 'oil') $('rhoHC').value = 0.75;
    schedule();
  };
  function toggleContact() { $('contactWrap').style.display = $('hasContact').checked ? '' : 'none'; }
  $('hasContact').onchange = () => { toggleContact(); schedule(); };

  /* ---------------- params ---------------- */
  function readParams() {
    const u = U();
    const dm = v => (v == null ? null : u.dInv(v));
    return {
      throw: dm(num('throw')),
      maxThrow: dm(num('maxThrow')),
      rhoW: num('rhoW'), rhoHC: num('rhoHC'), hcType: $('hcType').value,
      contact: $('hasContact').checked ? dm(num('contact')) : null,
      pressureOffset: num('pOffset') == null ? 0 : u.pInv(num('pOffset')),
      grClean: num('grClean'), grShale: num('grShale'),
      vshMethod: $('vshMethod').value, vshCutoff: num('vshCutoff') ?? 0.4,
      lithMethod: $('lithMethod').value, carbRule: $('carbRule').value, carbPhiCut: (num('carbPhiCut') ?? 8) / 100,
      pefSandMax: num('pefSandMax') ?? 2.5, pefDoloMax: num('pefDoloMax') ?? 4,
      step: dm(num('step')) || 0.5,
      burialMode: $('burialMode').value, burialDepth: dm(num('burialDepth')),
      calibA: num('calibA') || 27, calibC: num('calibC'),
      sgrLeak: num('sgrLeak') ?? 20, sgrGood: num('sgrGood') ?? 40,
      targetZone: $('targetZone').value || null,
      allan: {
        length: dm(num('alLength')) || 3000,
        profile: $('alProfile').value,
        tipThrow: dm(num('alTip')) || 0,
        structure: $('alStructure').value,
        dip: num('alDip') || 0,
        custom: $('alProfile').value === 'custom' ? parseCustom(u) : null,
      },
    };
  }

  function parseCustom(u) {
    return $('alCustom').value.split(/\r?\n/).map(l => l.split(/[,;\s\t]+/).filter(Boolean).map(Number))
      .filter(r => r.length >= 2 && r.every(Number.isFinite)).map(([x, t]) => ({ x: u.dInv(x), t: u.dInv(t) }));
  }

  /* ---------------- run ---------------- */
  let timer = null;
  function schedule() { clearTimeout(timer); timer = setTimeout(() => state.well && run(true), 450); }

  function run(silent) {
    if (!state.well) { if (!silent) toast('Load a well file or the demo data first.', true); return; }
    const u = U();
    try {
      const tops = state.tops.filter(t => t.name && Number.isFinite(t.depth)).map(t => ({ name: t.name, depth: u.dInv(t.depth) }));
      const t0 = performance.now();
      state.result = FSA.analyze(state.well, tops, readParams());
      state.model3d = null;
      state.tx = state.result.params.throw;
      $('runMsg').textContent = 'Analysis updated in ' + Math.round(performance.now() - t0) + ' ms';
      $('emptyState').hidden = true;
      updateLithStatus();
      showTab(state.tab);
      save();
      if (!silent) toast('Fault seal analysis complete');
    } catch (err) {
      console.error(err);
      toast(err.message, true);
    }
  }
  $('btnRun').onclick = () => { run(); closeMenu(); };
  document.querySelectorAll('.sidebar input:not([type=file]), .sidebar select').forEach(el => {
    if (['depthUnit', 'hcType', 'hasContact', 'fileUnit'].includes(el.id) || el.closest('#topsTable')) return;
    el.addEventListener('change', schedule);
  });

  function updateLithStatus() {
    const R = state.result, el = $('lithStatus');
    if (!R) return;
    const I = R.grid.lithInfo, a = I.available, L = R.grid.logs;
    const curves = ['RHOB', 'NPHI', 'PEF', 'DT'].filter(k => L[k]);
    if (!curves.length) {
      el.className = 'status-line';
      el.textContent = 'Only GR in this file – all clean rock is treated as sandstone. Add RHOB/NPHI, PEF or DT to separate limestone.';
      return;
    }
    const meth = [a.PEF && 'PEF', a.ND && 'density–neutron', a.DS && 'density–sonic'].filter(Boolean);
    el.className = 'status-line ok';
    el.textContent = 'Curves: ' + curves.join(', ') + ' · methods: ' + (meth.join(', ') || 'none') + (I.agreement != null ? ' · methods agree on ' + Math.round(I.agreement * 100) + '% of clean samples' : '');
  }

  /* ---------------- tabs ---------------- */
  function showTab(name) {
    state.tab = name;
    document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
    if (!state.result) return;
    document.querySelectorAll('.panel').forEach(p => (p.hidden = p.dataset.panel !== name));
    draw(name);
  }
  document.querySelectorAll('.tab').forEach(b => (b.onclick = () => showTab(b.dataset.tab)));

  function draw(name) {
    const R = state.result, u = U(), th = Plots.currentTheme();
    if (!R) return;
    if (name === 'dash') renderDashboard(R, u);
    if (name === 'tri') drawTri();
    if (name === 'allan') drawAllan();
    if (name === 'block3d') { state.model3d = null; draw3d(); }
    if (name === 'fault') {
      const h = Math.max(460, Math.min(720, window.innerHeight - 200));
      state.hits.cSGR = Plots.drawXY($('cSGR'), Object.assign(Figs.sgrProfile(R, u, th), { height: h }), th);
      state.hits.cDP = Plots.drawXY($('cDP'), Object.assign(Figs.pressureProfile(R, u, th), { height: h }), th);
      state.hits.cHC = Plots.drawXY($('cHC'), Object.assign(Figs.hcchProfile(R, u, th), { height: h }), th);
      renderFaultExplain(R, u);
    }
    if (name === 'sens') {
      state.hits.cSensH = Plots.drawXY($('cSensH'), Object.assign(Figs.sensHCCH(R, u, th), { height: 400 }), th);
      state.hits.cSensS = Plots.drawXY($('cSensS'), Object.assign(Figs.sensSGR(R, u, th), { height: 400 }), th);
    }
    if (name === 'log') {
      const xc = Plots.crossplotConfig(R, th);
      document.querySelector('.log-row').classList.toggle('single', !xc);
      $('xplotBox').hidden = !xc; $('lithSummary').hidden = !xc;
      Plots.drawLog($('cLog'), R, { units: u, vshCutoff: R.params.vshCutoff, height: Math.max(560, window.innerHeight - 170) }, th);
      if (xc) {
        state.hits.cXplot = Plots.drawXY($('cXplot'), Object.assign(xc, { height: 440 }), th);
        $('lithSummary').innerHTML = Report.lithSummaryHTML(R, u, th);
      }
    }
    if (name === 'report') buildReport();
  }

  function drawTri() {
    const R = state.result; if (!R) return;
    const h = Math.max(540, Math.min(880, window.innerHeight - 150));
    if (state.tx == null) state.tx = R.params.throw;
    state.hits.cTri = Plots.drawTriangle($('cTri'), R, Object.assign({ units: U(), height: h }, state.prefs, { throwLine: state.tx }), Plots.currentTheme());
    syncExplorer();
  }

  /* ---------------- throw explorer (slider + drag) ---------------- */
  function syncExplorer() {
    const R = state.result; if (!R) return;
    const u = U(), T = R.triangle, sl = $('txRange');
    const stepD = Math.max(0.1, +u.d(R.grid.step).toFixed(2));
    sl.min = 0; sl.max = +u.d(T.maxThrow).toFixed(2); sl.step = stepD;
    sl.value = u.d(state.tx);
    sl.style.setProperty('--pct', (100 * state.tx / T.maxThrow).toFixed(2) + '%');
    if (document.activeElement !== $('txValue')) $('txValue').value = +u.d(state.tx).toFixed(1);
    const ticks = 5;
    $('txTicks').innerHTML = Array.from({ length: ticks + 1 }, (_, k) => `<span>${f(u.d(T.maxThrow * k / ticks), 0)}</span>`).join('');
    renderTxStats();
  }

  function renderTxStats() {
    const R = state.result, u = U(), p = R.params, t = state.tx;
    const zn = R.zones[R.targetIndex];
    let z;
    try { z = FSA.analyzeZone(R.grid, FSA.alongFault(R.grid, Math.max(t, R.grid.step), p), zn, p); } catch (e) { return; }
    const b = R.target;
    const same = Math.abs(t - p.throw) < 1e-6;
    const delta = (v, v0, d, good, scale) => {
      if (same || v == null || v0 == null) return '';
      const dv = (v - v0) * (scale || 1);
      if (Math.abs(dv) < Math.pow(10, -d) / 2) return '<span class="d eq">±0</span>';
      const cls = (dv > 0) === good ? 'up' : 'down';
      return `<span class="d ${cls}">${dv > 0 ? '+' : '−'}${f(Math.abs(dv), d)}</span>`;
    };
    const ud = v => (v == null ? null : u.d(v));
    const up = v => (v == null ? null : u.p(v));
    const items = [
      ['Explorer throw', f(u.d(t), 1) + ' ' + u.dl, same ? '<span class="d eq">model</span>' : `<span class="d eq">model ${f(u.d(p.throw), 1)}</span>`],
      ['Reservoir / reservoir', f(z.juxtaposition.SS * 100, 0) + ' %', delta(z.juxtaposition.SS * 100, b.juxtaposition.SS * 100, 0, false)],
      ['Min SGR (sand/sand)', z.minSGR == null ? '—' : f(z.minSGR, 1) + ' %', delta(z.minSGR, b.minSGR, 1, true)],
      ['Predicted HCCH', z.predictedHCCH == null ? '—' : f(u.d(z.predictedHCCH), 0) + ' ' + u.dl + (z.fillsZone ? '+' : ''), delta(ud(z.predictedHCCH), ud(b.predictedHCCH), 0, true)],
      ['Predicted FWL', z.predictedFWL == null ? 'juxt. sealed' : f(u.d(z.predictedFWL), 1) + ' ' + u.dl, ''],
    ];
    if (p.contact != null) items.push(['Seal margin', z.minMargin == null ? '—' : f(u.p(z.minMargin)) + ' ' + u.pl, delta(up(z.minMargin), up(b.minMargin), 2, true)]);
    $('txStats').innerHTML = items.map(([k, v, d]) => `<div class="tx-stat"><div class="k">${esc(k)}</div><div class="v">${esc(v)}${d}</div></div>`).join('')
      + `<div class="tx-stat"><div class="k">${esc(zn.name)} at this throw</div>${statusBadge(z.status)}</div>`;
  }

  let txRaf = 0;
  function setTx(tm) {
    const R = state.result; if (!R) return;
    const T = R.triangle;
    state.tx = Math.max(0, Math.min(T.maxThrow, Math.round(tm / R.grid.step) * R.grid.step));
    if (!txRaf) txRaf = requestAnimationFrame(() => { txRaf = 0; drawTri(); });
  }
  $('txRange').addEventListener('input', e => { stopPlay(); setTx(U().dInv(Number(e.target.value))); });
  $('txValue').addEventListener('change', e => { const v = Number(e.target.value); if (Number.isFinite(v)) { stopPlay(); setTx(U().dInv(v)); } });
  $('txReset').onclick = () => { stopPlay(); state.result && setTx(state.result.params.throw); };
  $('txApply').onclick = () => {
    const R = state.result; if (!R) return;
    stopPlay();
    const u = U();
    if (state.tx < R.grid.step) { toast('Throw must be greater than zero.', true); return; }
    if ($('maxThrow').value.trim() === '') $('maxThrow').value = +u.d(R.triangle.maxThrow).toFixed(1);  // keep the triangle axis fixed
    $('throw').value = +u.d(state.tx).toFixed(1);
    run(true);
    toast('Fault throw set to ' + $('throw').value + ' ' + u.dl + ' – all results updated');
  };
  let play = null;
  function stopPlay() {
    if (!play) return;
    cancelAnimationFrame(play.raf); play = null;
    $('txPlay').innerHTML = icon('play') + '<span>Play</span>';
  }
  $('txPlay').onclick = () => {
    const R = state.result; if (!R) return;
    if (play) { stopPlay(); return; }
    const T = R.triangle;
    let t0 = state.tx >= T.maxThrow * 0.98 ? 0 : state.tx;
    const rate = T.maxThrow / 7000;   // full sweep in 7 s
    play = { last: performance.now() };
    $('txPlay').innerHTML = icon('pause') + '<span>Pause</span>';
    const tick = now => {
      if (!play) return;
      t0 += (now - play.last) * rate; play.last = now;
      if (t0 >= T.maxThrow) { t0 = T.maxThrow; setTx(t0); stopPlay(); return; }
      setTx(t0);
      play.raf = requestAnimationFrame(tick);
    };
    play.raf = requestAnimationFrame(tick);
  };
  (function bindTriDrag() {
    const c = $('cTri');
    let drag = null;
    const where = e => {
      const r = c.getBoundingClientRect(), hit = state.hits.cTri, gm = hit && hit.geom;
      if (!gm) return null;
      const px = e.clientX - r.left, py = e.clientY - r.top;
      if (py < gm.t - 26 || py > gm.t + gm.ph) return null;
      const cl = gm.cols;
      if (cl && ((px >= cl.hw && px <= cl.hw + cl.uw) || (cl.vw && px >= cl.vh && px <= cl.vh + cl.vw))) return { mode: 'y', px, py, gm };
      if (px >= gm.l - 4 && px <= gm.l + gm.pw + 4) return { mode: 'x', px, py, gm };
      return null;
    };
    c.addEventListener('touchstart', e => {
      const t = e.touches[0], w = t && where(t);
      if (w && w.mode === 'y') e.preventDefault();      // vertical drag of the hanging wall instead of scrolling
    }, { passive: false });
    c.addEventListener('pointerdown', e => {
      const w = where(e); if (!w || !state.result) return;
      stopPlay();
      drag = Object.assign(w, { t0: state.tx, y0: w.py });
      c.setPointerCapture(e.pointerId);
      $('tooltip').hidden = true;
      if (w.mode === 'x') setTx(((w.px - w.gm.l) / w.gm.pw) * w.gm.maxThrow);
    });
    c.addEventListener('pointermove', e => {
      if (!drag) {
        const w = where(e);
        c.style.cursor = w ? (w.mode === 'y' ? 'ns-resize' : 'ew-resize') : '';
        return;
      }
      const r = c.getBoundingClientRect(), gm = drag.gm;
      $('tooltip').hidden = true;
      if (drag.mode === 'y') setTx(drag.t0 + ((e.clientY - r.top - drag.y0) / gm.ph) * (gm.zBase - gm.zTop));
      else setTx(((e.clientX - r.left - gm.l) / gm.pw) * gm.maxThrow);
    });
    const end = () => { drag = null; };
    c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
  })();

  /* ---------------- 3-D block ---------------- */
  state.view3d = Object.assign({}, Block3D.VIEWS.oblique);
  function opts3d() {
    const u = U();
    const dm = id => { const v = num(id); return v == null ? NaN : u.dInv(v); };
    return Object.assign({}, state.prefs, {
      units: u, faultMode: $('b3Mode').value, hwMode: $('b3Hw').value, open: Number($('b3Open').value),
      throwMode: $('b3Throw').value, dip: Number($('b3Dip').value), height: Number($('b3Height').value),
      dTop: dm('b3Top'), dBase: dm('b3Base'),
      heightPx: Math.max(480, Math.min(820, window.innerHeight - 300)),
    });
  }
  function draw3d() {
    const R = state.result; if (!R || state.tab !== 'block3d') return;
    const o = opts3d(), th = Plots.currentTheme();
    if (!state.model3d) state.model3d = Block3D.build(R, o, th);
    state.hits.c3d = Block3D.render($('c3d'), state.model3d, state.view3d, o, th);
  }
  ['b3Mode', 'b3Hw', 'b3Open', 'b3Throw', 'b3Dip', 'b3Height', 'b3Top', 'b3Base'].forEach(id => $(id).addEventListener('input', () => { state.model3d = null; draw3d(); save(); }));
  document.querySelectorAll('[data-view]').forEach(b => (b.onclick = () => {
    state.view3d = b.dataset.view === 'fault' ? Block3D.faultView(Number($('b3Dip').value)) : Object.assign({}, Block3D.VIEWS[b.dataset.view]);
    if (b.dataset.view === 'fault') $('b3Hw').value = 'hidden';
    else if ($('b3Hw').value === 'hidden') $('b3Hw').value = 'open';
    state.model3d = null; draw3d();
  }));
  (function bind3d() {
    const c = $('c3d');
    let drag = null, pinch = null;
    c.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, yaw: state.view3d.yaw, pitch: state.view3d.pitch, id: e.pointerId }; c.setPointerCapture(e.pointerId); c.style.cursor = 'grabbing'; });
    c.addEventListener('pointermove', e => {
      if (!drag || pinch) return;
      state.view3d.yaw = drag.yaw - (e.clientX - drag.x) * 0.5;
      state.view3d.pitch = Math.max(-10, Math.min(89, drag.pitch + (e.clientY - drag.y) * 0.4));
      $('tooltip').hidden = true;
      requestAnimationFrame(draw3d);
    });
    const end = () => { drag = null; c.style.cursor = 'grab'; };
    c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
    c.addEventListener('wheel', e => { e.preventDefault(); state.view3d.zoom = Math.max(0.4, Math.min(4, (state.view3d.zoom || 1) * (e.deltaY < 0 ? 1.1 : 0.9))); draw3d(); }, { passive: false });
    c.addEventListener('touchstart', e => { if (e.touches.length === 2) pinch = { d: Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY), z: state.view3d.zoom || 1 }; }, { passive: true });
    c.addEventListener('touchmove', e => { if (pinch && e.touches.length === 2) { const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY); state.view3d.zoom = Math.max(0.4, Math.min(4, pinch.z * d / pinch.d)); requestAnimationFrame(draw3d); } }, { passive: true });
    c.addEventListener('touchend', e => { if (e.touches.length < 2) pinch = null; });
  })();

  function drawAllan() {
    const R = state.result; if (!R) return;
    const h = Math.max(560, Math.min(900, window.innerHeight - 220));
    state.hits.cAllan = Plots.drawAllan($('cAllan'), R, Object.assign({ units: U(), height: h, mode: $('alMode').value }, state.prefs), Plots.currentTheme());
    $('allanInfo').innerHTML = '<h3>Allan diagram result – ' + esc(R.target.zone) + '</h3><p class="hint">' + Report.allanText(R, U()) + '</p>';
  }
  $('alMode').addEventListener('change', drawAllan);
  $('alProfile').addEventListener('change', () => { $('alCustomWrap').hidden = $('alProfile').value !== 'custom'; schedule(); });
  ['alLength', 'alTip', 'alStructure', 'alDip', 'alCustom'].forEach(id => $(id).addEventListener('change', schedule));

  ['c3d', 'cAllan', 'cTri', 'cSGR', 'cDP', 'cHC', 'cSensH', 'cSensS'].forEach(id => Plots.bindHover($(id), () => state.hits[id]));

  let rz;
  window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => state.result && draw(state.tab), 150); });

  /* ---------------- dashboard ---------------- */
  function statusBadge(s) {
    const cls = /Leak|cannot/i.test(s) ? 'bad' : /capacity|limited/i.test(s) ? 'warn' : /Seal/i.test(s) ? 'ok' : 'info';
    const ic = cls === 'bad' ? 'circle-x' : cls === 'warn' ? 'triangle-alert' : cls === 'ok' ? 'circle-check' : 'info';
    return `<span class="badge ${cls}">${icon(ic)}${esc(s)}</span>`;
  }

  function renderDashboard(R, u) {
    const t = R.target, p = R.params;
    const kp = [
      ['Target reservoir', t.zone, 'crest ' + f(u.d(t.crest), 1) + ' ' + u.dl],
      ['Fault throw', f(u.d(p.throw), 0) + ' ' + u.dl, 'triangle to ' + f(u.d(R.triangle.maxThrow), 0) + ' ' + u.dl],
      ['Min SGR (sand/sand)', t.minSGR == null ? '—' : f(t.minSGR, 1) + ' %', t.minSGR == null ? 'no sand/sand window' : 'at ' + f(u.d(t.minSGRDepth), 1) + ' ' + u.dl],
      ['Predicted HCCH', f(u.d(t.predictedHCCH), 0) + ' ' + u.dl, t.predictedFWL != null ? 'FWL ' + f(u.d(t.predictedFWL), 1) + ' ' + u.dl + (t.fillsZone ? ' (fills zone)' : '') : t.sealType],
      ['Observed HCCH', t.observedHCCH != null ? f(u.d(t.observedHCCH), 0) + ' ' + u.dl : '—', p.contact != null ? 'contact ' + f(u.d(p.contact), 1) + ' ' + u.dl : 'no contact entered'],
      ['Max ΔP across fault', f(u.p(t.maxDeltaP)) + ' ' + u.pl, 'at crest, FWL from ' + (t.contactSource || '').toLowerCase()],
      ['Fault Pc at leak point', t.limitingPc != null ? f(u.p(t.limitingPc)) + ' ' + u.pl : '—', t.limitingDepth != null ? 'at ' + f(u.d(t.limitingDepth), 1) + ' ' + u.dl : ''],
      ['Seal margin', t.minMargin != null ? f(u.p(t.minMargin)) + ' ' + u.pl : '—', 'AFPD − ΔP (min)'],
    ];
    $('kpis').innerHTML = kp.map(([k, v, s], i) => `<div class="kpi"><div class="k">${esc(k)}</div><div class="v${i === 0 ? ' txt' : ''}">${esc(v)}</div><div class="s">${esc(s)}</div></div>`).join('');
    $('verdict').innerHTML = statusBadge(t.status) + `<div>${Report.verdictText(R, u)}</div>`;

    const th = Plots.currentTheme();
    const bars = (rows) => rows.map(([lab, v, c]) => `<div class="bar-row"><span>${lab}</span><div class="bar"><i style="width:${(v * 100).toFixed(1)}%;background:${c}"></i></div><b>${(v * 100).toFixed(0)}%</b></div>`).join('');
    const j = t.juxtaposition;
    $('juxtBars').innerHTML = bars([
      ['Reservoir / Reservoir', j.SS, th.orange], ['FW reservoir / HW seal', j.SSh, th.sand], ['FW seal / HW reservoir', j.ShS, th.aqua], ['Seal / Seal', j.ShSh, th.shale],
    ]);
    const c = R.stats.sgrClass;
    $('classBars').innerHTML = bars([
      ['Leak (SGR < ' + p.sgrLeak + '%)', c.Leaking, th.red], ['Moderate', c.Moderate, th.amber], ['Seal (SGR ≥ ' + p.sgrGood + '%)', c.Sealing, th.green],
    ]) + `<p class="hint">SGR range on the fault strip: ${f(R.stats.minSGR, 1)} – ${f(R.stats.maxSGR, 1)} %</p>`;

    const hdr = ['Formation', 'Top', 'Base', 'Lithology (Ss/Ls/Dol/Sh)', 'N/G', 'Sand/sand', 'Min SGR', 'Mean SGR', 'Pred. FWL', 'Pred. HCCH', 'Seal type', 'Status'];
    const rows = R.zoneResults.map((z, i) => {
      if (R.zones[i].overburden) return '';
      const tg = i === R.targetIndex;
      return `<tr class="${tg ? 'target' : ''}"><td>${esc(z.zone)}${tg ? ' <span class="hint">(target)</span>' : ''}</td><td>${f(u.d(z.top), 1)}</td><td>${f(u.d(z.base), 1)}</td>
        <td>${Report.lithMix(z)}</td><td>${(z.netToGross * 100).toFixed(0)}%</td><td>${(z.juxtaposition.SS * 100).toFixed(0)}%</td>
        <td>${z.minSGR == null ? '—' : f(z.minSGR, 1) + '%'}</td><td>${z.meanSGR == null ? '—' : f(z.meanSGR, 1) + '%'}</td>
        <td>${z.predictedFWL == null ? '—' : f(u.d(z.predictedFWL), 1)}</td><td>${z.crest == null ? '—' : f(u.d(z.predictedHCCH), 0) + (z.fillsZone ? '+' : '')}</td>
        <td>${esc(z.sealType || '—')}</td><td>${statusBadge(z.status)}</td></tr>`;
    }).join('');
    $('zoneTable').innerHTML = `<thead><tr>${hdr.map(h => `<th>${h}${['Top', 'Base', 'Pred. FWL', 'Pred. HCCH'].includes(h) ? ' (' + u.dl + ')' : ''}</th>`).join('')}</tr></thead><tbody>${rows}</tbody>`;
  }

  function renderFaultExplain(R, u) {
    $('faultExplain').innerHTML = `<h3>Reading these plots</h3><p class="hint">${Report.pressureText(R, u)}</p>`;
  }

  /* ---------------- triangle palette controls ---------------- */
  function fillPalettes() {
    $('palette').innerHTML = Object.entries(Plots.PALETTES).map(([k, v]) => `<option value="${k}">${v.name}</option>`).join('');
    const pr = state.prefs;
    $('triMode').value = pr.triMode || 'sgr'; $('palette').value = pr.palette; $('palReverse').checked = pr.reverse;
    $('sgrMin').value = pr.sgrMin; $('sgrMax').value = pr.sgrMax; $('ssOnly').checked = pr.ssOnly; $('triCols').checked = pr.columns !== false;
    swatch();
  }
  function swatch() {
    const pal = Plots.PALETTES[state.prefs.palette];
    const stops = state.prefs.reverse ? pal.stops.slice().reverse() : pal.stops;
    $('palSwatch').style.background = pal.discrete
      ? `linear-gradient(90deg, ${stops[0]} 0 33%, ${stops[1]} 33% 66%, ${stops[2]} 66%)`
      : `linear-gradient(90deg, ${stops.join(',')})`;
  }
  ['triMode', 'palette', 'palReverse', 'sgrMin', 'sgrMax', 'ssOnly', 'triCols'].forEach(id => $(id).addEventListener('input', () => {
    const pr = state.prefs;
    pr.columns = $('triCols').checked;
    pr.triMode = $('triMode').value; pr.palette = $('palette').value; pr.reverse = $('palReverse').checked; pr.ssOnly = $('ssOnly').checked;
    pr.sgrMin = Number($('sgrMin').value) || 0; pr.sgrMax = Math.max(pr.sgrMin + 5, Number($('sgrMax').value) || 80);
    swatch(); drawTri(); save();
  }));

  /* ---------------- PNG export ---------------- */
  document.querySelectorAll('[data-png]').forEach(b => (b.onclick = () => {
    const c = $(b.dataset.png);
    const a = document.createElement('a');
    a.download = ($('wellName').value || 'fault-seal') + '_' + b.dataset.png.replace('c', '') + '.png';
    a.href = c.toDataURL('image/png'); a.click();
  }));

  /* ---------------- report ---------------- */
  function meta() {
    return {
      company: $('company').value, field: $('field').value, well: $('wellName').value, fault: $('faultName').value,
      analyst: $('analyst').value, notes: $('notes').value, palette: state.prefs, wellFile: state.well && state.well.name,
    };
  }
  let reportHTML = '';
  function buildReport() {
    if (!state.result) return;
    reportHTML = Report.build(state.result, U(), meta());
    $('reportFrame').srcdoc = reportHTML;
  }
  $('btnReport').onclick = buildReport;
  $('notes').addEventListener('change', () => { save(); if (state.tab === 'report') buildReport(); });
  $('btnPrint').onclick = () => {
    if (!reportHTML) buildReport();
    const w = $('reportFrame').contentWindow;
    w.focus(); w.print();
  };
  $('btnDlReport').onclick = () => {
    if (!reportHTML) buildReport();
    download(new Blob([reportHTML], { type: 'text/html' }), ($('wellName').value || 'fault-seal') + '_FaultSeal_Report.html');
  };
  function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }

  /* ---------------- project save / open / autosave ---------------- */
  const FIELDS = ['company', 'field', 'wellName', 'faultName', 'analyst', 'depthUnit', 'fileUnit', 'throw', 'maxThrow', 'hcType', 'rhoHC', 'rhoW', 'pOffset', 'contact', 'grClean', 'grShale', 'vshMethod', 'vshCutoff', 'step', 'burialMode', 'burialDepth', 'calibA', 'calibC', 'sgrLeak', 'sgrGood', 'lithMethod', 'carbRule', 'carbPhiCut', 'pefSandMax', 'pefDoloMax', 'notes', 'b3Mode', 'b3Hw', 'b3Open', 'b3Throw', 'b3Dip', 'b3Height', 'b3Top', 'b3Base', 'alMode', 'alLength', 'alProfile', 'alTip', 'alStructure', 'alDip', 'alCustom'];
  function snapshot() {
    const fields = {}; FIELDS.forEach(id => (fields[id] = $(id).value));
    return { app: 'FaultSeal Pro', version: 1, fields, hasContact: $('hasContact').checked, targetZone: $('targetZone').value, tops: state.tops, well: state.well, prefs: state.prefs };
  }
  function restore(s) {
    FIELDS.forEach(id => { if (s.fields && s.fields[id] != null) $(id).value = s.fields[id]; });
    lastUnit = unit();
    $('hasContact').checked = s.hasContact !== false; toggleContact();
    state.tops = s.tops || []; state.well = s.well || null;
    Object.assign(state.prefs, s.prefs || {});
    setUnitLabels(); renderTops();
    if (s.targetZone) $('targetZone').value = s.targetZone;
    $('alCustomWrap').hidden = $('alProfile').value !== 'custom';
    updateWellStatus(); fillPalettes(); applyTheme();
  }
  function save() { try { localStorage.setItem(STORE, JSON.stringify(snapshot())); } catch (e) { /* storage unavailable */ } }
  $('btnSaveProject').onclick = () => download(new Blob([JSON.stringify(snapshot(), null, 1)], { type: 'application/json' }), ($('wellName').value || 'project') + '.faultseal.json');
  $('fileProject').onchange = async e => {
    const file = e.target.files[0]; if (!file) return;
    try { restore(JSON.parse(await readFile(file))); run(); toast('Project opened'); } catch (err) { toast('Not a valid project file', true); }
  };

  /* ---------------- theme & mobile menu ---------------- */
  function applyTheme() {
    const dark = state.prefs.theme ? state.prefs.theme === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
  }
  $('btnTheme').onclick = () => {
    state.prefs.theme = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
    applyTheme(); save(); if (state.result) draw(state.tab);
  };
  function closeMenu() { $('sidebar').classList.remove('open'); }
  $('btnMenu').onclick = () => $('sidebar').classList.add('open');
  $('btnCloseMenu').onclick = closeMenu;

  /* ---------------- init ---------------- */
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(STORE) || 'null'); } catch (e) { saved = null; }
  if (saved) restore(saved); else { fillPalettes(); applyTheme(); renderTops(); setUnitLabels(); }
  if (state.well) run(true);
  const qd = new URLSearchParams(location.search).get('demo');
  if (qd !== null) loadDemo(qd || 'clastic');

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }

  window.FaultSealApp = { state, run, loadDemo, showTab, buildReport };
})();
