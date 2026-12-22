import { formatEngineeringValue } from './simulator';
import {
  ApplicationUseCase,
  CoupledPairResult,
  createEmptyPropertyMap,
  createNeutralServiceConditions,
  FailureModeId,
  FailureSimulationResult,
  isSupportedMaterialClass,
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
  VerificationStatus,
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
  if (!rawUnit) {
    if (key === 'densification_strain' && value > 1 && value <= 100) {
      return value / 100;
    }
    return value;
  }
  const u = rawUnit.trim().toLowerCase().replace(/\s+/g, '');

  if (key === 'melting_point' || key === 'max_service_temp' || key === 'glass_transition_temp') {
    if (u === '°c' || u === 'c' || u === 'degc' || u === 'celsius') {
      return value + 273.15;
    }
    if (u === '°f' || u === 'f' || u === 'degf' || u === 'fahrenheit') {
      return ((value - 32) * 5) / 9 + 273.15;
    }
  }

  if (key === 'youngs_modulus') {
    if (u === 'mpa') return value / 1000;
    if (u === 'kpa') return value / 1_000_000;
    if (u === 'pa') return value / 1_000_000_000;
    if (u === 'psi') return value * 6.89476e-6;
    if (u === 'ksi') return value * 6.89476e-3;
    if (u === 'msi') return value * 6.89476;
  }

  if (
    key === 'yield_strength' ||
    key === 'uts' ||
    key === 'fatigue_limit' ||
    key === 'ilss' ||
    key === 'plateau_stress'
  ) {
    if (u === 'gpa') return value * 1000;
    if (u === 'kpa') return value / 1000;
    if (u === 'pa') return value / 1_000_000;
    if (u === 'ksi') return value * 6.89476;
    if (u === 'psi') return value * 0.00689476;
  }

  if (key === 'densification_strain') {
    if (u === '%' || u === 'pct' || u === 'percent') return value / 100;
    if (value > 1 && value <= 100) return value / 100;
  }

  if (key === 'compression_set') {
    if ((u === '—' || u === '-' || u === 'fraction') && value > 0 && value < 1) {
      return value * 100;
    }
  }

  if (key === 'density') {
    if (u === 'g/cm³' || u === 'g/cm3' || u === 'g/cc' || u === 'mg/m³' || u === 'mg/m3') return value * 1000;
    if (u === 'lb/ft³' || u === 'lb/ft3' || u === 'pcf' || u === 'lbs/ft3') return value * 16.01846;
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

const SUPERSCRIPT_MAP: Record<string, string> = {
  '⁰': '0',
  '¹': '1',
  '²': '2',
  '³': '3',
  '⁴': '4',
  '⁵': '5',
  '⁶': '6',
  '⁷': '7',
  '⁸': '8',
  '⁹': '9',
  '⁻': '-',
  '⁺': '+',
};

function normalizeScientificText(text: string): string {
  // Normalize Unicode minus/dashes (preserve sign when preceded by whitespace/open-paren/equals)
  const normalized = text
    .replace(/[\u2212]/g, '-')
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]+/g, (seq) =>
      seq
        .split('')
        .map((c) => SUPERSCRIPT_MAP[c] ?? c)
        .join(''),
    )
    // Convert "6.9 × 10-6" or "6.9 x 10^-6" into standard "6.9e-6"
    .replace(/(\d+(?:\.\d+)?)\s*[×xX*]\s*10\^?([+-]?\d+)/g, '$1e$2');
  return normalized;
}

interface ParsedNumberMatch {
  value: number;
  unitHint: string | null;
}

const UNIT_HINT_REGEX =
  /^\s*(°c|°f|degc|degf|celsius|fahrenheit|k\b|gpa|mpa|kpa|pa\b|psi|ksi|msi|g\/cm3|g\/cm³|g\/cc|kg\/m3|kg\/m³|lb\/ft3|lb\/ft³|pcf|%|pct|kv\/mm|kv\/cm|v\/um|v\/μm|mv\/m|mpy|um\/yr|μm\/yr|mm\/yr)/i;

/**
 * Extracts all numeric literals (including comma-grouped numbers and scientific notation)
 * together with any immediately following unit token.
 */
