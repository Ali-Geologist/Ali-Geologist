/*
 * FaultSeal Pro – report generator. Builds a self-contained HTML report
 * (figures embedded as PNG) that can be printed / saved to PDF.
 */
(function (root) {
  'use strict';
  const f = (v, d) => Plots.fmt(v, d);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const VSH_NAMES = { linear: 'Linear IGR', larionovTertiary: 'Larionov (Tertiary rocks)', larionovOlder: 'Larionov (older rocks)', clavier: 'Clavier', stieber: 'Stieber' };

  /* ---------------- interpretation text ---------------- */
  function verdictText(R, u) {
    const t = R.target, p = R.params;
    const hc = p.hcType === 'oil' ? 'oil' : p.hcType === 'gas' ? 'gas' : 'hydrocarbon';
    if (t.crest == null) return `The target interval <b>${esc(t.zone)}</b> contains no reservoir sand above the Vsh cut-off, so no fault-seal column can be computed.`;
    if (t.predictedFWL == null) {
      return `At ${f(u.d(p.throw), 0)} ${u.dl} throw the <b>${esc(t.zone)}</b> sands are juxtaposed only against shale: the fault is a <b>juxtaposition seal</b>. The column is controlled by the structural spill point or top-seal capacity rather than by fault-rock properties (≥ ${f(u.d(t.predictedHCCH), 0)} ${u.dl} to the base of the zone).`;
    }
    let s = `The weakest sand-on-sand window in <b>${esc(t.zone)}</b> is at ${f(u.d(t.limitingDepth), 1)} ${u.dl} (SGR ${f(t.limitingSGR, 1)} %, fault-rock threshold pressure ≈ ${f(u.p(t.limitingPc))} ${u.pl}). It can support a ${hc} column down to a predicted free-water level of <b>${f(u.d(t.predictedFWL), 1)} ${u.dl}</b>, i.e. a predicted HCCH of <b>${f(u.d(t.predictedHCCH), 0)} ${u.dl}</b>${t.fillsZone ? ' (the zone is filled to its base)' : ''}.`;
    if (t.observedHCCH != null && p.contact != null) {
      const ratio = t.predictedHCCH > 0 ? t.observedHCCH / t.predictedHCCH : NaN;
      if (/Water-bearing/.test(t.status)) s += ` The entered contact lies above the reservoir crest, so the zone is water-bearing at the fault.`;
      else if (t.minMargin != null && t.minMargin < -0.05) s += ` The observed column (${f(u.d(t.observedHCCH), 0)} ${u.dl}) is <b>larger</b> than the fault can hold by SGR: either additional sealing mechanisms operate (cementation, smear continuity, higher burial-depth calibration) or the throw/Vsh inputs are pessimistic.`;
      else if (ratio > 0.85) s += ` The observed column (${f(u.d(t.observedHCCH), 0)} ${u.dl}) is close to the predicted capacity, consistent with a trap <b>filled to fault-seal capacity</b> – the fault is likely the column-controlling element.`;
      else s += ` The observed column (${f(u.d(t.observedHCCH), 0)} ${u.dl}) is well below the fault-seal capacity (minimum margin ${f(u.p(t.minMargin))} ${u.pl}); the contact is more likely controlled by <b>spill point, charge or top seal</b> than by the fault.`;
    }
    return s;
  }

  function pressureText(R, u) {
    const t = R.target;
    return `The orange curve is the buoyancy pressure exerted by the ${R.params.hcType} column on the fault (ΔP = (ρw − ρhc)·g·h, gradient ${f(u.p(R.gradient) / (u.d(1)), 4)} ${u.pl}/${u.dl}), zero at the free-water level (${esc(t.contactSource || '')}) and greatest at the crest. The blue points are the threshold capillary pressures of the fault rock at sand-on-sand windows, from log₁₀AFPD = SGR/${R.params.calibA} − C. Where the orange curve reaches a blue point, hydrocarbons can cross the fault: that point sets the maximum column.`;
  }

  function discussion(R, u, meta) {
    const t = R.target, p = R.params, S = R.sensitivity;
    const j = t.juxtaposition;
    const out = [];
    out.push(`<h3>6.1 Juxtaposition</h3><p>At the interpreted throw of ${f(u.d(p.throw), 0)} ${u.dl}, ${f(j.SS * 100, 0)} % of the fault strip opposite the ${esc(t.zone)} is sand-on-sand, ${f(j.SSh * 100, 0)} % is footwall sand against hanging-wall shale and ${f((j.ShS + j.ShSh) * 100, 0)} % has shale in the footwall. ${j.SS > 0 ? 'Because sand-on-sand windows exist, juxtaposition alone cannot seal the trap and the column depends on the capillary properties of the fault rock (membrane seal).' : 'With no sand-on-sand windows the fault acts as a juxtaposition seal.'} The reservoir net-to-gross is ${f(t.netToGross * 100, 0)} %; high net-to-gross intervals favour self-juxtaposition across small throws, which is the main risk for fault-bounded traps in sand-rich successions.</p>`);
    if (t.minSGR != null) {
      const cls = FSA.sealClass(t.minSGR, p);
      out.push(`<h3>6.2 Fault-rock composition (SGR)</h3><p>Shale Gouge Ratio along sand-on-sand windows of the target ranges from ${f(t.minSGR, 1)} % to higher values (mean ${f(t.meanSGR, 1)} %). The minimum value (${f(t.minSGR, 1)} % at ${f(u.d(t.minSGRDepth), 1)} ${u.dl}) falls in the <b>${cls.toLowerCase()}</b> class. Following Yielding et al. (1997) and Yielding (2002), SGR below ≈ ${p.sgrLeak} % indicates cataclastic / disaggregation fault rock with little clay and low capillary entry pressure, ${p.sgrLeak}–${p.sgrGood} % indicates phyllosilicate-framework fault rock, and above ≈ ${p.sgrGood} % clay smear is likely continuous. Over the whole fault strip, ${f(R.stats.sgrClass.Leaking * 100, 0)} % of points fall below the leak threshold and ${f(R.stats.sgrClass.Sealing * 100, 0)} % above the good-seal threshold.</p>`);
    }
    if (t.predictedFWL != null) {
      out.push(`<h3>6.3 Cross-fault pressure (ΔP) and column height</h3><p>Using ρw = ${p.rhoW} g/cc and ρhc = ${p.rhoHC} g/cc the buoyancy gradient is ${f(u.p(R.gradient) / u.d(1), 4)} ${u.pl}/${u.dl}. The weakest window (SGR ${f(t.limitingSGR, 1)} %, opposite hanging-wall depth ${f(u.d(t.limitingHWDepth), 1)} ${u.dl}) has a threshold pressure of ${f(u.p(t.limitingPc))} ${u.pl}, which supports ${f(u.d(t.limitingPc / R.gradient), 0)} ${u.dl} of column below that point and fixes the predicted FWL at ${f(u.d(t.predictedFWL), 1)} ${u.dl}. With the free-water level at ${f(u.d(t.contactUsed), 1)} ${u.dl} (${esc(t.contactSource.toLowerCase())}) the maximum ΔP across the fault, at the crest, is ${f(u.p(t.maxDeltaP))} ${u.pl}${p.pressureOffset ? ' (including an aquifer offset of ' + f(u.p(p.pressureOffset)) + ' ' + u.pl + ')' : ''}.${t.minMargin != null ? ' The smallest difference between fault-rock threshold pressure and ΔP is ' + f(u.p(t.minMargin)) + ' ' + u.pl + ' at ' + f(u.d(t.minMarginDepth), 1) + ' ' + u.dl + '.' : ''}</p>`);
    }
    out.push(`<h3>6.4 Calibration against the observed contact</h3><p>${verdictText(R, u)}</p>`);
    // sensitivity
    const curH = t.predictedHCCH;
    const lowT = S.filter(s => s.throw < p.throw), hiT = S.filter(s => s.throw > p.throw);
    const minH = Math.min(...S.map(s => s.hcch)), maxH = Math.max(...S.map(s => s.hcch));
    let sens = `Across the tested throw range (0–${f(u.d(R.triangle.maxThrow), 0)} ${u.dl}) the predicted HCCH varies between ${f(u.d(minH), 0)} and ${f(u.d(maxH), 0)} ${u.dl}. `;
    if (lowT.length && hiT.length) {
      const hl = lowT[Math.max(0, lowT.length - 4)], hh = hiT[Math.min(hiT.length - 1, 3)];
      sens += `Reducing the throw to ${f(u.d(hl.throw), 0)} ${u.dl} gives ${f(u.d(hl.hcch), 0)} ${u.dl} and increasing it to ${f(u.d(hh.throw), 0)} ${u.dl} gives ${f(u.d(hh.hcch), 0)} ${u.dl}, compared with ${f(u.d(curH), 0)} ${u.dl} at the interpreted throw. `;
    }
    sens += 'Because throw decreases toward the fault tips, the lowest column along strike – not the value at the well – usually controls the trap, so the throw profile of the mapped fault should be checked against Figure 6.';
    out.push(`<h3>6.5 Sensitivity to throw</h3><p>${sens}</p>`);
    return out.join('');
  }

  function conclusions(R, u) {
    const t = R.target, p = R.params, items = [];
    items.push(`Target reservoir: <b>${esc(t.zone)}</b>; fault throw ${f(u.d(p.throw), 0)} ${u.dl}; status: <b>${esc(t.status)}</b>.`);
    items.push(`${f(t.juxtaposition.SS * 100, 0)} % sand-on-sand juxtaposition at the fault opposite the target; seal mechanism: ${esc(t.sealType)}.`);
    if (t.minSGR != null) items.push(`Minimum sand-on-sand SGR ${f(t.minSGR, 1)} % (${FSA.sealClass(t.minSGR, p).toLowerCase()} class).`);
    items.push(`Predicted hydrocarbon column height: <b>${f(u.d(t.predictedHCCH), 0)} ${u.dl}</b>${t.predictedFWL != null ? ' (FWL ' + f(u.d(t.predictedFWL), 1) + ' ' + u.dl + ')' : ''}.`);
    if (t.observedHCCH != null) items.push(`Observed column ${f(u.d(t.observedHCCH), 0)} ${u.dl}; maximum ΔP across the fault ${f(u.p(t.maxDeltaP))} ${u.pl}; minimum seal margin ${t.minMargin == null ? 'n/a (no sand-on-sand window above contact)' : f(u.p(t.minMargin)) + ' ' + u.pl}.`);
    return items.map(i => `<li>${i}</li>`).join('');
  }

  /* ---------------- figures ---------------- */
  function fig(drawFn, w, h) {
    const c = document.createElement('canvas');
    drawFn(c, { w, h, scale: 2 });
    return c.toDataURL('image/png');
  }

  function build(R, u, meta) {
    const th = Plots.LIGHT, p = R.params, t = R.target;
    const pal = meta.palette || { palette: 'viridis', sgrMin: 0, sgrMax: 80 };
    const figs = {
      log: fig((c, s) => Plots.drawLog(c, R, { units: u, vshCutoff: p.vshCutoff }, th, s), 420, 720),
      tri: fig((c, s) => Plots.drawTriangle(c, R, Object.assign({ units: u }, pal), th, s), 760, 720),
      sgr: fig((c, s) => Plots.drawXY(c, Figs.sgrProfile(R, u, th), th, s), 380, 620),
      dp: fig((c, s) => Plots.drawXY(c, Figs.pressureProfile(R, u, th), th, s), 380, 620),
      hc: fig((c, s) => Plots.drawXY(c, Figs.hcchProfile(R, u, th), th, s), 380, 620),
      sensH: fig((c, s) => Plots.drawXY(c, Figs.sensHCCH(R, u, th), th, s), 560, 360),
      sensS: fig((c, s) => Plots.drawXY(c, Figs.sensSGR(R, u, th), th, s), 560, 360),
    };
    const date = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' });
    const tops = R.zones.filter(z => !z.overburden && z.name !== 'Whole interval');
    const paramRows = [
      ['Well data', `${esc(meta.wellFile || '')} · ${R.grid.z.length} samples @ ${f(u.d(R.grid.step), 2)} ${u.dl} · ${f(u.d(R.grid.top), 1)}–${f(u.d(R.grid.base), 1)} ${u.dl}`],
      ['Vshale', `${VSH_NAMES[p.vshMethod]} · GR clean ${R.grid.grClean} API · GR shale ${R.grid.grShale} API · sand if Vsh < ${p.vshCutoff}`],
      ['Formation tops', tops.map(z => `${esc(z.name)} ${f(u.d(z.top), 1)}`).join(' · ') || '—'],
      ['Fault throw', `${f(u.d(p.throw), 1)} ${u.dl} (triangle 0–${f(u.d(R.triangle.maxThrow), 0)} ${u.dl})`],
      ['Fluids', `${p.hcType} ρhc = ${p.rhoHC} g/cc · brine ρw = ${p.rhoW} g/cc · gradient ${f(u.p(R.gradient) / u.d(1), 4)} ${u.pl}/${u.dl}`],
      ['Water contact', p.contact != null ? `${f(u.d(p.contact), 1)} ${u.dl}` : 'Not available – predicted from SGR'],
      ['Aquifer ΔP offset', `${f(u.p(p.pressureOffset || 0))} ${u.pl}`],
      ['Calibration', `log₁₀AFPD = SGR/${p.calibA} − C; C = ${p.calibC != null ? p.calibC + ' (user)' : p.burialMode === 'fixed' && p.burialDepth ? FSA.burialConstant(p.burialDepth) + ' (max burial ' + f(u.d(p.burialDepth), 0) + ' ' + u.dl + ')' : '0.5 / 0.25 / 0 by depth (<3, 3–3.5, >3.5 km)'}`],
      ['SGR thresholds', `leak < ${p.sgrLeak} % · good seal ≥ ${p.sgrGood} %`],
    ];
    const zoneRows = R.zoneResults.map((z, i) => R.zones[i].overburden ? '' : `<tr${i === R.targetIndex ? ' class="tg"' : ''}><td>${i === R.targetIndex ? '★ ' : ''}${esc(z.zone)}</td><td>${f(u.d(z.top), 1)}</td><td>${(z.netToGross * 100).toFixed(0)}%</td><td>${(z.juxtaposition.SS * 100).toFixed(0)}%</td><td>${z.minSGR == null ? '—' : f(z.minSGR, 1)}</td><td>${z.meanSGR == null ? '—' : f(z.meanSGR, 1)}</td><td>${z.predictedFWL == null ? '—' : f(u.d(z.predictedFWL), 1)}</td><td>${z.crest == null ? '—' : f(u.d(z.predictedHCCH), 0) + (z.fillsZone ? '+' : '')}</td><td>${esc(z.status)}</td></tr>`).join('');

    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Fault Seal Report – ${esc(meta.well)}</title>
<style>
  @page { size: A4; margin: 16mm 14mm; }
  body { font: 10.5pt/1.5 "Segoe UI", Inter, system-ui, sans-serif; color: #1d2433; background: #fff; margin: 0; padding: 24px; max-width: 900px; margin: auto; }
  h1 { font-size: 22pt; margin: 0; color: #14366b; } h2 { font-size: 14pt; color: #14366b; border-bottom: 2px solid #14366b; padding-bottom: 3px; margin-top: 26px; }
  h3 { font-size: 11pt; margin: 14px 0 4px; }
  .cover { border-left: 6px solid #1f5fbf; padding: 8px 16px; margin-bottom: 18px; background: #f3f6fb; }
  .cover .sub { color: #5b6474; }
  .meta { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px 18px; margin-top: 10px; font-size: 9.5pt; }
  .meta b { display: block; color: #5b6474; font-weight: 600; font-size: 8.5pt; text-transform: uppercase; letter-spacing: .4px; }
  table { width: 100%; border-collapse: collapse; font-size: 9pt; margin: 8px 0; }
  th, td { border-bottom: 1px solid #dde1e9; padding: 5px 6px; text-align: left; vertical-align: top; }
  th { background: #f3f6fb; } tr.tg td { background: #eaf1fd; font-weight: 600; }
  figure { margin: 12px 0; page-break-inside: avoid; text-align: center; }
  figure img { max-width: 100%; border: 1px solid #dde1e9; border-radius: 6px; }
  figcaption { font-size: 9pt; color: #5b6474; margin-top: 4px; text-align: left; }
  .row { display: flex; gap: 8px; } .row figure { flex: 1; }
  .eq { background: #f7f8fb; border: 1px solid #dde1e9; border-radius: 6px; padding: 8px 12px; font-family: Cambria, Georgia, serif; font-size: 11pt; margin: 6px 0; }
  .callout { border: 1px solid #1f5fbf; background: #f3f6fb; padding: 10px 14px; border-radius: 6px; }
  .small { font-size: 8.5pt; color: #5b6474; }
  ul { margin: 6px 0; padding-left: 20px; }
  @media print { body { padding: 0; } h2 { page-break-after: avoid; } .pb { page-break-before: always; } }
</style></head><body>
<div class="cover">
  <div class="sub">${esc(meta.company)}</div>
  <h1>Fault Seal Analysis Report</h1>
  <div class="sub">Shale Gouge Ratio, cross-fault ΔP and hydrocarbon column height</div>
  <div class="meta">
    <div><b>Field / area</b>${esc(meta.field) || '—'}</div><div><b>Well</b>${esc(meta.well) || '—'}</div><div><b>Fault</b>${esc(meta.fault) || '—'}</div>
    <div><b>Analyst</b>${esc(meta.analyst) || '—'}</div><div><b>Date</b>${date}</div><div><b>Target reservoir</b>${esc(t.zone)}</div>
  </div>
</div>

<h2>1. Executive summary</h2>
<div class="callout"><p style="margin-top:0"><b>Status: ${esc(t.status)}.</b> ${verdictText(R, u)}</p><ul>${conclusions(R, u)}</ul></div>

<h2>2. Input data and parameters</h2>
<table>${paramRows.map(([k, v]) => `<tr><th style="width:26%">${k}</th><td>${v}</td></tr>`).join('')}</table>
${meta.notes ? `<h3>Geologist's notes</h3><p>${esc(meta.notes).replace(/\n/g, '<br>')}</p>` : ''}

<h2>3. Methodology</h2>
<p>The fault is analysed with the one-dimensional "triangle" (juxtaposition) approach: the well's gamma-ray log is converted to shale volume, the same stratigraphy is placed in both fault walls, and for every footwall depth and throw the composition of the fault rock is estimated with the Shale Gouge Ratio algorithm.</p>
<div class="eq">V<sub>sh</sub> from I<sub>GR</sub> = (GR − GR<sub>clean</sub>) / (GR<sub>shale</sub> − GR<sub>clean</sub>) &nbsp;—&nbsp; ${VSH_NAMES[p.vshMethod]}</div>
<div class="eq">SGR = Σ (V<sub>sh,i</sub> · Δz<sub>i</sub>) / Throw × 100 % &nbsp;&nbsp;(Yielding, Freeman &amp; Needham 1997)</div>
<div class="eq">log<sub>10</sub> AFPD [bar] = SGR / ${p.calibA} − C, &nbsp; C = 0.5 (&lt; 3 km), 0.25 (3–3.5 km), 0 (&gt; 3.5 km) &nbsp;&nbsp;(Yielding 2002; Bretan et al. 2003)</div>
<div class="eq">ΔP<sub>fault</sub>(z) = (ρ<sub>w</sub> − ρ<sub>hc</sub>) · g · (z<sub>FWL</sub> − z) + ΔP<sub>aquifer</sub></div>
<div class="eq">HCCH<sub>max</sub>(z) = AFPD(z) / ((ρ<sub>w</sub> − ρ<sub>hc</sub>) · g); &nbsp; FWL<sub>pred</sub> = min over sand–sand windows of [ z + HCCH<sub>max</sub>(z) ]</div>
<p>Hydrocarbons leak across the fault where the buoyancy pressure ΔP of the column first exceeds the threshold (capillary entry) pressure of the fault rock. Points where footwall reservoir faces hanging-wall shale are treated as juxtaposition-sealed. The predicted column height is measured from the first reservoir sand (crest at the fault) of the target zone to the predicted free-water level, and is capped at the base of the zone.</p>

<h2 class="pb">4. Stratigraphy and juxtaposition</h2>
<div class="row">
  <figure style="flex:0 0 36%"><img src="${figs.log}" alt="Well log"><figcaption><b>Figure 1.</b> Gamma-ray, shale volume and lithology with formation tops${p.contact != null ? ' and water contact' : ''}.</figcaption></figure>
  <figure><img src="${figs.tri}" alt="Triangle diagram"><figcaption><b>Figure 2.</b> Triangle diagram coloured by SGR (${esc((Plots.PALETTES[pal.palette] || {}).name || '')} palette). Solid lines: footwall tops; dashed: hanging-wall tops displaced by the throw; vertical line: interpreted throw ${f(u.d(p.throw), 0)} ${u.dl}.</figcaption></figure>
</div>
<table><thead><tr><th>Formation</th><th>Top (${u.dl})</th><th>N/G</th><th>Sand/sand</th><th>Min SGR %</th><th>Mean SGR %</th><th>Pred. FWL (${u.dl})</th><th>Pred. HCCH (${u.dl})</th><th>Status</th></tr></thead><tbody>${zoneRows}</tbody></table>
<p class="small">Each formation screened as a potential reservoir at the interpreted throw (no contact applied except to the ★ target). "+" = column fills the zone to its base.</p>

<h2 class="pb">5. Fault seal results along the fault</h2>
<div class="row">
  <figure><img src="${figs.sgr}" alt="SGR profile"><figcaption><b>Figure 3.</b> SGR along the fault at the interpreted throw.</figcaption></figure>
  <figure><img src="${figs.dp}" alt="Pressure profile"><figcaption><b>Figure 4.</b> ΔP across the fault vs fault-rock threshold pressure (AFPD).</figcaption></figure>
  <figure><img src="${figs.hc}" alt="HCCH profile"><figcaption><b>Figure 5.</b> Column height supported at each point of the fault.</figcaption></figure>
</div>
<div class="row">
  <figure><img src="${figs.sensH}" alt="HCCH vs throw"><figcaption><b>Figure 6.</b> Predicted HCCH of the target reservoir vs throw.</figcaption></figure>
  <figure><img src="${figs.sensS}" alt="SGR vs throw"><figcaption><b>Figure 7.</b> Weakest sand-on-sand SGR vs throw.</figcaption></figure>
</div>

<h2>6. Discussion</h2>
${discussion(R, u, meta)}

<h2>7. Uncertainties and recommendations</h2>
<ul>
  <li><b>Vshale:</b> SGR is directly proportional to Vsh; GR-derived Vsh can be biased by radioactive feldspar/mica sands. Calibrate GR clean/shale with core or XRD, or compare against density–neutron Vsh.</li>
  <li><b>Throw:</b> a single throw is used here; build a fault-plane (Allan) diagram with the mapped throw profile – the lowest-throw part of the fault usually controls the trap.</li>
  <li><b>Calibration:</b> the SGR–pressure relationship is empirical (scatter ± 0.5 log units). Use maximum burial depth for C and, where possible, calibrate against local pressure data (MDT/RFT across the fault) or known columns in the field.</li>
  <li><b>One-dimensional model:</b> identical stratigraphy is assumed in both walls (no thickness changes or growth across the fault), and fault-zone width, smear continuity and diagenesis are not modelled explicitly.</li>
  <li><b>Pressures:</b> a common hydrostatic aquifer is assumed unless an aquifer ΔP offset is entered; acquire pressure data on both sides of the fault to confirm.</li>
  <li><b>Reactivation:</b> recent fault reactivation can breach a fault that is capillary sealing; consider a fault stability (slip / dilation tendency) assessment.</li>
</ul>

<h2>8. Conclusions</h2>
<ul>${conclusions(R, u)}</ul>

<h2>9. References</h2>
<ul class="small">
  <li>Yielding, G., Freeman, B. &amp; Needham, D.T. (1997). Quantitative fault seal prediction. AAPG Bulletin 81, 897–917.</li>
  <li>Yielding, G. (2002). Shale Gouge Ratio – calibration by geohistory. NPF Special Publication 11, 1–15.</li>
  <li>Bretan, P., Yielding, G. &amp; Jones, H. (2003). Using calibrated shale gouge ratio to estimate hydrocarbon column heights. AAPG Bulletin 87, 397–413.</li>
  <li>Knipe, R.J. (1997). Juxtaposition and seal diagrams to help analyze fault seals in hydrocarbon reservoirs. AAPG Bulletin 81, 187–195.</li>
  <li>Allan, U.S. (1989). Model for hydrocarbon migration and entrapment within faulted structures. AAPG Bulletin 73, 803–811.</li>
  <li>Larionov, V.V. (1969). Borehole radiometry. Nedra, Moscow.</li>
</ul>
<p class="small">Generated with FaultSeal Pro on ${date}. Results are a screening-level prediction and should be integrated with seismic interpretation, pressure data and regional experience.</p>
</body></html>`;
  }

  root.Report = { build, verdictText, pressureText, discussion };
})(typeof self !== 'undefined' ? self : this);
