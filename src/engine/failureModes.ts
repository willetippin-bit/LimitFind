import { selectTestsForMaterialAndUse } from './testSelector';
import {
  ApplicationUseCase,
  ClassFitResult,
  FailureModeId,
  FailureModeSpec,
  MaterialClass,
  MaterialPropertyKey,
  MaterialPropertyMap,
  ModeSuggestion,
  ScreeningResult,
  ScreeningStatus,
  SERVICE_FIELD_LABELS,
  ServiceConditions,
  ServiceFieldKey,
  ServiceProvenanceMap,
  TestSelectionDecision,
} from './types';

export const GAS_CONSTANT_KJ = 8.314462618e-3; // kJ / (mol * K)

/** Shared deterministic EN 1621 impact physics helpers (used by both full and fast-path evaluators). */
export function computeImpactEnergyBase(
  plateauStressMPa: number,
  densificationStrain: number,
  impactAreaCm2: number,
  padThicknessMm: number,
): number {
  // 1 MPa = 1 J/cm³; Volume V = A_imp (cm²) * (h_pad / 10 cm); efficiency factor 0.85 for cellular knee
  const volumeCm3 = Math.max(0.1, impactAreaCm2) * (Math.max(1, padThicknessMm) / 10);
  return plateauStressMPa * densificationStrain * volumeCm3 * 0.85;
}

export function computeColdImpactRetention(tColdK: number, tgK: number): number {
  if (tColdK >= tgK + 15) return 1.0;
  const d = (tgK + 15 - tColdK) / 18;
  return Math.max(0.15, 0.15 + 0.85 * Math.exp(-(d * d)));
}

export function computeHotImpactRetention(tHotK: number, tMaxK: number): number {
  if (tHotK <= 295) return 1.0;
  if (tHotK >= tMaxK) return 0.15;
  const span = Math.max(20, tMaxK - 295);
  const r = (tHotK - 295) / span;
  if (r <= 0.35) return 1.0;
  const norm = (r - 0.35) / 0.65;
  return Math.max(0.15, 1 - 0.85 * Math.pow(norm, 1.5));
}

export function computeRepeatHitCapacityAtN(
  e1J: number,
  demandJ: number,
  compressionSetPct: number,
  hitNumber: number,
): number {
  if (e1J <= 0) return 0;
  const u = Math.min(1.5, Math.max(0.05, demandJ / e1J));
  const csFrac = Math.min(0.95, Math.max(0.005, compressionSetPct / 100));
  const deltaHit = Math.min(0.75, Math.max(0.005, csFrac * 0.65 * Math.pow(u, 1.25)));
  return e1J * Math.pow(1 - deltaHit, Math.max(0, hitNumber - 1));
}

/**
 * Compacted cellular bottom-out stiffness k_bot (N/m) once strain reaches densification lock-up ε_D.
 * Uses youngs_modulus (GPa) when available, or falls back to 8·σ_pl (typical elastomeric foam ratio).
 */
export function computeCompactedStiffnessNm(
  plateauStressMPa: number,
  densificationStrain: number,
  youngsModulusGPa: number | undefined,
  impactAreaCm2: number,
  padThicknessMm: number,
  stiffnessMultiplier = 1.0,
): number {
  const eMPa = Math.max(
    0.5,
    youngsModulusGPa !== undefined && youngsModulusGPa > 0 ? youngsModulusGPa * 1000 : plateauStressMPa * 8,
  );
  const areaM2 = Math.max(1e-5, impactAreaCm2 * 1e-4);
  const thicknessM = Math.max(1e-3, padThicknessMm * 1e-3);
  const solidFrac = Math.max(0.08, 1 - Math.min(0.95, Math.max(0.05, densificationStrain)));
  return ((eMPa * 1e6 * stiffnessMultiplier) * areaM2) / (thicknessM * Math.pow(solidFrac, 3));
}

/**
 * Computes EN 1621 Peak Transmitted Force F_peak (kN) for a cellular/elastomer pad at impact energy E_imp (J).
 * Before lock-up (E_imp ≤ E_cap): force stays near the Gibson-Ashby plateau force F_pl = (σ_pl · A_cm²) / 10 (kN).
 * Beyond lock-up (E_imp > E_cap): excess kinetic energy compresses the densified layer of stiffness k_bot (N/m),
 * adding ΔF = √(2 · k_bot · (E_imp − E_cap)) / 1000 (kN).
 */
export function computeImpactPeakForceKN(params: {
  plateauStressMPa: number;
  densificationStrain: number;
  youngsModulusGPa?: number;
  impactAreaCm2: number;
  padThicknessMm: number;
  impactEnergyJ: number;
  plateauForceScale?: number;
  capacityScale?: number;
  stiffnessScale?: number;
}): { peakForceKN: number; plateauForceKN: number; energyCapJ: number; bottomedOut: boolean; kBotNm: number } {
  const {
    plateauStressMPa,
    densificationStrain,
    youngsModulusGPa,
    impactAreaCm2,
    padThicknessMm,
    impactEnergyJ,
    plateauForceScale = 1.0,
    capacityScale = 1.0,
    stiffnessScale = 1.0,
  } = params;

  const baseCapJ = computeImpactEnergyBase(plateauStressMPa, densificationStrain, impactAreaCm2, padThicknessMm);
  const energyCapJ = Math.max(0.01, baseCapJ * Math.max(0.05, capacityScale));
  // 1 MPa * 1 cm² = 100 N = 0.1 kN
  const plateauForceKN = ((plateauStressMPa * Math.max(0.1, impactAreaCm2)) / 10) * Math.max(0.1, plateauForceScale);
  const kBotNm = computeCompactedStiffnessNm(
    plateauStressMPa,
    densificationStrain,
    youngsModulusGPa,
    impactAreaCm2,
    padThicknessMm,
    Math.max(0.1, stiffnessScale),
  );

  if (impactEnergyJ <= 0) {
    return { peakForceKN: 0, plateauForceKN, energyCapJ, bottomedOut: false, kBotNm };
  }

  if (impactEnergyJ <= energyCapJ) {
    const ratio = impactEnergyJ / energyCapJ;
    const peakForceKN = plateauForceKN * (1 + 0.35 * Math.pow(ratio, 3));
    return { peakForceKN, plateauForceKN, energyCapJ, bottomedOut: false, kBotNm };
  }

  const excessJ = impactEnergyJ - energyCapJ;
  const bottomOutSpikeKN = Math.sqrt(2 * kBotNm * excessJ) / 1000;
  const peakForceKN = plateauForceKN * 1.35 + bottomOutSpikeKN;
  return { peakForceKN, plateauForceKN, energyCapJ, bottomedOut: true, kBotNm };
}

/**
 * Closed-form inversion: critical impact energy E_crit (J) at which Peak Transmitted Force equals F_allow (kN).
 */
export function solveCriticalImpactEnergyJ(params: {
  plateauForceKN: number;
  energyCapJ: number;
  kBotNm: number;
  forceLimitKN: number;
}): number {
  const { plateauForceKN, energyCapJ, kBotNm, forceLimitKN } = params;
  if (forceLimitKN <= plateauForceKN) return 0;
  const kneeForceKN = plateauForceKN * 1.35;
  if (forceLimitKN <= kneeForceKN) {
    const frac = Math.max(0, (forceLimitKN / plateauForceKN - 1) / 0.35);
    return energyCapJ * Math.cbrt(frac);
  }
  const deltaFN = (forceLimitKN - kneeForceKN) * 1000;
  return energyCapJ + (deltaFN * deltaFN) / Math.max(1, 2 * kBotNm);
}

/**
 * Peak transmitted force (kN) at a specific temperature T (K), capturing cold glassy stiffening near T_g
 * and hot plateau softening approaching T_max.
 */
