import test from 'node:test';
import assert from 'node:assert/strict';
import { MATERIAL_PRESETS, runHandbookBenchmarks } from './benchmarks';
import {
  applyAssumedRange,
  buildFreshServiceConditions,
  convertToCanonicalUnit,
  generateMarkdownReport,
  mergeSuggestedServiceConditions,
  normalizeExtractedProperties,
  verifySourceSentence,
  verifyValueInSentence,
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
import { INITIAL_STATE, workspaceReducer } from '../hooks/useAnalysisWorkspace';

test('all 12 handbook benchmarks (316L, Tungsten, Ti-6Al-4V, and MicroCell-PU45 Foam) pass within tolerance', () => {
  const results = runHandbookBenchmarks();
  assert.equal(results.length, 12);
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

test('Fix 1: uploading a new file resets Valkyrie-X service conditions, properties, class, and suggestions', () => {
  // Initial preset is Valkyrie-X (1720 K, oxidizingAtmosphere: true)
  assert.equal(INITIAL_STATE.service.operatingTempK, 1720);
  assert.equal(INITIAL_STATE.service.oxidizingAtmosphere, true);
  assert.equal(INITIAL_STATE.materialClass, 'ceramic_composite');

  const afterUpload = workspaceReducer(INITIAL_STATE, {
    type: 'SET_UPLOADED_FILE',
    file: {
      name: 'foam-datasheet.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 12000,
      kind: 'document',
      dataBase64: 'JVBERi0xLjQ=',
    },
    extractedText: '',
  });

  // Service conditions must reset to neutral ambient — no 1720 K or oxidizingAtmosphere leak
  assert.equal(afterUpload.service.operatingTempK, 295);
  assert.equal(afterUpload.service.oxidizingAtmosphere, false);
  assert.equal(afterUpload.service.appliedStressMPa, 0);
  assert.equal(afterUpload.service.deltaTempK, 0);
  assert.equal(afterUpload.activePresetId, null);
  assert.equal(afterUpload.materialClass, 'unsupported');
  assert.equal(afterUpload.aiSuggestions.length, 0);
  assert.equal(
    Object.values(afterUpload.properties).every((p) => p.status === 'missing'),
    true,
  );

  // Applying an extraction result that only specifies impact energy must NOT inherit Valkyrie-X conditions
  const freshService = buildFreshServiceConditions('impact_protection', { impactEnergyJ: 45 });
  assert.equal(freshService.operatingTempK, 295);
  assert.equal(freshService.oxidizingAtmosphere, false);
  assert.equal(freshService.impactEnergyJ, 45);

  const afterExtract = workspaceReducer(INITIAL_STATE, {
    type: 'APPLY_EXTRACTION_RESULT',
    materialName: 'Uploaded Foam',
    materialClass: 'polymer_foam',
    useCase: 'impact_protection',
    properties: normalizeExtractedProperties(
      [
        {
          key: 'youngs_modulus',
          value: 4.78,
          unit: 'MPa',
          sourceSentence: 'Flexural modulus measured at 4.78 MPa per ASTM D790.',
        },
      ],
      'Flexural modulus measured at 4.78 MPa per ASTM D790.',
    ),
    suggestedModes: [],
    suggestedServiceConditions: { impactEnergyJ: 45 },
  });
  assert.equal(afterExtract.service.operatingTempK, 295);
  assert.equal(afterExtract.service.oxidizingAtmosphere, false);
  assert.equal(afterExtract.service.impactEnergyJ, 45);
  assert.equal(afterExtract.service.appliedStressMPa, 0);
});

test('Fix 2: source verification rejects numeric mismatches (1100 MPa vs 11 MPa) and marks binary PDF extractions unverified', () => {
  // Numeric mismatch: 1100 MPa extracted against sentence saying 11 MPa must fail verification
  const sentence11 = 'Compressive stress at 50% strain is 11 MPa.';
  assert.equal(verifyValueInSentence('yield_strength', 1100, 'MPa', sentence11), false);
  assert.equal(verifyValueInSentence('yield_strength', 11, 'MPa', sentence11), true);

  const mismatchNorm = normalizeExtractedProperties(
    [
      {
        key: 'yield_strength',
        value: 1100,
        unit: 'MPa',
        sourceSentence: sentence11,
      },
    ],
    sentence11,
  );
  assert.equal(mismatchNorm.yield_strength.status, 'extracted');
  assert.equal(mismatchNorm.yield_strength.sourceVerified, false);
  assert.equal(mismatchNorm.yield_strength.verificationStatus, 'mismatch');
  assert.ok(mismatchNorm.yield_strength.verificationNote?.includes('was not found in the quoted source sentence'));

  // Exact text match with unit conversion (4.78 MPa -> 0.00478 GPa) verifies cleanly
  const sentenceFoam = 'Flexural modulus is 4.78 MPa at 23 °C.';
  const validNorm = normalizeExtractedProperties(
    [
      {
        key: 'youngs_modulus',
        value: 4.78,
        unit: 'MPa',
        sourceSentence: sentenceFoam,
      },
    ],
    sentenceFoam,
  );
  assert.equal(validNorm.youngs_modulus.status, 'extracted');
  assert.equal(validNorm.youngs_modulus.sourceVerified, true);
  assert.equal(validNorm.youngs_modulus.verificationStatus, 'verified');

  // Binary PDF/image extraction can NEVER be marked verified — always "unverified" (or "mismatch")
  const pdfNorm = normalizeExtractedProperties(
    [
      {
        key: 'dielectric_strength',
        value: 20,
        min: 17,
        max: 23,
        unit: 'kV/mm',
        sourceSentence: 'Table 2: Breakdown strength 20 kV/mm at 1 mm thickness.',
      },
      {
        key: 'yield_strength',
        value: 1100,
        unit: 'MPa',
        sourceSentence: 'Measured tensile yield strength is 11 MPa.',
      },
    ],
    '',
    { sourceFileName: 'datasheet.pdf', isBinaryAttachment: true },
  );
  assert.equal(pdfNorm.dielectric_strength.status, 'extracted');
  assert.equal(pdfNorm.dielectric_strength.sourceOrigin, 'file');
  assert.equal(pdfNorm.dielectric_strength.sourceFileName, 'datasheet.pdf');
  assert.equal(pdfNorm.dielectric_strength.sourceVerified, false);
  assert.equal(pdfNorm.dielectric_strength.verificationStatus, 'unverified');

  assert.equal(pdfNorm.yield_strength.sourceVerified, false);
  assert.equal(pdfNorm.yield_strength.verificationStatus, 'mismatch');
});

test('Fix 3: low-modulus values (4.78 MPa) and extreme out-of-range finite values are never silently dropped', () => {
  const text = 'Flexural modulus is 4.78 MPa; ultra-light experimental gel modulus is 0.0005 MPa.';
  const norm = normalizeExtractedProperties(
    [
      {
        key: 'youngs_modulus',
        value: 4.78,
        unit: 'MPa',
        sourceSentence: 'Flexural modulus is 4.78 MPa',
      },
    ],
    text,
  );
  assert.equal(norm.youngs_modulus.status, 'extracted');
  assert.ok(Math.abs((norm.youngs_modulus.value ?? 0) - 0.00478) < 1e-8);
  assert.equal(norm.youngs_modulus.rangeWarning, null);

  // Even an extreme value below validBounds[0] (0.00001 GPa) is retained with a rangeWarning instead of dropped
  const extremeNorm = normalizeExtractedProperties(
    [
      {
        key: 'youngs_modulus',
        value: 0.0005,
        unit: 'MPa', // 0.0000005 GPa < 0.00001 GPa
        sourceSentence: 'ultra-light experimental gel modulus is 0.0005 MPa.',
      },
    ],
    text,
  );
  assert.equal(extremeNorm.youngs_modulus.status, 'extracted');
  assert.ok(Math.abs((extremeNorm.youngs_modulus.value ?? 0) - 0.0000005) < 1e-12);
  assert.ok(extremeNorm.youngs_modulus.rangeWarning !== null);
});

test('Fix 4: foam/elastomer impact modes, coupled envelopes, and explicit unsupported material handling', () => {
  // 1. Unsupported material excludes all 15 modes and refuses to borrow assumed values
  const unsupportedSel = selectTestsForMaterialAndUse('unsupported', 'general_mechanical');
  assert.equal(unsupportedSel.length, 15);
  assert.equal(unsupportedSel.every((d) => !d.included && !d.materialCompatible), true);

  const foamPreset = MATERIAL_PRESETS.find((p) => p.id === 'microcell-pu45')!;
  const beforeBorrow = {
    ...foamPreset.properties,
    yield_strength: {
      ...foamPreset.properties.yield_strength,
      status: 'missing' as const,
      value: null,
      min: null,
      max: null,
    },
  };
  const afterBorrow = applyAssumedRange(beforeBorrow, 'yield_strength', 'unsupported');
  assert.equal(afterBorrow.yield_strength.status, 'missing');
  assert.equal(afterBorrow.yield_strength.value, null);

  // 2. Polymer foam x impact_protection selects impact_energy, impact_thermal_window, impact_repeat_hits
  const foamScreen = runFailureScreening(foamPreset.properties, foamPreset.serviceConditions, {
    materialClass: foamPreset.materialClass,
    useCase: foamPreset.useCase,
    aiSuggestions: foamPreset.aiSuggestions,
  });
  const impactEnergy = foamScreen.find((s) => s.modeId === 'impact_energy')!;
  const impactThermal = foamScreen.find((s) => s.modeId === 'impact_thermal_window')!;
  const impactRepeat = foamScreen.find((s) => s.modeId === 'impact_repeat_hits')!;
  const oxidation = foamScreen.find((s) => s.modeId === 'oxidation_ablation')!;
  const delamination = foamScreen.find((s) => s.modeId === 'interlaminar_delamination')!;

  assert.equal(impactEnergy.evaluable, true);
  assert.equal(impactThermal.evaluable, true);
  assert.equal(impactRepeat.evaluable, true);
  assert.equal(oxidation.status, 'excluded');
  assert.equal(delamination.status, 'excluded');

  // 3. Coupled impact envelopes run deterministically
  const pairs = runCoupledPairAnalysis(foamPreset.properties, foamPreset.serviceConditions, foamScreen);
  assert.ok(pairs.some((p) => p.id === 'impact_temp_energy' && p.evaluable));
  assert.ok(pairs.some((p) => p.id === 'impact_repeat_energy' && p.evaluable));

  // 4. Elastomer also supports impact protection modes
  const elastomerSel = selectTestsForMaterialAndUse('elastomer', 'impact_protection');
  const includedElastomer = new Set(elastomerSel.filter((d) => d.included).map((d) => d.modeId));
  assert.equal(includedElastomer.has('impact_energy'), true);
  assert.equal(includedElastomer.has('impact_thermal_window'), true);
  assert.equal(includedElastomer.has('impact_repeat_hits'), true);
  assert.equal(includedElastomer.has('dielectric_breakdown'), false);

  // 5. Monte Carlo for impact_energy is deterministic with P05 < P50 < P95
  const sim1 = runModeSimulation('impact_energy', foamPreset.properties, foamPreset.serviceConditions, {
    sampleCount: 800,
    seed: 777,
  });
  const sim2 = runModeSimulation('impact_energy', foamPreset.properties, foamPreset.serviceConditions, {
    sampleCount: 800,
    seed: 777,
  });
  assert.equal(sim1.evaluable, true);
  assert.equal(sim1.medianFailure, sim2.medianFailure);
  assert.ok(sim1.p05Failure < sim1.medianFailure && sim1.medianFailure < sim1.p95Failure);
});

test('Material x Use selector chooses genuinely different test batteries by material and application', () => {
  const dielectricSel = selectTestsForMaterialAndUse('dielectric_ceramic', 'high_voltage_electronics');
  const includedDielectric = new Set(dielectricSel.filter((d) => d.included).map((d) => d.modeId));
  assert.equal(includedDielectric.has('dielectric_breakdown'), true);
  assert.equal(includedDielectric.has('thermal_expansion_mismatch'), true);
  assert.equal(includedDielectric.has('radiation_damage'), false);
  assert.equal(includedDielectric.has('creep'), false);
  assert.equal(includedDielectric.has('impact_energy'), false);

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

test('unit converter, source sentence verifier, and Markdown report generator behave strictly', () => {
  assert.ok(Math.abs(convertToCanonicalUnit('melting_point', 1400, '°C') - 1673.15) < 0.01);
  assert.ok(Math.abs(convertToCanonicalUnit('glass_transition_temp', -25, '°C') - 248.15) < 0.01);
  assert.ok(Math.abs(convertToCanonicalUnit('density', 8.0, 'g/cm³') - 8000) < 0.01);
  assert.ok(Math.abs(convertToCanonicalUnit('dielectric_strength', 195, 'kV/cm') - 19.5) < 0.01);
  assert.ok(Math.abs(convertToCanonicalUnit('youngs_modulus', 4.78, 'MPa') - 0.00478) < 1e-8);
  assert.ok(Math.abs(convertToCanonicalUnit('densification_strain', 74, '%') - 0.74) < 1e-6);
  assert.equal(formatSignedPercent(-0.01), '0.0%');
  assert.equal(formatSignedPercent(12.34), '+12.3%');

  const sampleText = 'Differential thermal analysis places the solidus melting point at 3420 K (±120 K).';
  assert.equal(verifySourceSentence(sampleText, 'solidus melting point at 3420 K'), true);
  assert.equal(verifySourceSentence(sampleText, 'solidus melting point at 9999 K'), false);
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
  assert.equal(normalized.melting_point.verificationStatus, 'verified');
  assert.equal(normalized.yield_strength.status, 'missing');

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

test('fast-path evaluateModeLimitNumeric matches evaluateModePoint across all presets and all 15 modes', () => {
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
