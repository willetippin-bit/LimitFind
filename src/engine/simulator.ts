import {
  classifyUtilization,
  computeColdImpactRetention,
  computeHotImpactRetention,
  computeImpactEnergyBase,
  computeRepeatHitCapacityAtN,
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
  ServiceConditions,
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
  seed: number;
  summaryHeadline: string;
}): FailureSimulationResult {
  return {
    modeId: params.modeId,
    spec: FAILURE_MODE_MAP[params.modeId],
    evaluable: false,
    included: params.included,
    usesAssumedInputs: params.usesAssumedInputs,
    missingInputKeys: params.missingInputKeys,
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
  };
}

export function runModeSimulation(
  modeId: FailureModeId,
  props: MaterialPropertyMap,
  service: ServiceConditions,
  options: { sampleCount?: number; seed?: number; included?: boolean } = {},
): FailureSimulationResult {
  const spec = FAILURE_MODE_MAP[modeId];
  const sampleCount = options.sampleCount ?? 1000;
  const included = options.included ?? true;
  const seed = options.seed ?? 202604 + FAILURE_MODE_LIBRARY.findIndex((m) => m.id === modeId) * 97;

  const missingInputKeys = spec.requiredInputs.filter(
    (k) => props[k].status === 'missing' || props[k].value === null,
  );
  const relevantKeys = [...spec.requiredInputs, ...spec.optionalInputs];
  const usesAssumedInputs = relevantKeys.some((k) => props[k].status === 'assumed');

  if (!included || missingInputKeys.length > 0) {
    return makeEmptySimulation({
      modeId,
      included,
      usesAssumedInputs,
      missingInputKeys,
      seed,
      summaryHeadline: !included
        ? 'Excluded by Material × Use selection'
        : `Unassessable: missing ${missingInputKeys.map((k) => PROPERTY_DEF_MAP[k].symbol).join(', ')}`,
    });
  }

  const nominalVals = extractNominalValues(props);
  const nominalEval = evaluateModePoint(modeId, nominalVals, service);
  if (!nominalEval) {
    return makeEmptySimulation({
      modeId,
      included,
      usesAssumedInputs,
      missingInputKeys,
      seed,
      summaryHeadline: 'Unassessable due to invalid input bounds.',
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
    if (res && Number.isFinite(res.failureLimit) && res.failureLimit > 0) {
      sampleBuf[validCount++] = res.failureLimit;
      sum += res.failureLimit;
      if (!res.inactive && res.serviceDemand >= res.failureLimit) {
        failuresAtService++;
      }
    }
  }

  const sorted = validCount === sampleCount ? sampleBuf : sampleBuf.subarray(0, validCount);
  sorted.sort(); // Native numeric Float64Array sort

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
  const probFailureAtService = nominalEval.inactive ? 0 : failuresAtService / denom;

  const maxStressor = Math.max(
    p95Failure * 1.45,
    nominalEval.serviceDemand * 1.35,
    nominalEval.failureLimit * 1.5,
  );
  const steps = 48;
  const rampCurve: RampPoint[] = new Array(steps + 1);
  for (let s = 0; s <= steps; s++) {
    const stressor = (maxStressor * s) / steps;
    rampCurve[s] = {
      stressor,
      damageIndex: medianFailure > 0 ? stressor / medianFailure : 0,
      damageP05: p95Failure > 0 ? stressor / p95Failure : 0,
      damageP95: p05Failure > 0 ? stressor / p05Failure : 0,
    };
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

    if (!evalLow || !evalHigh) continue;
    const swing = Math.abs(evalHigh.failureLimit - evalLow.failureLimit);
    if (swing > 1e-9) {
      rawSensitivities.push({
        propertyKey: s.key,
        label: PROPERTY_DEF_MAP[s.key].label,
        symbol: PROPERTY_DEF_MAP[s.key].symbol,
        status: props[s.key].status,
        failureAtLow: evalLow.failureLimit,
        failureAtHigh: evalHigh.failureLimit,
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
  const summaryHeadline = nominalEval.inactive
    ? `Inactive under current service envelope (nominal limit ${formatEngineeringValue(medianFailure, unit)})`
    : `Fails at ${formatEngineeringValue(medianFailure, unit)}, 90% range ${formatEngineeringValue(p05Failure)} to ${formatEngineeringValue(p95Failure, unit)}`;

  return {
    modeId,
    spec,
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
): Record<FailureModeId, FailureSimulationResult> {
  const includedMap = new Map<FailureModeId, boolean>(
    (screening ?? []).map((s) => [s.modeId, s.selection.included]),
  );
  const out = {} as Record<FailureModeId, FailureSimulationResult>;
  for (const spec of FAILURE_MODE_LIBRARY) {
    const included = includedMap.has(spec.id) ? includedMap.get(spec.id)! : true;
    out[spec.id] = runModeSimulation(spec.id, props, service, { sampleCount, included });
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
  equationNote: string;
}

function makeUnassessablePair(
  meta: CoupledMeta,
  missingInputKeys: MaterialPropertyKey[],
  usesAssumedInputs: boolean,
  operatingPoint: { x: number; y: number },
  xMax: number,
  yMax: number,
): CoupledPairResult {
  return {
    ...meta,
    evaluable: false,
    missingInputKeys,
    usesAssumedInputs,
    operatingPoint,
    xMax,
    yMax,
    envelope: [],
    coupledUtilizationAtService: null,
    coupledSafetyMarginPct: null,
    limitAtOperatingX: null,
    status: 'unassessable',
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

/**
 * Stage 3B: Adaptive Coupled Worst-Pair Stressor Envelopes.
 * Selects coupled pairs relevant to the active test battery.
 */
export function runCoupledPairAnalysis(
  props: MaterialPropertyMap,
  service: ServiceConditions,
  screening?: ScreeningResult[],
): CoupledPairResult[] {
  const nominal = extractNominalValues(props);
  const includedSet = new Set<FailureModeId>(
    screening ? screening.filter((s) => s.selection.included).map((s) => s.modeId) : FAILURE_MODE_LIBRARY.map((m) => m.id),
  );
  const pairs: CoupledPairResult[] = [];

  // 1. Heat + Mechanical Load (for structural/thermal modes; skip when pure cellular impact padding)
  if (
    includedSet.has('yield_fracture') ||
    includedSet.has('creep') ||
    (includedSet.has('overheating') && !includedSet.has('impact_energy'))
  ) {
    const required: MaterialPropertyKey[] = ['melting_point', 'yield_strength'];
    const missing = required.filter((k) => props[k].status === 'missing' || props[k].value === null);
    const creepAvailable =
      includedSet.has('creep') &&
      props.creep_activation_energy.status !== 'missing' &&
      props.creep_exponent.status !== 'missing' &&
      props.creep_prefactor.status !== 'missing';
    const usesAssumed = (
      [
        'melting_point',
        'max_service_temp',
        'yield_strength',
        'fracture_toughness',
        'creep_activation_energy',
        'creep_exponent',
        'creep_prefactor',
      ] as MaterialPropertyKey[]
    ).some((k) => props[k].status === 'assumed');

    const meta: CoupledMeta = {
      id: 'heat_load',
      title: 'Coupled Heat + Mechanical Load',
      subtitle: creepAvailable
        ? 'Combines thermal yield softening, LEFM fracture, and Norton-Arrhenius creep'
        : 'Combines thermal yield softening, LEFM fracture, and overheating ceiling',
      xLabel: 'Operating Temperature',
      xUnit: 'K',
      yLabel: 'Allowable Stress',
      yUnit: 'MPa',
      equationNote: creepAvailable
        ? 'σ_lim(T) = min( σ_y(T), σ_frac, σ_creep(T, t_s) ) for T ≤ T_fail'
        : 'σ_lim(T) = min( σ_y(T), σ_frac ) for T ≤ T_fail',
    };

    if (missing.length > 0) {
      pairs.push(
        makeUnassessablePair(meta, missing, usesAssumed, { x: service.operatingTempK, y: service.appliedStressMPa }, 2000, 1000),
      );
    } else {
      const tm = nominal.melting_point!;
      const sy0 = nominal.yield_strength!;
      const tMaxCeil =
        nominal.max_service_temp !== undefined
          ? Math.min(nominal.max_service_temp, 0.85 * tm)
          : 0.75 * tm;
      const kic = nominal.fracture_toughness;
      const a0m = Math.max(1e-6, service.initialFlawMm * 1e-3);
      const sigmaFracNom =
        kic !== undefined ? kic / (service.geometryFactorY * Math.sqrt(Math.PI * a0m)) : Infinity;

      const syBounds = getEffectiveBounds(props, 'yield_strength')!;
      const tmBounds = getEffectiveBounds(props, 'melting_point')!;
      const ts = Math.max(1, service.serviceHours) * 3600;

      const evalStressAtT = (
        T: number,
        syBase: number,
        tmVal: number,
        kicScale: number,
        creepScale: number,
      ): { val: number; mech: string } => {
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
          const qc = nominal.creep_activation_energy!;
          const n = nominal.creep_exponent!;
          const ac = nominal.creep_prefactor! * creepScale;
          const arrh = Math.exp(-qc / (GAS_CONSTANT_KJ * T));
          const sigmaCreep = Math.pow(0.01 / Math.max(1e-300, ac * ts * arrh), 1 / n);
          if (sigmaCreep < best) {
            best = sigmaCreep;
            mech = 'Power-law creep (1% strain)';
          }
        }
        return { val: best, mech };
      };

      const xMax = Math.max(tMaxCeil * 1.15, service.operatingTempK * 1.2);
      const envelope = sampleEnvelope(300, xMax, 40, (T) => {
        const nomPt = evalStressAtT(T, sy0, tm, 1.0, 1.0);
        const consPt = evalStressAtT(T, syBounds.min, tmBounds.min, 0.85, 2.2);
        const optPt = evalStressAtT(T, syBounds.max, tmBounds.max, 1.15, 0.45);
        return { nom: nomPt.val, cons: consPt.val, opt: optPt.val, mech: nomPt.mech };
      });

      const opLimit = evalStressAtT(service.operatingTempK, sy0, tm, 1.0, 1.0).val;
      const util = opLimit > 0 ? service.appliedStressMPa / opLimit : 9.99;

      pairs.push({
        ...meta,
        evaluable: true,
        missingInputKeys: [],
        usesAssumedInputs: usesAssumed,
        operatingPoint: { x: service.operatingTempK, y: service.appliedStressMPa },
        xMax,
        yMax: Math.max(...envelope.map((e) => e.yOptimistic), service.appliedStressMPa * 1.25, 100),
        envelope,
        coupledUtilizationAtService: util,
        coupledSafetyMarginPct: opLimit > 0 ? ((opLimit - service.appliedStressMPa) / opLimit) * 100 : -100,
        limitAtOperatingX: opLimit,
        status: classifyUtilization(util),
      });
    }
  }

  // 2. Thermal Shock + Mechanical Stress Superposition
  if (includedSet.has('thermal_shock') || includedSet.has('thermal_expansion_mismatch')) {
    const required: MaterialPropertyKey[] = [
      'yield_strength',
      'youngs_modulus',
      'poissons_ratio',
      'thermal_expansion',
    ];
    const missing = required.filter((k) => props[k].status === 'missing' || props[k].value === null);
    const usesAssumed = [...required, 'fracture_toughness' as MaterialPropertyKey].some(
      (k) => props[k].status === 'assumed',
    );
    const meta: CoupledMeta = {
      id: 'shock_stress',
      title: 'Coupled Thermal Shock + Applied Stress',
      subtitle: 'Superposition of rapid quench thermal stress and mechanical tension',
      xLabel: 'Thermal Transient ΔT',
      xUnit: 'K',
      yLabel: 'Allowable Mechanical Stress',
      yUnit: 'MPa',
      equationNote: 'σ_mech + E·α·ΔT / (1 − ν) ≤ min(σ_y, σ_frac)',
    };

    if (missing.length > 0) {
      pairs.push(
        makeUnassessablePair(meta, missing, usesAssumed, { x: service.deltaTempK, y: service.appliedStressMPa }, 500, 1000),
      );
    } else {
      const sy = nominal.yield_strength!;
      const E = nominal.youngs_modulus!;
      const nu = nominal.poissons_ratio!;
      const alpha = nominal.thermal_expansion!;
      const kic = nominal.fracture_toughness;
      const a0m = Math.max(1e-6, service.initialFlawMm * 1e-3);
      const sigmaCrit =
        kic !== undefined
          ? Math.min(sy, kic / (service.geometryFactorY * Math.sqrt(Math.PI * a0m)))
          : sy;
      const slope = (E * alpha * 1e-3) / (1 - nu);
      const deltaTMax = sigmaCrit / slope;

      const syB = getEffectiveBounds(props, 'yield_strength')!;
      const eB = getEffectiveBounds(props, 'youngs_modulus')!;
      const aB = getEffectiveBounds(props, 'thermal_expansion')!;
      const slopeCons = (eB.max * aB.max * 1e-3) / (1 - nu);
      const slopeOpt = (eB.min * aB.min * 1e-3) / (1 - nu);
      const critCons = Math.min(sigmaCrit, syB.min);
      const critOpt = Math.max(sigmaCrit, syB.max);

      const xMax = Math.max(deltaTMax * 1.2, service.deltaTempK * 1.3, 50);
      const envelope = sampleEnvelope(0, xMax, 32, (dt) => ({
        nom: Math.max(0, sigmaCrit - slope * dt),
        cons: Math.max(0, critCons - slopeCons * dt),
        opt: Math.max(0, critOpt - slopeOpt * dt),
        mech: 'Thermo-mechanical superposition',
      }));

      const thermalStressAtOp = slope * service.deltaTempK;
      const totalStress = service.appliedStressMPa + thermalStressAtOp;
      const util = sigmaCrit > 0 ? totalStress / sigmaCrit : 9.99;

      pairs.push({
        ...meta,
        evaluable: true,
        missingInputKeys: [],
        usesAssumedInputs: usesAssumed,
        operatingPoint: { x: service.deltaTempK, y: service.appliedStressMPa },
        xMax,
        yMax: Math.max(critOpt * 1.15, service.appliedStressMPa * 1.25),
        envelope,
        coupledUtilizationAtService: util,
        coupledSafetyMarginPct: sigmaCrit > 0 ? ((sigmaCrit - totalStress) / sigmaCrit) * 100 : -100,
        limitAtOperatingX: Math.max(0, sigmaCrit - thermalStressAtOp),
        status: classifyUtilization(util),
      });
    }
  }

  // 3. Heat + Dielectric Breakdown
  if (includedSet.has('dielectric_breakdown')) {
    const required: MaterialPropertyKey[] = ['dielectric_strength', 'melting_point'];
    const missing = required.filter((k) => props[k].status === 'missing' || props[k].value === null);
    const usesAssumed = (['dielectric_strength', 'max_service_temp', 'melting_point'] as MaterialPropertyKey[]).some(
      (k) => props[k].status === 'assumed',
    );
    const meta: CoupledMeta = {
      id: 'heat_dielectric',
      title: 'Coupled Heat + Electric Field Breakdown',
      subtitle: 'Thermal runaway derating of dielectric breakdown field across temperature',
      xLabel: 'Operating Temperature',
      xUnit: 'K',
      yLabel: 'Allowable Electric Field',
      yUnit: 'kV/mm',
      equationNote: 'E_lim(T) = E_bd · (1/t_wall)^0.25 · f_T(T / T_max)',
    };

    if (missing.length > 0) {
      pairs.push(
        makeUnassessablePair(meta, missing, usesAssumed, { x: service.operatingTempK, y: service.electricFieldKVmm }, 1200, 30),
      );
    } else {
      const ebd = nominal.dielectric_strength!;
      const tm = nominal.melting_point!;
      const tmax = nominal.max_service_temp ?? 0.75 * tm;
      const ebdB = getEffectiveBounds(props, 'dielectric_strength')!;
      const tScale = Math.pow(1 / Math.max(0.05, service.wallThicknessMm), 0.25);

      const evalE = (T: number, eVal: number): number => {
        if (T >= tmax) return 0;
        const r = T / tmax;
        const fT = r > 0.65 ? Math.max(0.4, 1 - 1.2 * (r - 0.65)) : 1.0;
        return eVal * tScale * fT;
      };

      const xMax = Math.max(tmax * 1.15, service.operatingTempK * 1.2);
      const envelope = sampleEnvelope(300, xMax, 32, (T) => ({
        nom: evalE(T, ebd),
        cons: evalE(T, ebdB.min),
        opt: evalE(T, ebdB.max),
        mech: 'Thermal-dielectric derating',
      }));

      const opLimit = evalE(service.operatingTempK, ebd);
      const util = opLimit > 0 ? service.electricFieldKVmm / opLimit : 9.99;

      pairs.push({
        ...meta,
        evaluable: true,
        missingInputKeys: [],
        usesAssumedInputs: usesAssumed,
        operatingPoint: { x: service.operatingTempK, y: service.electricFieldKVmm },
        xMax,
        yMax: Math.max(...envelope.map((e) => e.yOptimistic), service.electricFieldKVmm * 1.3, 10),
        envelope,
        coupledUtilizationAtService: util,
        coupledSafetyMarginPct: opLimit > 0 ? ((opLimit - service.electricFieldKVmm) / opLimit) * 100 : -100,
        limitAtOperatingX: opLimit,
        status: classifyUtilization(util),
      });
    }
  }

  // 4. Radiation Dose + Fracture Load
  if (includedSet.has('radiation_damage')) {
    const required: MaterialPropertyKey[] = [
      'dpa_swelling_threshold',
      'fracture_toughness',
      'yield_strength',
    ];
    const missing = required.filter((k) => props[k].status === 'missing' || props[k].value === null);
    const usesAssumed = required.some((k) => props[k].status === 'assumed');
    const meta: CoupledMeta = {
      id: 'radiation_fracture',
      title: 'Coupled Radiation Dose + Fracture Load',
      subtitle: 'Irradiation hardening & toughness degradation vs. structural stress',
      xLabel: 'Neutron Dose',
      xUnit: 'dpa',
      yLabel: 'Allowable Stress',
      yUnit: 'MPa',
      equationNote: 'σ_lim(dpa) = min(σ_y, K_Ic(dpa) / (Y√(πa_0)))   with K_Ic exponential decay',
    };

    if (missing.length > 0) {
      pairs.push(
        makeUnassessablePair(meta, missing, usesAssumed, { x: service.neutronDoseDpa, y: service.appliedStressMPa }, 20, 1000),
      );
    } else {
      const dpaCrit = nominal.dpa_swelling_threshold!;
      const kic0 = nominal.fracture_toughness!;
      const sy = nominal.yield_strength!;
      const geomDenom = service.geometryFactorY * Math.sqrt(Math.PI * Math.max(1e-6, service.initialFlawMm * 1e-3));

      const dpaB = getEffectiveBounds(props, 'dpa_swelling_threshold')!;
      const kicB = getEffectiveBounds(props, 'fracture_toughness')!;
      const syB = getEffectiveBounds(props, 'yield_strength')!;

      const evalRadStress = (dpa: number, k0: number, dc: number, yLim: number): number => {
        if (dpa > dc * 1.4) return 0;
        const kEff = k0 * Math.max(0.25, Math.exp(-0.7 * (dpa / dc)));
        return Math.min(yLim, kEff / geomDenom);
      };

      const xMax = Math.max(dpaCrit * 1.5, service.neutronDoseDpa * 1.3, 5);
      const envelope = sampleEnvelope(0, xMax, 32, (dpa) => ({
        nom: evalRadStress(dpa, kic0, dpaCrit, sy),
        cons: evalRadStress(dpa, kicB.min, dpaB.min, syB.min),
        opt: evalRadStress(dpa, kicB.max, dpaB.max, syB.max),
        mech: 'Irradiated LEFM / yield envelope',
      }));

      const opLimit = evalRadStress(service.neutronDoseDpa, kic0, dpaCrit, sy);
      const inactive = service.neutronDoseDpa <= 0;
      const util = inactive ? 0 : opLimit > 0 ? service.appliedStressMPa / opLimit : 9.99;

      pairs.push({
        ...meta,
        evaluable: true,
        missingInputKeys: [],
        usesAssumedInputs: usesAssumed,
        operatingPoint: { x: service.neutronDoseDpa, y: service.appliedStressMPa },
        xMax,
        yMax: Math.max(...envelope.map((e) => e.yOptimistic), service.appliedStressMPa * 1.25, 100),
        envelope,
        coupledUtilizationAtService: util,
        coupledSafetyMarginPct: opLimit > 0 ? ((opLimit - service.appliedStressMPa) / opLimit) * 100 : -100,
        limitAtOperatingX: opLimit,
        status: classifyUtilization(util, inactive),
      });
    }
  }

  // 5. Coupled Temperature × Impact Energy Envelope (Cold Tg stiffening + Hot T_max softening)
  if (includedSet.has('impact_thermal_window') || includedSet.has('impact_energy')) {
    const required: MaterialPropertyKey[] = [
      'plateau_stress',
      'densification_strain',
      'glass_transition_temp',
      'max_service_temp',
    ];
    const missing = required.filter((k) => props[k].status === 'missing' || props[k].value === null);
    const usesAssumed = required.some((k) => props[k].status === 'assumed');
    const meta: CoupledMeta = {
      id: 'impact_temp_energy',
      title: 'Coupled Temperature × Impact Energy Window',
      subtitle: 'Viscoelastic cold glassy stiffening (T_g) and hot softening (T_max) vs. impact energy',
      xLabel: 'Impact Temperature',
      xUnit: 'K',
      yLabel: 'Allowable Impact Energy',
      yUnit: 'J',
      equationNote: 'E_lim(T) = 0.85·σ_pl·ε_D·V · f_cold(T − T_g) · f_hot(T / T_max)',
    };

    if (missing.length > 0) {
      pairs.push(
        makeUnassessablePair(
          meta,
          missing,
          usesAssumed,
          { x: service.impactTempMinK, y: service.impactEnergyJ },
          400,
          100,
        ),
      );
    } else {
      const spl = nominal.plateau_stress!;
      const epsD = nominal.densification_strain!;
      const tg = nominal.glass_transition_temp!;
      const tmax = nominal.max_service_temp!;

      const splB = getEffectiveBounds(props, 'plateau_stress')!;
      const epsB = getEffectiveBounds(props, 'densification_strain')!;
      const tgB = getEffectiveBounds(props, 'glass_transition_temp')!;
      const tmaxB = getEffectiveBounds(props, 'max_service_temp')!;

      const evalImpactAtT = (
        T: number,
        sVal: number,
        eVal: number,
        tgVal: number,
        tmVal: number,
      ): { val: number; mech: string } => {
        const baseE = computeImpactEnergyBase(sVal, eVal, service.impactAreaCm2, service.padThicknessMm);
        const fCold = computeColdImpactRetention(T, tgVal);
        const fHot = computeHotImpactRetention(T, tmVal);
        const factor = Math.min(fCold, fHot);
        const mech =
          fCold < 0.99 && fCold <= fHot
            ? 'Cold glassy stiffening'
            : fHot < 0.99
              ? 'Hot thermal softening'
              : 'Rubbery plateau absorption';
        return { val: baseE * factor, mech };
      };

      const xMin = Math.max(150, Math.min(tg - 35, service.impactTempMinK - 15));
      const xMax = Math.max(tmax + 20, service.impactTempMaxK + 15);
      const envelope = sampleEnvelope(xMin, xMax, 40, (T) => {
        const nomPt = evalImpactAtT(T, spl, epsD, tg, tmax);
        const consPt = evalImpactAtT(T, splB.min, epsB.min, tgB.max, tmaxB.min);
        const optPt = evalImpactAtT(T, splB.max, epsB.max, tgB.min, tmaxB.max);
        return { nom: nomPt.val, cons: consPt.val, opt: optPt.val, mech: nomPt.mech };
      });

      const coldLimit = evalImpactAtT(service.impactTempMinK, spl, epsD, tg, tmax).val;
      const hotLimit = evalImpactAtT(service.impactTempMaxK, spl, epsD, tg, tmax).val;
      const coldGoverns = coldLimit <= hotLimit;
      const opX = coldGoverns ? service.impactTempMinK : service.impactTempMaxK;
      const opLimit = Math.min(coldLimit, hotLimit);
      const inactive = service.impactEnergyJ <= 0;
      const util = inactive ? 0 : opLimit > 0 ? service.impactEnergyJ / opLimit : 9.99;

      pairs.push({
        ...meta,
        evaluable: true,
        missingInputKeys: [],
        usesAssumedInputs: usesAssumed,
        operatingPoint: { x: opX, y: service.impactEnergyJ },
        xMax,
        yMax: Math.max(...envelope.map((e) => e.yOptimistic), service.impactEnergyJ * 1.3, 20),
        envelope,
        coupledUtilizationAtService: util,
        coupledSafetyMarginPct: opLimit > 0 ? ((opLimit - service.impactEnergyJ) / opLimit) * 100 : -100,
        limitAtOperatingX: opLimit,
        status: classifyUtilization(util, inactive),
      });
    }
  }

  // 6. Coupled Repeat Strikes × Residual Impact Energy Capacity
  if (includedSet.has('impact_repeat_hits')) {
    const required: MaterialPropertyKey[] = [
      'plateau_stress',
      'densification_strain',
      'compression_set',
    ];
    const missing = required.filter((k) => props[k].status === 'missing' || props[k].value === null);
    const usesAssumed = required.some((k) => props[k].status === 'assumed');
    const meta: CoupledMeta = {
      id: 'impact_repeat_energy',
      title: 'Coupled Repeat Strikes × Impact Energy',
      subtitle: 'Progressive energy capacity decay across repeated same-site hits via compression set',
      xLabel: 'Cumulative Strikes',
      xUnit: 'hits',
      yLabel: 'Residual Energy Capacity',
      yUnit: 'J',
      equationNote: 'E_lim(N) = E_1 · (1 − 0.65 · (CS/100) · (E_imp / E_1)^1.25)^(N − 1)',
    };

    if (missing.length > 0) {
      pairs.push(
        makeUnassessablePair(
          meta,
          missing,
          usesAssumed,
          { x: service.impactRepeatCount, y: service.impactEnergyJ },
          20,
          100,
        ),
      );
    } else {
      const spl = nominal.plateau_stress!;
      const epsD = nominal.densification_strain!;
      const cs = nominal.compression_set!;

      const splB = getEffectiveBounds(props, 'plateau_stress')!;
      const epsB = getEffectiveBounds(props, 'densification_strain')!;
      const csB = getEffectiveBounds(props, 'compression_set')!;

      const e1Nom = computeImpactEnergyBase(spl, epsD, service.impactAreaCm2, service.padThicknessMm);
      const e1Cons = computeImpactEnergyBase(splB.min, epsB.min, service.impactAreaCm2, service.padThicknessMm);
      const e1Opt = computeImpactEnergyBase(splB.max, epsB.max, service.impactAreaCm2, service.padThicknessMm);

      const refDemand = Math.max(1, service.impactEnergyJ || e1Nom * 0.5);
      const xMax = Math.max(15, Math.ceil(service.impactRepeatCount * 2.5));
      const envelope = sampleEnvelope(1, xMax, 28, (hits) => ({
        nom: computeRepeatHitCapacityAtN(e1Nom, refDemand, cs, hits),
        cons: computeRepeatHitCapacityAtN(e1Cons, refDemand, csB.max, hits),
        opt: computeRepeatHitCapacityAtN(e1Opt, refDemand, csB.min, hits),
        mech: 'Multi-hit compression-set decay',
      }));

      const opLimit = computeRepeatHitCapacityAtN(e1Nom, refDemand, cs, service.impactRepeatCount);
      const inactive = service.impactEnergyJ <= 0;
      const util = inactive ? 0 : opLimit > 0 ? service.impactEnergyJ / opLimit : 9.99;

      pairs.push({
        ...meta,
        evaluable: true,
        missingInputKeys: [],
        usesAssumedInputs: usesAssumed,
        operatingPoint: { x: service.impactRepeatCount, y: service.impactEnergyJ },
        xMax,
        yMax: Math.max(...envelope.map((e) => e.yOptimistic), service.impactEnergyJ * 1.3, 20),
        envelope,
        coupledUtilizationAtService: util,
        coupledSafetyMarginPct: opLimit > 0 ? ((opLimit - service.impactEnergyJ) / opLimit) * 100 : -100,
        limitAtOperatingX: opLimit,
        status: classifyUtilization(util, inactive),
      });
    }
  }

  return pairs;
}