export function extractNumericMatches(text: string): ParsedNumberMatch[] {
  const prepared = normalizeScientificText(text);
  const matches: ParsedNumberMatch[] = [];
  // Match comma-separated integers/decimals and optional scientific exponent.
  // Keep hyphen-ranges like "1800-2100" split into positive endpoints unless preceded by space/start/(/=/:
  const re = /(?<![A-Za-z0-9.])(?:(?<=^|[\s(=:,;±])[+-])?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:e[+-]?\d+)?/gi;

  let m: RegExpExecArray | null;
  while ((m = re.exec(prepared)) !== null) {
    const rawNum = m[0].replace(/,/g, '');
    const parsed = Number(rawNum);
    if (!Number.isFinite(parsed)) continue;
    const after = prepared.slice(m.index + m[0].length, m.index + m[0].length + 18);
    const unitMatch = UNIT_HINT_REGEX.exec(after);
    const unitHint = unitMatch ? unitMatch[1] : null;
    matches.push({ value: parsed, unitHint });

    // For scientific notation like "6.9e-6", also push the mantissa (6.9) so CTE in 10^-6/K matches directly
    if (/e[+-]?\d+$/i.test(rawNum)) {
      const mantissa = Number(rawNum.split(/e/i)[0]);
      if (Number.isFinite(mantissa)) {
        matches.push({ value: mantissa, unitHint: null });
      }
    }
  }
  return matches;
}

function numbersRoughlyEqual(a: number, b: number, relTol = 0.005): boolean {
  if (a === b) return true;
  const scale = Math.max(Math.abs(a), Math.abs(b));
  if (scale < 1e-12) return Math.abs(a - b) < 1e-12;
  return Math.abs(a - b) / scale <= relTol;
}

/**
 * Verifies that the extracted numeric value actually appears in the quoted source sentence,
 * either directly (matching the stated number) or via an explicit unit conversion present in the sentence.
 * Example: value=1100 MPa against "Flexural modulus is 11 MPa" returns FALSE.
 */
export function verifyValueInSentence(
  key: MaterialPropertyKey,
  value: number,
  rawUnit: string | null | undefined,
  sentence: string | null | undefined,
): boolean {
  if (!sentence || sentence.trim().length === 0 || !Number.isFinite(value)) return false;
  const nums = extractNumericMatches(sentence);
  if (nums.length === 0) return false;

  const canonicalTarget = convertToCanonicalUnit(key, value, rawUnit);

  for (const cand of nums) {
    // 1. Direct match against raw extracted number (e.g. 4.78 in "4.78 MPa", 3420 in "3420 K")
    if (numbersRoughlyEqual(cand.value, value, 0.005)) {
      return true;
    }
    // 2. Match against canonical value ONLY when the sentence explicitly supplies a unit that converts to canonicalTarget
    if (cand.unitHint) {
      const convertedCand = convertToCanonicalUnit(key, cand.value, cand.unitHint);
      if (numbersRoughlyEqual(convertedCand, canonicalTarget, 0.005)) {
        return true;
      }
    }
    // 3. Dimensionless percentage <-> fraction equivalence for densification_strain / compression_set
    if (key === 'densification_strain' && cand.unitHint === '%' && numbersRoughlyEqual(cand.value / 100, canonicalTarget, 0.005)) {
      return true;
    }
    // 4. Scientific CTE in sentence (e.g. "6.9e-6/K") matching canonical 6.9 (10^-6/K)
    if (key === 'thermal_expansion' && cand.value > 0 && cand.value < 0.001 && numbersRoughlyEqual(cand.value * 1e6, canonicalTarget, 0.005)) {
      return true;
    }
  }

  return false;
}

export function verifySourceSentence(reportText: string, sentence: string | null | undefined): boolean {
  if (!sentence || sentence.trim().length < 8) return false;
  if (!reportText || reportText.trim().length === 0) return false;

  const norm = (s: string) =>
    normalizeScientificText(s)
      .toLowerCase()
      .replace(/[^a-z0-9.+-]+/g, ' ')
      .trim();
  const normReport = norm(reportText);
  const normSent = norm(sentence);
  if (normReport.includes(normSent)) return true;

  // Every numeric value present in the quoted sentence MUST also appear in the report text
  const sentNums = extractNumericMatches(sentence);
  const reportNums = extractNumericMatches(reportText);
  for (const sn of sentNums) {
    const hasMatch = reportNums.some((rn) => numbersRoughlyEqual(sn.value, rn.value, 0.002));
    if (!hasMatch) return false;
  }

  const tokens = normSent.split(' ').filter((t) => t.length >= 2);
  if (tokens.length < 3) return false;
  let hits = 0;
  for (const tok of tokens) {
    if (normReport.includes(tok)) hits++;
  }
  return hits / tokens.length >= 0.82;
}