export function computeImpactPeakForceAtTempKN(params: {
  tempK: number;
  plateauStressMPa: number;
  densificationStrain: number;
  youngsModulusGPa?: number;
  tgK: number;
  tMaxK: number;
  impactAreaCm2: number;
  padThicknessMm: number;
  impactEnergyJ: number;
}): {
  peakForceKN: number;
  plateauForceKN: number;
  energyCapJ: number;
  bottomedOut: boolean;
  kBotNm: number;
  fCold: number;
  fHot: number;
  regime: 'cold_glassy' | 'hot_softened' | 'rubbery';
} {
  const fCold = computeColdImpactRetention(params.tempK, params.tgK);
  const fHot = computeHotImpactRetention(params.tempK, params.tMaxK);
  // Cold stiffening raises plateau force & bottom-out stiffness (1/fCold) while shrinking usable cushion energy (fCold).
  // Hot softening lowers plateau force & stiffness (fHot) while shrinking plateau energy capacity (fHot), causing earlier bottom-out.
  const plateauForceScale = fHot / fCold;
  const capacityScale = Math.min(fCold, fHot);
  const stiffnessScale = fHot / fCold;

  const res = computeImpactPeakForceKN({
    plateauStressMPa: params.plateauStressMPa,
    densificationStrain: params.densificationStrain,
    youngsModulusGPa: params.youngsModulusGPa,
    impactAreaCm2: params.impactAreaCm2,
    padThicknessMm: params.padThicknessMm,
    impactEnergyJ: params.impactEnergyJ,
    plateauForceScale,
    capacityScale,
    stiffnessScale,
  });

  const regime: 'cold_glassy' | 'hot_softened' | 'rubbery' =
    fCold < 0.99 && fCold <= fHot ? 'cold_glassy' : fHot < 0.99 ? 'hot_softened' : 'rubbery';

  return { ...res, fCold, fHot, regime };
}

/**
 * Peak transmitted force (kN) on strike N after ASTM D3574/D395 compression-set thickness/energy decay.
 */
export function computeImpactPeakForceAtHitN(params: {
  hitNumber: number;
  plateauStressMPa: number;
  densificationStrain: number;
  youngsModulusGPa?: number;
  compressionSetPct: number;
  impactAreaCm2: number;
  padThicknessMm: number;
  impactEnergyJ: number;
}): { peakForceKN: number; plateauForceKN: number; energyCapJ: number; bottomedOut: boolean; kBotNm: number } {
  const e1 = computeImpactEnergyBase(
    params.plateauStressMPa,
    params.densificationStrain,
    params.impactAreaCm2,
    params.padThicknessMm,
  );
  const eN = computeRepeatHitCapacityAtN(e1, params.impactEnergyJ, params.compressionSetPct, params.hitNumber);
  const capacityScale = e1 > 0 ? eN / e1 : 0.05;
  return computeImpactPeakForceKN({
    plateauStressMPa: params.plateauStressMPa,
    densificationStrain: params.densificationStrain,
    youngsModulusGPa: params.youngsModulusGPa,
    impactAreaCm2: params.impactAreaCm2,
    padThicknessMm: params.padThicknessMm,
    impactEnergyJ: params.impactEnergyJ,
    capacityScale,
  });
}

