import test from 'node:test';
import assert from 'node:assert/strict';
import { MATERIAL_PRESETS, runHandbookBenchmarks } from './benchmarks';
import {
  applyAssumedRange,
  convertToCanonicalUnit,
  generateMarkdownReport,
  mergeSuggestedServiceConditions,
  normalizeExtractedProperties,
  verifySourceSentence,
} from './extractor';
import {
  evaluateModeLimitNumeric,
  evaluateModePoint,
  extractNominalValues,
  FAILURE_MODE_LIBRARY,
  runFailureScreening,
} from './failureModes';
import {
  formatFileSize,
  MAX_TEXT_FILE_BYTES,
  MAX_UPLOAD_BYTES,
  sanitizeFilename,
  stripDataUrlPrefix,
  validateUploadCandidate,
} from './fileUpload';
import { formatSignedPercent, runAllSimulations, runCoupledPairAnalysis, runModeSimulation } from './simulator';
import { selectTestsForMaterialAndUse } from './testSelector';

test('all 10 handbook benchmarks for 316L, Tungsten, and Ti-6Al-4V pass within tolerance', () => {
  const results = runHandbookBenchmarks();
  assert.equal(results.length, 10);
  for (const r of results) {
    assert.equal(
      r.withinTolerance,
      true,
      `Benchmark ${r.id} failed tolerance: engine=${r.engineValue.toFixed(2)} ${r.unit}, handbook=${r.handbookValue} ${r.unit}, delta=${r.deltaPct.toFixed(2)}%`,
    );
    assert.equal(
      r.withinHandbookRange,
      true,
      `Benchmark ${r.id} outside handbook range [${r.handbookRange[0]}, ${r.handbookRange[1]}]: engine=${r.engineValue.toFixed(2)}`,
    );
  }
});

test('Material x Use selector chooses genuinely different test batteries by material and application', () => {
  const dielectricSel = selectTestsForMaterialAndUse('dielectric_ceramic', 'high_voltage_electronics');
  const includedDielectric = new Set(dielectricSel.filter((d) => d.included).map((d) => d.modeId));
  assert.equal(includedDielectric.has('dielectric_breakdown'), true);
  assert.equal(includedDielectric.has('thermal_expansion_mismatch'), true);
  assert.equal(includedDielectric.has('radiation_damage'), false);
  assert.equal(includedDielectric.has('creep'), false);

  const tungstenFusionSel = selectTestsForMaterialAndUse('refractory_metal', 'nuclear_fusion');
  const includedFusion = new Set(tungstenFusionSel.filter((d) => d.included).map((d) => d.modeId));
  assert.equal(includedFusion.has('radiation_damage'), true);
  assert.equal(includedFusion.has('creep'), true);
  assert.equal(includedFusion.has('dielectric_breakdown'), false);
  assert.equal(includedFusion.has('interlaminar_delamination'), false);

  // Conductive steel cannot have dielectric_breakdown force-enabled even via override
  const forcedSteel = selectTestsForMaterialAndUse('austenitic_steel', 'industrial_chemical', [], {
    dielectric_breakdown: true,
  });
  const dbCheck = forcedSteel.find((d) => d.modeId === 'dielectric_breakdown')!;
  assert.equal(dbCheck.materialCompatible, false);
  assert.equal(dbCheck.included, false);
});

test('316L is ductile yield-limited while Tungsten is LEFM brittle-fracture limited', () => {
  const ss316 = MATERIAL_PRESETS.find((p) => p.id === 'ss316l')!;
  const tungsten = MATERIAL_PRESETS.find((p) => p.id === 'tungsten')!;

  const ssScreen = runFailureScreening(ss316.properties, ss316.serviceConditions, {
    materialClass: ss316.materialClass,
    useCase: ss316.useCase,
  });
  const ssYF = ssScreen.find((s) => s.modeId === 'yield_fracture')!;
  assert.equal(ssYF.evaluable, true);
  assert.ok(ssYF.governingSubMode?.includes('Ductile yielding'));
  assert.equal(ssYF.nominalFailureLimit, 290);

  const wScreen = runFailureScreening(tungsten.properties, tungsten.serviceConditions, {
    materialClass: tungsten.materialClass,
    useCase: tungsten.useCase,
  });
  const wYF = wScreen.find((s) => s.modeId === 'yield_fracture')!;
  assert.equal(wYF.evaluable, true);
  assert.ok(wYF.governingSubMode?.includes('Brittle LEFM fracture'));
  assert.ok((wYF.nominalFailureLimit ?? 0) < 200);
});

