import { formatEngineeringValue } from './simulator';
import {
  ApplicationUseCase,
  ASSUMED_EN1621_IMPACT_CONDITIONS,
  ClassFitResult,
  CoupledPairResult,
  createEmptyPropertyMap,
  createEmptyServiceProvenance,
  createNeutralServiceConditions,
  FailureModeId,
  FailureSimulationResult,
  getRecommendedLabTest,
  isSupportedMaterialClass,
  MATERIAL_CLASS_LABELS,
  MaterialClass,
  MaterialPropertyKey,
  MaterialPropertyMap,
  PROPERTY_DEF_MAP,
  PROPERTY_DEFINITIONS,
  ReportNarrative,
  ScreeningResult,
  SERVICE_FIELD_LABELS,
  ServiceConditions,
  ServiceFieldKey,
  ServiceProvenanceMap,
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
  sourceFileName?: string | null;
}

type PhysicalDimension =
  | 'temperature'
  | 'density'
  | 'stress_modulus'
  | 'dimensionless'
  | 'fracture_toughness'
  | 'percent'
  | 'thermal_conductivity'
  | 'cte'
  | 'creep_energy'
  | 'creep_prefactor'
  | 'dose'
  | 'corrosion_rate'
  | 'oxidation_kp'
  | 'electric_field'
  | 'speed'
  | 'incompatible';

const PROPERTY_DIMENSION: Record<MaterialPropertyKey, PhysicalDimension[]> = {
  melting_point: ['temperature'],
  max_service_temp: ['temperature'],
  glass_transition_temp: ['temperature'],
  density: ['density'],
  youngs_modulus: ['stress_modulus'],
  poissons_ratio: ['dimensionless'],
  yield_strength: ['stress_modulus'],
  uts: ['stress_modulus'],
  fracture_toughness: ['fracture_toughness'],
  plateau_stress: ['stress_modulus'],
  densification_strain: ['dimensionless', 'percent'],
  compression_set: ['percent', 'dimensionless'],
  thermal_conductivity: ['thermal_conductivity'],
  thermal_expansion: ['cte'],
  fatigue_limit: ['stress_modulus'],
  basquin_exponent: ['dimensionless'],
  creep_activation_energy: ['creep_energy'],
  creep_exponent: ['dimensionless'],
  creep_prefactor: ['creep_prefactor', 'dimensionless'],
  dpa_swelling_threshold: ['dose'],
  corrosion_rate_ref: ['corrosion_rate'],
  ilss: ['stress_modulus'],
  oxidation_rate_kp: ['oxidation_kp'],
  dielectric_strength: ['electric_field'],
};

const DIMENSIONLESS_KEYS = new Set<MaterialPropertyKey>([
  'poissons_ratio',
  'basquin_exponent',
  'creep_exponent',
  'creep_prefactor',
  'densification_strain',
]);

function normalizeUnitToken(u: string): string {
  return u
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/·/g, '*')
    .replace(/μ/g, 'u')
    .replace(/µ/g, 'u')
    .replace(/²/g, '2')
    .replace(/³/g, '3')
    .replace(/⁻¹/g, '-1')
    .replace(/⁻ⁿ/g, '-n')
    .replace(/⁻⁶/g, '-6')
    .replace(/−/g, '-');
}

export function classifyUnitDimension(rawUnit: string | null | undefined): PhysicalDimension | null {
  if (!rawUnit || !rawUnit.trim()) return null;
  const u = normalizeUnitToken(rawUnit);

  if (u === '—' || u === '-' || u === 'dimensionless' || u === 'unitless' || u === 'fraction') {
    return 'dimensionless';
  }
  // Speed / strain-rate units (must be caught BEFORE length or time!)
  if (
    /^(mm\/min|cm\/min|in\/min|m\/min|mm\/s|cm\/s|m\/s|in\/s|ft\/s|km\/h|mph|1\/s|s-1|\/s|\/min)$/.test(u)
  ) {
    return 'speed';
  }
  // Temperature
  if (/^(k|°c|c|degc|celsius|°f|f|degf|fahrenheit)$/.test(u)) {
    return 'temperature';
  }
  // Fracture toughness (must be checked BEFORE plain MPa/ksi!)
  if (
    u.includes('√m') ||
    u.includes('√in') ||
    u.includes('m^0.5') ||
    u.includes('m0.5') ||
    u.includes('m1/2') ||
    u.includes('in^0.5') ||
    u.includes('in0.5')
  ) {
    return 'fracture_toughness';
  }
  // Electric field (must be checked BEFORE kV / mm)
  if (/^(kv\/mm|kv\/cm|v\/um|mv\/m|v\/mm)$/.test(u)) {
    return 'electric_field';
  }
  // Oxidation parabolic constant (must be checked BEFORE mm / hr)
  if (/^(mm2\/hr|mm2\/h|cm2\/s|cm2\/hr|m2\/s)$/.test(u)) {
    return 'oxidation_kp';
  }
  // Corrosion rate (must be checked BEFORE mm / yr)
  if (/^(mm\/yr|mm\/y|mm\/year|mpy|mils\/yr|um\/yr|um\/y)$/.test(u)) {
    return 'corrosion_rate';
  }
  // Thermal conductivity
  if (/^w\/(\(?m[*\/-]?k\)?|m\*k|mk)$/.test(u) || u === 'w/mk' || u === 'w/(m*k)' || u === 'w/(m-k)') {
    return 'thermal_conductivity';
  }
  // CTE
  if (
    /^(10\^?-6\/k|10\^?-6\/°c|10\^?-6\/c|ppm\/k|ppm\/°c|ppm\/c|e-6\/k|\/k|\/°c|k-1)$/.test(u) ||
    u.includes('10-6/k') ||
    u.includes('10^-6/k')
  ) {
    return 'cte';
  }
  // Density
  if (/^(kg\/m3|g\/cm3|g\/cc|mg\/m3|lb\/ft3|lbs\/ft3|pcf)$/.test(u)) {
    return 'density';
  }
  // Creep prefactor
  if (u.includes('mpa-n') || u.includes('mpa^-n') || (u.includes('s-1') && u.includes('mpa'))) {
    return 'creep_prefactor';
  }
  // Creep activation energy
  if (/^(kj\/mol|j\/mol|kcal\/mol)$/.test(u)) {
    return 'creep_energy';
  }
  // Radiation dose
  if (u === 'dpa') {
    return 'dose';
  }
  // Stress / Elastic modulus
  if (/^(pa|kpa|mpa|gpa|psi|ksi|msi|n\/mm2|kn\/mm2|bar)$/.test(u)) {
    return 'stress_modulus';
  }
  // Percentage
  if (/^(%|pct|percent)$/.test(u)) {
    return 'percent';
  }
  // Other physical units that are NOT compatible with material property dimensions above
  if (
    /^(mm|cm|um|nm|m|km|in|inch|inches|ft|min|mins|minute|minutes|sec|secs|second|seconds|s|hr|hrs|hour|hours|h|day|days|yr|yrs|year|years|cycles|cyc|hz|khz|mhz|ghz|n|kn|mn|lbf|j|kj|mj|w|kw|mw|v|kv|mv|a|ma|g|kg|lb|lbs|cm2|mm2|m2|cm3|mm3)$/.test(
      u,
    )
  ) {
    return 'incompatible';
  }

  return null;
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
  const u = normalizeUnitToken(rawUnit);

  if (key === 'melting_point' || key === 'max_service_temp' || key === 'glass_transition_temp') {
    if (u === '°c' || u === 'c' || u === 'degc' || u === 'celsius') {
      return value + 273.15;
    }
    if (u === '°f' || u === 'f' || u === 'degf' || u === 'fahrenheit') {
      return ((value - 32) * 5) / 9 + 273.15;
    }
  }

  if (key === 'youngs_modulus') {
    if (u === 'mpa' || u === 'n/mm2') return value / 1000;
    if (u === 'kn/mm2') return value;
    if (u === 'kpa') return value / 1_000_000;
    if (u === 'pa') return value / 1_000_000_000;
    if (u === 'bar') return value / 10_000;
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
    if (u === 'gpa' || u === 'kn/mm2') return value * 1000;
    if (u === 'kpa') return value / 1000;
    if (u === 'pa') return value / 1_000_000;
    if (u === 'bar') return value * 0.1;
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
    if (u === 'g/cm3' || u === 'g/cc' || u === 'mg/m3') return value * 1000;
    if (u === 'lb/ft3' || u === 'pcf' || u === 'lbs/ft3') return value * 16.01846;
  }

  if (key === 'thermal_expansion') {
    if (value > 0 && value < 0.001) return value * 1e6;
  }

  if (key === 'fracture_toughness') {
    if (u.includes('ksi')) return value * 1.09884;
  }

  if (key === 'creep_activation_energy') {
    if (u === 'j/mol') return value / 1000;
    if (u === 'kcal/mol') return value * 4.184;
  }

  if (key === 'corrosion_rate_ref') {
    if (u === 'mpy' || u === 'mils/yr') return value * 0.0254;
    if (u === 'um/yr' || u === 'um/y') return value * 0.001;
  }

  if (key === 'oxidation_rate_kp') {
    if (u === 'cm2/hr') return value * 100;
    if (u === 'cm2/s') return value * 360_000;
    if (u === 'm2/s') return value * 3.6e9;
  }

  if (key === 'dielectric_strength') {
    if (u === 'v/um' || u === 'mv/m') return value;
    if (u === 'kv/cm') return value / 10;
    if (u === 'v/mm') return value / 1000;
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
  return text
    .replace(/[\u2212]/g, '-')
    .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺]+/g, (seq) =>
      seq
        .split('')
        .map((c) => SUPERSCRIPT_MAP[c] ?? c)
        .join(''),
    )
    .replace(/(\d+(?:\.\d+)?)\s*[×xX*]\s*10\^?([+-]?\d+)/g, '$1e$2');
}

