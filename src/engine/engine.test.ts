import test from 'node:test';
import assert from 'node:assert/strict';
import { MATERIAL_PRESETS, runHandbookBenchmarks } from './benchmarks';
import {
  applyAssumedRange,
  buildDeterministicReportSummary,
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
  combineUploadedTextFiles,
  formatFileSize,
  formatSourceFileList,
  MAX_TEXT_FILE_BYTES,
  MAX_TOTAL_UPLOAD_BYTES,
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_FILES,
  sanitizeFilename,
  stripDataUrlPrefix,
  validateUploadBatch,
  validateUploadCandidate,
} from './fileUpload';
import { formatSignedPercent, runAllSimulations, runCoupledPairAnalysis, runModeSimulation } from './simulator';
import { selectTestsForMaterialAndUse, validateMaterialClassFit } from './testSelector';
import {
  createConfirmedServiceProvenance,
  createEmptyPropertyMap,
  createEmptyServiceProvenance,
  createNeutralServiceConditions,
} from './types';
import { INITIAL_STATE, workspaceReducer } from '../hooks/useAnalysisWorkspace';

test('all 12 handbook benchmarks (316L, Tungsten, Ti-6Al-4V, and EN 1621 MicroCell-PU45 kN) pass within tolerance', () => {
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
  const puAmbient = results.find((r) => r.id === 'pu45-impact-energy')!;
  const puCold = results.find((r) => r.id === 'pu45-cold-impact')!;
  assert.equal(puAmbient.unit, 'kN');
  assert.equal(puCold.unit, 'kN');
  assert.ok(puCold.engineValue > 20, 'Cold -20 °C impact must exceed 20 kN EN 1621-1 Level 2 limit');
});

test('Issue 1: unit-paired verification rejects 500 mm/min as 500 MPa and 11 MPa as 11 GPa', () => {
  // Crosshead speed 500 mm/min MUST NOT verify as 500 MPa strength
  const speedSentence = 'Tensile testing conducted at a crosshead speed of 500 mm/min per ASTM D638.';
  assert.equal(verifyValueInSentence('yield_strength', 500, 'MPa', speedSentence), false);

  const speedNorm = normalizeExtractedProperties(
    [{ key: 'yield_strength', value: 500, unit: 'MPa', sourceSentence: speedSentence }],
    speedSentence,
  );
  assert.equal(speedNorm.yield_strength.sourceVerified, false);
  assert.equal(speedNorm.yield_strength.verificationStatus, 'mismatch');

  // 11 GPa extracted against "11 MPa" MUST fail (11,000 MPa !== 11 MPa)
  const mpaSentence = 'Measured tensile strength is 11 MPa at ambient temperature.';
  assert.equal(verifyValueInSentence('youngs_modulus', 11, 'GPa', mpaSentence), false);
  assert.equal(verifyValueInSentence('yield_strength', 1100, 'MPa', mpaSentence), false);
  assert.equal(verifyValueInSentence('yield_strength', 11, 'MPa', mpaSentence), true);

  // 4.78 MPa flexural modulus -> 0.00478 GPa verifies cleanly and is never dropped
  const foamSentence = 'Flexural modulus measured at 4.78 MPa per ASTM D790.';
  const foamNorm = normalizeExtractedProperties(
    [{ key: 'youngs_modulus', value: 4.78, unit: 'MPa', sourceSentence: foamSentence }],
    foamSentence,
  );
  assert.equal(foamNorm.youngs_modulus.status, 'extracted');
  assert.equal(foamNorm.youngs_modulus.sourceVerified, true);
  assert.equal(foamNorm.youngs_modulus.verificationStatus, 'verified');
  assert.ok(Math.abs((foamNorm.youngs_modulus.value ?? 0) - 0.00478) < 1e-8);

  // Binary PDF extraction can never be marked verified — always unverified (or mismatch)
  const pdfNorm = normalizeExtractedProperties(
    [
      {
        key: 'dielectric_strength',
        value: 20,
        unit: 'kV/mm',
        sourceSentence: 'Table 2: Breakdown strength 20 kV/mm at 1 mm thickness.',
      },
      {
        key: 'yield_strength',
        value: 500,
        unit: 'MPa',
        sourceSentence: 'Crosshead speed: 500 mm/min.',
      },
    ],
    '',
    { sourceFileName: 'datasheet.pdf', isBinaryAttachment: true },
  );
  assert.equal(pdfNorm.dielectric_strength.verificationStatus, 'unverified');
  assert.equal(pdfNorm.dielectric_strength.sourceVerified, false);
  assert.equal(pdfNorm.yield_strength.verificationStatus, 'mismatch');
});