export const FAILURE_MODE_LIBRARY: FailureModeSpec[] = [
  {
    id: 'overheating',
    name: 'Overheating & Thermal Softening',
    shortName: 'Overheating',
    domain: 'thermal',
    evaluationKind: 'capacity_above_demand',
    stressorName: 'Operating Temperature',
    stressorSymbol: 'T',
    stressorUnit: 'K',
    equationDisplay: 'T_fail = min(T_max, 0.85 · T_m)   [or 0.75 · T_m if T_max missing]',
    requiredInputs: ['melting_point'],
    optionalInputs: ['max_service_temp'],
    requiredServiceFields: ['operatingTempK'],
    validRangeSummary: '0 < T ≤ T_m; steady-state thermal equilibrium in specified atmosphere.',
    methodNotes:
      'Compares steady-state operating temperature against continuous service ceiling T_max when reported, or homologous thermal limit 0.75·T_m when only solidus melting/decomposition temperature is known.',
  },
  {
    id: 'thermal_shock',
    name: 'Thermal Shock (Kingery / Hasselman R)',
    shortName: 'Thermal Shock',
    domain: 'thermal',
    evaluationKind: 'capacity_above_demand',
    stressorName: 'Thermal Transient ΔT',
    stressorSymbol: 'ΔT',
    stressorUnit: 'K',
    equationDisplay: 'ΔT_fail = σ_y · (1 − ν) / (E · α)   [Severe quench Bi → ∞ lower bound]',
    requiredInputs: ['yield_strength', 'youngs_modulus', 'poissons_ratio', 'thermal_expansion'],
    optionalInputs: ['thermal_conductivity'],
    requiredServiceFields: ['deltaTempK'],
    validRangeSummary: 'Linear elastic rapid quench (Bi >> 1), temperature-independent E and α over ΔT.',
    methodNotes:
      'Evaluates first thermal shock resistance parameter R = σ_y(1−ν)/(Eα). Conservative lower bound for severe thermal quenches without surface heat-transfer attenuation.',
  },
  {
    id: 'thermal_expansion_mismatch',
    name: 'CTE Interface Mismatch Stress',
    shortName: 'CTE Mismatch',
    domain: 'thermal',
    evaluationKind: 'capacity_above_demand',
    stressorName: 'Interface Temp Swing ΔT',
    stressorSymbol: 'ΔT_int',
    stressorUnit: 'K',
    equationDisplay: 'ΔT_fail = σ_y · (1 − ν) / (E · |α − α_sub|)',
    requiredInputs: ['yield_strength', 'youngs_modulus', 'poissons_ratio', 'thermal_expansion'],
    optionalInputs: [],
    requiredServiceFields: ['deltaTempK', 'matingCtePpmK'],
    validRangeSummary: 'Rigidly bonded bilayer/coating interface with mating substrate CTE α_sub; elastic stress relief excluded.',
    methodNotes:
      'Computes allowable thermal excursion ΔT before biaxial CTE mismatch stress between the material and mating substrate exceeds flexural/yield strength.',
  },
  {
    id: 'yield_fracture',
    name: 'Static Yield & Brittle Fracture (LEFM)',
    shortName: 'Yield / Fracture',
    domain: 'mechanical',
    evaluationKind: 'capacity_above_demand',
    stressorName: 'Applied Structural Stress',
    stressorSymbol: 'σ',
    stressorUnit: 'MPa',
    equationDisplay: 'σ_fail = min( σ_y ,  K_Ic / (Y · √(π · a_0)) )',
    requiredInputs: ['yield_strength', 'fracture_toughness'],
    optionalInputs: ['uts'],
    requiredServiceFields: ['appliedStressMPa', 'initialFlawMm', 'geometryFactorY'],
    validRangeSummary: 'Small-scale yielding LEFM for pre-existing surface flaw a_0; plane-strain thickness criterion.',
    methodNotes:
      'Evaluates both bulk yield/flexural strength (σ_y) and unstable Mode-I crack propagation (K_Ic / (Y√(πa_0))) for inspection flaw depth a_0, reporting whichever governs.',
  },
  {
    id: 'buckling',
    name: 'Thin-Wall Elastic Plate / Shell Buckling',
    shortName: 'Buckling',
    domain: 'mechanical',
    evaluationKind: 'capacity_above_demand',
    stressorName: 'Compressive Stress',
    stressorSymbol: 'σ_comp',
    stressorUnit: 'MPa',
    equationDisplay: 'σ_cr = min( σ_y ,  [k_b · π² · E / (12 · (1 − ν²))] · (t_wall / L_span)² )',
    requiredInputs: ['youngs_modulus', 'poissons_ratio', 'yield_strength'],
    optionalInputs: [],
    requiredServiceFields: ['appliedStressMPa', 'wallThicknessMm', 'unsupportedSpanMm'],
    validRangeSummary: 'Simply supported thin-wall panel/shell (k_b = 4.0) with wall thickness t_wall and unsupported span L_span.',
    methodNotes:
      'Evaluates classical Kirchhoff plate buckling critical stress capped by material yield strength (inelastic crippling) for thin-walled aerospace, cryogenic, or pressure structures.',
  },
  {
    id: 'interlaminar_delamination',
    name: 'Composite Interlaminar Delamination (ILSS)',
    shortName: 'Delamination',
    domain: 'mechanical',
    evaluationKind: 'capacity_above_demand',
    stressorName: 'Interlaminar Shear Stress',
    stressorSymbol: 'τ_xz',
    stressorUnit: 'MPa',
    equationDisplay: 'τ_fail = τ_ILSS · f_T(T / T_max)   [thermal matrix knockdown near T_max]',
    requiredInputs: ['ilss'],
    optionalInputs: ['max_service_temp'],
    requiredServiceFields: ['interlaminarShearMPa', 'operatingTempK'],
    validRangeSummary: 'Layered fibrous/ceramic composites under transverse shear or through-thickness thermal gradients.',
    methodNotes:
      'Checks applied interlaminar shear stress against short-beam shear strength τ_ILSS with thermal softening knockdown above 0.7·T_max.',
  },
  {
    id: 'fatigue',
    name: 'High-Cycle Fatigue (Basquin S-N)',
    shortName: 'Fatigue',
    domain: 'cyclic_creep',
    evaluationKind: 'capacity_above_demand',
    stressorName: 'Cyclic Stress Amplitude',
    stressorSymbol: 'σ_a',
    stressorUnit: 'MPa',
    equationDisplay: 'σ_a,fail(N) = min( 0.9·σ_uts , σ_e · (N / 10⁷)^b )',
    requiredInputs: ['fatigue_limit', 'basquin_exponent'],
    optionalInputs: ['uts'],
    requiredServiceFields: ['cyclicStressAmpMPa', 'targetCycles'],
    validRangeSummary: 'High-cycle elastic regime 10³ ≤ N ≤ 10⁸ cycles, fully reversed R = −1 smooth specimen.',
    methodNotes:
      'Computes allowable alternating stress amplitude at target cycle count N using the Basquin power law anchored at 10⁷ cycles, capped below 0.9·σ_uts in the low-cycle boundary.',
  },
  {
    id: 'creep',
    name: 'Steady-State Power-Law Creep',
    shortName: 'Creep',
    domain: 'cyclic_creep',
    evaluationKind: 'capacity_above_demand',
    stressorName: 'Sustained Creep Stress',
    stressorSymbol: 'σ_c',
    stressorUnit: 'MPa',
    equationDisplay: 'σ_fail = [ ε_crit / (A_c · t_s · exp(−Q_c / (R·T))) ]^(1/n)   (ε_crit = 1%)',
    requiredInputs: ['melting_point', 'creep_activation_energy', 'creep_exponent', 'creep_prefactor'],
    optionalInputs: ['yield_strength'],
    requiredServiceFields: ['operatingTempK', 'appliedStressMPa', 'serviceHours'],
    validRangeSummary: 'Active for homologous temp T / T_m ≥ 0.35 and sustained stress > 0; steady-state secondary creep (1% strain criterion).',
    methodNotes:
      'Inverts the Norton-Arrhenius power-law creep equation to find the sustained stress producing 1% cumulative creep strain over the required service hours at operating temperature T.',
  },
  {
    id: 'corrosion',
    name: 'Uniform Corrosion & Wall Thinning',
    shortName: 'Corrosion',
    domain: 'environmental',
    evaluationKind: 'capacity_above_demand',
    stressorName: 'Service Exposure Life',
    stressorSymbol: 't_life',
    stressorUnit: 'yr',
    equationDisplay: 't_fail = (0.5 · t_wall) / [ r_corr · S_env · exp(0.015 · max(0, T − 300)) ]',
    requiredInputs: ['corrosion_rate_ref'],
    optionalInputs: [],
    requiredServiceFields: ['corrosiveEnvSeverity', 'operatingTempK', 'wallThicknessMm', 'serviceHours'],
    validRangeSummary: 'Uniform surface recession (excludes localized pitting/SCC); 50% wall-loss failure criterion.',
    methodNotes:
      'Determines years to 50% structural wall thickness loss under environment severity multiplier S_env and bounded thermal acceleration. Inactive when S_env = 0 (inert/vacuum).',
  },
  {
    id: 'oxidation_ablation',
    name: 'High-Temp Parabolic Oxidation / Recession',
    shortName: 'Oxidation Recession',
    domain: 'environmental',
    evaluationKind: 'capacity_above_demand',
    stressorName: 'Oxidizing Exposure Time',
    stressorSymbol: 't_ox',
    stressorUnit: 'hr',
    equationDisplay: 't_fail = (0.25 · t_wall)² / [ k_p · exp(8 · (T / T_ref − 1)) ]   (25% recession)',
    requiredInputs: ['oxidation_rate_kp', 'melting_point'],
    optionalInputs: ['max_service_temp'],
    requiredServiceFields: ['oxidizingAtmosphere', 'operatingTempK', 'wallThicknessMm', 'serviceHours'],
    validRangeSummary: 'High-temperature dry oxidizing gas/re-entry flow (T > 700 K); parabolic scale growth limit.',
    methodNotes:
      'Computes exposure hours until parabolic oxide growth/ablation consumes 25% of structural wall thickness. Inactive in inert/vacuum atmospheres.',
  },
  {
    id: 'radiation_damage',
    name: 'Radiation Displacement & Void Swelling',
    shortName: 'Radiation Damage',
    domain: 'environmental',
    evaluationKind: 'capacity_above_demand',
    stressorName: 'Accumulated Dose',
    stressorSymbol: 'dpa',
    stressorUnit: 'dpa',
    equationDisplay: 'dpa_fail = dpa_crit · f_T(T / T_m)   [f_T = 1.0 in 0.30–0.55 T_m swelling window]',
    requiredInputs: ['dpa_swelling_threshold', 'melting_point'],
    optionalInputs: [],
    requiredServiceFields: ['neutronDoseDpa', 'operatingTempK'],
    validRangeSummary: 'Fast-neutron / ion displacement regime; accounts for peak void swelling at 0.30–0.55 T_m.',
    methodNotes:
      'Evaluates allowable cumulative displacement damage (dpa) before >5% void swelling or severe irradiation embrittlement, applying a swelling-window temperature factor.',
  },
  {
    id: 'dielectric_breakdown',
    name: 'Dielectric Breakdown (Thickness-Scaled)',
    shortName: 'Dielectric Breakdown',
    domain: 'electrical',
    evaluationKind: 'capacity_above_demand',
    stressorName: 'Applied Electric Field',
    stressorSymbol: 'E_field',
    stressorUnit: 'kV/mm',
    equationDisplay: 'E_fail = E_bd · (1 mm / t_wall)^0.25 · f_T(T / T_max)',
    requiredInputs: ['dielectric_strength'],
    optionalInputs: ['max_service_temp'],
    requiredServiceFields: ['electricFieldKVmm', 'wallThicknessMm', 'operatingTempK'],
    validRangeSummary: 'Solid inorganic/polymer insulators; inverse power-law thickness scaling and thermal derating.',
    methodNotes:
      'Scales 1-mm reference dielectric breakdown strength E_bd to actual insulator thickness t_wall via Weibull volume law (t^-0.25) with thermal runaway derating above 0.65·T_max.',
  },
  {
    id: 'impact_energy',
    name: 'EN 1621 Transmitted Force (Ambient Impact)',
    shortName: 'Impact Force (EN 1621)',
    domain: 'impact',
    evaluationKind: 'response_below_limit',
    stressorName: 'Peak Transmitted Force',
    stressorSymbol: 'F_peak',
    stressorUnit: 'kN',
    equationDisplay: 'F_peak(E) = 1.35·F_pl + √(2·k_bot·max(0, E − E_cap)) / 1000  ≤  F_allow (EN 1621 kN)',
    requiredInputs: ['plateau_stress', 'densification_strain'],
    optionalInputs: ['youngs_modulus'],
    requiredServiceFields: ['impactEnergyJ', 'impactAreaCm2', 'padThicknessMm', 'impactForceLimitKN'],
    validRangeSummary: 'EN 1621 cellular foam / elastomer impact attenuation judged by peak transmitted force (kN) below allowable limit.',
    methodNotes:
      'Computes plateau transmitted force F_pl = (σ_pl·A_imp)/10 (kN) up to lock-up energy E_cap = 0.85·σ_pl·ε_D·V (J), plus densified bottom-out force spike √(2·k_bot·ΔE)/1000 (kN) compared directly against EN 1621 F_allow (kN).',
  },
  {
    id: 'impact_thermal_window',
    name: 'EN 1621 Hot / Cold Transmitted Force Window',
    shortName: 'Hot/Cold Impact (kN)',
    domain: 'impact',
    evaluationKind: 'response_below_limit',
    stressorName: 'Worst-Temp Peak Force',
    stressorSymbol: 'F_peak(T)',
    stressorUnit: 'kN',
    equationDisplay: 'F_peak,env = max( F_peak(T_cold, T_g) , F_peak(T_hot, T_max) )  ≤  F_allow (kN)',
    requiredInputs: ['plateau_stress', 'densification_strain', 'glass_transition_temp', 'max_service_temp'],
    optionalInputs: ['youngs_modulus'],
    requiredServiceFields: [
      'impactEnergyJ',
      'impactAreaCm2',
      'padThicknessMm',
      'impactTempMinK',
      'impactTempMaxK',
      'impactForceLimitKN',
    ],
    validRangeSummary: 'Evaluates EN 1621 peak transmitted force (kN) at cold extreme T_cold (glassy stiffening near T_g) and hot extreme T_hot (softening bottom-out near T_max).',
    methodNotes:
      'Models cold viscoelastic stiffening (raised plateau force & reduced usable stroke near T_g) and hot thermal softening (early bottom-out near T_max), comparing the governing worst-case transmitted force (kN) against F_allow.',
  },
  {
    id: 'impact_repeat_hits',
    name: 'EN 1621 Repeat-Hit Transmitted Force Degradation',
    shortName: 'Repeat Hits (kN)',
    domain: 'impact',
    evaluationKind: 'response_below_limit',
    stressorName: 'Strike-N Peak Force',
    stressorSymbol: 'F_peak(N)',
    stressorUnit: 'kN',
    equationDisplay: 'F_peak(N) using E_cap(N) = E_1 · (1 − 0.65·(CS/100)·u^1.25)^(N−1)  ≤  F_allow (kN)',
    requiredInputs: ['plateau_stress', 'densification_strain', 'compression_set'],
    optionalInputs: ['youngs_modulus'],
    requiredServiceFields: [
      'impactEnergyJ',
      'impactAreaCm2',
      'padThicknessMm',
      'impactRepeatCount',
      'impactForceLimitKN',
    ],
    validRangeSummary: 'Same-site multi-impact transmitted force (kN) after ASTM D3574/D395 permanent compression set CS (%).',
    methodNotes:
      'Computes residual cushion energy capacity on strike N from permanent compression set CS and evaluates the resulting strike-N peak transmitted force (kN) against the EN 1621 limit F_allow.',
  },
];