interface ParsedNumberMatch {
  value: number;
  unitHint: string | null;
  /** True if the unit was directly adjacent to the number (not inherited across a range phrase). */
  directUnit: boolean;
}

/**
 * Single canonical unit token library (longest-first ordering) shared across:
 * 1) adjacent unit capture after a number ("500 mm/min" -> speed, never bare "500"),
 * 2) range/uncertainty unit lookahead ("490 to 720 MPa", "3420 (±120) K"), and
 * 3) sentence-level compatible unit detection ("Yield (N/mm²) | 290").
 */
const PHYSICAL_UNIT_TOKENS = [
  'mpa[·*\\s]?√m',
  'mpa[·*\\s]?m\\^?0\\.5',
  'mpa[·*\\s]?m1\\/2',
  'ksi[·*\\s]?√in',
  's\\^?-1[·*]mpa\\^?-n',
  'w\\/\\(m[·*\\-\\s]?k\\)',
  'w\\/m[·*\\-]?k',
  '10\\^?-6\\/°c',
  '10\\^?-6\\/k',
  'ppm\\/°c',
  'ppm\\/k',
  'ppm\\/c',
  'mm2\\/hr',
  'mm²\\/hr',
  'mm2\\/h',
  'mm²\\/h',
  'cm2\\/hr',
  'cm2\\/s',
  'm2\\/s',
  'mm\\/yr',
  'mm\\/y',
  'um\\/yr',
  'μm\\/yr',
  'µm\\/yr',
  'mils\\/yr',
  'kg\\/m3',
  'kg\\/m³',
  'g\\/cm3',
  'g\\/cm³',
  'mg\\/m3',
  'mg\\/m³',
  'lbs\\/ft3',
  'lb\\/ft3',
  'lb\\/ft³',
  'g\\/cc',
  'kv\\/mm',
  'kv\\/cm',
  'v\\/um',
  'v\\/μm',
  'v\\/µm',
  'mv\\/m',
  'v\\/mm',
  'kcal\\/mol',
  'kj\\/mol',
  'j\\/mol',
  'kn\\/mm2',
  'kn\\/mm²',
  'n\\/mm2',
  'n\\/mm²',
  '°c',
  '°f',
  'degc',
  'degf',
  'celsius',
  'fahrenheit',
  'gpa',
  'mpa',
  'kpa',
  'psi',
  'ksi',
  'msi',
  'bar',
  'pcf',
  'dpa',
  'mpy',
  'percent',
  'pct',
  '%',
  'pa(?![a-z])',
  'k(?![a-z])',
  '\\/°c(?![a-z])',
  '\\/k(?![a-z])',
];

const INCOMPATIBLE_UNIT_TOKENS = [
  'mm\\/min',
  'cm\\/min',
  'in\\/min',
  'm\\/min',
  'mm\\/s',
  'cm\\/s',
  'in\\/s',
  'm\\/s',
  'ft\\/s',
  'km\\/h',
  'mph',
  '1\\/s(?![a-z])',
  's-1(?![a-z])',
  '\\/min(?![a-z])',
  '\\/s(?![a-z])',
  'cycles',
  'cyc',
  'hours',
  'hour',
  'hrs',
  'hr',
  'minutes',
  'minute',
  'mins',
  'min',
  'seconds',
  'second',
  'secs',
  'sec',
  'years',
  'year',
  'yrs',
  'yr',
  'khz',
  'mhz',
  'ghz',
  'hz',
  'kn',
  'kj',
  'mj',
  'kw',
  'mw',
  'kv',
  'mv',
  'ma',
  'cm3',
  'mm3',
  'cm2',
  'mm2',
  'cm',
  'mm',
  'um',
  'μm',
  'nm',
  'in(?![a-z])',
  'ft',
  'kg',
  'lbs',
  'lb',
  'n(?![a-z])',
  'j(?![a-z])',
  'w(?![a-z])',
  'v(?![a-z])',
  'a(?![a-z])',
  's(?![a-z])',
  'h(?![a-z])',
  'm(?![a-z])',
  'g(?![a-z])',
];