test('Issues 2 & 6: new uploads reset service conditions to blank (null), assumed impact defaults require confirmation, and missing conditions read Not Assessed (never Nominal)', () => {
  // Initial preset is Valkyrie-X (1720 K, oxidizingAtmosphere: true)
  assert.equal(INITIAL_STATE.service.operatingTempK, 1720);
  assert.equal(INITIAL_STATE.service.oxidizingAtmosphere, true);

  // Uploading a new file resets ALL service fields to null (missing), never 295 K or 0
  const afterUpload = workspaceReducer(INITIAL_STATE, {
    type: 'ADD_UPLOADED_FILES',
    files: [
      {
        id: 'f-1',
        name: 'reentry-tile.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 12000,
        kind: 'document',
        dataBase64: 'JVBERi0xLjQ=',
      },
    ],
  });
  assert.equal(afterUpload.service.operatingTempK, null);
  assert.equal(afterUpload.service.appliedStressMPa, null);
  assert.equal(afterUpload.service.deltaTempK, null);
  assert.equal(afterUpload.service.oxidizingAtmosphere, null);
  assert.equal(afterUpload.serviceProvenance.operatingTempK, 'missing');
  assert.equal(afterUpload.materialClass, 'unsupported');
  assert.equal(Object.values(afterUpload.properties).every((p) => p.status === 'missing'), true);

  // Hypersonic ceramic composite with BLANK service conditions MUST report not_assessed, NEVER nominal!
  const valk = MATERIAL_PRESETS.find((p) => p.id === 'valkyrie-x')!;
  const blankService = createNeutralServiceConditions();
  const blankProv = createEmptyServiceProvenance();
  const blankScreen = runFailureScreening(valk.properties, blankService, {
    materialClass: 'ceramic_composite',
    useCase: 'hypersonic_thermal',
    serviceProvenance: blankProv,
  });
  const includedBlank = blankScreen.filter((s) => s.selection.included);
  assert.ok(includedBlank.length > 0);
  assert.equal(
    includedBlank.some((s) => s.status === 'nominal'),
    false,
    'Missing service conditions must NEVER produce NOMINAL margins',
  );
  assert.ok(includedBlank.some((s) => s.status === 'not_assessed'));

  // Selecting impact_protection populates EN 1621 defaults tagged 'assumed' (unconfirmed)
  const freshImpact = buildFreshServiceConditions('impact_protection', {});
  assert.equal(freshImpact.service.impactEnergyJ, 50);
  assert.equal(freshImpact.service.impactForceLimitKN, 20);
  assert.equal(freshImpact.provenance.impactEnergyJ, 'assumed');
  assert.equal(freshImpact.provenance.impactForceLimitKN, 'assumed');
  assert.equal(freshImpact.service.operatingTempK, null);
  assert.equal(freshImpact.service.oxidizingAtmosphere, null);

  // Foam with assumed (unconfirmed) impact conditions must screen as 'not_assessed' until confirmed
  const foamPreset = MATERIAL_PRESETS.find((p) => p.id === 'microcell-pu45')!;
  const unconfirmedScreen = runFailureScreening(foamPreset.properties, freshImpact.service, {
    materialClass: 'polymer_foam',
    useCase: 'impact_protection',
    serviceProvenance: freshImpact.provenance,
  });
  const impactBefore = unconfirmedScreen.find((s) => s.modeId === 'impact_energy')!;
  assert.equal(impactBefore.status, 'not_assessed');
  assert.ok((impactBefore.unconfirmedServiceFields?.length ?? 0) > 0);

  // Confirming the assumed service fields unlocks EN 1621 evaluation
  const confirmedState = workspaceReducer(
    {
      ...INITIAL_STATE,
      materialClass: 'polymer_foam',
      useCase: 'impact_protection',
      properties: foamPreset.properties,
      service: freshImpact.service,
      serviceProvenance: freshImpact.provenance,
    },
    {
      type: 'CONFIRM_SERVICE_FIELDS',
      keys: [
        'impactEnergyJ',
        'impactAreaCm2',
        'padThicknessMm',
        'impactTempMinK',
        'impactTempMaxK',
        'impactRepeatCount',
        'impactForceLimitKN',
      ],
    },
  );
  assert.equal(confirmedState.serviceProvenance.impactEnergyJ, 'confirmed');
  const confirmedScreen = runFailureScreening(foamPreset.properties, confirmedState.service, {
    materialClass: 'polymer_foam',
    useCase: 'impact_protection',
    serviceProvenance: confirmedState.serviceProvenance,
  });
  const impactAfter = confirmedScreen.find((s) => s.modeId === 'impact_energy')!;
  assert.equal(impactAfter.evaluable, true);
  assert.notEqual(impactAfter.status, 'not_assessed');

  // Clearing assumed fields resets them back to blank (null)
  const cleared = workspaceReducer(
    {
      ...INITIAL_STATE,
      service: freshImpact.service,
      serviceProvenance: freshImpact.provenance,
    },
    { type: 'CLEAR_ASSUMED_SERVICE_FIELDS' },
  );
  assert.equal(cleared.service.impactEnergyJ, null);
  assert.equal(cleared.serviceProvenance.impactEnergyJ, 'missing');
});

