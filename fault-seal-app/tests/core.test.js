// Unit tests for the calculation engine:  node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const F = require('../js/fsa-core.js');
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg || ''} expected ${b} got ${a}`);

test('Yielding/Bretan SGR–pressure calibration', () => {
  near(F.faultPc(20, 0.5), Math.pow(10, 20 / 27 - 0.5), 1e-12);
  near(F.faultPc(20, 0.5), 1.7404, 1e-3, 'SGR 20% shallow');
  near(F.faultPc(27, 0), 10, 1e-9, 'SGR 27% deep = 10 bar');
  assert.equal(F.burialConstant(2500), 0.5);
  assert.equal(F.burialConstant(3200), 0.25);
  assert.equal(F.burialConstant(3600), 0);
});

test('buoyancy gradient', () => {
  near(F.buoyancyGradient(1.05, 0.25), 0.8 * 0.0980665, 1e-12);
  near(F.buoyancyGradient(1.0, 0.0), 0.0980665, 1e-12, 'fresh water 0.0981 bar/m');
});

test('Vsh methods are bounded and monotonic', () => {
  for (const m of Object.keys(F.VSH_METHODS)) {
    const v = F.computeVsh([30, 50, 80, 120, 150], 40, 130, m);
    near(v[0], 0, 1e-9, m); near(v[4], 1, 0.011, m); // Larionov gives 0.9957 (Tertiary) and 0.99 (older) at IGR=1
    for (let i = 1; i < v.length; i++) assert.ok(v[i] >= v[i - 1], m);
  }
});

test('SGR equals average Vsh of slipped interval', () => {
  // 10 m sand (GR 40 -> Vsh 0) over 10 m shale (GR 140 -> Vsh 1) repeated, 1 m samples
  const depth = [], gr = [];
  for (let z = 0; z <= 200; z++) { depth.push(z); gr.push(Math.floor(z / 10) % 2 ? 140 : 40); }
  const p = Object.assign({}, F.DEFAULTS, { step: 1, grClean: 40, grShale: 140, throw: 20 });
  const grid = F.buildGrid({ depth, gr }, p);
  const af = F.alongFault(grid, 20, p);
  // any 20 m window covers exactly 10 m shale => 50 %
  for (let i = 25; i < 180; i++) near(af.sgr[i], 50, 1e-9, 'z=' + i);
  // throw 10 at z=19 (window 10..19 = shale) => 100 %, z=29 => 0 %
  const af10 = F.alongFault(grid, 10, p);
  near(af10.sgr[19], 100, 1e-9); near(af10.sgr[29], 0, 1e-9);
  assert.equal(af10.juxt[29], 'SSh'); // FW sand (20-29) faces HW shale at 19 m
  assert.equal(af.juxt[25], 'SS');    // throw 20: FW sand 25 faces HW sand 5
});

test('predicted FWL and HCCH follow equations', () => {
  const d = F.demoData();
  const R = F.analyze(d.well, d.tops, { throw: d.throw, contact: d.contact, rhoW: d.rhoW, rhoHC: d.rhoHC });
  const t = R.target;
  assert.equal(t.zone, 'Abu Madi Fm');
  const i = Math.round((t.limitingDepth - R.grid.top) / R.grid.step);
  near(t.limitingPc, F.faultPc(R.along.sgr[i], 0.5), 1e-9);
  near(t.predictedFWL, t.limitingDepth + t.limitingPc / R.gradient, 1e-6);
  near(t.predictedHCCH, Math.min(t.predictedFWL, t.base) - t.crest, 1e-6);
  near(t.observedHCCH, d.contact - t.crest, 1e-9);
  near(t.maxDeltaP, R.gradient * (d.contact - t.crest), 1e-9);
  // no leak point shallower than the predicted FWL can be exceeded
  for (let k = 0; k < R.grid.z.length; k++) {
    if (R.along.juxt[k] === 'SS' && R.grid.z[k] >= t.crest && R.grid.z[k] < t.base)
      assert.ok(R.grid.z[k] + R.along.hcch[k] >= t.predictedFWL - 1e-9);
  }
  assert.ok(t.minMargin > 0, 'demo trap should be sealing at the observed contact');
  assert.equal(R.triangle.nT, 160);
});

test('parsers: CSV, LAS with nulls, tops', () => {
  const dir = path.join(__dirname, '..', 'data');
  const csv = F.parseWellData(fs.readFileSync(path.join(dir, 'demo_well.csv'), 'utf8'), 'demo_well.csv');
  const las = F.parseWellData(fs.readFileSync(path.join(dir, 'demo_well.las'), 'utf8'), 'demo_well.las');
  assert.equal(csv.depth.length, 1401);
  assert.ok(las.depth.length < 1401 && las.depth.length > 1380, 'null rows removed');
  assert.ok(!las.gr.includes(-999.25));
  const tops = F.parseTops(fs.readFileSync(path.join(dir, 'demo_tops.csv'), 'utf8'));
  assert.deepEqual(tops.map(t => t.name), ['Kafr El Sheikh Fm', 'Abu Madi Fm', 'Qawasim Fm', 'Sidi Salim Fm']);
  assert.deepEqual(F.parseTops('2100 Top A\n2000;Top B'), [{ name: 'Top B', depth: 2000 }, { name: 'Top A', depth: 2100 }]);
});

test('input validation', () => {
  const d = F.demoData();
  assert.throws(() => F.analyze(d.well, d.tops, { throw: 0 }), /throw/);
  assert.throws(() => F.analyze(d.well, d.tops, { throw: 50, rhoW: 0.2, rhoHC: 0.8 }), /density/);
});

test('Allan diagram: constant throw + flat structure reproduces the 1-D result', () => {
  const d = F.demoData();
  const R = F.analyze(d.well, d.tops, { throw: 60, contact: d.contact, rhoHC: d.rhoHC, allan: { profile: 'constant', structure: 'flat' } });
  near(R.allan.predictedFWL, R.target.predictedFWL, 0.5, 'FWL');
  near(R.allan.predictedHCCH, R.target.predictedHCCH, 0.5, 'HCCH');
});

test('Allan diagram: throw profiles, relief and tip leak', () => {
  const a = Object.assign({}, F.ALLAN_DEFAULTS, { tipThrow: 10 });
  near(F.throwAt(1500, 3000, 60, a), 60, 1e-9, 'max at centre');
  near(F.throwAt(0, 3000, 60, a), 10, 1e-9, 'tip throw');
  near(F.throwAt(750, 3000, 60, Object.assign({}, a, { profile: 'linear' })), 35, 1e-9, 'linear');
  near(F.throwAt(500, 3000, 60, { profile: 'custom', custom: [{ x: 0, t: 0 }, { x: 1000, t: 40 }] }), 20, 1e-9, 'custom');
  near(F.reliefAt(0, 3000, { structure: 'dome', dip: 45 }), 1500, 1e-6, 'dome relief');
  const d = F.demoData();
  const R = F.analyze(d.well, d.tops, { throw: 60, rhoHC: d.rhoHC, allan: { structure: 'flat' } });
  // low-throw tips on a flat structure leak first -> smaller column than at the well
  assert.ok(R.allan.predictedHCCH < R.target.predictedHCCH);
  assert.ok(R.allan.limiting.throw < 60);
});

test('lithology classifiers separate sandstone, limestone, dolomite', () => {
  const p = F.DEFAULTS;
  assert.equal(F.lithFromPEF(1.8, p), F.LITH.SAND);
  assert.equal(F.lithFromPEF(3.1, p), F.LITH.DOLO);
  assert.equal(F.lithFromPEF(5.1, p), F.LITH.LIME);
  for (const phi of [0.02, 0.1, 0.2, 0.3]) {
    // points on the textbook lines (neutron in limestone units)
    assert.equal(F.lithFromND(2.65 - 1.65 * phi, phi - 0.04 * (1 - phi)), F.LITH.SAND, 'Ss ' + phi);
    assert.equal(F.lithFromND(2.71 - 1.71 * phi, phi), F.LITH.LIME, 'Ls ' + phi);
    assert.equal(F.lithFromND(2.87 - 1.87 * phi, 0.02 + 1.2 * phi), F.LITH.DOLO, 'Dol ' + phi);
    assert.equal(F.lithFromDS(2.65 - 1.65 * phi, 55.5 + phi * (189 - 55.5)), F.LITH.SAND);
    assert.equal(F.lithFromDS(2.71 - 1.71 * phi, 47.6 + phi * (189 - 47.6)), F.LITH.LIME);
    near(F.porosity(F.LITH.LIME, 2.71 - 1.71 * phi, phi, NaN), phi, 1e-9, 'Ls porosity');
  }
  const q = Object.assign({}, p, { carbRule: 'porosity', carbPhiCut: 0.08 });
  assert.equal(F.isReservoir(F.LITH.LIME, 0.04, q), false);
  assert.equal(F.isReservoir(F.LITH.LIME, 0.12, q), true);
  assert.equal(F.isReservoir(F.LITH.LIME, 0.12, Object.assign({}, q, { carbRule: 'tight' })), false);
  assert.equal(F.isReservoir(F.LITH.SAND, 0.02, q), true);
});

test('multi-curve LAS: RHOZ/TNPH/PEFZ/DTCO read, nulls kept as NaN, units normalised', () => {
  const txt = fs.readFileSync(path.join(__dirname, '..', 'data', 'demo_carbonate_well.las'), 'utf8');
  const w = F.parseWellData(txt, 'x.las');
  assert.deepEqual(Object.keys(w.logs).sort(), ['DT', 'NPHI', 'PEF', 'RHOB']);
  assert.equal(w.logs.RHOB.length, w.depth.length);
  assert.ok(w.logs.RHOB.some(v => Number.isNaN(v)));
  assert.deepEqual(F.normaliseCurve('NPHI', [25, 30]), [0.25, 0.3]);
  near(F.normaliseCurve('RHOB', [2450])[0], 2.45, 1e-12);
});

test('carbonate demo: low-GR limestone is recognised and tight limestone is not reservoir', () => {
  const d = F.demoCarbonate();
  const P = { throw: d.throw, contact: d.contact, rhoW: d.rhoW, rhoHC: d.rhoHC, hcType: 'oil', targetZone: d.target };
  const R = F.analyze(d.well, d.tops, P);
  const arF = R.zoneResults.find(z => z.zone === 'Abu Roash F');
  assert.ok(arF.lithology.lime > 0.6, 'AR-F mostly limestone');
  assert.ok(R.grid.lithInfo.agreement > 0.85);
  const grOnly = F.analyze(d.well, d.tops, Object.assign({}, P, { lithMethod: 'gr' }));
  const tight = F.analyze(d.well, d.tops, Object.assign({}, P, { carbRule: 'tight' }));
  assert.ok(tight.target.juxtaposition.SS < grOnly.target.juxtaposition.SS, 'fewer reservoir/reservoir windows');
});