const PHYSICAL_UNIT_PATTERN = PHYSICAL_UNIT_TOKENS.join('|');
const ALL_UNIT_PATTERN = [...INCOMPATIBLE_UNIT_TOKENS.slice(0, 15), ...PHYSICAL_UNIT_TOKENS, ...INCOMPATIBLE_UNIT_TOKENS.slice(15)].join('|');

const UNIT_CAPTURE_REGEX = new RegExp(`^\\s*(${ALL_UNIT_PATTERN})`, 'i');
const RANGE_UNIT_LOOKAHEAD = new RegExp(
  `^\\s*(?:(?:\\(±\\s*[\\d.,]+(?:\\s*[^\\s)]+)?\\))|(?:±\\s*[\\d.,]+)|(?:(?:to|–|-)\\s*[\\d.,]+))\\s*(${ALL_UNIT_PATTERN})`,
  'i',
);
const SENTENCE_PHYSICAL_UNIT_REGEX = new RegExp(`(?<![A-Za-z])(${PHYSICAL_UNIT_PATTERN})(?![A-Za-z])`, 'gi');

export function extractNumericMatches(text: string): ParsedNumberMatch[] {
  const prepared = normalizeScientificText(text);
  const matches: ParsedNumberMatch[] = [];
  const re = /(?<![A-Za-z0-9.])(?:(?<=^|[\s(=:,;±[\]"'/–—])[+-])?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:e[+-]?\d+)?/gi;

  let m: RegExpExecArray | null;
  while ((m = re.exec(prepared)) !== null) {
    const rawNum = m[0].replace(/,/g, '');
    const parsed = Number(rawNum);
    if (!Number.isFinite(parsed)) continue;

    const after = prepared.slice(m.index + m[0].length, m.index + m[0].length + 42);
    const directMatch = UNIT_CAPTURE_REGEX.exec(after);
    if (directMatch) {
      matches.push({ value: parsed, unitHint: directMatch[1], directUnit: true });
    } else {
      const rangeMatch = RANGE_UNIT_LOOKAHEAD.exec(after);
      matches.push({
        value: parsed,
        unitHint: rangeMatch ? rangeMatch[1] : null,
        directUnit: false,
      });
    }

    // For scientific notation like "6.9e-6/K", also push mantissa with CTE unit hint
    if (/e-6$/i.test(rawNum)) {
      const mantissa = Number(rawNum.split(/e/i)[0]);
      if (Number.isFinite(mantissa)) {
        const isCte = /^\s*(\/k|\/°c|k-1)/i.test(after);
        matches.push({ value: mantissa, unitHint: isCte ? '10-6/K' : null, directUnit: isCte });
      }
    }
  }
  return matches;
}

function numbersRoughlyEqual(a: number, b: number, relTol = 0.01): boolean {
  if (a === b) return true;
  const scale = Math.max(Math.abs(a), Math.abs(b));
  if (scale < 1e-12) return Math.abs(a - b) < 1e-12;
  return Math.abs(a - b) / scale <= relTol;
}

/** Finds all physically compatible units mentioned anywhere in a sentence (e.g. table header "Yield (MPa) | 290"). */
function findCompatibleUnitsInSentence(key: MaterialPropertyKey, sentence: string): string[] {
  const allowedDims = PROPERTY_DIMENSION[key];
  const prepared = normalizeScientificText(sentence);
  const found: string[] = [];
  SENTENCE_PHYSICAL_UNIT_REGEX.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = SENTENCE_PHYSICAL_UNIT_REGEX.exec(prepared)) !== null) {
    const dim = classifyUnitDimension(m[1]);
    if (dim && allowedDims.includes(dim)) {
      found.push(m[1]);
    }
  }
  return found;
}

/**
 * Verifies that BOTH the extracted number AND a physically compatible unit match the quoted source sentence.
 * - Rejects unit mismatches: 11 GPa against "11 MPa" -> FALSE (11,000 MPa != 11 MPa).
 * - Rejects incompatible dimensions: 500 MPa against "test speed 500 mm/min" -> FALSE (mm/min is speed, not stress).
 * - Accepts valid unit conversions: 4.78 MPa (canonical 0.00478 GPa) against "Flexural modulus is 4.78 MPa" -> TRUE.
 */
export function verifyValueInSentence(
  key: MaterialPropertyKey,
  value: number,
  rawUnit: string | null | undefined,
  sentence: string | null | undefined,
): boolean {
  if (!sentence || sentence.trim().length === 0 || !Number.isFinite(value)) return false;

  const allowedDims = PROPERTY_DIMENSION[key];
  // 0. If the extracted unit itself has an incompatible physical dimension, reject immediately
  const extractedDim = classifyUnitDimension(rawUnit);
  if (extractedDim !== null && !allowedDims.includes(extractedDim)) {
    return false;
  }

  const nums = extractNumericMatches(sentence);
  if (nums.length === 0) return false;

  const canonicalTarget = convertToCanonicalUnit(key, value, rawUnit);
  const isDimensionless = DIMENSIONLESS_KEYS.has(key);
  const sentenceCompatibleUnits = findCompatibleUnitsInSentence(key, sentence);

  for (const cand of nums) {
    // Case A: Candidate in sentence has an explicit unit attached (directly or via range clause)
    if (cand.unitHint) {
      const candDim = classifyUnitDimension(cand.unitHint);
      // Incompatible unit right after the number (e.g., "500 mm/min" for strength) -> NEVER accept!
      if (candDim === null || !allowedDims.includes(candDim)) {
        continue;
      }
      // Convert candidate with ITS OWN sentence unit to canonical and compare with canonicalTarget
      // (catches "11 GPa" extracted from "11 MPa" because 11000 MPa !== 11 MPa!)
      const candCanonical = convertToCanonicalUnit(key, cand.value, cand.unitHint);
      if (numbersRoughlyEqual(candCanonical, canonicalTarget, 0.01)) {
        return true;
      }
      continue;
    }

    // Case B: Candidate in sentence has NO unit attached immediately after it
    if (isDimensionless) {
      if (numbersRoughlyEqual(cand.value, value, 0.01) || numbersRoughlyEqual(cand.value, canonicalTarget, 0.01)) {
        return true;
      }
      continue;
    }

    // For dimensional properties (stress, modulus, temp, density, etc.), a bare number (e.g. table cell "Yield (MPa) | 290")
    // ONLY verifies if a compatible unit actually appears elsewhere in the same sentence/row AND converts to canonicalTarget!
    if (sentenceCompatibleUnits.length > 0) {
      for (const rowUnit of sentenceCompatibleUnits) {
        const candCanonical = convertToCanonicalUnit(key, cand.value, rowUnit);
        if (numbersRoughlyEqual(candCanonical, canonicalTarget, 0.01)) {
          return true;
        }
      }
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
  options: {
    sourceFileName?: string | null;
    isBinaryAttachment?: boolean;
    binaryFileNames?: string[];
    textFileNames?: string[];
  } = {},
): MaterialPropertyMap {
  const map = createEmptyPropertyMap();
  const hasBinaryAttachments = Boolean(
    options.isBinaryAttachment || (options.binaryFileNames && options.binaryFileNames.length > 0),
  );
  const binaryFileNames = options.binaryFileNames ?? [];
  const textFileNames = options.textFileNames ?? [];
  const fallbackSourceFileName = options.sourceFileName ?? null;
  const hasReportText = reportText.trim().length > 0;

  const findMatchingName = (candidate: string | null | undefined, list: string[]): string | null => {
    if (!candidate || !candidate.trim()) return null;
    const normCand = candidate.trim().toLowerCase();
    return list.find((n) => n.toLowerCase() === normCand) ?? null;
  };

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
    // In mixed uploads (e.g. PDF + TXT/CSV), a quote present in user-supplied text verifies cleanly,
    // whereas binary-only quotes stay strictly unverified so PDF/image extractions never self-verify.
    const sentenceInText = hasReportText && verifySourceSentence(reportText, sentence);

    const matchedBinaryName = findMatchingName(item.sourceFileName, binaryFileNames);
    const matchedTextName = findMatchingName(item.sourceFileName, textFileNames);
    const fromBinaryFile =
      Boolean(matchedBinaryName) || (hasBinaryAttachments && !sentenceInText);

    const resolvedFileName = sentenceInText
      ? matchedTextName ??
        (textFileNames.length === 1 ? textFileNames[0] : null) ??
        (item.sourceFileName?.trim() || null) ??
        (!hasBinaryAttachments ? fallbackSourceFileName : null)
      : matchedBinaryName ??
        (item.sourceFileName?.trim() || null) ??
        (binaryFileNames.length === 1 ? binaryFileNames[0] : null) ??
        fallbackSourceFileName;

    let verificationStatus: VerificationStatus;
    let verificationNote: string | null = null;
    let sourceVerified = false;

    if (!valueMatchesSentence) {
      verificationStatus = 'mismatch';
      sourceVerified = false;
      verificationNote = `Extracted value & unit (${item.value}${item.unit ? ` ${item.unit}` : ''}) could not be matched with a compatible unit in the quoted source sentence.`;
    } else if (sentenceInText && !matchedBinaryName) {
      verificationStatus = 'verified';
      sourceVerified = true;
      verificationNote = null;
    } else if (fromBinaryFile) {
      verificationStatus = 'unverified';
      sourceVerified = false;
      verificationNote =
        'Extracted from binary PDF/image — raw document text cannot be independently verified; confirm against the original file.';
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
      sourceOrigin: fromBinaryFile && !sourceVerified ? 'file' : 'text',
      sourceFileName: resolvedFileName,
    };
  }

  return map;
}

const POSITIVE_SERVICE_FIELDS: ServiceFieldKey[] = [
  'operatingTempK',
  'serviceHours',
  'targetCycles',
  'wallThicknessMm',
  'initialFlawMm',
  'geometryFactorY',
  'unsupportedSpanMm',
  'impactAreaCm2',
  'padThicknessMm',
  'impactTempMinK',
  'impactTempMaxK',
  'impactRepeatCount',
  'impactForceLimitKN',
];

const NON_NEGATIVE_SERVICE_FIELDS: ServiceFieldKey[] = [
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
      (next[field] as number | null) = val;
    }
  }
  for (const field of NON_NEGATIVE_SERVICE_FIELDS) {
    const val = sc[field];
    if (typeof val === 'number' && Number.isFinite(val) && val >= 0) {
      (next[field] as number | null) = val;
    }
  }
  if (typeof sc.oxidizingAtmosphere === 'boolean') {
    next.oxidizingAtmosphere = sc.oxidizingAtmosphere;
  }
  return next;
}

/**
 * Builds clean-slate ServiceConditions + per-field provenance for a newly extracted material.
 * - Any condition NOT found in the report stays blank (null, provenance = 'missing').
 * - When useCase === 'impact_protection', standard EN 1621 reference defaults for unmentioned impact fields
 *   are explicitly tagged 'assumed' (unconfirmed) so the user can review and confirm them before margins are judged.
 */
export function buildFreshServiceConditions(
  useCase: ApplicationUseCase,
  suggested: unknown,
): { service: ServiceConditions; provenance: ServiceProvenanceMap } {
  const empty = createNeutralServiceConditions();
  const provenance = createEmptyServiceProvenance();
  const merged = mergeSuggestedServiceConditions(empty, suggested);

  for (const k of Object.keys(merged) as ServiceFieldKey[]) {
    if (merged[k] !== null && merged[k] !== undefined) {
      provenance[k] = 'confirmed';
    }
  }

  // Label standard EN 1621 impact defaults explicitly as 'assumed' (never silently 'confirmed')
  if (useCase === 'impact_protection') {
    for (const [k, v] of Object.entries(ASSUMED_EN1621_IMPACT_CONDITIONS) as [
      ServiceFieldKey,
      number | boolean | null,
    ][]) {
      if (merged[k] === null && v !== null && v !== undefined) {
        (merged as unknown as Record<string, number | boolean | null>)[k] = v;
        provenance[k] = 'assumed';
      }
    }
  }

  return { service: merged, provenance };
}

export function applyAssumedImpactConditions(
  service: ServiceConditions,
  provenance: ServiceProvenanceMap,
): { service: ServiceConditions; provenance: ServiceProvenanceMap } {
  const nextService: ServiceConditions = { ...service };
  const nextProv: ServiceProvenanceMap = { ...provenance };
  for (const [k, v] of Object.entries(ASSUMED_EN1621_IMPACT_CONDITIONS) as [
    ServiceFieldKey,
    number | boolean | null,
  ][]) {
    if (nextService[k] === null && v !== null && v !== undefined) {
      (nextService as unknown as Record<string, number | boolean | null>)[k] = v;
      nextProv[k] = 'assumed';
    }
  }
  return { service: nextService, provenance: nextProv };
}

export interface DeterministicReportSummary {
  sourceDocumentLabel: string;
  hasNoSourceData: boolean;
  classFitValid: boolean;
  extractedCount: number;
  verifiedCount: number;
  unverifiedCount: number;
  assumedCount: number;
  missingCount: number;
  headlineVerdict: string;
  whatIsKnown: string;
  whatIsNotKnown: string;
  conclusion: string;
  requiredLabTests: { key: MaterialPropertyKey; label: string; symbol: string; neededByModes: string[]; testMethod: string }[];
  missingOrUnconfirmedServiceFields: { key: ServiceFieldKey; label: string; status: 'missing' | 'assumed' }[];
}

export function buildDeterministicReportSummary(params: {
  materialName: string;
  classification: string;
  materialClass: MaterialClass;
  useCase: ApplicationUseCase;
  sourceFileName: string | null;
  hasReportText: boolean;
  classFit: ClassFitResult;
  service: ServiceConditions;
  serviceProvenance: ServiceProvenanceMap;
  properties: MaterialPropertyMap;
  screening: ScreeningResult[];
  simulations: Record<FailureModeId, FailureSimulationResult>;
}): DeterministicReportSummary {
  const {
    materialName,
    classification,
    materialClass,
    useCase,
    sourceFileName,
    hasReportText,
    classFit,
    serviceProvenance,
    properties,
    screening,
    simulations,
  } = params;

  const sourceDocumentLabel = sourceFileName
    ? sourceFileName
    : classification === 'handbook_benchmark'
      ? `Built-in reference datasheet (${materialName})`
      : hasReportText
        ? 'Pasted text report (no file attached)'
        : 'No source document provided';

  const extractedDefs = PROPERTY_DEFINITIONS.filter((d) => properties[d.key].status === 'extracted');
  const verifiedDefs = extractedDefs.filter((d) => properties[d.key].sourceVerified);
  const unverifiedDefs = extractedDefs.filter((d) => !properties[d.key].sourceVerified);
  const assumedDefs = PROPERTY_DEFINITIONS.filter((d) => properties[d.key].status === 'assumed');
  const missingCount = PROPERTY_DEFINITIONS.length - extractedDefs.length - assumedDefs.length;

  const extractedCount = extractedDefs.length;
  const hasNoSourceData = extractedCount === 0;

  const includedModes = screening.filter((s) => s.selection.included);
  const evaluatedModes = includedModes.filter((s) => s.evaluable && s.status !== 'inactive');
  const unassessableModes = includedModes.filter((s) => s.status === 'unassessable');
  const notAssessedModes = includedModes.filter((s) => s.status === 'not_assessed');

  // Collect missing properties + lab tests needed by selected battery (or core impact/general set if none)
  const missingByKey = new Map<MaterialPropertyKey, Set<string>>();
  for (const sc of includedModes) {
    for (const k of sc.missingInputKeys) {
      if (!missingByKey.has(k)) missingByKey.set(k, new Set());
      missingByKey.get(k)!.add(sc.spec.shortName);
    }
    if (hasNoSourceData) {
      // Also list properties that were only assumed (since zero values came from source)
      for (const k of sc.spec.requiredInputs) {
        if (properties[k].status !== 'extracted') {
          if (!missingByKey.has(k)) missingByKey.set(k, new Set());
          missingByKey.get(k)!.add(sc.spec.shortName);
        }
      }
    }
  }
  const requiredLabTests = Array.from(missingByKey.entries()).map(([key, modes]) => ({
    key,
    label: PROPERTY_DEF_MAP[key].label,
    symbol: PROPERTY_DEF_MAP[key].symbol,
    neededByModes: Array.from(modes),
    testMethod: getRecommendedLabTest(key),
  }));

  // Collect missing or unconfirmed service fields blocking active modes
  const svcGapMap = new Map<ServiceFieldKey, 'missing' | 'assumed'>();
  for (const sc of includedModes) {
    for (const fk of sc.missingServiceFields ?? []) {
      svcGapMap.set(fk, 'missing');
    }
    for (const fk of sc.unconfirmedServiceFields ?? []) {
      if (!svcGapMap.has(fk)) svcGapMap.set(fk, 'assumed');
    }
  }
  const missingOrUnconfirmedServiceFields = Array.from(svcGapMap.entries()).map(([key, status]) => ({
    key,
    label: SERVICE_FIELD_LABELS[key],
    status,
  }));

  const confirmedSvcCount = (Object.keys(serviceProvenance) as ServiceFieldKey[]).filter(
    (k) => serviceProvenance[k] === 'confirmed',
  ).length;

  const whatIsKnown =
    extractedCount > 0
      ? `${extractedCount} material propert${extractedCount === 1 ? 'y' : 'ies'} extracted from ${sourceDocumentLabel} (${verifiedDefs.length} verified against raw text, ${unverifiedDefs.length} unverified), with ${confirmedSvcCount} confirmed service condition field(s).`
      : `Source document (${sourceDocumentLabel}) supplied 0 measured material properties. ${
          assumedDefs.length > 0
            ? `All ${assumedDefs.length} populated parameter(s) are assumed class defaults rather than source measurements.`
            : 'No material properties are currently populated.'
        }`;

  const unknownParts: string[] = [];
  if (!classFit.valid && classFit.reason) {
    unknownParts.push(classFit.reason);
  }
  if (requiredLabTests.length > 0) {
    unknownParts.push(
      `${requiredLabTests.length} required material parameter(s) lack source measurements (${requiredLabTests.map((t) => t.symbol).join(', ')}).`,
    );
  }
  if (missingOrUnconfirmedServiceFields.length > 0) {
    unknownParts.push(
      `${missingOrUnconfirmedServiceFields.length} required service condition(s) are blank or unconfirmed (${missingOrUnconfirmedServiceFields.map((f) => f.label).join(', ')}).`,
    );
  }
  if (unverifiedDefs.length > 0) {
    unknownParts.push(`${unverifiedDefs.length} extracted value(s) could not be independently verified against raw text.`);
  }
  const whatIsNotKnown =
    unknownParts.length > 0
      ? unknownParts.join(' ')
      : 'All active test battery properties and service conditions are populated and confirmed.';

  let headlineVerdict: string;
  let conclusion: string;

  if (!isSupportedMaterialClass(materialClass) || !classFit.valid) {
    const cleanReason = (classFit.reason ?? 'unsupported material family').replace(/\.$/, '');
    headlineVerdict = 'Assessment Halted — Unsupported Material or Class Mismatch';
    conclusion = `${materialName} cannot be evaluated under ${MATERIAL_CLASS_LABELS[materialClass]} (${cleanReason}). No failure rankings or pass/fail verdicts are issued so incompatible dense-solid assumptions are never misapplied.`;
  } else if (hasNoSourceData) {
    headlineVerdict = 'Cannot Assess — No Measured Material Data Extracted From Source';
    conclusion = `No properties were extracted from ${sourceDocumentLabel}${assumedDefs.length > 0 ? ` (all ${assumedDefs.length} filled values are assumed)` : ''}. Failure rankings and safety verdicts are withheld; complete the laboratory test plan below and confirm expected service conditions before relying on margins.`;
  } else if (evaluatedModes.length === 0) {
    headlineVerdict = 'Not Assessed — Missing Required Properties or Service Conditions';
    conclusion = `Although ${extractedCount} propert${extractedCount === 1 ? 'y was' : 'ies were'} extracted for ${materialName}, none of the ${includedModes.length} active ${USE_CASE_LABELS[useCase]} tests could be judged (${unassessableModes.length} missing material data, ${notAssessedModes.length} missing/unconfirmed service conditions). Confirm the service envelope and supply the laboratory tests listed below.`;
  } else {
    const worst = evaluatedModes[0];
    const worstSim = simulations[worst.modeId];
    const critCount = evaluatedModes.filter((m) => m.status === 'critical').length;
    const margCount = evaluatedModes.filter((m) => m.status === 'marginal').length;
    if (critCount > 0) {
      headlineVerdict = `Critical Vulnerability Identified — Governed by ${worst.spec.shortName}`;
    } else if (margCount > 0) {
      headlineVerdict = `Marginal Safety Reserve — Governed by ${worst.spec.shortName}`;
    } else {
      headlineVerdict = `Within Evaluated Limits (${evaluatedModes.length} of ${includedModes.length} Active Modes Assessed)`;
    }
    const caveatParts: string[] = [];
    if (unassessableModes.length > 0) caveatParts.push(`${unassessableModes.length} mode(s) unassessable due to missing lab inputs`);
    if (notAssessedModes.length > 0) caveatParts.push(`${notAssessedModes.length} mode(s) not assessed due to blank/unconfirmed service conditions`);
    if (assumedDefs.length > 0) caveatParts.push(`${assumedDefs.length} assumed input(s) used`);
    const caveat = caveatParts.length > 0 ? ` Caveats: ${caveatParts.join('; ')}.` : '';
    conclusion = `Governing evaluated mode is ${worst.spec.name} (${worst.status.toUpperCase()}): ${worstSim.summaryHeadline}.${caveat}`;
  }

  return {
    sourceDocumentLabel,
    hasNoSourceData,
    classFitValid: classFit.valid && isSupportedMaterialClass(materialClass),
    extractedCount,
    verifiedCount: verifiedDefs.length,
    unverifiedCount: unverifiedDefs.length,
    assumedCount: assumedDefs.length,
    missingCount,
    headlineVerdict,
    whatIsKnown,
    whatIsNotKnown,
    conclusion,
    requiredLabTests,
    missingOrUnconfirmedServiceFields,
  };
}

function formatCoupledLimitSentence(cp: CoupledPairResult): string {
  const limitVal = formatEngineeringValue(cp.limitAtOperatingX ?? 0, cp.yUnit);
  const margin = cp.coupledSafetyMarginPct !== null ? `${cp.coupledSafetyMarginPct.toFixed(1)}%` : '—';
  if (cp.limitDirection === 'below_ceiling') {
    return `Predicted ${cp.yLabel.toLowerCase()} is ${formatEngineeringValue(cp.operatingPoint.y, cp.yUnit)} vs. EN 1621 ceiling of ${formatEngineeringValue(cp.ceilingY ?? 0, cp.yUnit)} (margin ${margin}).`;
  }
  const cleanLabel = cp.yLabel.replace(/^allowable\s+/i, '').toLowerCase();
  return `Operating at (${formatEngineeringValue(cp.operatingPoint.x, cp.xUnit)}, ${formatEngineeringValue(cp.operatingPoint.y, cp.yUnit)}); allowable ${cleanLabel} is ${limitVal} (margin ${margin}).`;
}

export function buildExplanationPayload(params: {
  materialName: string;
  classification: string;
  materialClass: MaterialClass;
  useCase: ApplicationUseCase;
  sourceFileName?: string | null;
  hasReportText?: boolean;
  classFit: ClassFitResult;
  service: ServiceConditions;
  serviceProvenance: ServiceProvenanceMap;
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
    sourceFileName,
    hasReportText,
    classFit,
    service,
    serviceProvenance,
    properties,
    screening,
    simulations,
    coupledPairs,
  } = params;

  const summary = buildDeterministicReportSummary({
    materialName,
    classification,
    materialClass,
    useCase,
    sourceFileName: sourceFileName ?? null,
    hasReportText: hasReportText ?? true,
    classFit,
    service,
    serviceProvenance,
    properties,
    screening,
    simulations,
  });

  return {
    materialName,
    sourceDocument: summary.sourceDocumentLabel,
    classification,
    materialClass,
    unsupportedMaterial: !summary.classFitValid,
    classFitReason: classFit.reason,
    hasNoSourceData: summary.hasNoSourceData,
    deterministicConclusion: summary.conclusion,
    useCase,
    serviceConditions: service,
    serviceProvenance,
    requiredLabTests: summary.requiredLabTests,
    dataProvenance: {
      extractedCount: summary.extractedCount,
      verifiedCount: summary.verifiedCount,
      unverifiedCount: summary.unverifiedCount,
      assumedProperties: PROPERTY_DEFINITIONS.filter((d) => properties[d.key].status === 'assumed').map(
        (d) => `${d.label} (${d.symbol})`,
      ),
      missingProperties: PROPERTY_DEFINITIONS.filter((d) => properties[d.key].status === 'missing').map(
        (d) => `${d.label} (${d.symbol})`,
      ),
    },
    screeningSummary: summary.hasNoSourceData
      ? []
      : screening.map((s) => {
          const sim = simulations[s.modeId];
          return {
            mode: s.spec.name,
            included: s.selection.included,
            selectionReason: s.selection.reason,
            status: s.status,
            serviceDemand:
              s.serviceDemand !== null ? formatEngineeringValue(s.serviceDemand, s.spec.stressorUnit) : 'Not specified',
            headline: sim.evaluable ? sim.summaryHeadline : null,
            probFailureAtServicePct: sim.evaluable ? Number((sim.probFailureAtService * 100).toFixed(1)) : null,
            topSensitivity: sim.sensitivities[0]
              ? `${sim.sensitivities[0].label} (${sim.sensitivities[0].status}, ${sim.sensitivities[0].relativeImpactPct.toFixed(0)}% variance)`
              : null,
            missingInputs: s.missingInputKeys,
            missingServiceFields: s.missingServiceFields ?? [],
            unconfirmedServiceFields: s.unconfirmedServiceFields ?? [],
            usesAssumedInputs: s.usesAssumedInputs,
          };
        }),
    coupledPairs: summary.hasNoSourceData
      ? []
      : coupledPairs.map((cp) => ({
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
  classFit?: ClassFitResult,
): MaterialPropertyMap {
  // Never borrow composite or structural alloy values for an unsupported or mismatched material class
  if (!isSupportedMaterialClass(materialClass) || (classFit && !classFit.valid)) {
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

function fmtSvc(val: number | null, unit: string, status: 'confirmed' | 'assumed' | 'missing'): string {
  if (val === null || status === 'missing') return 'Not specified';
  const suffix = status === 'assumed' ? ' *(assumed — unconfirmed)*' : '';
  return `${formatEngineeringValue(val, unit)}${suffix}`;
}

export function generateMarkdownReport(params: {
  materialName: string;
  classification: string;
  materialClass: MaterialClass;
  useCase: ApplicationUseCase;
  sourceFileName?: string | null;
  hasReportText?: boolean;
  classFit: ClassFitResult;
  service: ServiceConditions;
  serviceProvenance: ServiceProvenanceMap;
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
    sourceFileName,
    hasReportText,
    classFit,
    service,
    serviceProvenance,
    properties,
    screening,
    simulations,
    coupledPairs,
    narrative,
  } = params;

  const summary = buildDeterministicReportSummary({
    materialName,
    classification,
    materialClass,
    useCase,
    sourceFileName: sourceFileName ?? null,
    hasReportText: hasReportText ?? true,
    classFit,
    service,
    serviceProvenance,
    properties,
    screening,
    simulations,
  });

  const includedModes = screening.filter((s) => s.selection.included);
  const excludedModes = screening.filter((s) => !s.selection.included);

  const lines: string[] = [];
  lines.push(`# LimitState Engineering Vulnerability & Failure Report`);
  lines.push(`**Material:** ${materialName} (${classification === 'handbook_benchmark' ? 'Handbook Reference' : 'Speculative Engineering Report'})`);
  lines.push(`**Source Document:** ${summary.sourceDocumentLabel}`);
  lines.push(`**Material Family × Intended Use:** ${MATERIAL_CLASS_LABELS[materialClass]} × ${USE_CASE_LABELS[useCase]}`);
  lines.push(
    `**Data Provenance:** ${summary.verifiedCount} Verified Extracted · ${summary.unverifiedCount} Unverified Extracted · ${summary.assumedCount} Labeled Assumed · ${summary.missingCount} Missing`,
  );
  lines.push(`**Generated:** ${new Date().toISOString()}`);
  lines.push('');

  // Always open with plain-language Executive Summary & Conclusion
  lines.push(`## Executive Summary & Conclusion`);
  lines.push(`**Verdict:** ${summary.headlineVerdict}`);
  lines.push(`- **What Is Known:** ${summary.whatIsKnown}`);
  lines.push(`- **What Is Not Known:** ${summary.whatIsNotKnown}`);
  lines.push(`- **Conclusion:** ${summary.conclusion}`);
  lines.push('');

  if (narrative) {
    lines.push(`## AI Commentary (Grounded in Computed Results)`);
    lines.push(narrative.executiveSummary);
    lines.push('');
    lines.push(`### Dominant Vulnerabilities`);
    lines.push(narrative.dominantVulnerabilities);
    lines.push('');
  }

  lines.push(`## 1. Scope, Test Selection & Service Envelope`);
  lines.push(`- Operating Temperature: ${fmtSvc(service.operatingTempK, 'K', serviceProvenance.operatingTempK)}`);
  lines.push(`- Thermal Transient ΔT: ${fmtSvc(service.deltaTempK, 'K', serviceProvenance.deltaTempK)}`);
  lines.push(`- Applied Structural Stress: ${fmtSvc(service.appliedStressMPa, 'MPa', serviceProvenance.appliedStressMPa)}`);
  lines.push(`- Cyclic Stress Amplitude: ${fmtSvc(service.cyclicStressAmpMPa, 'MPa', serviceProvenance.cyclicStressAmpMPa)}`);
  lines.push(`- Service Exposure: ${fmtSvc(service.serviceHours, 'hr', serviceProvenance.serviceHours)}`);
  lines.push(`- Wall Thickness / Unsupported Span: ${fmtSvc(service.wallThicknessMm, 'mm', serviceProvenance.wallThicknessMm)} / ${fmtSvc(service.unsupportedSpanMm, 'mm', serviceProvenance.unsupportedSpanMm)}`);
  if (useCase === 'impact_protection' || service.impactEnergyJ !== null) {
    lines.push(
      `- EN 1621 Impact Envelope: ${fmtSvc(service.impactEnergyJ, 'J', serviceProvenance.impactEnergyJ)} over ${fmtSvc(service.impactAreaCm2, 'cm²', serviceProvenance.impactAreaCm2)} (${fmtSvc(service.padThicknessMm, 'mm', serviceProvenance.padThicknessMm)} pad), Ceiling ${fmtSvc(service.impactForceLimitKN, 'kN', serviceProvenance.impactForceLimitKN)}, Cold/Hot ${fmtSvc(service.impactTempMinK, 'K', serviceProvenance.impactTempMinK)} – ${fmtSvc(service.impactTempMaxK, 'K', serviceProvenance.impactTempMaxK)}, ${fmtSvc(service.impactRepeatCount, 'hits', serviceProvenance.impactRepeatCount)}`,
    );
  }
  if (service.electricFieldKVmm !== null) lines.push(`- Applied Electric Field: ${fmtSvc(service.electricFieldKVmm, 'kV/mm', serviceProvenance.electricFieldKVmm)}`);
  if (service.neutronDoseDpa !== null) lines.push(`- Accumulated Radiation Dose: ${fmtSvc(service.neutronDoseDpa, 'dpa', serviceProvenance.neutronDoseDpa)}`);
  lines.push('');

  if (summary.hasNoSourceData || !summary.classFitValid) {
    lines.push(`## 2. Required Data & Recommended Laboratory Testing Plan`);
    lines.push(
      summary.hasNoSourceData
        ? `Because **0 material properties were extracted from ${summary.sourceDocumentLabel}**, failure rankings and safety margins are withheld. Supply the following laboratory tests and confirm expected service conditions:`
        : `Because **${classFit.reason ?? 'this material class is unsupported'}**, no failure rankings were generated.`,
    );
    lines.push('');
    if (summary.requiredLabTests.length > 0) {
      lines.push(`| Needed Property | Symbol | Required By | Recommended Lab Test |`);
      lines.push(`| :--- | :--- | :--- | :--- |`);
      for (const req of summary.requiredLabTests) {
        lines.push(`| ${req.label} | ${req.symbol} | ${req.neededByModes.join(', ')} | ${req.testMethod} |`);
      }
      lines.push('');
    }
    if (summary.missingOrUnconfirmedServiceFields.length > 0) {
      lines.push(`### Service Conditions Requiring Confirmation`);
      for (const f of summary.missingOrUnconfirmedServiceFields) {
        lines.push(`- **${f.label}:** ${f.status === 'assumed' ? 'Assumed default (unconfirmed)' : 'Not specified in report'}`);
      }
      lines.push('');
    }
  } else {
    lines.push(`## 2. Selected Failure Mode Screening & Test-to-Failure Results (N = 1,000 Monte Carlo)`);
    lines.push(`| Rank | Mode | Status | Demand / Prediction | Limit / Failure Point | 90% Range (P05 – P95) | Utilization | Inputs |`);
    lines.push(`| ---: | :--- | :--- | ---: | ---: | :--- | ---: | :--- |`);
    includedModes.forEach((sc, idx) => {
      const sim = simulations[sc.modeId];
      const isResponseMode = sc.spec.evaluationKind === 'response_below_limit';
      const demand =
        sc.serviceDemand !== null ? formatEngineeringValue(sc.serviceDemand, sc.spec.stressorUnit) : 'Not specified';
      if (sc.status === 'not_assessed') {
        const gaps = [
          ...(sc.missingServiceFields ?? []).map((k) => SERVICE_FIELD_LABELS[k]),
          ...(sc.unconfirmedServiceFields ?? []).map((k) => `${SERVICE_FIELD_LABELS[k]} (unconfirmed)`),
        ];
        lines.push(`| ${idx + 1} | ${sc.spec.name} | NOT ASSESSED | — | — | Needs service condition: ${gaps.join(', ')} | — | Pending service input |`);
      } else if (!sc.evaluable || !sim.evaluable) {
        lines.push(
          `| ${idx + 1} | ${sc.spec.name} | UNASSESSABLE | ${demand} | — | Missing: ${sc.missingInputKeys.map((k) => PROPERTY_DEF_MAP[k].symbol).join(', ')} | — | Incomplete |`,
        );
      } else if (sc.status === 'inactive') {
        lines.push(
          `| ${idx + 1} | ${sc.spec.name} | INACTIVE | ${demand} | — | ${sc.governingSubMode ?? 'Not activated under current service'} | Inactive | ${sc.usesAssumedInputs ? 'Includes Assumed' : 'Extracted Only'} |`,
        );
      } else if (isResponseMode) {
        const p50 = formatEngineeringValue(sim.medianFailure, sc.spec.stressorUnit);
        const rng = `${formatEngineeringValue(sim.p05Failure)} to ${formatEngineeringValue(sim.p95Failure, sc.spec.stressorUnit)}`;
        const limit = formatEngineeringValue(sim.nominalFailureLimit, sc.spec.stressorUnit);
        const util = `${((sc.utilizationRatio ?? 0) * 100).toFixed(1)}%`;
        lines.push(`| ${idx + 1} | ${sc.spec.name} | ${sc.status.toUpperCase()} | ${p50} (P50) | ≤ ${limit} | ${rng} | ${util} | ${sc.usesAssumedInputs ? 'Includes Assumed' : 'Extracted Only'} |`);
      } else {
        const p50 = formatEngineeringValue(sim.medianFailure, sc.spec.stressorUnit);
        const rng = `${formatEngineeringValue(sim.p05Failure)} to ${formatEngineeringValue(sim.p95Failure, sc.spec.stressorUnit)}`;
        const util = `${((sc.utilizationRatio ?? 0) * 100).toFixed(1)}%`;
        const prov = sc.usesAssumedInputs ? 'Includes Assumed' : 'Extracted Only';
        lines.push(`| ${idx + 1} | ${sc.spec.name} | ${sc.status.toUpperCase()} | ${demand} | ${p50} | ${rng} | ${util} | ${prov} |`);
      }
    });
    lines.push('');

    lines.push(`## 3. Coupled Worst-Pair Stressor Analysis`);
    for (const cp of coupledPairs) {
      if (!cp.evaluable) {
        const gapText =
          cp.missingInputKeys.length > 0
            ? `missing properties: ${cp.missingInputKeys.join(', ')}`
            : `missing/unconfirmed service conditions`;
        lines.push(`- **${cp.title}:** Not assessed (${gapText})`);
      } else if (cp.status === 'inactive') {
        lines.push(`- **${cp.title}:** Inactive under current service envelope.`);
      } else {
        lines.push(`- **${cp.title}** (${cp.status.toUpperCase()}): ${formatCoupledLimitSentence(cp)}`);
      }
    }
    lines.push('');

    lines.push(`## 4. Dominant Uncertainty Sensitivities`);
    for (const sc of includedModes.filter((s) => s.evaluable && s.status !== 'inactive')) {
      const sim = simulations[sc.modeId];
      const top = sim.sensitivities[0];
      if (top) {
        lines.push(
          `- **${sc.spec.shortName}:** Most sensitive to ${top.label} (${top.symbol}, ${top.status}) accounting for ${top.relativeImpactPct.toFixed(0)}% of variance (${formatEngineeringValue(top.failureAtLow)} to ${formatEngineeringValue(top.failureAtHigh, sc.spec.stressorUnit)}).`,
        );
      }
    }
    lines.push('');
  }

  lines.push(`## 5. Extracted Material Properties & Provenance`);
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
          ? 'UNVERIFIED (VALUE/UNIT MISMATCH)'
          : rec.sourceVerified
            ? 'EXTRACTED (VERIFIED)'
            : 'EXTRACTED (UNVERIFIED)'
        : rec.status.toUpperCase();
    const filePrefix = rec.sourceFileName ? `[${rec.sourceFileName.replace(/\|/g, '/')}] ` : '';
    const note =
      rec.status === 'extracted'
        ? `${filePrefix}"${(rec.sourceSentence ?? '').replace(/\|/g, '/')}"${rec.verificationNote ? ` [${rec.verificationNote}]` : ''}`
        : rec.status === 'assumed'
          ? `[ASSUMED] ${rec.assumptionNote ?? ''}`
          : `Missing — Lab test: ${getRecommendedLabTest(def.key)}`;
    lines.push(`| ${def.label} | ${def.symbol} | ${statusLabel} | ${nom} | ${rng} | ${def.canonicalUnit} | ${note} |`);
  }
  lines.push('');

  lines.push(`## 6. Recommended Lab Tests for Missing Inputs & Excluded Modes`);
  if (summary.requiredLabTests.length === 0) {
    lines.push(`- All properties required by the active test battery are populated.`);
  } else {
    for (const req of summary.requiredLabTests) {
      lines.push(`- **${req.label} (${req.symbol})** *(needed by ${req.neededByModes.join(', ')})*: ${req.testMethod}`);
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