test('Issues 3 & 4: EN 1621 transmitted force in kN and lab test guidance for missing foam inputs', () => {
  const foamPreset = MATERIAL_PRESETS.find((p) => p.id === 'microcell-pu45')!;
  const prov = createConfirmedServiceProvenance(foamPreset.serviceConditions);
  const foamScreen = runFailureScreening(foamPreset.properties, foamPreset.serviceConditions, {
    materialClass: foamPreset.materialClass,
    useCase: foamPreset.useCase,
    aiSuggestions: foamPreset.aiSuggestions,
    serviceProvenance: prov,
  });

  const impactEnergy = foamScreen.find((s) => s.modeId === 'impact_energy')!;
  const impactThermal = foamScreen.find((s) => s.modeId === 'impact_thermal_window')!;
  const impactRepeat = foamScreen.find((s) => s.modeId === 'impact_repeat_hits')!;

  assert.equal(impactEnergy.spec.evaluationKind, 'response_below_limit');
  assert.equal(impactEnergy.spec.stressorUnit, 'kN');
  assert.equal(impactEnergy.nominalFailureLimit, 20);
  assert.ok((impactEnergy.serviceDemand ?? 0) > 15 && (impactEnergy.serviceDemand ?? 0) < 21);
  assert.equal(impactThermal.status, 'critical'); // Cold -20 °C exceeds 20 kN Level 2 ceiling
  assert.equal(impactRepeat.status, 'critical'); // 5th hit exceeds 20 kN

  // Coupled impact envelopes use EN 1621 kN ceiling ('below_ceiling')
  const pairs = runCoupledPairAnalysis(foamPreset.properties, foamPreset.serviceConditions, foamScreen, prov);
  const tempPair = pairs.find((p) => p.id === 'impact_temp_energy')!;
  const repeatPair = pairs.find((p) => p.id === 'impact_repeat_energy')!;
  assert.equal(tempPair.evaluable, true);
  assert.equal(tempPair.limitDirection, 'below_ceiling');
  assert.equal(tempPair.yUnit, 'kN');
  assert.equal(tempPair.ceilingY, 20);
  assert.equal(repeatPair.evaluable, true);
  assert.equal(repeatPair.limitDirection, 'below_ceiling');

  // Monte Carlo for impact_energy is deterministic in kN with P05 < P50 < P95 and finite criticalEnergyJ
  const sim1 = runModeSimulation('impact_energy', foamPreset.properties, foamPreset.serviceConditions, {
    sampleCount: 800,
    seed: 777,
    serviceProvenance: prov,
  });
  const sim2 = runModeSimulation('impact_energy', foamPreset.properties, foamPreset.serviceConditions, {
    sampleCount: 800,
    seed: 777,
    serviceProvenance: prov,
  });
  assert.equal(sim1.evaluable, true);
  assert.equal(sim1.evaluationKind, 'response_below_limit');
  assert.equal(sim1.medianFailure, sim2.medianFailure);
  assert.ok(sim1.p05Failure < sim1.medianFailure && sim1.medianFailure < sim1.p95Failure);
  assert.ok((sim1.criticalEnergyJ ?? 0) > 38 && (sim1.criticalEnergyJ ?? 0) < 46);

  // IM foam datasheet with only modulus & density: all 3 impact modes unassessable + report specifies exact ASTM lab tests
  const imOnlyProps = normalizeExtractedProperties(
    [
      { key: 'youngs_modulus', value: 4.78, unit: 'MPa', sourceSentence: 'Flexural modulus: 4.78 MPa.' },
      { key: 'density', value: 185, unit: 'kg/m³', sourceSentence: 'Apparent density: 185 kg/m³.' },
    ],
    'Flexural modulus: 4.78 MPa. Apparent density: 185 kg/m³.',
  );
  const imScreen = runFailureScreening(imOnlyProps, foamPreset.serviceConditions, {
    materialClass: 'polymer_foam',
    useCase: 'impact_protection',
    serviceProvenance: prov,
  });
  assert.equal(imScreen.find((s) => s.modeId === 'impact_energy')!.status, 'unassessable');
  assert.equal(imScreen.find((s) => s.modeId === 'impact_thermal_window')!.status, 'unassessable');
  assert.equal(imScreen.find((s) => s.modeId === 'impact_repeat_hits')!.status, 'unassessable');

  const imSummary = buildDeterministicReportSummary({
    materialName: 'IM Foam Sample',
    classification: 'speculative_report',
    materialClass: 'polymer_foam',
    useCase: 'impact_protection',
    sourceFileName: 'im-foam.pdf',
    hasReportText: false,
    classFit: validateMaterialClassFit('polymer_foam', 'IM Foam Sample', '', imOnlyProps),
    service: foamPreset.serviceConditions,
    serviceProvenance: prov,
    properties: imOnlyProps,
    screening: imScreen,
    simulations: runAllSimulations(imOnlyProps, foamPreset.serviceConditions, imScreen, 200, prov),
  });
  assert.ok(imSummary.requiredLabTests.some((t) => t.key === 'plateau_stress' && t.testMethod.includes('ASTM')));
  assert.ok(imSummary.requiredLabTests.some((t) => t.key === 'densification_strain' && t.testMethod.includes('ASTM')));
  assert.ok(imSummary.requiredLabTests.some((t) => t.key === 'compression_set' && t.testMethod.includes('ASTM')));
});

