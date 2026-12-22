import {
  checkServiceFieldReadiness,
  classifyUtilization,
  computeImpactPeakForceAtHitN,
  computeImpactPeakForceAtTempKN,
  evaluateModeLimitNumeric,
  evaluateModePoint,
  extractNominalValues,
  FAILURE_MODE_LIBRARY,
  FAILURE_MODE_MAP,
  GAS_CONSTANT_KJ,
  NumericPropertyValues,
} from './failureModes';
import {
  CoupledEnvelopePoint,
  CoupledPairResult,
  FailureModeId,
  FailureSimulationResult,
  HistogramBin,
  MaterialPropertyKey,
  MaterialPropertyMap,
  PROPERTY_DEF_MAP,
  RampPoint,
  ScreeningResult,
  SensitivityBar,
  SERVICE_FIELD_LABELS,
  ServiceConditions,
  ServiceFieldKey,
  ServiceProvenanceMap,
} from './types';

export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function sampleTriangular(min: number, mode: number, max: number, u: number): number {
  if (max <= min) return mode;
  const clampedMode = Math.min(max, Math.max(min, mode));
  const fc = (clampedMode - min) / (max - min);
  if (u < fc) {
    return min + Math.sqrt(u * (max - min) * (clampedMode - min));
  }
  return max - Math.sqrt((1 - u) * (max - min) * (max - clampedMode));
}