export function normalizeExtractedProperties(
  rawItems: RawExtractedProperty[],
  reportText: string,
  options: { sourceFileName?: string | null; isBinaryAttachment?: boolean } = {},
): MaterialPropertyMap {
  const map = createEmptyPropertyMap();
  const isBinary = Boolean(options.isBinaryAttachment);
  const sourceFileName = options.sourceFileName ?? null;
  const hasReportText = reportText.trim().length > 0;

  for (const item of rawItems) {
    const key = item.key as MaterialPropertyKey;
    const def = PROPERTY_DEF_MAP[key];
    if (!def) continue;
    if (item.value === null || item.value === undefined || !Number.isFinite(item.value)) continue;
    if (!item.sourceSentence || item.sourceSentence.trim().length === 0) continue;

    const canonicalVal = convertToCanonicalUnit(key, item.value, item.unit);
    if (!Number.isFinite(canonicalVal)) continue;

    // Never drop finite values silently! Flag an advisory if outside typical bounds.
    const [boundLo, boundHi] = def.validBounds;
    let rangeWarning: string | null = null;
    if (canonicalVal < boundLo || canonicalVal > boundHi) {
      rangeWarning = `Value (${formatEngineeringValue(canonicalVal, def.canonicalUnit)}) lies outside typical range [${boundLo}–${boundHi} ${def.canonicalUnit}]; kept as extracted — verify units.`;
    }

    const canonicalMin =
      item.min !== null && item.min !== undefined && Number.isFinite(item.min)
        ? convertToCanonicalUnit(key, item.min, item.unit)
        : null;
    const canonicalMax =
      item.max !== null && item.max !== undefined && Number.isFinite(item.max)
        ? convertToCanonicalUnit(key, item.max, item.unit)
        : null;

    const lo =
      canonicalMin !== null && canonicalMax !== null
        ? Math.min(canonicalMin, canonicalMax)
        : canonicalMin;
    const hi =
      canonicalMin !== null && canonicalMax !== null
        ? Math.max(canonicalMin, canonicalMax)
        : canonicalMax;

    const sentence = item.sourceSentence.trim();
    const valueMatchesSentence = verifyValueInSentence(key, item.value, item.unit, sentence);
    // Only check against real user-supplied text (NOT AI-generated documentExcerpt from a binary PDF/image)
    const sentenceInText = !isBinary && hasReportText && verifySourceSentence(reportText, sentence);

    let verificationStatus: VerificationStatus;
    let verificationNote: string | null = null;
    let sourceVerified = false;

    if (!valueMatchesSentence) {
      verificationStatus = 'mismatch';
      sourceVerified = false;
      verificationNote = `Extracted value (${item.value}${item.unit ? ` ${item.unit}` : ''}) was not found in the quoted source sentence.`;
    } else if (isBinary) {
      // Binary PDF/image content cannot be independently verified verbatim in the client
      verificationStatus = 'unverified';
      sourceVerified = false;
      verificationNote =
        'Extracted from binary PDF/image — raw document text cannot be independently verified; confirm against the original file.';
    } else if (sentenceInText) {
      verificationStatus = 'verified';
      sourceVerified = true;
      verificationNote = null;
    } else {
      verificationStatus = 'unverified';
      sourceVerified = false;
      verificationNote = 'Quoted source sentence could not be matched verbatim in the input report.';
    }

    map[key] = {
      key,
      status: 'extracted',
      value: canonicalVal,
      min: lo,
      max: hi,
      rawValueText: item.rawValueText ?? String(item.value),
      rawUnit: item.unit ?? def.canonicalUnit,
      sourceSentence: sentence,
      assumptionNote: null,
      sourceVerified,
      verificationStatus,
      verificationNote,
      rangeWarning,
      sourceOrigin: isBinary ? 'file' : 'text',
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
  'impactAreaCm2',
  'padThicknessMm',
  'impactTempMinK',
  'impactTempMaxK',
  'impactRepeatCount',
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
  'impactEnergyJ',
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

/**
 * Builds a clean-slate ServiceConditions object from neutral ambient defaults for a newly extracted material,
 * ensuring no service conditions (e.g. 1720 K or oxidizingAtmosphere=true) ever leak from a previous material.
 */
export function buildFreshServiceConditions(
  useCase: ApplicationUseCase,
  suggested: unknown,
): ServiceConditions {
  const base = createNeutralServiceConditions(useCase);
  return mergeSuggestedServiceConditions(base, suggested);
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
    unsupportedMaterial: !isSupportedMaterialClass(materialClass),
    useCase,
    serviceConditions: service,
    dataProvenance: {
      extractedCount: PROPERTY_DEFINITIONS.filter((d) => properties[d.key].status === 'extracted').length,
      verifiedCount: PROPERTY_DEFINITIONS.filter(
        (d) => properties[d.key].status === 'extracted' && properties[d.key].sourceVerified,
      ).length,
      unverifiedCount: PROPERTY_DEFINITIONS.filter(
        (d) => properties[d.key].status === 'extracted' && !properties[d.key].sourceVerified,
      ).length,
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
  // Never borrow composite or structural alloy values for an unsupported material class
  if (!isSupportedMaterialClass(materialClass)) {
    return props;
  }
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
      verificationStatus: undefined,
      verificationNote: null,
      rangeWarning: null,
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
      verificationStatus: undefined,
      verificationNote: null,
      rangeWarning: null,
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
  const verifiedCount = PROPERTY_DEFINITIONS.filter(
    (d) => properties[d.key].status === 'extracted' && properties[d.key].sourceVerified,
  ).length;
  const unverifiedCount = extractedCount - verifiedCount;
  const assumedCount = PROPERTY_DEFINITIONS.filter((d) => properties[d.key].status === 'assumed').length;
  const missingCount = PROPERTY_DEFINITIONS.filter((d) => properties[d.key].status === 'missing').length;
  const includedModes = screening.filter((s) => s.selection.included);
  const excludedModes = screening.filter((s) => !s.selection.included);

  const lines: string[] = [];
  lines.push(`# LimitState Engineering Vulnerability & Failure Report`);
  lines.push(`**Material:** ${materialName} (${classification})`);
  lines.push(`**Material Family × Intended Use:** ${MATERIAL_CLASS_LABELS[materialClass]} × ${USE_CASE_LABELS[useCase]}`);
  if (!isSupportedMaterialClass(materialClass)) {
    lines.push(
      `**UNSUPPORTED MATERIAL CLASS:** No calibrated constitutive failure models or assumed property ranges exist for this material class. LimitState refuses to borrow composite or metal assumptions.`,
    );
  }
  lines.push(`**Selected Test Battery:** ${includedModes.length} Active / ${excludedModes.length} Excluded by Material × Use`);
  lines.push(
    `**Data Provenance:** ${verifiedCount} Verified Extracted · ${unverifiedCount} Unverified Extracted · ${assumedCount} Labeled Assumed · ${missingCount} Missing`,
  );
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
  if (service.impactEnergyJ > 0 || useCase === 'impact_protection') {
    lines.push(
      `- Impact Service Envelope: ${service.impactEnergyJ} J over ${service.impactAreaCm2} cm² (${service.padThicknessMm} mm pad), Hot/Cold ${service.impactTempMinK}–${service.impactTempMaxK} K, ${service.impactRepeatCount} repeat hits`,
    );
  }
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
    const statusLabel =
      rec.status === 'extracted'
        ? rec.verificationStatus === 'mismatch'
          ? 'UNVERIFIED (VALUE MISMATCH)'
          : rec.sourceVerified
            ? 'EXTRACTED (VERIFIED)'
            : 'EXTRACTED (UNVERIFIED)'
        : rec.status.toUpperCase();
    const note =
      rec.status === 'extracted'
        ? `"${(rec.sourceSentence ?? '').replace(/\|/g, '/')}"${rec.verificationNote ? ` [${rec.verificationNote}]` : ''}`
        : rec.status === 'assumed'
          ? `[ASSUMED] ${rec.assumptionNote ?? ''}`
          : 'Not reported in source text';
    lines.push(`| ${def.label} | ${def.symbol} | ${statusLabel} | ${nom} | ${rng} | ${def.canonicalUnit} | ${note} |`);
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