test('Issue 5: aerogels and low-density porous ceramics are rejected from ceramic_composite and cannot borrow 6800 kg/m³ / 340 GPa', () => {
  const emptyProps = createEmptyPropertyMap();

  // Keyword detection catches Silica Aerogel even before properties are extracted
  const fitByName = validateMaterialClassFit('ceramic_composite', 'Silica-Alumina Aerogel Blanket', '', emptyProps);
  assert.equal(fitByName.valid, false);
  assert.ok(fitByName.reason?.toLowerCase().includes('aerogel'));

  // Physical density envelope catches a 120 kg/m³ material assigned to ceramic_composite
  const lightProps = normalizeExtractedProperties(
    [{ key: 'density', value: 120, unit: 'kg/m³', sourceSentence: 'Bulk density is 120 kg/m³.' }],
    'Bulk density is 120 kg/m³.',
  );
  const fitByDensity = validateMaterialClassFit('ceramic_composite', 'UltraLight Ceramic Mat', '', lightProps);
  assert.equal(fitByDensity.valid, false);
  assert.ok(fitByDensity.reason?.includes('120'));

  // applyAssumedRange MUST refuse to borrow dense composite values when classFit is invalid
  const refusedDensity = applyAssumedRange(emptyProps, 'density', 'ceramic_composite', fitByName);
  const refusedModulus = applyAssumedRange(emptyProps, 'youngs_modulus', 'ceramic_composite', fitByName);
  assert.equal(refusedDensity.density.status, 'missing');
  assert.equal(refusedModulus.youngs_modulus.status, 'missing');

  // Test selector excludes all 15 modes when classFit is invalid
  const sel = selectTestsForMaterialAndUse('ceramic_composite', 'hypersonic_thermal', [], {}, fitByName);
  assert.equal(sel.every((d) => !d.included), true);

  // Reducer automatically downgrades aerogel extraction results from ceramic_composite -> unsupported
  const downgraded = workspaceReducer(INITIAL_STATE, {
    type: 'APPLY_EXTRACTION_RESULT',
    materialName: 'Pyrogel Silica Aerogel',
    materialClass: 'ceramic_composite',
    useCase: 'hypersonic_thermal',
    properties: lightProps,
    suggestedModes: [],
    suggestedServiceConditions: {},
  });
  assert.equal(downgraded.materialClass, 'unsupported');
});