export const FAILURE_MODE_MAP: Record<FailureModeId, FailureModeSpec> =
  FAILURE_MODE_LIBRARY.reduce(
    (acc, spec) => {
      acc[spec.id] = spec;
      return acc;
    },
    {} as Record<FailureModeId, FailureModeSpec>,
  );

export type NumericPropertyValues = Partial<Record<MaterialPropertyKey, number>>;

export interface ModePointEvaluation {
  /** For capacity_above_demand: failure threshold (null if inactive). For response_below_limit: EN 1621 allowable force ceiling F_allow (kN). */
  failureLimit: number | null;
  /** For capacity_above_demand: service stressor demand. For response_below_limit: predicted Peak Transmitted Force F_peak (kN). */
  serviceDemand: number;
  /** Optional critical impact energy (J) where transmitted force crosses F_allow. */
  criticalEnergyJ?: number;
  governingSubMode?: string;
  inactive?: boolean;
  warnings: string[];
}

export function checkServiceFieldReadiness(
  requiredFields: ServiceFieldKey[],
  service: ServiceConditions,
  provenance?: ServiceProvenanceMap,
): { missing: ServiceFieldKey[]; unconfirmed: ServiceFieldKey[] } {
  const missing: ServiceFieldKey[] = [];
  const unconfirmed: ServiceFieldKey[] = [];
  for (const f of requiredFields) {
    if (service[f] === null || service[f] === undefined) {
      missing.push(f);
    } else if (provenance && provenance[f] === 'assumed') {
      unconfirmed.push(f);
    }
  }
  return { missing, unconfirmed };
}

export interface ModeNumericResult {
  failureLimit: number | null;
  serviceDemand: number;
  inactive: boolean;
}