export function percentile(sortedValues: ArrayLike<number>, p: number): number {
  if (sortedValues.length === 0) return 0;
  const idx = (p / 100) * (sortedValues.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sortedValues[lo];
  const frac = idx - lo;
  return sortedValues[lo] * (1 - frac) + sortedValues[hi] * frac;
}

export function formatEngineeringValue(val: number, unit?: string): string {
  if (!Number.isFinite(val)) return '—';
  const abs = Math.abs(val);
  let formatted: string;
  if (abs === 0) {
    formatted = '0';
  } else if (abs >= 1000) {
    formatted = val.toFixed(0);
  } else if (abs >= 100) {
    formatted = val.toFixed(1);
  } else if (abs >= 10) {
    formatted = val.toFixed(2);
  } else if (abs >= 0.05) {
    formatted = val.toFixed(3);
  } else if (abs >= 0.001) {
    formatted = Number(val.toPrecision(3)).toString();
  } else {
    formatted = val.toExponential(2);
  }
  return unit && unit !== '—' ? `${formatted} ${unit}` : formatted;
}

export function formatSignedPercent(val: number): string {
  if (!Number.isFinite(val)) return '—';
  if (Math.abs(val) < 0.05) return '0.0%';
  return `${val > 0 ? '+' : ''}${val.toFixed(1)}%`;
}

interface EffectiveBounds {
  nominal: number;
  min: number;
  max: number;
}

interface PrecomputedSampler {
  key: MaterialPropertyKey;
  min: number;
  nominal: number;
  max: number;
  logSpace: boolean;
  logMin: number;
  logNom: number;
  logMax: number;
}

function getEffectiveBounds(
  props: MaterialPropertyMap,
  key: MaterialPropertyKey,
): EffectiveBounds | null {
  const rec = props[key];
  if (!rec || rec.status === 'missing' || rec.value === null) return null;
  const nominal = rec.value;
  const defaultHalfWidth = rec.status === 'assumed' ? 0.25 : 0.05;
  const min =
    rec.min !== null && Number.isFinite(rec.min)
      ? rec.min
      : nominal > 0
        ? nominal * (1 - defaultHalfWidth)
        : nominal * (1 + defaultHalfWidth);
  const max =
    rec.max !== null && Number.isFinite(rec.max)
      ? rec.max
      : nominal > 0
        ? nominal * (1 + defaultHalfWidth)
        : nominal * (1 - defaultHalfWidth);
  return {
    nominal,
    min: Math.min(min, max),
    max: Math.max(min, max),
  };
}

function buildPrecomputedSamplers(
  props: MaterialPropertyMap,
  keys: MaterialPropertyKey[],
): PrecomputedSampler[] {
  const samplers: PrecomputedSampler[] = [];
  for (const key of keys) {
    const b = getEffectiveBounds(props, key);
    if (!b) continue;
    const logSpace =
      (key === 'creep_prefactor' || key === 'oxidation_rate_kp') &&
      b.min > 0 &&
      b.max > 0 &&
      b.nominal > 0;
    samplers.push({
      key,
      min: b.min,
      nominal: b.nominal,
      max: b.max,
      logSpace,
      logMin: logSpace ? Math.log10(b.min) : 0,
      logNom: logSpace ? Math.log10(b.nominal) : 0,
      logMax: logSpace ? Math.log10(b.max) : 0,
    });
  }
  return samplers;
}

function buildHistogram(sortedSamples: ArrayLike<number>, binCount = 18): HistogramBin[] {
  const len = sortedSamples.length;
  if (len === 0) return [];
  const lo = sortedSamples[0];
  const hi = sortedSamples[len - 1];
  const span = Math.max(hi - lo, Math.abs(lo) * 0.02 + 1e-6);
  const width = span / binCount;
  const counts = new Uint32Array(binCount);

  for (let i = 0; i < len; i++) {
    const idx = Math.min(binCount - 1, Math.max(0, Math.floor((sortedSamples[i] - lo) / width)));
    counts[idx]++;
  }

  const bins: HistogramBin[] = new Array(binCount);
  for (let i = 0; i < binCount; i++) {
    const binStart = lo + i * width;
    const binEnd = binStart + width;
    const count = counts[i];
    bins[i] = {
      binStart,
      binEnd,
      midpoint: (binStart + binEnd) * 0.5,
      count,
      frequency: count / len,
    };
  }
  return bins;
}

function makeEmptySimulation(params: {
  modeId: FailureModeId;
  included: boolean;
  usesAssumedInputs: boolean;
  missingInputKeys: MaterialPropertyKey[];
  missingServiceFields?: ServiceFieldKey[];
  unconfirmedServiceFields?: ServiceFieldKey[];
  seed: number;
  summaryHeadline: string;
  governingSubMode?: string;
}): FailureSimulationResult {
  const spec = FAILURE_MODE_MAP[params.modeId];
  return {
    modeId: params.modeId,
    spec,
    evaluationKind: spec.evaluationKind ?? 'capacity_above_demand',
    evaluable: false,
    included: params.included,
    usesAssumedInputs: params.usesAssumedInputs,
    missingInputKeys: params.missingInputKeys,
    missingServiceFields: params.missingServiceFields,
    unconfirmedServiceFields: params.unconfirmedServiceFields,
    sampleCount: 0,
    seed: params.seed,
    serviceDemand: 0,
    nominalFailureLimit: 0,
    medianFailure: 0,
    meanFailure: 0,
    p05Failure: 0,
    p95Failure: 0,
    stdDev: 0,
    probFailureAtService: 0,
    summaryHeadline: params.summaryHeadline,
    rampCurve: [],
    histogram: [],
    sensitivities: [],
    governingSubMode: params.governingSubMode,
  };
}

const MODE_INDEX_MAP = new Map<FailureModeId, number>(
  FAILURE_MODE_LIBRARY.map((m, idx) => [m.id, idx]),
);

export function runModeSimulation(
  modeId: FailureModeId,
  props: MaterialPropertyMap,
  service: ServiceConditions,
  options: {
    sampleCount?: number;
    seed?: number;
    included?: boolean;
    serviceProvenance?: ServiceProvenanceMap;
  } = {},
): FailureSimulationResult {
  const spec = FAILURE_MODE_MAP[modeId];
  const evaluationKind = spec.evaluationKind ?? 'capacity_above_demand';
  const isResponseMode = evaluationKind === 'response_below_limit';
  const sampleCount = options.sampleCount ?? 1000;
  const included = options.included ?? true;
  const seed = options.seed ?? 202604 + (MODE_INDEX_MAP.get(modeId) ?? 0) * 97;

  const missingInputKeys = spec.requiredInputs.filter(
    (k) => props[k].status === 'missing' || props[k].value === null,
  );
  const relevantKeys = [...spec.requiredInputs, ...spec.optionalInputs];
  const usesAssumedInputs = relevantKeys.some((k) => props[k].status === 'assumed');

  if (!included) {
    return makeEmptySimulation({
      modeId,
      included: false,
      usesAssumedInputs,
      missingInputKeys,
      seed,
      summaryHeadline: 'Excluded by Material × Use selection',
    });
  }

  if (missingInputKeys.length > 0) {
    return makeEmptySimulation({
      modeId,
      included: true,
      usesAssumedInputs,
      missingInputKeys,
      seed,
      summaryHeadline: `Unassessable: missing ${missingInputKeys.map((k) => PROPERTY_DEF_MAP[k].symbol).join(', ')}`,
    });
  }

  const svcReadiness = checkServiceFieldReadiness(spec.requiredServiceFields, service, options.serviceProvenance);
  if (svcReadiness.missing.length > 0 || svcReadiness.unconfirmed.length > 0) {
    const missingStr = svcReadiness.missing.map((f) => SERVICE_FIELD_LABELS[f]).join(', ');
    const unconfStr = svcReadiness.unconfirmed.map((f) => SERVICE_FIELD_LABELS[f]).join(', ');
    const parts = [
      missingStr ? `missing ${missingStr}` : '',
      unconfStr ? `unconfirmed assumed ${unconfStr}` : '',
    ].filter(Boolean);
    return makeEmptySimulation({
      modeId,
      included: true,
      usesAssumedInputs,
      missingInputKeys: [],
      missingServiceFields: svcReadiness.missing,
      unconfirmedServiceFields: svcReadiness.unconfirmed,
      seed,
      summaryHeadline: `Not assessed: ${parts.join('; ')}`,
    });
  }

  const nominalVals = extractNominalValues(props);
  const nominalEval = evaluateModePoint(modeId, nominalVals, service);
  if (!nominalEval) {
    return makeEmptySimulation({
      modeId,
      included: true,
      usesAssumedInputs,
      missingInputKeys: [],
      seed,
      summaryHeadline: 'Unassessable due to invalid input bounds.',
    });
  }

  if (nominalEval.inactive || nominalEval.failureLimit === null) {
    return makeEmptySimulation({
      modeId,
      included: true,
      usesAssumedInputs,
      missingInputKeys: [],
      seed,
      summaryHeadline: `Inactive under current service envelope (${nominalEval.governingSubMode ?? 'not activated'})`,
      governingSubMode: nominalEval.governingSubMode,
    });
  }

  // Precompute bounds & log bounds once; reuse single mutable object + typed array in hot loop
  const samplers = buildPrecomputedSamplers(props, relevantKeys);
  const rng = createSeededRng(seed);
  const sampleBuf = new Float64Array(sampleCount);
  const trialVals: NumericPropertyValues = { ...nominalVals };
  let validCount = 0;
  let failuresAtService = 0;
  let sum = 0;

  for (let i = 0; i < sampleCount; i++) {
    for (let j = 0; j < samplers.length; j++) {
      const s = samplers[j];
      if (s.logSpace) {
        const logVal = sampleTriangular(s.logMin, s.logNom, s.logMax, rng());
        trialVals[s.key] = Math.pow(10, logVal);
      } else {
        trialVals[s.key] = sampleTriangular(s.min, s.nominal, s.max, rng());
      }
    }
    const res = evaluateModeLimitNumeric(modeId, trialVals, service);
    if (res && !res.inactive && res.failureLimit !== null && Number.isFinite(res.failureLimit)) {
      const sampledMetric = isResponseMode ? res.serviceDemand : res.failureLimit;
      if (Number.isFinite(sampledMetric) && sampledMetric > 0) {
        sampleBuf[validCount++] = sampledMetric;
        sum += sampledMetric;
        if (res.serviceDemand >= res.failureLimit) {
          failuresAtService++;
        }
      }
    }
  }

  const sorted = validCount === sampleCount ? sampleBuf : sampleBuf.subarray(0, validCount);
  sorted.sort();

  const medianFailure = percentile(sorted, 50);
  const p05Failure = percentile(sorted, 5);
  const p95Failure = percentile(sorted, 95);
  const denom = Math.max(1, validCount);
  const meanFailure = sum / denom;
  let sumSqDiff = 0;
  for (let i = 0; i < validCount; i++) {
    const d = sorted[i] - meanFailure;
    sumSqDiff += d * d;
  }
  const stdDev = Math.sqrt(sumSqDiff / denom);
  const probFailureAtService = failuresAtService / denom;

  // Build ramp curve
  const steps = 48;
  const rampCurve: RampPoint[] = new Array(steps + 1);
  let rampXLabel: string | undefined;
  let rampXUnit: string | undefined;
  let rampYLabel: string | undefined;
  let rampYUnit: string | undefined;
  let rampThresholdY: number | undefined;

  if (isResponseMode) {
    const fAllow = nominalEval.failureLimit;
    rampYLabel = 'Peak Transmitted Force';
    rampYUnit = 'kN';
    rampThresholdY = fAllow;

    // Conservative/optimistic property vectors for P05/P95 transmitted-force envelope
    const lowCapVals: NumericPropertyValues = { ...nominalVals };
    const highCapVals: NumericPropertyValues = { ...nominalVals };
    for (const s of samplers) {
      if (s.key === 'plateau_stress' || s.key === 'densification_strain' || s.key === 'max_service_temp') {
        lowCapVals[s.key] = s.min;
        highCapVals[s.key] = s.max;
      } else if (s.key === 'glass_transition_temp' || s.key === 'compression_set') {
        lowCapVals[s.key] = s.max;
        highCapVals[s.key] = s.min;
      }
    }

    const isRepeat = modeId === 'impact_repeat_hits';
    rampXLabel = isRepeat ? 'Repeat Strikes' : 'Impact Energy';
    rampXUnit = isRepeat ? 'hits' : 'J';
    const maxX = isRepeat
      ? Math.max(12, Math.ceil((service.impactRepeatCount ?? 5) * 2.5))
      : Math.max((service.impactEnergyJ ?? 40) * 1.6, (nominalEval.criticalEnergyJ ?? 40) * 1.45, 60);

    for (let s = 0; s <= steps; s++) {
      if (!isRepeat && s === 0) {
        rampCurve[0] = { stressor: 0, damageIndex: 0, damageP05: 0, damageP95: 0 };
        continue;
      }
      const xVal = isRepeat ? 1 + ((maxX - 1) * s) / steps : Math.max(0.5, (maxX * s) / steps);
      const sweptService: ServiceConditions = isRepeat
        ? { ...service, impactRepeatCount: xVal }
        : { ...service, impactEnergyJ: xVal };
      const nomY = evaluateModeLimitNumeric(modeId, nominalVals, sweptService)?.serviceDemand ?? 0;
      const aY = evaluateModeLimitNumeric(modeId, lowCapVals, sweptService)?.serviceDemand ?? nomY;
      const bY = evaluateModeLimitNumeric(modeId, highCapVals, sweptService)?.serviceDemand ?? nomY;
      rampCurve[s] = {
        stressor: xVal,
        damageIndex: nomY,
        damageP05: Math.min(nomY, aY, bY),
        damageP95: Math.max(nomY, aY, bY),
      };
    }
  } else {
    rampXLabel = spec.stressorName;
    rampXUnit = spec.stressorUnit;
    rampYLabel = 'Damage Index (Demand / Limit)';
    rampYUnit = '×';
    rampThresholdY = 1.0;

    const maxStressor = Math.max(
      p95Failure * 1.45,
      nominalEval.serviceDemand * 1.35,
      nominalEval.failureLimit * 1.5,
    );
    for (let s = 0; s <= steps; s++) {
      const stressor = (maxStressor * s) / steps;
      rampCurve[s] = {
        stressor,
        damageIndex: medianFailure > 0 ? stressor / medianFailure : 0,
        damageP05: p95Failure > 0 ? stressor / p95Failure : 0,
        damageP95: p05Failure > 0 ? stressor / p05Failure : 0,
      };
    }
  }

  // OAT sensitivity sweep using zero-allocation numeric evaluator
  const oatVals: NumericPropertyValues = { ...nominalVals };
  const rawSensitivities: Omit<SensitivityBar, 'relativeImpactPct'>[] = [];
  for (const s of samplers) {
    if (s.max === s.min) continue;
    const saved = oatVals[s.key];
    oatVals[s.key] = s.min;
    const evalLow = evaluateModeLimitNumeric(modeId, oatVals, service);
    oatVals[s.key] = s.max;
    const evalHigh = evaluateModeLimitNumeric(modeId, oatVals, service);
    oatVals[s.key] = saved;

    if (!evalLow || !evalHigh || evalLow.inactive || evalHigh.inactive) continue;
    const lowMetric = isResponseMode ? evalLow.serviceDemand : evalLow.failureLimit;
    const highMetric = isResponseMode ? evalHigh.serviceDemand : evalHigh.failureLimit;
    if (lowMetric === null || highMetric === null) continue;
    const swing = Math.abs(highMetric - lowMetric);
    if (swing > 1e-9) {
      rawSensitivities.push({
        propertyKey: s.key,
        label: PROPERTY_DEF_MAP[s.key].label,
        symbol: PROPERTY_DEF_MAP[s.key].symbol,
        status: props[s.key].status,
        failureAtLow: lowMetric,
        failureAtHigh: highMetric,
        swingMagnitude: swing,
      });
    }
  }

  const totalSwingSq = rawSensitivities.reduce((acc, s) => acc + s.swingMagnitude * s.swingMagnitude, 0);
  const sensitivities: SensitivityBar[] = rawSensitivities
    .map((s) => ({
      ...s,
      relativeImpactPct:
        totalSwingSq > 0 ? ((s.swingMagnitude * s.swingMagnitude) / totalSwingSq) * 100 : 0,
    }))
    .sort((a, b) => b.swingMagnitude - a.swingMagnitude);

  const unit = spec.stressorUnit;
  const summaryHeadline = isResponseMode
    ? `Transmits ${formatEngineeringValue(medianFailure, unit)} (90% range ${formatEngineeringValue(p05Failure)} to ${formatEngineeringValue(p95Failure, unit)}) vs ${formatEngineeringValue(nominalEval.failureLimit, unit)} EN 1621 limit${nominalEval.criticalEnergyJ !== undefined ? ` · E_crit ≈ ${nominalEval.criticalEnergyJ.toFixed(1)} J` : ''}`
    : `Fails at ${formatEngineeringValue(medianFailure, unit)}, 90% range ${formatEngineeringValue(p05Failure)} to ${formatEngineeringValue(p95Failure, unit)}`;

  return {
    modeId,
    spec,
    evaluationKind,
    evaluable: true,
    included: true,
    usesAssumedInputs,
    missingInputKeys: [],
    sampleCount: validCount,
    seed,
    serviceDemand: nominalEval.serviceDemand,
    nominalFailureLimit: nominalEval.failureLimit,
    medianFailure,
    meanFailure,
    p05Failure,
    p95Failure,
    stdDev,
    probFailureAtService,
    criticalEnergyJ: nominalEval.criticalEnergyJ,
    rampXLabel,
    rampXUnit,
    rampYLabel,
    rampYUnit,
    rampThresholdY,
    summaryHeadline,
    rampCurve,
    histogram: buildHistogram(sorted, 18),
    sensitivities,
    governingSubMode: nominalEval.governingSubMode,
  };
}

export function runAllSimulations(
  props: MaterialPropertyMap,
  service: ServiceConditions,
  screening?: ScreeningResult[],
  sampleCount = 1000,
  serviceProvenance?: ServiceProvenanceMap,
): Record<FailureModeId, FailureSimulationResult> {
  const includedMap = new Map<FailureModeId, boolean>(
    (screening ?? []).map((s) => [s.modeId, s.selection.included]),
  );
  const out = {} as Record<FailureModeId, FailureSimulationResult>;
  for (const spec of FAILURE_MODE_LIBRARY) {
    const included = includedMap.has(spec.id) ? includedMap.get(spec.id)! : true;
    out[spec.id] = runModeSimulation(spec.id, props, service, {
      sampleCount,
      included,
      serviceProvenance,
    });
  }
  return out;
}

interface CoupledMeta {
  id: CoupledPairResult['id'];
  title: string;
  subtitle: string;
  xLabel: string;
  xUnit: string;
  yLabel: string;
  yUnit: string;
  limitDirection?: 'below_curve' | 'below_ceiling';
  ceilingY?: number;
  equationNote: string;
}

function makeIncompletePair(
  meta: CoupledMeta,
  status: 'unassessable' | 'not_assessed',
  missingInputKeys: MaterialPropertyKey[],
  usesAssumedInputs: boolean,
  operatingPoint: { x: number; y: number },
  xMax: number,
  yMax: number,
  missingServiceFields?: ServiceFieldKey[],
  unconfirmedServiceFields?: ServiceFieldKey[],
): CoupledPairResult {
  return {
    ...meta,
    evaluable: false,
    missingInputKeys,
    missingServiceFields,
    unconfirmedServiceFields,
    usesAssumedInputs,
    operatingPoint,
    xMax,
    yMax,
    envelope: [],
    coupledUtilizationAtService: null,
    coupledSafetyMarginPct: null,
    limitAtOperatingX: null,
    status,
  };
}

function sampleEnvelope(
  xMin: number,
  xMax: number,
  steps: number,
  evalPoint: (x: number) => { nom: number; cons: number; opt: number; mech: string },
): CoupledEnvelopePoint[] {
  const envelope: CoupledEnvelopePoint[] = new Array(steps + 1);
  for (let i = 0; i <= steps; i++) {
    const x = xMin + ((xMax - xMin) * i) / steps;
    const pt = evalPoint(x);
    envelope[i] = {
      x,
      yNominal: pt.nom,
      yConservative: Math.min(pt.cons, pt.nom),
      yOptimistic: Math.max(pt.opt, pt.nom),
      governingMechanism: pt.mech,
    };
  }
  return envelope;
}

function buildCoupledPair(params: {
  meta: CoupledMeta;
  props: MaterialPropertyMap;
  service: ServiceConditions;
  serviceProvenance?: ServiceProvenanceMap;
  requiredProps: MaterialPropertyKey[];
  assumedCheckProps: MaterialPropertyKey[];
  requiredServiceFields: ServiceFieldKey[];
  fallbackPoint: { x: number; y: number };
  fallbackXMax: number;
  fallbackYMax: number;
  compute: () => {
    operatingPoint: { x: number; y: number };
    xMax: number;
    yMax: number;
    envelope: CoupledEnvelopePoint[];
    limitAtOperatingX: number;
    utilization: number;
    safetyMarginPct: number;
    inactive?: boolean;
    ceilingY?: number;
  };
}): CoupledPairResult {
  const {
    meta,
    props,
    service,
    serviceProvenance,
    requiredProps,
    assumedCheckProps,
    requiredServiceFields,
    fallbackPoint,
    fallbackXMax,
    fallbackYMax,
    compute,
  } = params;

  const missing = requiredProps.filter((k) => props[k].status === 'missing' || props[k].value === null);
  const usesAssumed = assumedCheckProps.some((k) => props[k].status === 'assumed');
  const svcReady = checkServiceFieldReadiness(requiredServiceFields, service, serviceProvenance);

  if (missing.length > 0) {
    return makeIncompletePair(meta, 'unassessable', missing, usesAssumed, fallbackPoint, fallbackXMax, fallbackYMax);
  }
  if (svcReady.missing.length > 0 || svcReady.unconfirmed.length > 0) {
    return makeIncompletePair(
      meta,
      'not_assessed',
      [],
      usesAssumed,
      fallbackPoint,
      fallbackXMax,
      fallbackYMax,
      svcReady.missing,
      svcReady.unconfirmed,
    );
  }

  const res = compute();
  const inactive = res.inactive ?? false;
  return {
    ...meta,
    ...(res.ceilingY !== undefined ? { ceilingY: res.ceilingY } : {}),
    evaluable: true,
    missingInputKeys: [],
    usesAssumedInputs: usesAssumed,
    operatingPoint: res.operatingPoint,
    xMax: res.xMax,
    yMax: res.yMax,
    envelope: res.envelope,
    coupledUtilizationAtService: inactive ? null : res.utilization,
    coupledSafetyMarginPct: inactive ? null : res.safetyMarginPct,
    limitAtOperatingX: res.limitAtOperatingX,
    status: classifyUtilization(inactive ? 0 : res.utilization, inactive),
  };
}

/**
 * Stage 3B: Adaptive Coupled Worst-Pair Stressor Envelopes.
 * Selects coupled pairs relevant to the active test battery and requires confirmed service conditions.
 */
export function runCoupledPairAnalysis(
  props: MaterialPropertyMap,
  service: ServiceConditions,
  screening?: ScreeningResult[],
  serviceProvenance?: ServiceProvenanceMap,
): CoupledPairResult[] {
  const nominal = extractNominalValues(props);
  const includedSet = new Set<FailureModeId>(
    screening ? screening.filter((s) => s.selection.included).map((s) => s.modeId) : FAILURE_MODE_LIBRARY.map((m) => m.id),
  );
  const pairs: CoupledPairResult[] = [];

  // 1. Heat + Mechanical Load
  if (
    includedSet.has('yield_fracture') ||
    includedSet.has('creep') ||
    (includedSet.has('overheating') && !includedSet.has('impact_energy'))
  ) {
    const creepAvailable =
      includedSet.has('creep') &&
      props.creep_activation_energy.status !== 'missing' &&
      props.creep_exponent.status !== 'missing' &&
      props.creep_prefactor.status !== 'missing';

    pairs.push(
      buildCoupledPair({
        meta: {
          id: 'heat_load',
          title: 'Coupled Heat + Mechanical Load',
          subtitle: creepAvailable
            ? 'Combines thermal yield softening, LEFM fracture, and Norton-Arrhenius creep'
            : 'Combines thermal yield softening, LEFM fracture, and overheating ceiling',
          xLabel: 'Operating Temperature',
          xUnit: 'K',
          yLabel: 'Allowable Stress',
          yUnit: 'MPa',
          limitDirection: 'below_curve',
          equationNote: creepAvailable
            ? 'σ_lim(T) = min( σ_y(T), σ_frac, σ_creep(T, t_s) ) for T ≤ T_fail'
            : 'σ_lim(T) = min( σ_y(T), σ_frac ) for T ≤ T_fail',
        },
        props,
        service,
        serviceProvenance,
        requiredProps: ['melting_point', 'yield_strength'],
        assumedCheckProps: [
          'melting_point',
          'max_service_temp',
          'yield_strength',
          'fracture_toughness',
          'creep_activation_energy',
          'creep_exponent',
          'creep_prefactor',
        ],
        requiredServiceFields: creepAvailable
          ? ['operatingTempK', 'appliedStressMPa', 'serviceHours']
          : ['operatingTempK', 'appliedStressMPa'],
        fallbackPoint: { x: service.operatingTempK ?? 0, y: service.appliedStressMPa ?? 0 },
        fallbackXMax: 2000,
        fallbackYMax: 1000,
        compute: () => {
          const opT = service.operatingTempK!;
          const opStress = service.appliedStressMPa!;
          const tm = nominal.melting_point!;
          const sy0 = nominal.yield_strength!;
          const tMaxCeil =
            nominal.max_service_temp !== undefined ? Math.min(nominal.max_service_temp, 0.85 * tm) : 0.75 * tm;
          const kic = nominal.fracture_toughness;
          const a0m = Math.max(1e-6, (service.initialFlawMm ?? 0.5) * 1e-3);
          const Y = service.geometryFactorY ?? 1.12;
          const sigmaFracNom =
            kic !== undefined && service.initialFlawMm !== null && service.geometryFactorY !== null
              ? kic / (Y * Math.sqrt(Math.PI * a0m))
              : Infinity;
          const syBounds = getEffectiveBounds(props, 'yield_strength')!;
          const tmBounds = getEffectiveBounds(props, 'melting_point')!;
          const ts = Math.max(1, service.serviceHours ?? 8760) * 3600;

          const evalStressAtT = (T: number, syBase: number, tmVal: number, kicScale: number, creepScale: number) => {
            const tCeil =
              nominal.max_service_temp !== undefined
                ? Math.min(nominal.max_service_temp * (tmVal / tm), 0.85 * tmVal)
                : 0.75 * tmVal;
            if (T >= tCeil) return { val: 0, mech: 'Overheating ceiling' };
            const h = Math.max(0, T / tmVal);
            let best = syBase * Math.max(0.08, 1 - 0.72 * Math.pow(h, 1.8));
            let mech = 'Thermal yield softening';
            const sf = sigmaFracNom * kicScale;
            if (sf < best) {
              best = sf;
              mech = 'LEFM brittle fracture';
            }
            if (creepAvailable && h >= 0.35) {
              const arrh = Math.exp(-nominal.creep_activation_energy! / (GAS_CONSTANT_KJ * T));
              const sigmaCreep = Math.pow(
                0.01 / Math.max(1e-300, nominal.creep_prefactor! * creepScale * ts * arrh),
                1 / nominal.creep_exponent!,
              );
              if (sigmaCreep < best) {
                best = sigmaCreep;
                mech = 'Power-law creep (1% strain)';
              }
            }
            return { val: best, mech };
          };

          const xMax = Math.max(tMaxCeil * 1.15, opT * 1.2);
          const envelope = sampleEnvelope(300, xMax, 40, (T) => {
            const nomPt = evalStressAtT(T, sy0, tm, 1.0, 1.0);
            const consPt = evalStressAtT(T, syBounds.min, tmBounds.min, 0.85, 2.2);
            const optPt = evalStressAtT(T, syBounds.max, tmBounds.max, 1.15, 0.45);
            return { nom: nomPt.val, cons: consPt.val, opt: optPt.val, mech: nomPt.mech };
          });
          const opLimit = evalStressAtT(opT, sy0, tm, 1.0, 1.0).val;
          return {
            operatingPoint: { x: opT, y: opStress },
            xMax,
            yMax: Math.max(...envelope.map((e) => e.yOptimistic), opStress * 1.25, 100),
            envelope,
            limitAtOperatingX: opLimit,
            utilization: opLimit > 0 ? opStress / opLimit : 9.99,
            safetyMarginPct: opLimit > 0 ? ((opLimit - opStress) / opLimit) * 100 : -100,
          };
        },
      }),
    );
  }

  // 2. Thermal Shock + Mechanical Stress Superposition
  if (includedSet.has('thermal_shock') || includedSet.has('thermal_expansion_mismatch')) {
    const req: MaterialPropertyKey[] = ['yield_strength', 'youngs_modulus', 'poissons_ratio', 'thermal_expansion'];
    pairs.push(
      buildCoupledPair({
        meta: {
          id: 'shock_stress',
          title: 'Coupled Thermal Shock + Applied Stress',
          subtitle: 'Superposition of rapid quench thermal stress and mechanical tension',
          xLabel: 'Thermal Transient ΔT',
          xUnit: 'K',
          yLabel: 'Allowable Mechanical Stress',
          yUnit: 'MPa',
          limitDirection: 'below_curve',
          equationNote: 'σ_mech + E·α·ΔT / (1 − ν) ≤ min(σ_y, σ_frac)',
        },
        props,
        service,
        serviceProvenance,
        requiredProps: req,
        assumedCheckProps: [...req, 'fracture_toughness'],
        requiredServiceFields: ['deltaTempK', 'appliedStressMPa'],
        fallbackPoint: { x: service.deltaTempK ?? 0, y: service.appliedStressMPa ?? 0 },
        fallbackXMax: 500,
        fallbackYMax: 1000,
        compute: () => {
          const opDT = service.deltaTempK!;
          const opStress = service.appliedStressMPa!;
          const sy = nominal.yield_strength!;
          const nu = nominal.poissons_ratio!;
          const kic = nominal.fracture_toughness;
          const a0m = Math.max(1e-6, (service.initialFlawMm ?? 0.5) * 1e-3);
          const sigmaCrit =
            kic !== undefined && service.initialFlawMm !== null && service.geometryFactorY !== null
              ? Math.min(sy, kic / (service.geometryFactorY * Math.sqrt(Math.PI * a0m)))
              : sy;
          const slope = (nominal.youngs_modulus! * nominal.thermal_expansion! * 1e-3) / (1 - nu);
          const syB = getEffectiveBounds(props, 'yield_strength')!;
          const eB = getEffectiveBounds(props, 'youngs_modulus')!;
          const aB = getEffectiveBounds(props, 'thermal_expansion')!;
          const slopeCons = (eB.max * aB.max * 1e-3) / (1 - nu);
          const slopeOpt = (eB.min * aB.min * 1e-3) / (1 - nu);
          const critCons = Math.min(sigmaCrit, syB.min);
          const critOpt = Math.max(sigmaCrit, syB.max);
          const xMax = Math.max((sigmaCrit / slope) * 1.2, opDT * 1.3, 50);
          const envelope = sampleEnvelope(0, xMax, 32, (dt) => ({
            nom: Math.max(0, sigmaCrit - slope * dt),
            cons: Math.max(0, critCons - slopeCons * dt),
            opt: Math.max(0, critOpt - slopeOpt * dt),
            mech: 'Thermo-mechanical superposition',
          }));
          const thermalStressAtOp = slope * opDT;
          const totalStress = opStress + thermalStressAtOp;
          return {
            operatingPoint: { x: opDT, y: opStress },
            xMax,
            yMax: Math.max(critOpt * 1.15, opStress * 1.25),
            envelope,
            limitAtOperatingX: Math.max(0, sigmaCrit - thermalStressAtOp),
            utilization: sigmaCrit > 0 ? totalStress / sigmaCrit : 9.99,
            safetyMarginPct: sigmaCrit > 0 ? ((sigmaCrit - totalStress) / sigmaCrit) * 100 : -100,
          };
        },
      }),
    );
  }

  // 3. Heat + Dielectric Breakdown
  if (includedSet.has('dielectric_breakdown')) {
    pairs.push(
      buildCoupledPair({
        meta: {
          id: 'heat_dielectric',
          title: 'Coupled Heat + Electric Field Breakdown',
          subtitle: 'Thermal runaway derating of dielectric breakdown field across temperature',
          xLabel: 'Operating Temperature',
          xUnit: 'K',
          yLabel: 'Allowable Electric Field',
          yUnit: 'kV/mm',
          limitDirection: 'below_curve',
          equationNote: 'E_lim(T) = E_bd · (1/t_wall)^0.25 · f_T(T / T_max)',
        },
        props,
        service,
        serviceProvenance,
        requiredProps: ['dielectric_strength', 'melting_point'],
        assumedCheckProps: ['dielectric_strength', 'max_service_temp', 'melting_point'],
        requiredServiceFields: ['operatingTempK', 'electricFieldKVmm', 'wallThicknessMm'],
        fallbackPoint: { x: service.operatingTempK ?? 0, y: service.electricFieldKVmm ?? 0 },
        fallbackXMax: 1200,
        fallbackYMax: 30,
        compute: () => {
          const opT = service.operatingTempK!;
          const opField = service.electricFieldKVmm!;
          const ebd = nominal.dielectric_strength!;
          const tmax = nominal.max_service_temp ?? 0.75 * nominal.melting_point!;
          const ebdB = getEffectiveBounds(props, 'dielectric_strength')!;
          const tScale = Math.pow(1 / Math.max(0.05, service.wallThicknessMm!), 0.25);
          const evalE = (T: number, eVal: number): number => {
            if (T >= tmax) return 0;
            const r = T / tmax;
            return eVal * tScale * (r > 0.65 ? Math.max(0.4, 1 - 1.2 * (r - 0.65)) : 1.0);
          };
          const xMax = Math.max(tmax * 1.15, opT * 1.2);
          const envelope = sampleEnvelope(300, xMax, 32, (T) => ({
            nom: evalE(T, ebd),
            cons: evalE(T, ebdB.min),
            opt: evalE(T, ebdB.max),
            mech: 'Thermal-dielectric derating',
          }));
          const opLimit = evalE(opT, ebd);
          return {
            operatingPoint: { x: opT, y: opField },
            xMax,
            yMax: Math.max(...envelope.map((e) => e.yOptimistic), opField * 1.3, 10),
            envelope,
            limitAtOperatingX: opLimit,
            utilization: opLimit > 0 ? opField / opLimit : 9.99,
            safetyMarginPct: opLimit > 0 ? ((opLimit - opField) / opLimit) * 100 : -100,
          };
        },
      }),
    );
  }

  // 4. Radiation Dose + Fracture Load
  if (includedSet.has('radiation_damage')) {
    const req: MaterialPropertyKey[] = ['dpa_swelling_threshold', 'fracture_toughness', 'yield_strength'];
    pairs.push(
      buildCoupledPair({
        meta: {
          id: 'radiation_fracture',
          title: 'Coupled Radiation Dose + Fracture Load',
          subtitle: 'Irradiation hardening & toughness degradation vs. structural stress',
          xLabel: 'Neutron Dose',
          xUnit: 'dpa',
          yLabel: 'Allowable Stress',
          yUnit: 'MPa',
          limitDirection: 'below_curve',
          equationNote: 'σ_lim(dpa) = min(σ_y, K_Ic(dpa) / (Y√(πa_0)))   with K_Ic exponential decay',
        },
        props,
        service,
        serviceProvenance,
        requiredProps: req,
        assumedCheckProps: req,
        requiredServiceFields: ['neutronDoseDpa', 'appliedStressMPa', 'initialFlawMm', 'geometryFactorY'],
        fallbackPoint: { x: service.neutronDoseDpa ?? 0, y: service.appliedStressMPa ?? 0 },
        fallbackXMax: 20,
        fallbackYMax: 1000,
        compute: () => {
          const opDpa = service.neutronDoseDpa!;
          const opStress = service.appliedStressMPa!;
          const dpaCrit = nominal.dpa_swelling_threshold!;
          const kic0 = nominal.fracture_toughness!;
          const sy = nominal.yield_strength!;
          const geomDenom =
            service.geometryFactorY! * Math.sqrt(Math.PI * Math.max(1e-6, service.initialFlawMm! * 1e-3));
          const dpaB = getEffectiveBounds(props, 'dpa_swelling_threshold')!;
          const kicB = getEffectiveBounds(props, 'fracture_toughness')!;
          const syB = getEffectiveBounds(props, 'yield_strength')!;
          const evalRad = (dpa: number, k0: number, dc: number, yLim: number): number =>
            dpa > dc * 1.4 ? 0 : Math.min(yLim, (k0 * Math.max(0.25, Math.exp(-0.7 * (dpa / dc)))) / geomDenom);
          const xMax = Math.max(dpaCrit * 1.5, opDpa * 1.3, 5);
          const envelope = sampleEnvelope(0, xMax, 32, (dpa) => ({
            nom: evalRad(dpa, kic0, dpaCrit, sy),
            cons: evalRad(dpa, kicB.min, dpaB.min, syB.min),
            opt: evalRad(dpa, kicB.max, dpaB.max, syB.max),
            mech: 'Irradiated LEFM / yield envelope',
          }));
          const opLimit = evalRad(opDpa, kic0, dpaCrit, sy);
          return {
            operatingPoint: { x: opDpa, y: opStress },
            xMax,
            yMax: Math.max(...envelope.map((e) => e.yOptimistic), opStress * 1.25, 100),
            envelope,
            limitAtOperatingX: opLimit,
            utilization: opLimit > 0 ? opStress / opLimit : 9.99,
            safetyMarginPct: opLimit > 0 ? ((opLimit - opStress) / opLimit) * 100 : -100,
            inactive: opDpa <= 0,
          };
        },
      }),
    );
  }

  // 5. Coupled Temperature × EN 1621 Peak Transmitted Force (kN)
  if (includedSet.has('impact_thermal_window') || includedSet.has('impact_energy')) {
    const req: MaterialPropertyKey[] = [
      'plateau_stress',
      'densification_strain',
      'glass_transition_temp',
      'max_service_temp',
    ];
    const fAllow = service.impactForceLimitKN ?? 20;
    pairs.push(
      buildCoupledPair({
        meta: {
          id: 'impact_temp_energy',
          title: 'Coupled Temperature × EN 1621 Transmitted Force',
          subtitle: 'Peak transmitted force (kN) across cold glassy stiffening (T_g) and hot softening (T_max)',
          xLabel: 'Impact Temperature',
          xUnit: 'K',
          yLabel: 'Peak Transmitted Force',
          yUnit: 'kN',
          limitDirection: 'below_ceiling',
          ceilingY: fAllow,
          equationNote: `F_peak(T) ≤ ${fAllow} kN EN 1621 ceiling (lower is safer)`,
        },
        props,
        service,
        serviceProvenance,
        requiredProps: req,
        assumedCheckProps: [...req, 'youngs_modulus'],
        requiredServiceFields: [
          'impactEnergyJ',
          'impactAreaCm2',
          'padThicknessMm',
          'impactTempMinK',
          'impactTempMaxK',
          'impactForceLimitKN',
        ],
        fallbackPoint: { x: service.impactTempMinK ?? 253, y: 0 },
        fallbackXMax: 400,
        fallbackYMax: 45,
        compute: () => {
          const spl = nominal.plateau_stress!;
          const epsD = nominal.densification_strain!;
          const tg = nominal.glass_transition_temp!;
          const tmax = nominal.max_service_temp!;
          const energyJ = service.impactEnergyJ!;
          const tMin = service.impactTempMinK!;
          const tMax = service.impactTempMaxK!;
          const forceLimit = service.impactForceLimitKN!;
          const splB = getEffectiveBounds(props, 'plateau_stress')!;
          const epsB = getEffectiveBounds(props, 'densification_strain')!;
          const tgB = getEffectiveBounds(props, 'glass_transition_temp')!;
          const tmaxB = getEffectiveBounds(props, 'max_service_temp')!;

          const evalForceAtT = (T: number, sVal: number, eVal: number, tgVal: number, tmVal: number) =>
            computeImpactPeakForceAtTempKN({
              tempK: T,
              plateauStressMPa: sVal,
              densificationStrain: eVal,
              youngsModulusGPa: nominal.youngs_modulus,
              tgK: tgVal,
              tMaxK: tmVal,
              impactAreaCm2: service.impactAreaCm2!,
              padThicknessMm: service.padThicknessMm!,
              impactEnergyJ: energyJ,
            });

          const xMin = Math.max(180, Math.min(tg - 25, tMin - 15));
          const xMax = Math.max(tmax + 15, tMax + 15);
          const envelope = sampleEnvelope(xMin, xMax, 40, (T) => {
            const nomPt = evalForceAtT(T, spl, epsD, tg, tmax);
            const worstPt = evalForceAtT(T, splB.min, epsB.min, tgB.max, tmaxB.min);
            const bestPt = evalForceAtT(T, splB.max, epsB.max, tgB.min, tmaxB.max);
            const mech =
              nomPt.regime === 'cold_glassy'
                ? 'Cold glassy stiffening'
                : nomPt.regime === 'hot_softened'
                  ? 'Hot thermal softening'
                  : 'Rubbery plateau attenuation';
            return {
              nom: nomPt.peakForceKN,
              cons: Math.min(nomPt.peakForceKN, bestPt.peakForceKN, worstPt.peakForceKN),
              opt: Math.max(nomPt.peakForceKN, bestPt.peakForceKN, worstPt.peakForceKN),
              mech,
            };
          });

          const coldF = evalForceAtT(tMin, spl, epsD, tg, tmax).peakForceKN;
          const hotF = evalForceAtT(tMax, spl, epsD, tg, tmax).peakForceKN;
          const opY = Math.max(coldF, hotF);
          return {
            ceilingY: forceLimit,
            operatingPoint: { x: coldF >= hotF ? tMin : tMax, y: opY },
            xMax,
            yMax: Math.max(...envelope.map((e) => e.yOptimistic), forceLimit * 1.4, opY * 1.2, 25),
            envelope,
            limitAtOperatingX: forceLimit,
            utilization: opY / forceLimit,
            safetyMarginPct: ((forceLimit - opY) / forceLimit) * 100,
            inactive: energyJ <= 0,
          };
        },
      }),
    );
  }

  // 6. Coupled Repeat Strikes × EN 1621 Peak Transmitted Force (kN)
  if (includedSet.has('impact_repeat_hits')) {
    const req: MaterialPropertyKey[] = ['plateau_stress', 'densification_strain', 'compression_set'];
    const fAllow = service.impactForceLimitKN ?? 20;
    pairs.push(
      buildCoupledPair({
        meta: {
          id: 'impact_repeat_energy',
          title: 'Coupled Repeat Strikes × EN 1621 Transmitted Force',
          subtitle: 'Strike-by-strike peak transmitted force (kN) rise due to permanent compression set',
          xLabel: 'Cumulative Strikes',
          xUnit: 'hits',
          yLabel: 'Peak Transmitted Force',
          yUnit: 'kN',
          limitDirection: 'below_ceiling',
          ceilingY: fAllow,
          equationNote: `F_peak(N) ≤ ${fAllow} kN EN 1621 ceiling across repeated strikes (lower is safer)`,
        },
        props,
        service,
        serviceProvenance,
        requiredProps: req,
        assumedCheckProps: [...req, 'youngs_modulus'],
        requiredServiceFields: [
          'impactEnergyJ',
          'impactAreaCm2',
          'padThicknessMm',
          'impactRepeatCount',
          'impactForceLimitKN',
        ],
        fallbackPoint: { x: service.impactRepeatCount ?? 5, y: 0 },
        fallbackXMax: 15,
        fallbackYMax: 45,
        compute: () => {
          const spl = nominal.plateau_stress!;
          const epsD = nominal.densification_strain!;
          const cs = nominal.compression_set!;
          const energyJ = service.impactEnergyJ!;
          const hitsTarget = service.impactRepeatCount!;
          const forceLimit = service.impactForceLimitKN!;
          const splB = getEffectiveBounds(props, 'plateau_stress')!;
          const epsB = getEffectiveBounds(props, 'densification_strain')!;
          const csB = getEffectiveBounds(props, 'compression_set')!;

          const evalHit = (hits: number, sVal: number, eVal: number, csVal: number) =>
            computeImpactPeakForceAtHitN({
              hitNumber: hits,
              plateauStressMPa: sVal,
              densificationStrain: eVal,
              youngsModulusGPa: nominal.youngs_modulus,
              compressionSetPct: csVal,
              impactAreaCm2: service.impactAreaCm2!,
              padThicknessMm: service.padThicknessMm!,
              impactEnergyJ: energyJ,
            }).peakForceKN;

          const xMax = Math.max(12, Math.ceil(hitsTarget * 2.5));
          const envelope = sampleEnvelope(1, xMax, 28, (hits) => {
            const nom = evalHit(hits, spl, epsD, cs);
            const worst = evalHit(hits, splB.min, epsB.min, csB.max);
            const best = evalHit(hits, splB.max, epsB.max, csB.min);
            return { nom, cons: Math.min(nom, best, worst), opt: Math.max(nom, best, worst), mech: 'Multi-hit compression-set rise' };
          });

          const opY = evalHit(hitsTarget, spl, epsD, cs);
          return {
            ceilingY: forceLimit,
            operatingPoint: { x: hitsTarget, y: opY },
            xMax,
            yMax: Math.max(...envelope.map((e) => e.yOptimistic), forceLimit * 1.4, opY * 1.2, 25),
            envelope,
            limitAtOperatingX: forceLimit,
            utilization: opY / forceLimit,
            safetyMarginPct: ((forceLimit - opY) / forceLimit) * 100,
            inactive: energyJ <= 0 || hitsTarget <= 0,
          };
        },
      }),
    );
  }

  return pairs;
}