test('Issues 7 & 8: zero-extracted-data report withholds rankings & lists lab tests; populated reports have Executive Summary, filename, no 999.0 yr, no duplicate "allowable allowable", and no room-temp zero-load creep', () => {
  // 1. Zero extracted data (all filled values are assumed) -> must withhold rankings and include source filename + lab tests
  let assumedOnly = createEmptyPropertyMap();
  assumedOnly = applyAssumedRange(assumedOnly, 'melting_point', 'ceramic_composite');
  assumedOnly = applyAssumedRange(assumedOnly, 'youngs_modulus', 'ceramic_composite');

  const valkService = MATERIAL_PRESETS[0].serviceConditions;
  const valkProv = createConfirmedServiceProvenance(valkService);
  const classFitOk = validateMaterialClassFit('ceramic_composite', 'Unknown Ceramic', '', assumedOnly);
  const zeroScreen = runFailureScreening(assumedOnly, valkService, {
    materialClass: 'ceramic_composite',
    useCase: 'hypersonic_thermal',
    serviceProvenance: valkProv,
    classFit: classFitOk,
  });
  const zeroSims = runAllSimulations(assumedOnly, valkService, zeroScreen, 200, valkProv);
  const zeroPairs = runCoupledPairAnalysis(assumedOnly, valkService, zeroScreen, valkProv);

  const zeroMd = generateMarkdownReport({
    materialName: 'Unknown Ceramic',
    classification: 'speculative_report',
    materialClass: 'ceramic_composite',
    useCase: 'hypersonic_thermal',
    sourceFileName: 'mystery-ceramic-brochure.pdf',
    hasReportText: false,
    classFit: classFitOk,
    service: valkService,
    serviceProvenance: valkProv,
    properties: assumedOnly,
    screening: zeroScreen,
    simulations: zeroSims,
    coupledPairs: zeroPairs,
    narrative: null,
  });

  assert.ok(zeroMd.includes('mystery-ceramic-brochure.pdf'));
  assert.ok(zeroMd.includes('Executive Summary & Conclusion'));
  assert.ok(zeroMd.includes('No Measured Material Data Extracted'));
  assert.ok(zeroMd.includes('Required Data & Recommended Laboratory Testing Plan'));
  assert.equal(zeroMd.includes('## 2. Failure Points & 90% Uncertainty Bounds'), false);

  // 2. Room-temperature zero-load creep must be INACTIVE with failureLimit === null (NO "999.0 yr")
  const ss316 = MATERIAL_PRESETS.find((p) => p.id === 'ss316l')!;
  const rtZeroLoadService = {
    ...ss316.serviceConditions,
    operatingTempK: 295,
    appliedStressMPa: 0,
    corrosiveEnvSeverity: 0,
  };
  const rtProv = createConfirmedServiceProvenance(rtZeroLoadService);
  const rtScreen = runFailureScreening(ss316.properties, rtZeroLoadService, {
    materialClass: ss316.materialClass,
    useCase: ss316.useCase,
    serviceProvenance: rtProv,
  });
  const rtCreep = rtScreen.find((s) => s.modeId === 'creep')!;
  assert.equal(rtCreep.status, 'inactive');
  assert.equal(rtCreep.nominalFailureLimit, null);

  const rtSims = runAllSimulations(ss316.properties, rtZeroLoadService, rtScreen, 200, rtProv);
  assert.equal(rtSims.creep.evaluable, false);

  // 3. Populated reports across all presets must contain ZERO "999.0 yr" and ZERO "allowable allowable"
  for (const preset of MATERIAL_PRESETS) {
    const prov = createConfirmedServiceProvenance(preset.serviceConditions);
    const fit = validateMaterialClassFit(preset.materialClass, preset.name, preset.reportText, preset.properties);
    const scr = runFailureScreening(preset.properties, preset.serviceConditions, {
      materialClass: preset.materialClass,
      useCase: preset.useCase,
      aiSuggestions: preset.aiSuggestions,
      serviceProvenance: prov,
      classFit: fit,
    });
    const sims = runAllSimulations(preset.properties, preset.serviceConditions, scr, 200, prov);
    const pairs = runCoupledPairAnalysis(preset.properties, preset.serviceConditions, scr, prov);
    const md = generateMarkdownReport({
      materialName: preset.name,
      classification: preset.classification,
      materialClass: preset.materialClass,
      useCase: preset.useCase,
      sourceFileName: null,
      hasReportText: true,
      classFit: fit,
      service: preset.serviceConditions,
      serviceProvenance: prov,
      properties: preset.properties,
      screening: scr,
      simulations: sims,
      coupledPairs: pairs,
      narrative: null,
    });
    assert.equal(md.includes('999.0 yr'), false, `Found placeholder 999.0 yr in ${preset.id} report`);
    assert.equal(
      md.toLowerCase().includes('allowable allowable'),
      false,
      `Found duplicate "allowable allowable" in ${preset.id} report`,
    );
    assert.ok(md.includes('Executive Summary & Conclusion'));
  }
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
    serviceProvenance: createConfirmedServiceProvenance(ss316.serviceConditions),
  });
  const ssYF = ssScreen.find((s) => s.modeId === 'yield_fracture')!;
  assert.equal(ssYF.evaluable, true);
  assert.ok(ssYF.governingSubMode?.includes('Ductile yielding'));
  assert.equal(ssYF.nominalFailureLimit, 290);

  const wScreen = runFailureScreening(tungsten.properties, tungsten.serviceConditions, {
    materialClass: tungsten.materialClass,
    useCase: tungsten.useCase,
    serviceProvenance: createConfirmedServiceProvenance(tungsten.serviceConditions),
  });
  const wYF = wScreen.find((s) => s.modeId === 'yield_fracture')!;
  assert.equal(wYF.evaluable, true);
  assert.ok(wYF.governingSubMode?.includes('Brittle LEFM fracture'));
  assert.ok((wYF.nominalFailureLimit ?? 0) < 200);
});