function evaluateModeCore(
  modeId: FailureModeId,
  vals: NumericPropertyValues,
  service: ServiceConditions,
  withMeta: true,
): ModePointEvaluation | null;
function evaluateModeCore(
  modeId: FailureModeId,
  vals: NumericPropertyValues,
  service: ServiceConditions,
  withMeta: false,
): ModeNumericResult | null;
function evaluateModeCore(
  modeId: FailureModeId,
  vals: NumericPropertyValues,
  service: ServiceConditions,
  withMeta: boolean,
): ModePointEvaluation | ModeNumericResult | null {
  switch (modeId) {
    case 'overheating': {
      const tm = vals.melting_point;
      const opT = service.operatingTempK;
      if (tm === undefined || tm <= 0 || opT === null) return null;
      const tmax = vals.max_service_temp;
      const hasTmax = tmax !== undefined && tmax > 0;
      const limit = hasTmax ? Math.min(tmax, 0.85 * tm) : 0.75 * tm;
      if (!withMeta) return { failureLimit: limit, serviceDemand: opT, inactive: false };
      const warnings: string[] = [];
      let subMode: string;
      if (hasTmax) {
        subMode = tmax <= 0.85 * tm ? 'Continuous T_max ceiling' : '0.85·T_m solidus ceiling';
      } else {
        subMode = '0.75·T_m homologous limit (T_max unreported)';
        warnings.push('T_max not reported; using conservative 0.75·T_m homologous thermal ceiling.');
      }
      if (opT > tm) {
        warnings.push('Operating temperature exceeds solidus melting/decomposition point T_m.');
      }
      return { failureLimit: limit, serviceDemand: opT, governingSubMode: subMode, warnings };
    }

    case 'thermal_shock': {
      const sy = vals.yield_strength;
      const E = vals.youngs_modulus;
      const nu = vals.poissons_ratio;
      const alpha = vals.thermal_expansion;
      const dT = service.deltaTempK;
      if (sy === undefined || E === undefined || nu === undefined || alpha === undefined || dT === null) return null;
      if (E <= 0 || alpha <= 0 || nu >= 0.5 || nu < 0) return null;
      const deltaTFail = (sy * (1 - nu)) / (E * alpha * 1e-3);
      if (!withMeta) return { failureLimit: deltaTFail, serviceDemand: dT, inactive: false };
      const k = vals.thermal_conductivity;
      const subMode =
        k !== undefined
          ? `Severe quench R (R' = ${((k * deltaTFail) / 1000).toFixed(1)} kW/m)`
          : 'Severe quench R (Bi → ∞ lower bound)';
      const warnings =
        dT > 1000 ? ['Large ΔT (>1000 K) may violate constant-E/constant-α linear elastic assumption.'] : [];
      return { failureLimit: deltaTFail, serviceDemand: dT, governingSubMode: subMode, warnings };
    }

    case 'thermal_expansion_mismatch': {
      const sy = vals.yield_strength;
      const E = vals.youngs_modulus;
      const nu = vals.poissons_ratio;
      const alpha = vals.thermal_expansion;
      const dT = service.deltaTempK;
      const matingCte = service.matingCtePpmK;
      if (
        sy === undefined ||
        E === undefined ||
        nu === undefined ||
        alpha === undefined ||
        dT === null ||
        matingCte === null
      ) {
        return null;
      }
      if (E <= 0 || nu >= 0.5 || nu < 0) return null;
      const deltaAlpha = Math.abs(alpha - matingCte);
      if (deltaAlpha < 0.05) {
        if (!withMeta) return { failureLimit: null, serviceDemand: dT, inactive: true };
        return {
          failureLimit: null,
          serviceDemand: dT,
          governingSubMode: `Matched CTE (|Δα| < 0.05 ppm/K vs ${matingCte} ppm/K)`,
          inactive: true,
          warnings: ['Material CTE closely matches mating substrate; mismatch strain negligible.'],
        };
      }
      const deltaTFail = (sy * (1 - nu)) / (E * deltaAlpha * 1e-3);
      if (!withMeta) return { failureLimit: deltaTFail, serviceDemand: dT, inactive: false };
      return {
        failureLimit: deltaTFail,
        serviceDemand: dT,
        governingSubMode: `Biaxial mismatch |Δα| = ${deltaAlpha.toFixed(2)} ppm/K (mating ${matingCte} ppm/K)`,
        warnings: [],
      };
    }

    case 'yield_fracture': {
      const sy = vals.yield_strength;
      const kic = vals.fracture_toughness;
      const applied = service.appliedStressMPa;
      const flawMm = service.initialFlawMm;
      const Yraw = service.geometryFactorY;
      if (sy === undefined || kic === undefined || sy <= 0 || kic <= 0) return null;
      if (applied === null || flawMm === null || Yraw === null) return null;
      const a0Meters = Math.max(1e-6, flawMm * 1e-3);
      const Y = Math.max(0.5, Yraw);
      const sigmaFrac = kic / (Y * Math.sqrt(Math.PI * a0Meters));
      const limit = Math.min(sy, sigmaFrac);
      if (!withMeta) return { failureLimit: limit, serviceDemand: applied, inactive: false };
      const brittle = sigmaFrac < sy;
      return {
        failureLimit: limit,
        serviceDemand: applied,
        governingSubMode: brittle ? `Brittle LEFM fracture (a_0 = ${flawMm} mm)` : 'Ductile yielding (σ_y)',
        warnings: brittle
          ? [`Flaw-sensitive regime: LEFM fracture (${sigmaFrac.toFixed(2)} MPa) occurs before bulk yield (${sy.toFixed(2)} MPa).`]
          : [],
      };
    }

    case 'buckling': {
      const E = vals.youngs_modulus;
      const nu = vals.poissons_ratio;
      const sy = vals.yield_strength;
      const applied = service.appliedStressMPa;
      const wall = service.wallThicknessMm;
      const span = service.unsupportedSpanMm;
      if (E === undefined || nu === undefined || sy === undefined || E <= 0 || sy <= 0 || nu >= 0.5 || nu < 0) {
        return null;
      }
      if (applied === null || wall === null || span === null) return null;
      const t = Math.max(0.1, wall);
      const L = Math.max(1, span);
      const ratio = t / L;
      const sigmaElastic = ((4.0 * Math.PI * Math.PI * (E * 1000)) / (12 * (1 - nu * nu))) * ratio * ratio;
      const limit = Math.min(sy, sigmaElastic);
      if (!withMeta) return { failureLimit: limit, serviceDemand: applied, inactive: false };
      const subMode =
        sigmaElastic < sy
          ? `Elastic buckling (t/L = ${ratio.toFixed(3)}, k_b = 4.0)`
          : `Yield-capped short-column crippling (t/L = ${ratio.toFixed(3)})`;
      const warnings =
        ratio > 0.1 ? ['Wall thickness ratio t/L > 0.10 exits thin-plate Kirchhoff regime; shear deformation applies.'] : [];
      return { failureLimit: limit, serviceDemand: applied, governingSubMode: subMode, warnings };
    }

    case 'interlaminar_delamination': {
      const ilss = vals.ilss;
      const shear = service.interlaminarShearMPa;
      const opT = service.operatingTempK;
      if (ilss === undefined || ilss <= 0 || shear === null || opT === null) return null;
      const tmax = vals.max_service_temp;
      let thermalFactor = 1.0;
      let tempRatio = 0;
      if (tmax !== undefined && tmax > 0) {
        tempRatio = opT / tmax;
        if (tempRatio > 0.7) thermalFactor = Math.max(0.35, 1 - 1.4 * (tempRatio - 0.7));
      }
      const limit = ilss * thermalFactor;
      if (!withMeta) return { failureLimit: limit, serviceDemand: shear, inactive: false };
      const warnings =
        tempRatio > 0.7
          ? [`Operating at ${(tempRatio * 100).toFixed(0)}% of T_max applies ${(thermalFactor * 100).toFixed(0)}% matrix ILSS retention.`]
          : [];
      return {
        failureLimit: limit,
        serviceDemand: shear,
        governingSubMode: `Short-beam shear ILSS (${(thermalFactor * 100).toFixed(0)}% thermal retention)`,
        warnings,
      };
    }

    case 'fatigue': {
      const se = vals.fatigue_limit;
      const b = vals.basquin_exponent;
      const cycStress = service.cyclicStressAmpMPa;
      const cycles = service.targetCycles;
      if (se === undefined || b === undefined || se <= 0 || b >= 0) return null;
      if (cycStress === null || cycles === null) return null;
      const N = Math.max(1e3, cycles);
      let sigmaFail = se * Math.pow(N / 1e7, b);
      const utsCapped = vals.uts !== undefined && vals.uts > 0 && sigmaFail > 0.9 * vals.uts;
      if (utsCapped) sigmaFail = 0.9 * vals.uts!;
      if (!withMeta) return { failureLimit: sigmaFail, serviceDemand: cycStress, inactive: false };
      const warnings: string[] = [];
      if (cycles < 1e3) {
        warnings.push('Target cycles < 10³ enters low-cycle plastic fatigue; Basquin elastic law clamped at 10³.');
      }
      if (cycles > 1e8) {
        warnings.push('Target cycles > 10⁸ enters gigacycle regime beyond 10⁷-cycle Basquin calibration.');
      }
      return {
        failureLimit: sigmaFail,
        serviceDemand: cycStress,
        governingSubMode: utsCapped ? 'Low-cycle cap (0.9·σ_uts)' : `Basquin S-N at N = ${N.toExponential(1)}`,
        warnings,
      };
    }

    case 'creep': {
      const tm = vals.melting_point;
      const qc = vals.creep_activation_energy;
      const n = vals.creep_exponent;
      const ac = vals.creep_prefactor;
      const opT = service.operatingTempK;
      const applied = service.appliedStressMPa;
      const hrs = service.serviceHours;
      if (tm === undefined || qc === undefined || n === undefined || ac === undefined) return null;
      if (tm <= 0 || qc <= 0 || n <= 0 || ac <= 0) return null;
      if (opT === null || applied === null || hrs === null) return null;
      const T = Math.max(100, opT);
      const homologous = T / tm;
      if (applied <= 0) {
        if (!withMeta) return { failureLimit: null, serviceDemand: 0, inactive: true };
        return {
          failureLimit: null,
          serviceDemand: 0,
          governingSubMode: 'No sustained load (0 MPa); creep inactive',
          inactive: true,
          warnings: ['Sustained applied stress is 0 MPa; power-law creep is not active without sustained load.'],
        };
      }
      if (homologous < 0.35) {
        if (!withMeta) return { failureLimit: null, serviceDemand: applied, inactive: true };
        return {
          failureLimit: null,
          serviceDemand: applied,
          governingSubMode: `Thermally arrested (T/T_m = ${homologous.toFixed(2)} < 0.35)`,
          inactive: true,
          warnings: [`Homologous temperature T/T_m = ${homologous.toFixed(2)} < 0.35; diffusional creep is thermally arrested.`],
        };
      }
      const ts = Math.max(1, hrs) * 3600;
      const arrhenius = Math.exp(-qc / (GAS_CONSTANT_KJ * T));
      const rawLimit = Math.pow(0.01 / Math.max(1e-300, ac * ts * arrhenius), 1 / n);
      const cap = vals.yield_strength !== undefined && vals.yield_strength > 0 ? vals.yield_strength : 5000;
      const cappedLimit = Math.min(rawLimit, cap);
      if (!withMeta) return { failureLimit: cappedLimit, serviceDemand: applied, inactive: false };
      const warnings =
        homologous > 0.85
          ? [`T/T_m = ${homologous.toFixed(2)} > 0.85; tertiary creep and thermal softening accelerate rapidly.`]
          : [];
      return {
        failureLimit: cappedLimit,
        serviceDemand: applied,
        governingSubMode: `1% strain in ${hrs.toLocaleString()} h (T/T_m = ${homologous.toFixed(2)})`,
        warnings,
      };
    }

    case 'corrosion': {
      const rCorr = vals.corrosion_rate_ref;
      const sev = service.corrosiveEnvSeverity;
      const opT = service.operatingTempK;
      const wall = service.wallThicknessMm;
      const hrs = service.serviceHours;
      if (rCorr === undefined || rCorr <= 0) return null;
      if (sev === null || opT === null || wall === null || hrs === null) return null;
      const requiredYears = Math.max(0.01, hrs / 8760);
      if (sev <= 0) {
        if (!withMeta) return { failureLimit: null, serviceDemand: requiredYears, inactive: true };
        return {
          failureLimit: null,
          serviceDemand: requiredYears,
          governingSubMode: 'Inert / vacuum environment (S_env = 0)',
          inactive: true,
          warnings: ['Environment severity is 0 (inert/vacuum); uniform corrosion inactive.'],
        };
      }
      const thermalAccel = Math.min(25, Math.exp(0.015 * Math.max(0, opT - 300)));
      const effectiveRate = rCorr * sev * thermalAccel;
      const allowableLossMm = 0.5 * Math.max(0.1, wall);
      const failYears = allowableLossMm / Math.max(1e-9, effectiveRate);
      if (!withMeta) return { failureLimit: failYears, serviceDemand: requiredYears, inactive: false };
      const warnings =
        opT > 600
          ? ['T > 600 K exceeds aqueous corrosion scaling; high-temperature dry oxidation testing applies instead.']
          : [];
      return {
        failureLimit: failYears,
        serviceDemand: requiredYears,
        governingSubMode: `50% wall loss (${allowableLossMm.toFixed(1)} mm at ${effectiveRate.toFixed(3)} mm/yr)`,
        warnings,
      };
    }

    case 'oxidation_ablation': {
      const kp = vals.oxidation_rate_kp;
      const tm = vals.melting_point;
      const ox = service.oxidizingAtmosphere;
      const opT = service.operatingTempK;
      const wall = service.wallThicknessMm;
      const hrs = service.serviceHours;
      if (kp === undefined || tm === undefined || kp <= 0 || tm <= 0) return null;
      if (ox === null || opT === null || wall === null || hrs === null) return null;
      if (!ox) {
        if (!withMeta) return { failureLimit: null, serviceDemand: hrs, inactive: true };
        return {
          failureLimit: null,
          serviceDemand: hrs,
          governingSubMode: 'Inert / vacuum atmosphere (no O₂ flux)',
          inactive: true,
          warnings: ['Non-oxidizing atmosphere configured; high-temperature oxidation recession inactive.'],
        };
      }
      const tRef = vals.max_service_temp ?? 0.65 * tm;
      const tempFactor = Math.min(40, Math.max(0.05, Math.exp(8.0 * (opT / tRef - 1))));
      const kpEff = kp * tempFactor;
      const allowableRecessionMm = 0.25 * Math.max(0.1, wall);
      const failHours = (allowableRecessionMm * allowableRecessionMm) / Math.max(1e-12, kpEff);
      if (!withMeta) return { failureLimit: failHours, serviceDemand: hrs, inactive: false };
      return {
        failureLimit: failHours,
        serviceDemand: hrs,
        governingSubMode: `25% recession (${allowableRecessionMm.toFixed(2)} mm; k_p,eff = ${kpEff.toExponential(2)} mm²/h)`,
        warnings: [],
      };
    }

    case 'radiation_damage': {
      const dpaCrit = vals.dpa_swelling_threshold;
      const tm = vals.melting_point;
      const dpa = service.neutronDoseDpa;
      const opT = service.operatingTempK;
      if (dpaCrit === undefined || tm === undefined || dpaCrit <= 0 || tm <= 0) return null;
      if (dpa === null || opT === null) return null;
      if (dpa <= 0) {
        if (!withMeta) return { failureLimit: null, serviceDemand: 0, inactive: true };
        return {
          failureLimit: null,
          serviceDemand: 0,
          governingSubMode: 'No radiation flux specified (0 dpa)',
          inactive: true,
          warnings: ['Service neutron dose is 0 dpa; radiation damage inactive for current environment.'],
        };
      }
      const homologous = opT / tm;
      const inSwellingWindow = homologous >= 0.30 && homologous <= 0.55;
      const limit = dpaCrit * (inSwellingWindow ? 1.0 : 1.35);
      if (!withMeta) return { failureLimit: limit, serviceDemand: dpa, inactive: false };
      const subMode = inSwellingWindow
        ? `Peak void-swelling window (T/T_m = ${homologous.toFixed(2)})`
        : homologous < 0.30
          ? `Low-T irradiation hardening (T/T_m = ${homologous.toFixed(2)})`
          : `High-T He-embrittlement regime (T/T_m = ${homologous.toFixed(2)})`;
      const warnings = inSwellingWindow
        ? ['Operating inside peak void-swelling homologous temperature window (0.30–0.55 T_m).']
        : [];
      return { failureLimit: limit, serviceDemand: dpa, governingSubMode: subMode, warnings };
    }

    case 'dielectric_breakdown': {
      const ebd = vals.dielectric_strength;
      const eField = service.electricFieldKVmm;
      const wall = service.wallThicknessMm;
      const opT = service.operatingTempK;
      if (ebd === undefined || ebd <= 0) return null;
      if (eField === null || wall === null || opT === null) return null;
      const t = Math.max(0.05, wall);
      const thicknessFactor = Math.pow(1.0 / t, 0.25);
      let thermalFactor = 1.0;
      let tempRatio = 0;
      if (vals.max_service_temp !== undefined && vals.max_service_temp > 0) {
        tempRatio = opT / vals.max_service_temp;
        if (tempRatio > 0.65) thermalFactor = Math.max(0.4, 1 - 1.2 * (tempRatio - 0.65));
      }
      const limit = ebd * thicknessFactor * thermalFactor;
      if (!withMeta) return { failureLimit: limit, serviceDemand: eField, inactive: false };
      const warnings =
        tempRatio > 0.65
          ? [`Elevated T (${(tempRatio * 100).toFixed(0)}% of T_max) reduces dielectric margin to ${(thermalFactor * 100).toFixed(0)}%.`]
          : [];
      return {
        failureLimit: limit,
        serviceDemand: eField,
        governingSubMode: `Weibull t^-0.25 scaling (t = ${t.toFixed(2)} mm)`,
        warnings,
      };
    }

    case 'impact_energy': {
      const spl = vals.plateau_stress;
      const epsD = vals.densification_strain;
      const energyJ = service.impactEnergyJ;
      const areaCm2 = service.impactAreaCm2;
      const padMm = service.padThicknessMm;
      const forceLimitKN = service.impactForceLimitKN;
      if (spl === undefined || epsD === undefined || spl <= 0 || epsD <= 0 || epsD >= 1) return null;
      if (energyJ === null || areaCm2 === null || padMm === null || forceLimitKN === null || forceLimitKN <= 0) {
        return null;
      }
      if (energyJ <= 0) {
        if (!withMeta) return { failureLimit: null, serviceDemand: 0, inactive: true };
        return {
          failureLimit: null,
          serviceDemand: 0,
          governingSubMode: 'No impact energy specified (0 J)',
          inactive: true,
          warnings: ['Impact energy is 0 J; ambient EN 1621 impact evaluation inactive.'],
        };
      }
      const imp = computeImpactPeakForceKN({
        plateauStressMPa: spl,
        densificationStrain: epsD,
        youngsModulusGPa: vals.youngs_modulus,
        impactAreaCm2: areaCm2,
        padThicknessMm: padMm,
        impactEnergyJ: energyJ,
      });
      if (!withMeta) return { failureLimit: forceLimitKN, serviceDemand: imp.peakForceKN, inactive: false };
      const critE = solveCriticalImpactEnergyJ({
        plateauForceKN: imp.plateauForceKN,
        energyCapJ: imp.energyCapJ,
        kBotNm: imp.kBotNm,
        forceLimitKN,
      });
      const warnings = imp.bottomedOut
        ? [
            `Impact (${energyJ.toFixed(1)} J) exceeds cellular plateau lock-up (${imp.energyCapJ.toFixed(1)} J); densified bottom-out drives peak transmitted force to ${imp.peakForceKN.toFixed(1)} kN.`,
          ]
        : [];
      return {
        failureLimit: forceLimitKN,
        serviceDemand: imp.peakForceKN,
        criticalEnergyJ: critE,
        governingSubMode: imp.bottomedOut
          ? `Bottom-out spike above ${imp.energyCapJ.toFixed(1)} J lock-up (E_crit = ${critE.toFixed(1)} J at ${forceLimitKN} kN)`
          : `Cellular plateau attenuation (F_pl = ${imp.plateauForceKN.toFixed(1)} kN; lock-up at ${imp.energyCapJ.toFixed(1)} J)`,
        warnings,
      };
    }

    case 'impact_thermal_window': {
      const spl = vals.plateau_stress;
      const epsD = vals.densification_strain;
      const tg = vals.glass_transition_temp;
      const tmax = vals.max_service_temp;
      const energyJ = service.impactEnergyJ;
      const areaCm2 = service.impactAreaCm2;
      const padMm = service.padThicknessMm;
      const tMin = service.impactTempMinK;
      const tMax = service.impactTempMaxK;
      const forceLimitKN = service.impactForceLimitKN;
      if (spl === undefined || epsD === undefined || tg === undefined || tmax === undefined) return null;
      if (spl <= 0 || epsD <= 0 || epsD >= 1 || tg <= 0 || tmax <= 0) return null;
      if (
        energyJ === null ||
        areaCm2 === null ||
        padMm === null ||
        tMin === null ||
        tMax === null ||
        forceLimitKN === null ||
        forceLimitKN <= 0
      ) {
        return null;
      }
      if (energyJ <= 0) {
        if (!withMeta) return { failureLimit: null, serviceDemand: 0, inactive: true };
        return {
          failureLimit: null,
          serviceDemand: 0,
          governingSubMode: 'No impact energy specified (0 J)',
          inactive: true,
          warnings: ['Impact energy is 0 J; hot/cold EN 1621 evaluation inactive.'],
        };
      }
      const coldRes = computeImpactPeakForceAtTempKN({
        tempK: tMin,
        plateauStressMPa: spl,
        densificationStrain: epsD,
        youngsModulusGPa: vals.youngs_modulus,
        tgK: tg,
        tMaxK: tmax,
        impactAreaCm2: areaCm2,
        padThicknessMm: padMm,
        impactEnergyJ: energyJ,
      });
      const hotRes = computeImpactPeakForceAtTempKN({
        tempK: tMax,
        plateauStressMPa: spl,
        densificationStrain: epsD,
        youngsModulusGPa: vals.youngs_modulus,
        tgK: tg,
        tMaxK: tmax,
        impactAreaCm2: areaCm2,
        padThicknessMm: padMm,
        impactEnergyJ: energyJ,
      });
      const coldGoverns = coldRes.peakForceKN >= hotRes.peakForceKN;
      const gov = coldGoverns ? coldRes : hotRes;
      if (!withMeta) return { failureLimit: forceLimitKN, serviceDemand: gov.peakForceKN, inactive: false };
      const critE = solveCriticalImpactEnergyJ({
        plateauForceKN: gov.plateauForceKN,
        energyCapJ: gov.energyCapJ,
        kBotNm: gov.kBotNm,
        forceLimitKN,
      });
      const warnings: string[] = [];
      if (tMin <= tg + 10) {
        warnings.push(
          `Cold conditioning (${tMin} K) approaches/drops below T_g (${tg.toFixed(0)} K); glassy stiffening elevates transmitted force to ${coldRes.peakForceKN.toFixed(1)} kN.`,
        );
      }
      if (tMax >= tmax * 0.9) {
        warnings.push(
          `Hot conditioning (${tMax} K) approaches T_max (${tmax.toFixed(0)} K); matrix softening causes premature bottom-out (${hotRes.peakForceKN.toFixed(1)} kN).`,
        );
      }
      return {
        failureLimit: forceLimitKN,
        serviceDemand: gov.peakForceKN,
        criticalEnergyJ: critE,
        governingSubMode: coldGoverns
          ? `Cold stiffening governs at ${tMin} K (${coldRes.peakForceKN.toFixed(1)} kN vs ${hotRes.peakForceKN.toFixed(1)} kN hot; T_g = ${tg.toFixed(0)} K)`
          : `Hot softening governs at ${tMax} K (${hotRes.peakForceKN.toFixed(1)} kN vs ${coldRes.peakForceKN.toFixed(1)} kN cold; T_max = ${tmax.toFixed(0)} K)`,
        warnings,
      };
    }

    case 'impact_repeat_hits': {
      const spl = vals.plateau_stress;
      const epsD = vals.densification_strain;
      const cs = vals.compression_set;
      const energyJ = service.impactEnergyJ;
      const areaCm2 = service.impactAreaCm2;
      const padMm = service.padThicknessMm;
      const hits = service.impactRepeatCount;
      const forceLimitKN = service.impactForceLimitKN;
      if (spl === undefined || epsD === undefined || cs === undefined) return null;
      if (spl <= 0 || epsD <= 0 || epsD >= 1 || cs <= 0) return null;
      if (
        energyJ === null ||
        areaCm2 === null ||
        padMm === null ||
        hits === null ||
        forceLimitKN === null ||
        forceLimitKN <= 0
      ) {
        return null;
      }
      if (energyJ <= 0 || hits <= 0) {
        if (!withMeta) return { failureLimit: null, serviceDemand: 0, inactive: true };
        return {
          failureLimit: null,
          serviceDemand: 0,
          governingSubMode: 'No impact energy or strike count specified',
          inactive: true,
          warnings: ['Impact energy or repeat strike count is 0; repeat-hit evaluation inactive.'],
        };
      }
      const hitN = computeImpactPeakForceAtHitN({
        hitNumber: hits,
        plateauStressMPa: spl,
        densificationStrain: epsD,
        youngsModulusGPa: vals.youngs_modulus,
        compressionSetPct: cs,
        impactAreaCm2: areaCm2,
        padThicknessMm: padMm,
        impactEnergyJ: energyJ,
      });
      if (!withMeta) return { failureLimit: forceLimitKN, serviceDemand: hitN.peakForceKN, inactive: false };
      const hit1 = computeImpactPeakForceAtHitN({
        hitNumber: 1,
        plateauStressMPa: spl,
        densificationStrain: epsD,
        youngsModulusGPa: vals.youngs_modulus,
        compressionSetPct: cs,
        impactAreaCm2: areaCm2,
        padThicknessMm: padMm,
        impactEnergyJ: energyJ,
      });
      const critE = solveCriticalImpactEnergyJ({
        plateauForceKN: hitN.plateauForceKN,
        energyCapJ: hitN.energyCapJ,
        kBotNm: hitN.kBotNm,
        forceLimitKN,
      });
      const warnings =
        cs > 35
          ? [`High permanent compression set (${cs.toFixed(0)}%) indicates single-use crushable foam behavior.`]
          : [];
      return {
        failureLimit: forceLimitKN,
        serviceDemand: hitN.peakForceKN,
        criticalEnergyJ: critE,
        governingSubMode: `Strike #${hits}: ${hitN.peakForceKN.toFixed(1)} kN (strike #1: ${hit1.peakForceKN.toFixed(1)} kN; CS = ${cs.toFixed(1)}%)`,
        warnings,
      };
    }
  }
}