test('speculative Valkyrie-X selects hypersonic tests and flags missing oxidation/creep as unassessable until assumed', () => {
  const valk = MATERIAL_PRESETS.find((p) => p.id === 'valkyrie-x')!;
  const initialScreen = runFailureScreening(valk.properties, valk.serviceConditions, {
    materialClass: valk.materialClass,
    useCase: valk.useCase,
    aiSuggestions: valk.aiSuggestions,
  });

  const rad = initialScreen.find((s) => s.modeId === 'radiation_damage')!;
  assert.equal(rad.status, 'excluded');

  const oxBefore = initialScreen.find((s) => s.modeId === 'oxidation_ablation')!;
  assert.equal(oxBefore.selection.included, true);
  assert.equal(oxBefore.status, 'unassessable');

  const creepBefore = initialScreen.find((s) => s.modeId === 'creep')!;
  assert.equal(creepBefore.selection.included, true);
  assert.equal(creepBefore.status, 'unassessable');

  let updated = applyAssumedRange(valk.properties, 'creep_activation_energy', valk.materialClass);
  updated = applyAssumedRange(updated, 'creep_exponent', valk.materialClass);
  updated = applyAssumedRange(updated, 'creep_prefactor', valk.materialClass);

  const afterScreen = runFailureScreening(updated, valk.serviceConditions, {
    materialClass: valk.materialClass,
    useCase: valk.useCase,
    aiSuggestions: valk.aiSuggestions,
  });
  const creepAfter = afterScreen.find((s) => s.modeId === 'creep')!;
  assert.equal(creepAfter.evaluable, true);
  assert.equal(creepAfter.usesAssumedInputs, true);
});

test('Helios-D2 dielectric substrate evaluates dielectric breakdown, CTE mismatch, and coupled heat+dielectric', () => {
  const helios = MATERIAL_PRESETS.find((p) => p.id === 'helios-d2')!;
  const screen = runFailureScreening(helios.properties, helios.serviceConditions, {
    materialClass: helios.materialClass,
    useCase: helios.useCase,
    aiSuggestions: helios.aiSuggestions,
  });
  const db = screen.find((s) => s.modeId === 'dielectric_breakdown')!;
  assert.equal(db.evaluable, true);
  assert.ok((db.nominalFailureLimit ?? 0) > 18);

  const cte = screen.find((s) => s.modeId === 'thermal_expansion_mismatch')!;
  assert.equal(cte.evaluable, true);
  assert.ok((cte.utilizationRatio ?? 0) > 1.0);

  const pairs = runCoupledPairAnalysis(helios.properties, helios.serviceConditions, screen);
  assert.ok(pairs.some((p) => p.id === 'heat_dielectric' && p.evaluable));
  assert.equal(pairs.some((p) => p.id === 'radiation_fracture'), false);
});

test('seeded Monte Carlo test-to-failure is deterministic with ordered P05 <= P50 <= P95 and valid sensitivities', () => {
  const valk = MATERIAL_PRESETS.find((p) => p.id === 'valkyrie-x')!;
  const sim1 = runModeSimulation('thermal_shock', valk.properties, valk.serviceConditions, {
    sampleCount: 1000,
    seed: 12345,
  });
  const sim2 = runModeSimulation('thermal_shock', valk.properties, valk.serviceConditions, {
    sampleCount: 1000,
    seed: 12345,
  });

  assert.equal(sim1.evaluable, true);
  assert.equal(sim1.medianFailure, sim2.medianFailure);
  assert.ok(sim1.p05Failure < sim1.medianFailure && sim1.medianFailure < sim1.p95Failure);
  assert.ok(sim1.sensitivities.length >= 3);
});

test('unit converter, source sentence verifier, file provenance, and Markdown report generator behave strictly', () => {
  assert.ok(Math.abs(convertToCanonicalUnit('melting_point', 1400, '°C') - 1673.15) < 0.01);
  assert.ok(Math.abs(convertToCanonicalUnit('density', 8.0, 'g/cm³') - 8000) < 0.01);
  assert.ok(Math.abs(convertToCanonicalUnit('dielectric_strength', 195, 'kV/cm') - 19.5) < 0.01);
  assert.equal(formatSignedPercent(-0.01), '0.0%');
  assert.equal(formatSignedPercent(12.34), '+12.3%');

  const sampleText = 'Differential thermal analysis places the solidus melting point at 3420 K (±120 K).';
  assert.equal(verifySourceSentence(sampleText, 'solidus melting point at 3420 K'), true);
  assert.equal(verifySourceSentence(sampleText, 'completely invented sentence not in document'), false);

  const normalized = normalizeExtractedProperties(
    [
      { key: 'melting_point', value: 3420, min: 3300, max: 3540, unit: 'K', sourceSentence: sampleText },
      { key: 'yield_strength', value: 500, unit: 'MPa', sourceSentence: '' },
    ],
    sampleText,
  );
  assert.equal(normalized.melting_point.status, 'extracted');
  assert.equal(normalized.melting_point.sourceOrigin, 'text');
  assert.equal(normalized.yield_strength.status, 'missing');

  // Binary PDF/image extraction tags provenance as file-backed when verbatim quote is present
  const pdfNormalized = normalizeExtractedProperties(
    [
      {
        key: 'dielectric_strength',
        value: 20,
        min: 17,
        max: 23,
        unit: 'kV/mm',
        sourceSentence: 'Table 2: Breakdown strength 20 kV/mm at 1 mm thickness.',
      },
    ],
    '',
    { sourceFileName: 'aln-datasheet.pdf', isBinaryAttachment: true },
  );
  assert.equal(pdfNormalized.dielectric_strength.status, 'extracted');
  assert.equal(pdfNormalized.dielectric_strength.sourceOrigin, 'file');
  assert.equal(pdfNormalized.dielectric_strength.sourceFileName, 'aln-datasheet.pdf');
  assert.equal(pdfNormalized.dielectric_strength.sourceVerified, true);

  const valk = MATERIAL_PRESETS[0];
  const mergedService = mergeSuggestedServiceConditions(valk.serviceConditions, {
    operatingTempK: 1850,
    wallThicknessMm: -5, // invalid negative must be ignored
    oxidizingAtmosphere: false,
  });
  assert.equal(mergedService.operatingTempK, 1850);
  assert.equal(mergedService.wallThicknessMm, valk.serviceConditions.wallThicknessMm);
  assert.equal(mergedService.oxidizingAtmosphere, false);

  const screen = runFailureScreening(valk.properties, valk.serviceConditions, {
    materialClass: valk.materialClass,
    useCase: valk.useCase,
    aiSuggestions: valk.aiSuggestions,
  });
  const md = generateMarkdownReport({
    materialName: valk.name,
    classification: valk.classification,
    materialClass: valk.materialClass,
    useCase: valk.useCase,
    service: valk.serviceConditions,
    properties: valk.properties,
    screening: screen,
    simulations: runAllSimulations(valk.properties, valk.serviceConditions, screen, 300),
    coupledPairs: runCoupledPairAnalysis(valk.properties, valk.serviceConditions, screen),
    narrative: null,
  });
  assert.ok(md.includes('Excluded by Material × Use Selection'));
  assert.ok(md.includes('UNASSESSABLE'));
});