test('unit converter, source sentence verifier, and file upload validation behave strictly', () => {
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

  const valk = MATERIAL_PRESETS[0];
  const mergedService = mergeSuggestedServiceConditions(valk.serviceConditions, {
    operatingTempK: 1850,
    wallThicknessMm: -5,
    oxidizingAtmosphere: false,
  });
  assert.equal(mergedService.operatingTempK, 1850);
  assert.equal(mergedService.wallThicknessMm, valk.serviceConditions.wallThicknessMm);
  assert.equal(mergedService.oxidizingAtmosphere, false);

  assert.equal(validateUploadCandidate({ name: 'inconel-718.pdf', type: 'application/pdf', size: 245_000 }).ok, true);
  assert.equal(validateUploadCandidate({ name: 'payload.html', type: 'text/html', size: 1024 }).ok, false);
  assert.equal(validateUploadCandidate({ name: 'fake.pdf', type: 'text/html', size: 1024 }).ok, false);
  assert.equal(validateUploadCandidate({ name: 'empty.pdf', type: 'application/pdf', size: 0 }).ok, false);
  assert.equal(
    validateUploadCandidate({ name: 'huge.pdf', type: 'application/pdf', size: MAX_UPLOAD_BYTES + 1 }).ok,
    false,
  );
  assert.equal(
    validateUploadCandidate({ name: 'huge.txt', type: 'text/plain', size: MAX_TEXT_FILE_BYTES + 1 }).ok,
    false,
  );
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
        if (full.failureLimit === null) {
          assert.equal(fast.failureLimit, null, `Expected null failureLimit on ${preset.id}/${spec.id}`);
        } else {
          assert.ok(fast.failureLimit !== null, `Fast failureLimit null on ${preset.id}/${spec.id}`);
          assert.ok(
            Math.abs(full.failureLimit - fast.failureLimit) < 1e-9,
            `Limit mismatch on ${preset.id}/${spec.id}: full=${full.failureLimit}, fast=${fast.failureLimit}`,
          );
        }
        assert.equal(full.serviceDemand, fast.serviceDemand);
        assert.equal(Boolean(full.inactive), fast.inactive);
      }
    }
  }
});

test('sourcing regex handles bracketed/quoted negatives, extended unit conversions, class-fit singleton, and markdown file citations', () => {
  // Negative values inside brackets or quotes must retain their minus sign
  assert.equal(
    verifyValueInSentence('glass_transition_temp', 248.15, 'K', 'Cold DMA glass transition [-25 °C] under 1 Hz load.'),
    true,
  );
  assert.equal(
    verifyValueInSentence('glass_transition_temp', 298.15, 'K', 'Cold DMA glass transition [-25 °C] under 1 Hz load.'),
    false,
  );
  assert.equal(
    verifyValueInSentence('glass_transition_temp', 248.15, 'K', 'Reported Tg value: "-25 °C" by DSC.'),
    true,
  );

  // Extended unit conversions unified across converter & regexes
  assert.ok(Math.abs(convertToCanonicalUnit('yield_strength', 1000, 'bar') - 100) < 1e-6);
  assert.ok(Math.abs(convertToCanonicalUnit('yield_strength', 0.5, 'kN/mm²') - 500) < 1e-6);
  assert.ok(Math.abs(convertToCanonicalUnit('youngs_modulus', 4.78, 'N/mm²') - 0.00478) < 1e-8);
  assert.ok(Math.abs(convertToCanonicalUnit('creep_activation_energy', 100, 'kcal/mol') - 418.4) < 1e-4);
  assert.ok(Math.abs(convertToCanonicalUnit('oxidation_rate_kp', 1, 'cm²/hr') - 100) < 1e-6);
  assert.equal(
    verifyValueInSentence('yield_strength', 100, 'MPa', 'Measured hydrostatic yield onset at 1000 bar.'),
    true,
  );
  assert.equal(
    verifyValueInSentence('yield_strength', 500, 'MPa', 'High-rate test conducted at 500 1/s strain rate.'),
    false,
  );

  // Referentially stable VALID_CLASS_FIT singleton across valid calls
  const ss316 = MATERIAL_PRESETS.find((p) => p.id === 'ss316l')!;
  const fitA = validateMaterialClassFit('austenitic_steel', '316L', 'austenitic stainless steel', ss316.properties);
  const fitB = validateMaterialClassFit('austenitic_steel', '316L', 'austenitic stainless steel', ss316.properties);
  assert.equal(fitA.valid, true);
  assert.equal(fitA, fitB);

  // Markdown Section 5 prefixes file-sourced citations with [sourceFileName]
  const rawProps = normalizeExtractedProperties(
    [
      {
        key: 'yield_strength',
        value: 290,
        unit: 'MPa',
        sourceSentence: 'Tensile yield strength measured at 290 MPa.',
      },
    ],
    '',
    {
      sourceFileName: 'vendor-cert.pdf',
      isBinaryAttachment: true,
    },
  );
  assert.equal(rawProps.yield_strength.status, 'extracted');
  assert.equal(rawProps.yield_strength.verificationStatus, 'unverified');
  const prov = createConfirmedServiceProvenance(ss316.serviceConditions);
  const sims = runAllSimulations(rawProps, ss316.serviceConditions, [], 50, prov);
  const summary = buildDeterministicReportSummary({
    materialName: 'Vendor 316L',
    classification: 'Austenitic steel',
    materialClass: 'austenitic_steel',
    useCase: 'industrial_chemical',
    sourceFileName: 'vendor-cert.pdf',
    hasReportText: false,
    classFit: fitA,
    service: ss316.serviceConditions,
    serviceProvenance: prov,
    properties: rawProps,
    screening: [],
    simulations: sims,
  });
  assert.equal(summary.extractedCount, 1);
  assert.equal(summary.unverifiedCount, 1);
  assert.equal(summary.verifiedCount, 0);

  const md = generateMarkdownReport({
    materialName: 'Vendor 316L',
    classification: 'Austenitic steel',
    materialClass: 'austenitic_steel',
    useCase: 'industrial_chemical',
    sourceFileName: 'vendor-cert.pdf',
    hasReportText: false,
    classFit: fitA,
    service: ss316.serviceConditions,
    serviceProvenance: prov,
    properties: rawProps,
    screening: [],
    simulations: sims,
    coupledPairs: [],
    narrative: null,
  });
  assert.ok(md.includes('[vendor-cert.pdf] "Tensile yield strength measured at 290 MPa."'));
});