export function evaluateModePoint(
  modeId: FailureModeId,
  vals: NumericPropertyValues,
  service: ServiceConditions,
): ModePointEvaluation | null {
  return evaluateModeCore(modeId, vals, service, true);
}

/**
 * Zero-allocation numeric fast path used inside seeded Monte Carlo and OAT sensitivity loops.
 * Delegates directly to the single evaluateModeCore physics kernel without formatting diagnostics.
 */
export function evaluateModeLimitNumeric(
  modeId: FailureModeId,
  vals: NumericPropertyValues,
  service: ServiceConditions,
): ModeNumericResult | null {
  return evaluateModeCore(modeId, vals, service, false);
}

export function extractNominalValues(props: MaterialPropertyMap): NumericPropertyValues {
  const vals: NumericPropertyValues = {};
  for (const [k, rec] of Object.entries(props) as [MaterialPropertyKey, MaterialPropertyMap[MaterialPropertyKey]][]) {
    if (rec.status !== 'missing' && rec.value !== null && Number.isFinite(rec.value)) {
      vals[k] = rec.value;
    }
  }
  return vals;
}

export function classifyUtilization(
  utilization: number,
  inactive?: boolean,
): ScreeningStatus {
  if (inactive) return 'inactive';
  if (utilization >= 0.90) return 'critical';
  if (utilization >= 0.60) return 'marginal';
  return 'nominal';
}

