import { formatEngineeringValue } from './simulator';
import {
  ApplicationUseCase,
  CoupledPairResult,
  createEmptyPropertyMap,
  FailureModeId,
  FailureSimulationResult,
  MATERIAL_CLASS_LABELS,
  MaterialClass,
  MaterialPropertyKey,
  MaterialPropertyMap,
  PROPERTY_DEF_MAP,
  PROPERTY_DEFINITIONS,
  ReportNarrative,
  ScreeningResult,
  ServiceConditions,
  USE_CASE_LABELS,
} from './types';

export interface RawExtractedProperty {
  key: string;
  value: number | null;
  min?: number | null;
  max?: number | null;
  unit?: string | null;
  rawValueText?: string | null;
  sourceSentence?: string | null;
}

export function convertToCanonicalUnit(
  key: MaterialPropertyKey,
  value: number,
  rawUnit: string | null | undefined,
): number {
  if (!rawUnit) return value;
  const u = rawUnit.trim().toLowerCase().replace(/\s+/g, '');

  if (key === 'melting_point' || key === 'max_service_temp') {
    if (u === '°c' || u === 'c' || u === 'degc' || u === 'celsius') {
      return value + 273.15;
    }
    if (u === '°f' || u === 'f' || u === 'degf' || u === 'fahrenheit') {
      return ((value - 32) * 5) / 9 + 273.15;
    }
  }

  if (key === 'youngs_modulus') {
    if (u === 'mpa') return value / 1000;
    if (u === 'psi') return value * 6.89476e-6;
    if (u === 'msi') return value * 6.89476;
  }

  if (key === 'yield_strength' || key === 'uts' || key === 'fatigue_limit' || key === 'ilss') {
    if (u === 'gpa') return value * 1000;
    if (u === 'ksi') return value * 6.89476;
    if (u === 'psi') return value * 0.00689476;
  }

  if (key === 'density') {
    if (u === 'g/cm³' || u === 'g/cm3' || u === 'g/cc') return value * 1000;
  }

  if (key === 'thermal_expansion') {
    if (value > 0 && value < 0.001) return value * 1e6;
  }

  if (key === 'fracture_toughness') {
    if (u.includes('ksi')) return value * 1.09884;
  }

  if (key === 'corrosion_rate_ref') {
    if (u === 'mpy' || u === 'mils/yr') return value * 0.0254;
    if (u === 'μm/yr' || u === 'um/yr') return value * 0.001;
  }

  if (key === 'dielectric_strength') {
    if (u === 'v/μm' || u === 'v/um' || u === 'mv/m') return value;
    if (u === 'kv/cm') return value / 10;
  }

  return value;
}

export function verifySourceSentence(reportText: string, sentence: string | null | undefined): boolean {
  if (!sentence || sentence.trim().length < 8) return false;
  const norm = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9.+-]+/g, ' ')
      .trim();
  const normReport = norm(reportText);
  const normSent = norm(sentence);
  if (normReport.includes(normSent)) return true;

  const tokens = normSent.split(' ').filter((t) => t.length >= 2);
  if (tokens.length < 3) return false;
  let hits = 0;
  for (const tok of tokens) {
    if (normReport.includes(tok)) hits++;
  }
  return hits / tokens.length >= 0.78;
}