test('debug fixes: CLEAR_WORKSPACE_INPUT resets all fields, manual property edits normalize bounds & demote verification, and AI excerpts stay flagged', () => {
  // 1. CLEAR_WORKSPACE_INPUT clears Valkyrie-X 1720 K, name, class, and all 13 properties
  const cleared = workspaceReducer(INITIAL_STATE, { type: 'CLEAR_WORKSPACE_INPUT' });
  assert.equal(cleared.materialName, '');
  assert.equal(cleared.materialClass, 'unsupported');
  assert.equal(cleared.reportText, '');
  assert.equal(cleared.service.operatingTempK, null);
  assert.equal(cleared.service.oxidizingAtmosphere, null);
  assert.equal(cleared.serviceProvenance.operatingTempK, 'missing');
  assert.equal(Object.values(cleared.properties).every((p) => p.status === 'missing'), true);

  // 2. Editing an extracted verified property away from its quote demotes sourceVerified & normalizes inverted bounds
  assert.equal(INITIAL_STATE.properties.yield_strength.sourceVerified, true);
  const edited = workspaceReducer(INITIAL_STATE, {
    type: 'UPDATE_PROPERTY_NUMERIC',
    key: 'yield_strength',
    value: 999,
    min: 950,
    max: 700, // intentionally inverted and below value
  });
  const editedYield = edited.properties.yield_strength;
  assert.equal(editedYield.value, 999);
  assert.equal(editedYield.min, 700);
  assert.equal(editedYield.max, 999);
  assert.equal(editedYield.sourceVerified, false);
  assert.equal(editedYield.verificationStatus, 'unverified');
  assert.ok(editedYield.verificationNote?.includes('manually edited'));

  // 3. AI-generated documentExcerpt sets reportTextFromAiExcerpt=true, cleared when user edits text
  const fromPdf = workspaceReducer(cleared, {
    type: 'APPLY_EXTRACTION_RESULT',
    materialName: 'PDF Sample',
    materialClass: 'austenitic_steel',
    useCase: 'industrial_chemical',
    properties: createEmptyPropertyMap(),
    documentExcerpt: 'Table 1: Yield strength 290 MPa.',
  });
  assert.equal(fromPdf.reportTextFromAiExcerpt, true);
  assert.equal(fromPdf.reportText, 'Table 1: Yield strength 290 MPa.');

  const userTyped = workspaceReducer(fromPdf, {
    type: 'SET_REPORT_TEXT',
    text: 'User pasted datasheet text with 290 MPa yield.',
  });
  assert.equal(userTyped.reportTextFromAiExcerpt, false);
});