export function getServiceDemandForMode(
  modeId: FailureModeId,
  service: ServiceConditions,
): number | null {
  switch (modeId) {
    case 'overheating':
      return service.operatingTempK;
    case 'thermal_shock':
    case 'thermal_expansion_mismatch':
      return service.deltaTempK;
    case 'yield_fracture':
    case 'buckling':
    case 'creep':
      return service.appliedStressMPa;
    case 'interlaminar_delamination':
      return service.interlaminarShearMPa;
    case 'fatigue':
      return service.cyclicStressAmpMPa;
    case 'radiation_damage':
      return service.neutronDoseDpa;
    case 'corrosion':
      return service.serviceHours !== null ? service.serviceHours / 8760 : null;
    case 'oxidation_ablation':
      return service.serviceHours;
    case 'dielectric_breakdown':
      return service.electricFieldKVmm;
    case 'impact_energy':
    case 'impact_thermal_window':
    case 'impact_repeat_hits':
      // For EN 1621 impact modes, transmitted force (kN) is computed by the model and compared against impactForceLimitKN
      return null;
  }
}

const STATUS_SORT_ORDER: Record<ScreeningStatus, number> = {
  critical: 0,
  marginal: 1,
  nominal: 2,
  not_assessed: 3,
  inactive: 4,
  unassessable: 5,
  excluded: 6,
};