export function normalizeExtractedProperties(
  rawItems: RawExtractedProperty[],
  reportText: string,
  options: { sourceFileName?: string | null; isBinaryAttachment?: boolean } = {},
): MaterialPropertyMap {
  const map = createEmptyPropertyMap();
  const isBinary = Boolean(options.isBinaryAttachment);
  const sourceFileName = options.sourceFileName ?? null;

  for (const item of rawItems) {
    const key = item.key as MaterialPropertyKey;
    const def = PROPERTY_DEF_MAP[key];
    if (!def) continue;
    if (item.value === null || item.value === undefined || !Number.isFinite(item.value)) continue;
    if (!item.sourceSentence || item.sourceSentence.trim().length === 0) continue;

    const canonicalVal = convertToCanonicalUnit(key, item.value, item.unit);
    const [boundLo, boundHi] = def.validBounds;
    if (canonicalVal < boundLo * 0.1 || canonicalVal > boundHi * 10) {
      continue;
    }

    const canonicalMin =
      item.min !== null && item.min !== undefined && Number.isFinite(item.min)
        ? convertToCanonicalUnit(key, item.min, item.unit)
        : null;
    const canonicalMax =
      item.max !== null && item.max !== undefined && Number.isFinite(item.max)
        ? convertToCanonicalUnit(key, item.max, item.unit)
        : null;

    const lo = canonicalMin !== null && canonicalMax !== null ? Math.min(canonicalMin, canonicalMax) : canonicalMin;
    const hi = canonicalMin !== null && canonicalMax !== null ? Math.max(canonicalMin, canonicalMax) : canonicalMax;

    const verifiedInText = reportText.trim().length > 0 && verifySourceSentence(reportText, item.sourceSentence);

    map[key] = {
      key,
      status: 'extracted',
      value: canonicalVal,
      min: lo,
      max: hi,
      rawValueText: item.rawValueText ?? String(item.value),
      rawUnit: item.unit ?? def.canonicalUnit,
      sourceSentence: item.sourceSentence.trim(),
      assumptionNote: null,
      sourceVerified: verifiedInText || isBinary,
      sourceOrigin: isBinary && !verifiedInText ? 'file' : 'text',
      sourceFileName,
    };
  }

  return map;
}

const POSITIVE_SERVICE_FIELDS: (keyof ServiceConditions)[] = [
  'operatingTempK',
  'serviceHours',
  'wallThicknessMm',
  'unsupportedSpanMm',
];

const NON_NEGATIVE_SERVICE_FIELDS: (keyof ServiceConditions)[] = [
  'deltaTempK',
  'appliedStressMPa',
  'cyclicStressAmpMPa',
  'neutronDoseDpa',
  'corrosiveEnvSeverity',
  'interlaminarShearMPa',
  'electricFieldKVmm',
  'matingCtePpmK',
];

export function mergeSuggestedServiceConditions(
  prev: ServiceConditions,
  raw: unknown,
): ServiceConditions {
  if (!raw || typeof raw !== 'object') return prev;
  const sc = raw as Record<string, unknown>;
  const next: ServiceConditions = { ...prev };

  for (const field of POSITIVE_SERVICE_FIELDS) {
    const val = sc[field];
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      (next[field] as number) = val;
    }
  }
  for (const field of NON_NEGATIVE_SERVICE_FIELDS) {
    const val = sc[field];
    if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
      (next[field] as number) = val;
    }
  }
  if (typeof sc.oxidizingAtmosphere === 'boolean') {
    next.oxidizingAtmosphere = sc.oxidizingAtmosphere;
  }
  return next;
}