test('multi-file upload batch validation, text combination, per-file attribution, and individual removal work cleanly', () => {
  // Batch validation enforces file count and cumulative binary size limits
  const sevenFiles = Array.from({ length: MAX_UPLOAD_FILES + 1 }, (_, i) => ({
    name: `sheet-${i}.pdf`,
    type: 'application/pdf',
    size: 1024,
  }));
  assert.equal(validateUploadBatch(sevenFiles).ok, false);

  const oversizedBatch = [
    { name: 'a.pdf', type: 'application/pdf', size: 9 * 1024 * 1024 },
    { name: 'b.pdf', type: 'application/pdf', size: 9 * 1024 * 1024 },
    { name: 'c.pdf', type: 'application/pdf', size: 5 * 1024 * 1024 },
  ];
  assert.ok(9 + 9 + 5 > MAX_TOTAL_UPLOAD_BYTES / (1024 * 1024));
  assert.equal(validateUploadBatch(oversizedBatch).ok, false);

  const validMixedBatch = [
    { name: 'thermal.pdf', type: 'application/pdf', size: 250_000 },
    { name: 'mechanical.csv', type: 'text/csv', size: 4096 },
    { name: 'scan.png', type: 'image/png', size: 120_000 },
  ];
  assert.equal(validateUploadBatch(validMixedBatch).ok, true);

  // Adding a first batch onto Valkyrie-X resets preset data; appending a second file preserves batch and merges text
  const s1 = workspaceReducer(INITIAL_STATE, {
    type: 'ADD_UPLOADED_FILES',
    files: [
      {
        id: 'id-mech',
        name: 'mechanical.txt',
        mimeType: 'text/plain',
        sizeBytes: 120,
        kind: 'text',
        textContent: 'Mechanical report: Tensile yield strength is 290 MPa and Young modulus is 193 GPa.',
      },
    ],
  });
  assert.equal(s1.uploadedFiles.length, 1);
  assert.equal(s1.service.operatingTempK, null);
  assert.equal(s1.materialClass, 'unsupported');

  const s2 = workspaceReducer(s1, {
    type: 'ADD_UPLOADED_FILES',
    files: [
      {
        id: 'id-therm',
        name: 'thermal.txt',
        mimeType: 'text/plain',
        sizeBytes: 110,
        kind: 'text',
        textContent: 'Thermal report: Melting point measured at 1673 K and density is 8000 kg/m³.',
      },
      {
        id: 'id-pdf',
        name: 'creep-cert.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 42_000,
        kind: 'document',
        dataBase64: 'JVBERi0xLjQ=',
      },
    ],
  });
  assert.equal(s2.uploadedFiles.length, 3);
  assert.ok(s2.reportText.includes('=== Source File: mechanical.txt ==='));
  assert.ok(s2.reportText.includes('=== Source File: thermal.txt ==='));
  assert.equal(formatSourceFileList(s2.uploadedFiles), 'mechanical.txt, thermal.txt, creep-cert.pdf');

  // Mixed verification: CSV/TXT properties verify verbatim; PDF properties stay unverified with exact PDF filename
  const mixedProps = normalizeExtractedProperties(
    [
      {
        key: 'yield_strength',
        value: 290,
        unit: 'MPa',
        sourceSentence: 'Mechanical report: Tensile yield strength is 290 MPa and Young modulus is 193 GPa.',
        sourceFileName: 'mechanical.txt',
      },
      {
        key: 'fracture_toughness',
        value: 45,
        unit: 'MPa·√m',
        sourceSentence: 'Fracture toughness K_Ic measured at 45 MPa·√m at ambient temperature.',
        sourceFileName: 'creep-cert.pdf',
      },
    ],
    combineUploadedTextFiles(s2.uploadedFiles),
    {
      sourceFileName: formatSourceFileList(s2.uploadedFiles),
      binaryFileNames: ['creep-cert.pdf'],
      textFileNames: ['mechanical.txt', 'thermal.txt'],
    },
  );
  assert.equal(mixedProps.yield_strength.verificationStatus, 'verified');
  assert.equal(mixedProps.yield_strength.sourceVerified, true);
  assert.equal(mixedProps.yield_strength.sourceFileName, 'mechanical.txt');
  assert.equal(mixedProps.fracture_toughness.verificationStatus, 'unverified');
  assert.equal(mixedProps.fracture_toughness.sourceVerified, false);
  assert.equal(mixedProps.fracture_toughness.sourceOrigin, 'file');
  assert.equal(mixedProps.fracture_toughness.sourceFileName, 'creep-cert.pdf');

  // Removing a single text file removes only its content while keeping remaining files intact
  const s3 = workspaceReducer(s2, { type: 'REMOVE_UPLOADED_FILE', fileId: 'id-mech' });
  assert.equal(s3.uploadedFiles.length, 2);
  assert.equal(s3.reportText.includes('290 MPa'), false);
  assert.equal(s3.reportText.includes('1673 K'), true);
});