test('file upload validation accepts PDF/images/text and rejects unsupported, spoofed, empty, or oversized files', () => {
  const pdfOk = validateUploadCandidate({ name: 'inconel-718.pdf', type: 'application/pdf', size: 245_000 });
  assert.equal(pdfOk.ok, true);
  if (pdfOk.ok) assert.equal(pdfOk.kind, 'document');

  const pngOk = validateUploadCandidate({ name: 'table-scan.png', type: 'image/png', size: 120_000 });
  assert.equal(pngOk.ok, true);
  if (pngOk.ok) assert.equal(pngOk.kind, 'image');

  const txtOk = validateUploadCandidate({ name: 'spec.md', type: 'text/markdown', size: 4200 });
  assert.equal(txtOk.ok, true);
  if (txtOk.ok) assert.equal(txtOk.kind, 'text');

  const badExt = validateUploadCandidate({ name: 'payload.html', type: 'text/html', size: 1024 });
  assert.equal(badExt.ok, false);

  const spoofedMime = validateUploadCandidate({ name: 'fake.pdf', type: 'text/html', size: 1024 });
  assert.equal(spoofedMime.ok, false);

  const emptyFile = validateUploadCandidate({ name: 'empty.pdf', type: 'application/pdf', size: 0 });
  assert.equal(emptyFile.ok, false);

  const tooBigPdf = validateUploadCandidate({
    name: 'huge.pdf',
    type: 'application/pdf',
    size: MAX_UPLOAD_BYTES + 1,
  });
  assert.equal(tooBigPdf.ok, false);

  const tooBigTxt = validateUploadCandidate({
    name: 'huge.txt',
    type: 'text/plain',
    size: MAX_TEXT_FILE_BYTES + 1,
  });
  assert.equal(tooBigTxt.ok, false);

  assert.equal(sanitizeFilename('../../etc/passwd?bad*.pdf'), 'passwd_bad_.pdf');
  assert.equal(formatFileSize(1536), '1.5 KB');
  assert.equal(stripDataUrlPrefix('data:application/pdf;base64,JVBERi0xLjQ='), 'JVBERi0xLjQ=');
});

test('fast-path evaluateModeLimitNumeric matches evaluateModePoint across all presets and all 12 modes', () => {
  for (const preset of MATERIAL_PRESETS) {
    const vals = extractNominalValues(preset.properties);
    for (const spec of FAILURE_MODE_LIBRARY) {
      const full = evaluateModePoint(spec.id, vals, preset.serviceConditions);
      const fast = evaluateModeLimitNumeric(spec.id, vals, preset.serviceConditions);
      if (full === null) {
        assert.equal(fast, null, `Mismatch nullability on ${preset.id}/${spec.id}`);
      } else {
        assert.ok(fast !== null, `Fast path returned null on ${preset.id}/${spec.id}`);
        assert.ok(
          Math.abs(full.failureLimit - fast.failureLimit) < 1e-9,
          `Limit mismatch on ${preset.id}/${spec.id}: full=${full.failureLimit}, fast=${fast.failureLimit}`,
        );
        assert.equal(full.serviceDemand, fast.serviceDemand);
        assert.equal(Boolean(full.inactive), fast.inactive);
      }
    }
  }
});