export function buildExplanationPayload(params: {
  materialName: string;
  classification: string;
  materialClass: MaterialClass;
  useCase: ApplicationUseCase;
  service: ServiceConditions;
  properties: MaterialPropertyMap;
  screening: ScreeningResult[];
  simulations: Record<FailureModeId, FailureSimulationResult>;
  coupledPairs: CoupledPairResult[];
}) {
  const {
    materialName,
    classification,
    materialClass,
    useCase,
    service,
    properties,
    screening,
    simulations,
    coupledPairs,
  } = params;

  return {
    materialName,
    classification,
    materialClass,
    useCase,
    serviceConditions: service,
    dataProvenance: {
      extractedCount: PROPERTY_DEFINITIONS.filter((d) => properties[d.key].status === 'extracted').length,
      assumedProperties: PROPERTY_DEFINITIONS.filter((d) => properties[d.key].status === 'assumed').map(
        (d) => `${d.label} (${d.symbol})`,
      ),
      missingProperties: PROPERTY_DEFINITIONS.filter((d) => properties[d.key].status === 'missing').map(
        (d) => `${d.label} (${d.symbol})`,
      ),
    },
    screeningSummary: screening.map((s) => {
      const sim = simulations[s.modeId];
      return {
        mode: s.spec.name,
        included: s.selection.included,
        selectionReason: s.selection.reason,
        status: s.status,
        serviceDemand: formatEngineeringValue(s.serviceDemand, s.spec.stressorUnit),
        medianFailure: sim.evaluable ? formatEngineeringValue(sim.medianFailure, s.spec.stressorUnit) : null,
        range90Pct: sim.evaluable
          ? `${formatEngineeringValue(sim.p05Failure)} to ${formatEngineeringValue(sim.p95Failure, s.spec.stressorUnit)}`
          : null,
        probFailureAtServicePct: sim.evaluable ? Number((sim.probFailureAtService * 100).toFixed(1)) : null,
        topSensitivity: sim.sensitivities[0]
          ? `${sim.sensitivities[0].label} (${sim.sensitivities[0].status}, ${sim.sensitivities[0].relativeImpactPct.toFixed(0)}% variance)`
          : null,
        missingInputs: s.missingInputKeys,
        usesAssumedInputs: s.usesAssumedInputs,
      };
    }),
    coupledPairs: coupledPairs.map((cp) => ({
      title: cp.title,
      status: cp.status,
      evaluable: cp.evaluable,
      safetyMarginPct: cp.coupledSafetyMarginPct !== null ? Number(cp.coupledSafetyMarginPct.toFixed(1)) : null,
    })),
  };
}

export function applyAssumedRange(
  props: MaterialPropertyMap,
  key: MaterialPropertyKey,
  materialClass: MaterialClass,
): MaterialPropertyMap {
  const def = PROPERTY_DEF_MAP[key];
  const preset = def.defaultAssumedByClass[materialClass];
  return {
    ...props,
    [key]: {
      key,
      status: 'assumed',
      value: preset.value,
      min: preset.min,
      max: preset.max,
      rawValueText: `${preset.value} (${preset.min}–${preset.max})`,
      rawUnit: def.canonicalUnit,
      sourceSentence: null,
      assumptionNote: preset.note,
      sourceVerified: false,
      sourceOrigin: undefined,
      sourceFileName: null,
    },
  };
}

export function clearPropertyToMissing(
  props: MaterialPropertyMap,
  key: MaterialPropertyKey,
): MaterialPropertyMap {
  return {
    ...props,
    [key]: {
      key,
      status: 'missing',
      value: null,
      min: null,
      max: null,
      rawValueText: null,
      rawUnit: null,
      sourceSentence: null,
      assumptionNote: null,
      sourceVerified: false,
      sourceOrigin: undefined,
      sourceFileName: null,
    },
  };
}