function makeIncompleteScreening(params: {
  spec: FailureModeSpec;
  selection: TestSelectionDecision;
  status: 'excluded' | 'unassessable' | 'not_assessed';
  assumedInputKeys: MaterialPropertyKey[];
  missingInputKeys: MaterialPropertyKey[];
  missingServiceFields?: ServiceFieldKey[];
  unconfirmedServiceFields?: ServiceFieldKey[];
  serviceDemand: number | null;
  warning: string;
  aiSuggested?: ModeSuggestion;
}): ScreeningResult {
  return {
    modeId: params.spec.id,
    spec: params.spec,
    selection: params.selection,
    status: params.status,
    evaluable: false,
    usesAssumedInputs: params.assumedInputKeys.length > 0,
    assumedInputKeys: params.assumedInputKeys,
    missingInputKeys: params.missingInputKeys,
    missingServiceFields: params.missingServiceFields,
    unconfirmedServiceFields: params.unconfirmedServiceFields,
    serviceDemand: params.serviceDemand,
    nominalFailureLimit: null,
    utilizationRatio: null,
    safetyFactor: null,
    validityWarnings: [params.warning],
    aiSuggested: params.aiSuggested,
  };
}

/**
 * Stage 2: Adaptive Material × Use screening across the 15-mode closed library.
 * - Requires classFit.valid (otherwise excludes all modes).
 * - Requires confirmed non-null service conditions before evaluating margins (missing/unconfirmed -> 'not_assessed', NEVER 'nominal').
 * - Modes missing required material properties -> 'unassessable'.
 */
export function runFailureScreening(
  props: MaterialPropertyMap,
  service: ServiceConditions,
  options: {
    materialClass?: MaterialClass;
    useCase?: ApplicationUseCase;
    aiSuggestions?: ModeSuggestion[];
    userOverrides?: Partial<Record<FailureModeId, boolean>>;
    serviceProvenance?: ServiceProvenanceMap;
    classFit?: ClassFitResult;
  } = {},
): ScreeningResult[] {
  const nominalVals = extractNominalValues(props);
  const materialClass = options.materialClass ?? 'general_structural';
  const useCase = options.useCase ?? 'general_mechanical';
  const aiSuggestions = options.aiSuggestions ?? [];
  const selectionDecisions = selectTestsForMaterialAndUse(
    materialClass,
    useCase,
    aiSuggestions,
    options.userOverrides ?? {},
    options.classFit,
  );
  const decisionMap = new Map<FailureModeId, TestSelectionDecision>(
    selectionDecisions.map((d) => [d.modeId, d]),
  );
  const suggestionMap = new Map(aiSuggestions.map((s) => [s.modeId, s]));

  const results: ScreeningResult[] = FAILURE_MODE_LIBRARY.map((spec) => {
    const selection = decisionMap.get(spec.id)!;
    const missingInputKeys = spec.requiredInputs.filter(
      (k) => props[k].status === 'missing' || props[k].value === null,
    );
    const relevantInputs = [...spec.requiredInputs, ...spec.optionalInputs];
    const assumedInputKeys = relevantInputs.filter((k) => props[k].status === 'assumed');
    const aiSuggested = suggestionMap.get(spec.id);
    const serviceDemand = getServiceDemandForMode(spec.id, service);

    if (!selection.included) {
      return makeIncompleteScreening({
        spec,
        selection,
        status: 'excluded',
        assumedInputKeys,
        missingInputKeys,
        serviceDemand,
        warning: selection.reason,
        aiSuggested,
      });
    }

    // Check missing material inputs first so the user always sees what lab tests are required
    if (missingInputKeys.length > 0) {
      return makeIncompleteScreening({
        spec,
        selection,
        status: 'unassessable',
        assumedInputKeys,
        missingInputKeys,
        serviceDemand,
        warning: `Selected for this Material × Use, but missing required material input(s): ${missingInputKeys.join(', ')}.`,
        aiSuggested,
      });
    }

    // Require real, confirmed service conditions before judging any margin
    const svcReadiness = checkServiceFieldReadiness(spec.requiredServiceFields, service, options.serviceProvenance);
    if (svcReadiness.missing.length > 0 || svcReadiness.unconfirmed.length > 0) {
      const parts: string[] = [];
      if (svcReadiness.missing.length > 0) {
        parts.push(
          `missing service condition(s): ${svcReadiness.missing.map((f) => SERVICE_FIELD_LABELS[f]).join(', ')}`,
        );
      }
      if (svcReadiness.unconfirmed.length > 0) {
        parts.push(
          `unconfirmed assumed condition(s): ${svcReadiness.unconfirmed.map((f) => SERVICE_FIELD_LABELS[f]).join(', ')}`,
        );
      }
      return makeIncompleteScreening({
        spec,
        selection,
        status: 'not_assessed',
        assumedInputKeys,
        missingInputKeys: [],
        missingServiceFields: svcReadiness.missing,
        unconfirmedServiceFields: svcReadiness.unconfirmed,
        serviceDemand,
        warning: `Not assessed — ${parts.join('; ')}. Enter or confirm real service conditions to evaluate margin.`,
        aiSuggested,
      });
    }

    const pt = evaluateModePoint(spec.id, nominalVals, service);
    if (!pt) {
      return makeIncompleteScreening({
        spec,
        selection,
        status: 'unassessable',
        assumedInputKeys,
        missingInputKeys,
        serviceDemand,
        warning: 'Invalid or out-of-domain physical input values.',
        aiSuggested,
      });
    }

    if (pt.inactive || pt.failureLimit === null) {
      return {
        modeId: spec.id,
        spec,
        selection,
        status: 'inactive',
        evaluable: true,
        usesAssumedInputs: assumedInputKeys.length > 0,
        assumedInputKeys,
        missingInputKeys: [],
        serviceDemand: pt.serviceDemand,
        nominalFailureLimit: null,
        utilizationRatio: null,
        safetyFactor: null,
        governingSubMode: pt.governingSubMode,
        validityWarnings: pt.warnings,
        aiSuggested,
      };
    }

    const utilization = pt.failureLimit > 0 ? pt.serviceDemand / pt.failureLimit : 9.99;
    const safetyFactor = pt.serviceDemand > 0 ? pt.failureLimit / pt.serviceDemand : null;

    return {
      modeId: spec.id,
      spec,
      selection,
      status: classifyUtilization(utilization, false),
      evaluable: true,
      usesAssumedInputs: assumedInputKeys.length > 0,
      assumedInputKeys,
      missingInputKeys: [],
      serviceDemand: pt.serviceDemand,
      nominalFailureLimit: pt.failureLimit,
      utilizationRatio: utilization,
      safetyFactor,
      governingSubMode: pt.governingSubMode,
      validityWarnings: pt.warnings,
      aiSuggested,
    };
  });

  return results.sort((a, b) => {
    if (a.selection.included !== b.selection.included) return a.selection.included ? -1 : 1;
    const aActive = a.evaluable && a.status !== 'inactive';
    const bActive = b.evaluable && b.status !== 'inactive';
    if (aActive !== bActive) return aActive ? -1 : 1;
    if (aActive && bActive) {
      return (b.utilizationRatio ?? 0) - (a.utilizationRatio ?? 0);
    }
    return STATUS_SORT_ORDER[a.status] - STATUS_SORT_ORDER[b.status];
  });
}