export function generateMarkdownReport(params: {
  materialName: string;
  classification: string;
  materialClass: MaterialClass;
  useCase: ApplicationUseCase;
  service: ServiceConditions;
  properties: MaterialPropertyMap;
  screening: ScreeningResult[];
  simulations: Record<FailureModeId, FailureSimulationResult>;
  coupledPairs: CoupledPairResult[];
  narrative: ReportNarrative | null;
}): string {
  const {
    materialName,
    classification,
    materialClass,
    useCase,
    service,
    properties,
    screening,
    simulations,
    coupledPairs,
    narrative,
  } = params;

  const extractedCount = PROPERTY_DEFINITIONS.filter((d) => properties[d.key].status === 'extracted').length;
  const assumedCount = PROPERTY_DEFINITIONS.filter((d) => properties[d.key].status === 'assumed').length;
  const missingCount = PROPERTY_DEFINITIONS.filter((d) => properties[d.key].status === 'missing').length;
  const includedModes = screening.filter((s) => s.selection.included);
  const excludedModes = screening.filter((s) => !s.selection.included);

  const lines: string[] = [];
  lines.push(`# LimitState Engineering Vulnerability & Failure Report`);
  lines.push(`**Material:** ${materialName} (${classification})`);
  lines.push(`**Material Family × Intended Use:** ${MATERIAL_CLASS_LABELS[materialClass]} × ${USE_CASE_LABELS[useCase]}`);
  lines.push(`**Selected Test Battery:** ${includedModes.length} Active / ${excludedModes.length} Excluded by Material × Use`);
  lines.push(`**Data Provenance:** ${extractedCount} Extracted · ${assumedCount} Labeled Assumed · ${missingCount} Missing`);
  lines.push(`**Generated:** ${new Date().toISOString()}`);
  lines.push('');

  if (narrative) {
    lines.push(`## Executive Narrative (AI Explanation of Computed Results)`);
    lines.push(narrative.executiveSummary);
    lines.push('');
    lines.push(`### Dominant Vulnerabilities`);
    lines.push(narrative.dominantVulnerabilities);
    lines.push('');
  }

  lines.push(`## 1. Scope, Test Selection & Service Envelope`);
  lines.push(`- Operating Temperature: ${service.operatingTempK} K (${(service.operatingTempK - 273.15).toFixed(1)} °C)`);
  lines.push(`- Thermal Transient ΔT: ${service.deltaTempK} K`);
  lines.push(`- Applied Structural Stress: ${service.appliedStressMPa} MPa`);
  lines.push(`- Cyclic Stress Amplitude: ${service.cyclicStressAmpMPa} MPa over ${service.targetCycles.toExponential(1)} cycles`);
  lines.push(`- Service Exposure: ${service.serviceHours.toLocaleString()} hours (${(service.serviceHours / 8760).toFixed(2)} yr)`);
  lines.push(`- Wall Thickness / Unsupported Span: ${service.wallThicknessMm} mm / ${service.unsupportedSpanMm} mm`);
  lines.push(`- Inspection Flaw Depth (a_0): ${service.initialFlawMm} mm (Y = ${service.geometryFactorY})`);
  if (service.electricFieldKVmm > 0) lines.push(`- Applied Electric Field: ${service.electricFieldKVmm} kV/mm`);
  if (service.neutronDoseDpa > 0) lines.push(`- Accumulated Radiation Dose: ${service.neutronDoseDpa} dpa`);
  lines.push('');

  lines.push(`## 2. Extracted Material Properties & Provenance`);
  lines.push(`| Property | Symbol | Status | Nominal | Uncertainty Range | Unit | Source / Assumption |`);
  lines.push(`| :--- | :--- | :--- | ---: | :--- | :--- | :--- |`);
  for (const def of PROPERTY_DEFINITIONS) {
    const rec = properties[def.key];
    const nom = rec.value !== null ? formatEngineeringValue(rec.value) : 'MISSING';
    const rng =
      rec.min !== null && rec.max !== null
        ? `${formatEngineeringValue(rec.min)} – ${formatEngineeringValue(rec.max)}`
        : '—';
    const note =
      rec.status === 'extracted'
        ? `"${(rec.sourceSentence ?? '').replace(/\|/g, '/')}"`
        : rec.status === 'assumed'
          ? `[ASSUMED] ${rec.assumptionNote ?? ''}`
          : 'Not reported in source text';
    lines.push(`| ${def.label} | ${def.symbol} | ${rec.status.toUpperCase()} | ${nom} | ${rng} | ${def.canonicalUnit} | ${note} |`);
  }
  lines.push('');

  lines.push(`## 3. Selected Failure Mode Screening & Test-to-Failure Results (N = 1,000 Monte Carlo)`);
  lines.push(`| Rank | Mode | Status | Service Demand | Median Failure (P50) | 90% Range (P05 – P95) | Utilization | Inputs |`);
  lines.push(`| ---: | :--- | :--- | ---: | ---: | :--- | ---: | :--- |`);
  includedModes.forEach((sc, idx) => {
    const sim = simulations[sc.modeId];
    const demand = `${formatEngineeringValue(sc.serviceDemand, sc.spec.stressorUnit)}`;
    if (!sc.evaluable || !sim.evaluable) {
      lines.push(
        `| ${idx + 1} | ${sc.spec.name} | UNASSESSABLE | ${demand} | — | Missing: ${sc.missingInputKeys.join(', ')} | — | Incomplete |`,
      );
    } else {
      const p50 = formatEngineeringValue(sim.medianFailure, sc.spec.stressorUnit);
      const rng = `${formatEngineeringValue(sim.p05Failure)} to ${formatEngineeringValue(sim.p95Failure, sc.spec.stressorUnit)}`;
      const util = sc.status === 'inactive' ? 'Inactive' : `${((sc.utilizationRatio ?? 0) * 100).toFixed(1)}%`;
      const prov = sc.usesAssumedInputs ? 'Includes Assumed' : 'Extracted Only';
      lines.push(`| ${idx + 1} | ${sc.spec.name} | ${sc.status.toUpperCase()} | ${demand} | ${p50} | ${rng} | ${util} | ${prov} |`);
    }
  });
  lines.push('');

  lines.push(`## 4. Coupled Worst-Pair Stressor Analysis`);
  for (const cp of coupledPairs) {
    if (!cp.evaluable) {
      lines.push(`- **${cp.title}:** Unassessable (missing ${cp.missingInputKeys.join(', ')})`);
    } else {
      const margin = cp.coupledSafetyMarginPct !== null ? `${cp.coupledSafetyMarginPct.toFixed(1)}%` : '—';
      lines.push(
        `- **${cp.title}** (${cp.status.toUpperCase()}): Operating at (${formatEngineeringValue(cp.operatingPoint.x, cp.xUnit)}, ${formatEngineeringValue(cp.operatingPoint.y, cp.yUnit)}); allowable ${cp.yLabel.toLowerCase()} is ${formatEngineeringValue(cp.limitAtOperatingX ?? 0, cp.yUnit)} (margin ${margin}).`,
      );
    }
  }
  lines.push('');

  lines.push(`## 5. Dominant Uncertainty Sensitivities`);
  for (const sc of includedModes.filter((s) => s.evaluable)) {
    const sim = simulations[sc.modeId];
    const top = sim.sensitivities[0];
    if (top) {
      lines.push(
        `- **${sc.spec.shortName}:** Most sensitive to ${top.label} (${top.symbol}, ${top.status}) accounting for ${top.relativeImpactPct.toFixed(0)}% of variance (${formatEngineeringValue(top.failureAtLow)} to ${formatEngineeringValue(top.failureAtHigh, sc.spec.stressorUnit)}).`,
      );
    }
  }
  lines.push('');

  const unassessable = includedModes.filter((s) => !s.evaluable);
  lines.push(`## 6. Excluded Modes, Unassessable Gaps & Analytical Limits`);
  lines.push(`### Unassessable (Selected for Material × Use, Missing Inputs)`);
  if (unassessable.length === 0) {
    lines.push(`- Every selected failure mode had complete extracted or explicitly assumed inputs.`);
  } else {
    for (const u of unassessable) {
      lines.push(`- **${u.spec.name}:** Missing ${u.missingInputKeys.join(', ')}.`);
    }
  }
  lines.push('');
  lines.push(`### Excluded by Material × Use Selection`);
  for (const ex of excludedModes) {
    lines.push(`- **${ex.spec.name}:** ${ex.selection.reason}`);
  }

  if (narrative) {
    lines.push('');
    lines.push(`### AI Review of Uncertainties & Verification Priorities`);
    lines.push(narrative.uncertaintyAndLimits);
    lines.push('');
    lines.push(narrative.verificationRecommendations);
  }

  return lines.join('\n');
}
