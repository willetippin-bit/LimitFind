import { selectTestsForMaterialAndUse } from './testSelector';
import {
  ApplicationUseCase,
  FailureModeId,
  FailureModeSpec,
  MaterialClass,
  MaterialPropertyKey,
  MaterialPropertyMap,
  ModeSuggestion,
  ScreeningResult,
  ScreeningStatus,
  ServiceConditions,
  TestSelectionDecision,
} from './types';

export const GAS_CONSTANT_KJ = 8.314462618e-3; // kJ / (mol * K)

/** Shared deterministic impact physics helpers (used by both full and fast-path evaluators). */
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

export function computeRepeatHitLimit(
  e1J: number,
  demandJ: number,
  compressionSetPct: number,
): number {
  if (demandJ <= 0) return 1000;
  if (demandJ >= e1J) return Math.max(0.1, e1J / demandJ);
  const u = demandJ / e1J;
  const csFrac = Math.min(0.95, Math.max(0.005, compressionSetPct / 100));
  const deltaHit = Math.min(0.75, Math.max(0.005, csFrac * 0.65 * Math.pow(u, 1.25)));
  const nFail = 1 + Math.log(u) / Math.log(1 - deltaHit);
  return Math.min(1000, Math.max(1, nFail));
}

export const FAILURE_MODE_LIBRARY: FailureModeSpec[] = [
  {
    id: 'overheating',
    name: 'Overheating & Thermal Softening',
    shortName: 'Overheating',
    domain: 'thermal',
    stressorName: 'Operating Temperature',
    stressorSymbol: 'T',
    stressorUnit: 'K',
    equationDisplay: 'T_fail = min(T_max, 0.85 · T_m)   [or 0.75 · T_m if T_max missing]',
    requiredInputs: ['melting_point'],
    optionalInputs: ['max_service_temp'],
    validRangeSummary: '0 < T ≤ T_m; steady-state thermal equilibrium in specified atmosphere.',
    methodNotes:
      'Compares steady-state operating temperature against continuous service ceiling T_max when reported, or homologous thermal limit 0.75·T_m when only solidus melting/decomposition temperature is known.',
  },
  {
    id: 'thermal_shock',
    name: 'Thermal Shock (Kingery / Hasselman R)',
    shortName: 'Thermal Shock',
    domain: 'thermal',
    stressorName: 'Thermal Transient ΔT',
    stressorSymbol: 'ΔT',
    stressorUnit: 'K',
    equationDisplay: 'ΔT_fail = σ_y · (1 − ν) / (E · α)   [Severe quench Bi → ∞ lower bound]',
    requiredInputs: ['yield_strength', 'youngs_modulus', 'poissons_ratio', 'thermal_expansion'],
    optionalInputs: ['thermal_conductivity'],
    validRangeSummary: 'Linear elastic rapid quench (Bi >> 1), temperature-independent E and α over ΔT.',
    methodNotes:
      'Evaluates first thermal shock resistance parameter R = σ_y(1−ν)/(Eα). Conservative lower bound for severe thermal quenches without surface heat-transfer attenuation.',
  },
  {
    id: 'thermal_expansion_mismatch',
    name: 'CTE Interface Mismatch Stress',
    shortName: 'CTE Mismatch',
    domain: 'thermal',
    stressorName: 'Interface Temp Swing ΔT',
    stressorSymbol: 'ΔT_int',
    stressorUnit: 'K',
    equationDisplay: 'ΔT_fail = σ_y · (1 − ν) / (E · |α − α_sub|)',
    requiredInputs: ['yield_strength', 'youngs_modulus', 'poissons_ratio', 'thermal_expansion'],
    optionalInputs: [],
    validRangeSummary: 'Rigidly bonded bilayer/coating interface with mating substrate CTE α_sub; elastic stress relief excluded.',
    methodNotes:
      'Computes allowable thermal excursion ΔT before biaxial CTE mismatch stress between the material and mating substrate exceeds flexural/yield strength.',
  },
  {
    id: 'yield_fracture',
    name: 'Static Yield & Brittle Fracture (LEFM)',
    shortName: 'Yield / Fracture',
    domain: 'mechanical',
    stressorName: 'Applied Structural Stress',
    stressorSymbol: 'σ',
    stressorUnit: 'MPa',
    equationDisplay: 'σ_fail = min( σ_y ,  K_Ic / (Y · √(π · a_0)) )',
    requiredInputs: ['yield_strength', 'fracture_toughness'],
    optionalInputs: ['uts'],
    validRangeSummary: 'Small-scale yielding LEFM for pre-existing surface flaw a_0; plane-strain thickness criterion.',
    methodNotes:
      'Evaluates both bulk yield/flexural strength (σ_y) and unstable Mode-I crack propagation (K_Ic / (Y√(πa_0))) for inspection flaw depth a_0, reporting whichever governs.',
  },
  {
    id: 'buckling',
    name: 'Thin-Wall Elastic Plate / Shell Buckling',
    shortName: 'Buckling',
    domain: 'mechanical',
    stressorName: 'Compressive Stress',
    stressorSymbol: 'σ_comp',
    stressorUnit: 'MPa',
    equationDisplay: 'σ_cr = min( σ_y ,  [k_b · π² · E / (12 · (1 − ν²))] · (t_wall / L_span)² )',
    requiredInputs: ['youngs_modulus', 'poissons_ratio', 'yield_strength'],
    optionalInputs: [],
    validRangeSummary: 'Simply supported thin-wall panel/shell (k_b = 4.0) with wall thickness t_wall and unsupported span L_span.',
    methodNotes:
      'Evaluates classical Kirchhoff plate buckling critical stress capped by material yield strength (inelastic crippling) for thin-walled aerospace, cryogenic, or pressure structures.',
  },
  {
    id: 'interlaminar_delamination',
    name: 'Composite Interlaminar Delamination (ILSS)',
    shortName: 'Delamination',
    domain: 'mechanical',
    stressorName: 'Interlaminar Shear Stress',
    stressorSymbol: 'τ_xz',
    stressorUnit: 'MPa',
    equationDisplay: 'τ_fail = τ_ILSS · f_T(T / T_max)   [thermal matrix knockdown near T_max]',
    requiredInputs: ['ilss'],
    optionalInputs: ['max_service_temp'],
    validRangeSummary: 'Layered fibrous/ceramic composites under transverse shear or through-thickness thermal gradients.',
    methodNotes:
      'Checks applied interlaminar shear stress against short-beam shear strength τ_ILSS with thermal softening knockdown above 0.7·T_max.',
  },
  {
    id: 'fatigue',
    name: 'High-Cycle Fatigue (Basquin S-N)',
    shortName: 'Fatigue',
    domain: 'cyclic_creep',
    stressorName: 'Cyclic Stress Amplitude',
    stressorSymbol: 'σ_a',
    stressorUnit: 'MPa',
    equationDisplay: 'σ_a,fail(N) = min( 0.9·σ_uts , σ_e · (N / 10⁷)^b )',
    requiredInputs: ['fatigue_limit', 'basquin_exponent'],
    optionalInputs: ['uts'],
    validRangeSummary: 'High-cycle elastic regime 10³ ≤ N ≤ 10⁸ cycles, fully reversed R = −1 smooth specimen.',
    methodNotes:
      'Computes allowable alternating stress amplitude at target cycle count N using the Basquin power law anchored at 10⁷ cycles, capped below 0.9·σ_uts in the low-cycle boundary.',
  },
  {
    id: 'creep',
    name: 'Steady-State Power-Law Creep',
    shortName: 'Creep',
    domain: 'cyclic_creep',
    stressorName: 'Sustained Creep Stress',
    stressorSymbol: 'σ_c',
    stressorUnit: 'MPa',
    equationDisplay: 'σ_fail = [ ε_crit / (A_c · t_s · exp(−Q_c / (R·T))) ]^(1/n)   (ε_crit = 1%)',
    requiredInputs: ['melting_point', 'creep_activation_energy', 'creep_exponent', 'creep_prefactor'],
    optionalInputs: ['yield_strength'],
    validRangeSummary: 'Active for homologous temp T / T_m ≥ 0.35; steady-state secondary creep (1% strain criterion).',
    methodNotes:
      'Inverts the Norton-Arrhenius power-law creep equation to find the sustained stress producing 1% cumulative creep strain over the required service hours at operating temperature T.',
  },
  {
    id: 'corrosion',
    name: 'Uniform Corrosion & Wall Thinning',
    shortName: 'Corrosion',
    domain: 'environmental',
    stressorName: 'Service Exposure Life',
    stressorSymbol: 't_life',
    stressorUnit: 'yr',
    equationDisplay: 't_fail = (0.5 · t_wall) / [ r_corr · S_env · exp(0.015 · max(0, T − 300)) ]',
    requiredInputs: ['corrosion_rate_ref'],
    optionalInputs: [],
    validRangeSummary: 'Uniform surface recession (excludes localized pitting/SCC); 50% wall-loss failure criterion.',
    methodNotes:
      'Determines years to 50% structural wall thickness loss under environment severity multiplier S_env and bounded thermal acceleration. Inactive when S_env = 0 (inert/vacuum).',
  },
  {
    id: 'oxidation_ablation',
    name: 'High-Temp Parabolic Oxidation / Recession',
    shortName: 'Oxidation Recession',
    domain: 'environmental',
    stressorName: 'Oxidizing Exposure Time',
    stressorSymbol: 't_ox',
    stressorUnit: 'hr',
    equationDisplay: 't_fail = (0.25 · t_wall)² / [ k_p · exp(−18 · (1 − T / T_ref)) ]   (25% recession)',
    requiredInputs: ['oxidation_rate_kp', 'melting_point'],
    optionalInputs: ['max_service_temp'],
    validRangeSummary: 'High-temperature dry oxidizing gas/re-entry flow (T > 700 K); parabolic scale growth limit.',
    methodNotes:
      'Computes exposure hours until parabolic oxide growth/ablation consumes 25% of structural wall thickness. Inactive in inert/vacuum atmospheres.',
  },
  {
    id: 'radiation_damage',
    name: 'Radiation Displacement & Void Swelling',
    shortName: 'Radiation Damage',
    domain: 'environmental',
    stressorName: 'Accumulated Dose',
    stressorSymbol: 'dpa',
    stressorUnit: 'dpa',
    equationDisplay: 'dpa_fail = dpa_crit · f_T(T / T_m)   [f_T = 1.0 in 0.30–0.55 T_m swelling window]',
    requiredInputs: ['dpa_swelling_threshold', 'melting_point'],
    optionalInputs: [],
    validRangeSummary: 'Fast-neutron / ion displacement regime; accounts for peak void swelling at 0.30–0.55 T_m.',
    methodNotes:
      'Evaluates allowable cumulative displacement damage (dpa) before >5% void swelling or severe irradiation embrittlement, applying a swelling-window temperature factor.',
  },
  {
    id: 'dielectric_breakdown',
    name: 'Dielectric Breakdown (Thickness-Scaled)',
    shortName: 'Dielectric Breakdown',
    domain: 'electrical',
    stressorName: 'Applied Electric Field',
    stressorSymbol: 'E_field',
    stressorUnit: 'kV/mm',
    equationDisplay: 'E_fail = E_bd · (1 mm / t_wall)^0.25 · f_T(T / T_max)',
    requiredInputs: ['dielectric_strength'],
    optionalInputs: ['max_service_temp'],
    validRangeSummary: 'Solid inorganic/polymer insulators; inverse power-law thickness scaling and thermal derating.',
    methodNotes:
      'Scales 1-mm reference dielectric breakdown strength E_bd to actual insulator thickness t_wall via Weibull volume law (t^-0.25) with thermal runaway derating above 0.7·T_max.',
  },
  {
    id: 'impact_energy',
    name: 'Impact Energy Absorption & Bottom-Out',
    shortName: 'Impact Energy',
    domain: 'impact',
    stressorName: 'Single-Strike Impact Energy',
    stressorSymbol: 'E_imp',
    stressorUnit: 'J',
    equationDisplay: 'E_fail = 0.85 · σ_pl · ε_D · (A_imp · h_pad / 10)   [1 MPa = 1 J/cm³]',
    requiredInputs: ['plateau_stress', 'densification_strain'],
    optionalInputs: ['youngs_modulus'],
    validRangeSummary: 'Gibson-Ashby cellular foam or elastomeric cushion before lock-up densification strain ε_D.',
    methodNotes:
      'Integrates volumetric energy absorption capacity across the contact footprint A_imp and cushion thickness h_pad up to densification lock-up strain ε_D, using a 0.85 knee-efficiency factor.',
  },
  {
    id: 'impact_thermal_window',
    name: 'Hot / Cold Impact Performance Window',
    shortName: 'Hot/Cold Impact',
    domain: 'impact',
    stressorName: 'Extreme-Temp Impact Energy',
    stressorSymbol: 'E_imp(T)',
    stressorUnit: 'J',
    equationDisplay: 'E_fail,env = E_fail,295K · min( f_cold(T_cold − T_g) , f_hot(T_hot / T_max) )',
    requiredInputs: ['plateau_stress', 'densification_strain', 'glass_transition_temp', 'max_service_temp'],
    optionalInputs: [],
    validRangeSummary: 'Captures viscoelastic cold glassy stiffening near/below T_g and hot plateau collapse approaching T_max.',
    methodNotes:
      'Derates ambient impact energy capacity at both the cold extreme T_cold (glassy stiffening near T_g) and hot extreme T_hot (thermal softening near T_max), reporting whichever temperature extreme governs.',
  },
  {
    id: 'impact_repeat_hits',
    name: 'Repeat-Hit Impact Degradation (Multi-Impact)',
    shortName: 'Repeat Hits',
    domain: 'impact',
    stressorName: 'Repeated Impact Strikes',
    stressorSymbol: 'N_hits',
    stressorUnit: 'hits',
    equationDisplay: 'N_fail = 1 + ln(E_imp / E_1) / ln(1 − 0.65 · (CS/100) · (E_imp / E_1)^1.25)',
    requiredInputs: ['plateau_stress', 'densification_strain', 'compression_set'],
    optionalInputs: [],
    validRangeSummary: 'Same-site repeated impacts governed by ASTM D3574/D395 permanent compression set CS (%).',
    methodNotes:
      'Models progressive per-strike cell collapse and permanent thickness/plateau loss from compression set CS to compute allowable strikes before transmitted energy bottoms out the cushion.',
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
  failureLimit: number;
  serviceDemand: number;
  governingSubMode?: string;
  inactive?: boolean;
  warnings: string[];
}

export function evaluateModePoint(
  modeId: FailureModeId,
  vals: NumericPropertyValues,
  service: ServiceConditions,
): ModePointEvaluation | null {
  const warnings: string[] = [];

  switch (modeId) {
    case 'overheating': {
      const tm = vals.melting_point;
      if (tm === undefined || tm <= 0) return null;
      const tmax = vals.max_service_temp;
      let limit: number;
      let subMode: string;
      if (tmax !== undefined && tmax > 0) {
        limit = Math.min(tmax, 0.85 * tm);
        subMode = tmax <= 0.85 * tm ? 'Continuous T_max ceiling' : '0.85·T_m solidus ceiling';
      } else {
        limit = 0.75 * tm;
        subMode = '0.75·T_m homologous limit (T_max unreported)';
        warnings.push('T_max not reported; using conservative 0.75·T_m homologous thermal ceiling.');
      }
      if (service.operatingTempK > tm) {
        warnings.push('Operating temperature exceeds solidus melting/decomposition point T_m.');
      }
      return {
        failureLimit: limit,
        serviceDemand: service.operatingTempK,
        governingSubMode: subMode,
        warnings,
      };
    }

    case 'thermal_shock': {
      const sy = vals.yield_strength;
      const E = vals.youngs_modulus;
      const nu = vals.poissons_ratio;
      const alpha = vals.thermal_expansion;
      if (sy === undefined || E === undefined || nu === undefined || alpha === undefined) return null;
      if (E <= 0 || alpha <= 0 || nu >= 0.5 || nu < 0) return null;
      const denom = E * alpha * 1e-3;
      const deltaTFail = (sy * (1 - nu)) / denom;
      const k = vals.thermal_conductivity;
      const subMode =
        k !== undefined
          ? `Severe quench R (R' = ${((k * deltaTFail) / 1000).toFixed(1)} kW/m)`
          : 'Severe quench R (Bi → ∞ lower bound)';
      if (service.deltaTempK > 1000) {
        warnings.push('Large ΔT (>1000 K) may violate constant-E/constant-α linear elastic assumption.');
      }
      return {
        failureLimit: deltaTFail,
        serviceDemand: service.deltaTempK,
        governingSubMode: subMode,
        warnings,
      };
    }

    case 'thermal_expansion_mismatch': {
      const sy = vals.yield_strength;
      const E = vals.youngs_modulus;
      const nu = vals.poissons_ratio;
      const alpha = vals.thermal_expansion;
      if (sy === undefined || E === undefined || nu === undefined || alpha === undefined) return null;
      if (E <= 0 || nu >= 0.5 || nu < 0) return null;
      const deltaAlpha = Math.abs(alpha - service.matingCtePpmK);
      if (deltaAlpha < 0.05) {
        return {
          failureLimit: 5000,
          serviceDemand: service.deltaTempK,
          governingSubMode: `Matched CTE (|Δα| < 0.05 ppm/K vs ${service.matingCtePpmK} ppm/K)`,
          inactive: true,
          warnings: ['Material CTE closely matches mating substrate; mismatch strain negligible.'],
        };
      }
      const deltaTFail = (sy * (1 - nu)) / (E * deltaAlpha * 1e-3);
      return {
        failureLimit: deltaTFail,
        serviceDemand: service.deltaTempK,
        governingSubMode: `Biaxial mismatch |Δα| = ${deltaAlpha.toFixed(2)} ppm/K (mating ${service.matingCtePpmK} ppm/K)`,
        warnings,
      };
    }

    case 'yield_fracture': {
      const sy = vals.yield_strength;
      const kic = vals.fracture_toughness;
      if (sy === undefined || kic === undefined || sy <= 0 || kic <= 0) return null;
      const a0Meters = Math.max(1e-6, service.initialFlawMm * 1e-3);
      const Y = Math.max(0.5, service.geometryFactorY);
      const sigmaFrac = kic / (Y * Math.sqrt(Math.PI * a0Meters));
      const limit = Math.min(sy, sigmaFrac);
      const governingSubMode =
        sigmaFrac < sy
          ? `Brittle LEFM fracture (a_0 = ${service.initialFlawMm} mm)`
          : 'Ductile yielding (σ_y)';
      if (sigmaFrac < sy) {
        warnings.push(
          `Flaw-sensitive regime: LEFM fracture (${sigmaFrac.toFixed(2)} MPa) occurs before bulk yield (${sy.toFixed(2)} MPa).`,
        );
      }
      return {
        failureLimit: limit,
        serviceDemand: service.appliedStressMPa,
        governingSubMode,
        warnings,
      };
    }

    case 'buckling': {
      const E = vals.youngs_modulus;
      const nu = vals.poissons_ratio;
      const sy = vals.yield_strength;
      if (E === undefined || nu === undefined || sy === undefined || E <= 0 || sy <= 0 || nu >= 0.5 || nu < 0) {
        return null;
      }
      const t = Math.max(0.1, service.wallThicknessMm);
      const L = Math.max(1, service.unsupportedSpanMm);
      const kb = 4.0;
      const sigmaElastic = ((kb * Math.PI * Math.PI * (E * 1000)) / (12 * (1 - nu * nu))) * Math.pow(t / L, 2);
      const limit = Math.min(sy, sigmaElastic);
      const subMode =
        sigmaElastic < sy
          ? `Elastic buckling (t/L = ${(t / L).toFixed(3)}, k_b = 4.0)`
          : `Yield-capped short-column crippling (t/L = ${(t / L).toFixed(3)})`;
      if (t / L > 0.1) {
        warnings.push('Wall thickness ratio t/L > 0.10 exits thin-plate Kirchhoff regime; shear deformation applies.');
      }
      return {
        failureLimit: limit,
        serviceDemand: service.appliedStressMPa,
        governingSubMode: subMode,
        warnings,
      };
    }

    case 'interlaminar_delamination': {
      const ilss = vals.ilss;
      if (ilss === undefined || ilss <= 0) return null;
      const tmax = vals.max_service_temp;
      let thermalFactor = 1.0;
      if (tmax !== undefined && tmax > 0) {
        const ratio = service.operatingTempK / tmax;
        if (ratio > 0.7) {
          thermalFactor = Math.max(0.35, 1 - 1.4 * (ratio - 0.7));
          warnings.push(`Operating at ${(ratio * 100).toFixed(0)}% of T_max applies ${(thermalFactor * 100).toFixed(0)}% matrix ILSS retention.`);
        }
      }
      const limit = ilss * thermalFactor;
      return {
        failureLimit: limit,
        serviceDemand: service.interlaminarShearMPa,
        governingSubMode: `Short-beam shear ILSS (${(thermalFactor * 100).toFixed(0)}% thermal retention)`,
        warnings,
      };
    }

    case 'fatigue': {
      const se = vals.fatigue_limit;
      const b = vals.basquin_exponent;
      if (se === undefined || b === undefined || se <= 0 || b >= 0) return null;
      const N = Math.max(1e3, service.targetCycles);
      if (service.targetCycles < 1e3) {
        warnings.push('Target cycles < 10³ enters low-cycle plastic fatigue; Basquin elastic law clamped at 10³.');
      }
      if (service.targetCycles > 1e8) {
        warnings.push('Target cycles > 10⁸ enters gigacycle regime beyond 10⁷-cycle Basquin calibration.');
      }
      let sigmaFail = se * Math.pow(N / 1e7, b);
      let subMode = `Basquin S-N at N = ${N.toExponential(1)}`;
      if (vals.uts !== undefined && vals.uts > 0 && sigmaFail > 0.9 * vals.uts) {
        sigmaFail = 0.9 * vals.uts;
        subMode = 'Low-cycle cap (0.9·σ_uts)';
      }
      return {
        failureLimit: sigmaFail,
        serviceDemand: service.cyclicStressAmpMPa,
        governingSubMode: subMode,
        warnings,
      };
    }

    case 'creep': {
      const tm = vals.melting_point;
      const qc = vals.creep_activation_energy;
      const n = vals.creep_exponent;
      const ac = vals.creep_prefactor;
      if (tm === undefined || qc === undefined || n === undefined || ac === undefined) return null;
      if (tm <= 0 || qc <= 0 || n <= 0 || ac <= 0) return null;

      const T = Math.max(100, service.operatingTempK);
      const homologous = T / tm;
      const ts = Math.max(1, service.serviceHours) * 3600;
      const epsCrit = 0.01;

      if (homologous < 0.35) {
        warnings.push(
          `Homologous temperature T/T_m = ${homologous.toFixed(2)} < 0.35; diffusional creep is thermally arrested.`,
        );
        return {
          failureLimit: vals.yield_strength ?? 2000,
          serviceDemand: service.appliedStressMPa,
          governingSubMode: `Thermally arrested (T/T_m = ${homologous.toFixed(2)})`,
          inactive: true,
          warnings,
        };
      }

      const arrhenius = Math.exp(-qc / (GAS_CONSTANT_KJ * T));
      const rawLimit = Math.pow(epsCrit / Math.max(1e-300, ac * ts * arrhenius), 1 / n);
      const cappedLimit =
        vals.yield_strength !== undefined && vals.yield_strength > 0
          ? Math.min(rawLimit, vals.yield_strength)
          : Math.min(rawLimit, 5000);
      if (homologous > 0.85) {
        warnings.push(`T/T_m = ${homologous.toFixed(2)} > 0.85; tertiary creep and thermal softening accelerate rapidly.`);
      }
      return {
        failureLimit: cappedLimit,
        serviceDemand: service.appliedStressMPa,
        governingSubMode: `1% strain in ${service.serviceHours.toLocaleString()} h (T/T_m = ${homologous.toFixed(2)})`,
        warnings,
      };
    }

    case 'corrosion': {
      const rCorr = vals.corrosion_rate_ref;
      if (rCorr === undefined || rCorr <= 0) return null;
      const requiredYears = Math.max(0.01, service.serviceHours / 8760);

      if (service.corrosiveEnvSeverity <= 0) {
        return {
          failureLimit: 999,
          serviceDemand: requiredYears,
          governingSubMode: 'Inert / vacuum environment (S_env = 0)',
          inactive: true,
          warnings: ['Environment severity is 0 (inert/vacuum); uniform corrosion inactive.'],
        };
      }

      const thermalAccel = Math.min(25, Math.exp(0.015 * Math.max(0, service.operatingTempK - 300)));
      const effectiveRate = rCorr * service.corrosiveEnvSeverity * thermalAccel;
      const allowableLossMm = 0.5 * Math.max(0.1, service.wallThicknessMm);
      const failYears = allowableLossMm / Math.max(1e-9, effectiveRate);

      if (service.operatingTempK > 600) {
        warnings.push(
          'T > 600 K exceeds aqueous corrosion scaling; high-temperature dry oxidation testing applies instead.',
        );
      }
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
      if (kp === undefined || tm === undefined || kp <= 0 || tm <= 0) return null;
      if (!service.oxidizingAtmosphere) {
        return {
          failureLimit: 1e6,
          serviceDemand: service.serviceHours,
          governingSubMode: 'Inert / vacuum atmosphere (no O₂ flux)',
          inactive: true,
          warnings: ['Non-oxidizing atmosphere configured; high-temperature oxidation recession inactive.'],
        };
      }
      const tRef = vals.max_service_temp ?? 0.65 * tm;
      const tempFactor = Math.min(40, Math.max(0.05, Math.exp(8.0 * (service.operatingTempK / tRef - 1))));
      const kpEff = kp * tempFactor;
      const allowableRecessionMm = 0.25 * Math.max(0.1, service.wallThicknessMm);
      const failHours = (allowableRecessionMm * allowableRecessionMm) / Math.max(1e-12, kpEff);
      return {
        failureLimit: failHours,
        serviceDemand: service.serviceHours,
        governingSubMode: `25% recession (${allowableRecessionMm.toFixed(2)} mm; k_p,eff = ${kpEff.toExponential(2)} mm²/h)`,
        warnings,
      };
    }

    case 'radiation_damage': {
      const dpaCrit = vals.dpa_swelling_threshold;
      const tm = vals.melting_point;
      if (dpaCrit === undefined || tm === undefined || dpaCrit <= 0 || tm <= 0) return null;

      if (service.neutronDoseDpa <= 0) {
        return {
          failureLimit: dpaCrit,
          serviceDemand: 0,
          governingSubMode: 'No radiation flux specified (0 dpa)',
          inactive: true,
          warnings: ['Service neutron dose is 0 dpa; radiation damage inactive for current environment.'],
        };
      }

      const homologous = service.operatingTempK / tm;
      const inSwellingWindow = homologous >= 0.30 && homologous <= 0.55;
      const tempFactor = inSwellingWindow ? 1.0 : 1.35;
      const limit = dpaCrit * tempFactor;
      const subMode = inSwellingWindow
        ? `Peak void-swelling window (T/T_m = ${homologous.toFixed(2)})`
        : homologous < 0.30
          ? `Low-T irradiation hardening (T/T_m = ${homologous.toFixed(2)})`
          : `High-T He-embrittlement regime (T/T_m = ${homologous.toFixed(2)})`;
      if (inSwellingWindow) {
        warnings.push('Operating inside peak void-swelling homologous temperature window (0.30–0.55 T_m).');
      }
      return {
        failureLimit: limit,
        serviceDemand: service.neutronDoseDpa,
        governingSubMode: subMode,
        warnings,
      };
    }

    case 'dielectric_breakdown': {
      const ebd = vals.dielectric_strength;
      if (ebd === undefined || ebd <= 0) return null;
      const t = Math.max(0.05, service.wallThicknessMm);
      const thicknessFactor = Math.pow(1.0 / t, 0.25);
      let thermalFactor = 1.0;
      if (vals.max_service_temp !== undefined && vals.max_service_temp > 0) {
        const ratio = service.operatingTempK / vals.max_service_temp;
        if (ratio > 0.65) {
          thermalFactor = Math.max(0.4, 1 - 1.2 * (ratio - 0.65));
          warnings.push(`Elevated T (${(ratio * 100).toFixed(0)}% of T_max) reduces dielectric margin to ${(thermalFactor * 100).toFixed(0)}%.`);
        }
      }
      const limit = ebd * thicknessFactor * thermalFactor;
      return {
        failureLimit: limit,
        serviceDemand: service.electricFieldKVmm,
        governingSubMode: `Weibull t^-0.25 scaling (t = ${t.toFixed(2)} mm)`,
        warnings,
      };
    }

    case 'impact_energy': {
      const spl = vals.plateau_stress;
      const epsD = vals.densification_strain;
      if (spl === undefined || epsD === undefined || spl <= 0 || epsD <= 0 || epsD >= 1) return null;
      const eFail = computeImpactEnergyBase(spl, epsD, service.impactAreaCm2, service.padThicknessMm);
      const inactive = service.impactEnergyJ <= 0;
      if (inactive) {
        warnings.push('Impact energy demand is 0 J; set impactEnergyJ in Expected Service Conditions to evaluate margin.');
      }
      const volCm3 = Math.max(0.1, service.impactAreaCm2) * (Math.max(1, service.padThicknessMm) / 10);
      return {
        failureLimit: eFail,
        serviceDemand: service.impactEnergyJ,
        governingSubMode: `Gibson-Ashby cellular absorption (${volCm3.toFixed(0)} cm³ pad, ε_D = ${(epsD * 100).toFixed(0)}%)`,
        inactive,
        warnings,
      };
    }

    case 'impact_thermal_window': {
      const spl = vals.plateau_stress;
      const epsD = vals.densification_strain;
      const tg = vals.glass_transition_temp;
      const tmax = vals.max_service_temp;
      if (spl === undefined || epsD === undefined || tg === undefined || tmax === undefined) return null;
      if (spl <= 0 || epsD <= 0 || epsD >= 1 || tg <= 0 || tmax <= 0) return null;

      const baseE = computeImpactEnergyBase(spl, epsD, service.impactAreaCm2, service.padThicknessMm);
      const fCold = computeColdImpactRetention(service.impactTempMinK, tg);
      const fHot = computeHotImpactRetention(service.impactTempMaxK, tmax);
      const governingFactor = Math.min(fCold, fHot);
      const limit = baseE * governingFactor;
      const inactive = service.impactEnergyJ <= 0;

      const coldGoverns = fCold <= fHot;
      const subMode = coldGoverns
        ? `Cold stiffening governs (T_cold ${service.impactTempMinK} K vs T_g ${tg.toFixed(0)} K: cold ${(fCold * 100).toFixed(0)}%, hot ${(fHot * 100).toFixed(0)}%)`
        : `Hot softening governs (T_hot ${service.impactTempMaxK} K vs T_max ${tmax.toFixed(0)} K: cold ${(fCold * 100).toFixed(0)}%, hot ${(fHot * 100).toFixed(0)}%)`;

      if (service.impactTempMinK <= tg) {
        warnings.push(
          `Cold service extreme (${service.impactTempMinK} K) drops below T_g (${tg.toFixed(0)} K); glassy stiffening sharply raises transmitted impact G-load.`,
        );
      }
      if (service.impactTempMaxK >= tmax * 0.92) {
        warnings.push(
          `Hot service extreme (${service.impactTempMaxK} K) approaches T_max (${tmax.toFixed(0)} K); matrix softening causes premature bottom-out.`,
        );
      }

      return {
        failureLimit: limit,
        serviceDemand: service.impactEnergyJ,
        governingSubMode: subMode,
        inactive,
        warnings,
      };
    }

    case 'impact_repeat_hits': {
      const spl = vals.plateau_stress;
      const epsD = vals.densification_strain;
      const cs = vals.compression_set;
      if (spl === undefined || epsD === undefined || cs === undefined) return null;
      if (spl <= 0 || epsD <= 0 || epsD >= 1 || cs <= 0) return null;

      const e1 = computeImpactEnergyBase(spl, epsD, service.impactAreaCm2, service.padThicknessMm);
      if (service.impactEnergyJ <= 0) {
        return {
          failureLimit: 1000,
          serviceDemand: service.impactRepeatCount,
          governingSubMode: 'No impact energy demand specified (0 J)',
          inactive: true,
          warnings: ['Impact energy demand is 0 J; repeat-hit degradation is inactive.'],
        };
      }

      const nFail = computeRepeatHitLimit(e1, service.impactEnergyJ, cs);
      const u = service.impactEnergyJ / e1;
      const subMode =
        u >= 1
          ? `Bottoms out on strike 1 (E_imp ${service.impactEnergyJ.toFixed(1)} J ≥ E_1 ${e1.toFixed(1)} J)`
          : `Compression-set decay (CS = ${cs.toFixed(1)}%, hit-1 util ${(u * 100).toFixed(0)}%)`;

      if (cs > 35) {
        warnings.push(`High permanent compression set (${cs.toFixed(0)}%) indicates single-use crushable foam behavior.`);
      }

      return {
        failureLimit: nFail,
        serviceDemand: service.impactRepeatCount,
        governingSubMode: subMode,
        warnings,
      };
    }
  }
}

/**
 * Zero-allocation numeric fast path used inside seeded Monte Carlo and OAT sensitivity loops.
 * Mirrors evaluateModePoint equations without allocating warning arrays or formatting sub-mode strings.
 */
export function evaluateModeLimitNumeric(
  modeId: FailureModeId,
  vals: NumericPropertyValues,
  service: ServiceConditions,
): { failureLimit: number; serviceDemand: number; inactive: boolean } | null {
  switch (modeId) {
    case 'overheating': {
      const tm = vals.melting_point;
      if (tm === undefined || tm <= 0) return null;
      const tmax = vals.max_service_temp;
      const limit = tmax !== undefined && tmax > 0 ? Math.min(tmax, 0.85 * tm) : 0.75 * tm;
      return { failureLimit: limit, serviceDemand: service.operatingTempK, inactive: false };
    }
    case 'thermal_shock': {
      const sy = vals.yield_strength;
      const E = vals.youngs_modulus;
      const nu = vals.poissons_ratio;
      const alpha = vals.thermal_expansion;
      if (sy === undefined || E === undefined || nu === undefined || alpha === undefined) return null;
      if (E <= 0 || alpha <= 0 || nu >= 0.5 || nu < 0) return null;
      return {
        failureLimit: (sy * (1 - nu)) / (E * alpha * 1e-3),
        serviceDemand: service.deltaTempK,
        inactive: false,
      };
    }
    case 'thermal_expansion_mismatch': {
      const sy = vals.yield_strength;
      const E = vals.youngs_modulus;
      const nu = vals.poissons_ratio;
      const alpha = vals.thermal_expansion;
      if (sy === undefined || E === undefined || nu === undefined || alpha === undefined) return null;
      if (E <= 0 || nu >= 0.5 || nu < 0) return null;
      const deltaAlpha = Math.abs(alpha - service.matingCtePpmK);
      if (deltaAlpha < 0.05) {
        return { failureLimit: 5000, serviceDemand: service.deltaTempK, inactive: true };
      }
      return {
        failureLimit: (sy * (1 - nu)) / (E * deltaAlpha * 1e-3),
        serviceDemand: service.deltaTempK,
        inactive: false,
      };
    }
    case 'yield_fracture': {
      const sy = vals.yield_strength;
      const kic = vals.fracture_toughness;
      if (sy === undefined || kic === undefined || sy <= 0 || kic <= 0) return null;
      const a0Meters = Math.max(1e-6, service.initialFlawMm * 1e-3);
      const Y = Math.max(0.5, service.geometryFactorY);
      const sigmaFrac = kic / (Y * Math.sqrt(Math.PI * a0Meters));
      return {
        failureLimit: Math.min(sy, sigmaFrac),
        serviceDemand: service.appliedStressMPa,
        inactive: false,
      };
    }
    case 'buckling': {
      const E = vals.youngs_modulus;
      const nu = vals.poissons_ratio;
      const sy = vals.yield_strength;
      if (E === undefined || nu === undefined || sy === undefined || E <= 0 || sy <= 0 || nu >= 0.5 || nu < 0) {
        return null;
      }
      const t = Math.max(0.1, service.wallThicknessMm);
      const L = Math.max(1, service.unsupportedSpanMm);
      const ratio = t / L;
      const sigmaElastic = ((4.0 * Math.PI * Math.PI * (E * 1000)) / (12 * (1 - nu * nu))) * ratio * ratio;
      return {
        failureLimit: Math.min(sy, sigmaElastic),
        serviceDemand: service.appliedStressMPa,
        inactive: false,
      };
    }
    case 'interlaminar_delamination': {
      const ilss = vals.ilss;
      if (ilss === undefined || ilss <= 0) return null;
      const tmax = vals.max_service_temp;
      let thermalFactor = 1.0;
      if (tmax !== undefined && tmax > 0) {
        const ratio = service.operatingTempK / tmax;
        if (ratio > 0.7) thermalFactor = Math.max(0.35, 1 - 1.4 * (ratio - 0.7));
      }
      return {
        failureLimit: ilss * thermalFactor,
        serviceDemand: service.interlaminarShearMPa,
        inactive: false,
      };
    }
    case 'fatigue': {
      const se = vals.fatigue_limit;
      const b = vals.basquin_exponent;
      if (se === undefined || b === undefined || se <= 0 || b >= 0) return null;
      const N = Math.max(1e3, service.targetCycles);
      let sigmaFail = se * Math.pow(N / 1e7, b);
      if (vals.uts !== undefined && vals.uts > 0 && sigmaFail > 0.9 * vals.uts) {
        sigmaFail = 0.9 * vals.uts;
      }
      return { failureLimit: sigmaFail, serviceDemand: service.cyclicStressAmpMPa, inactive: false };
    }
    case 'creep': {
      const tm = vals.melting_point;
      const qc = vals.creep_activation_energy;
      const n = vals.creep_exponent;
      const ac = vals.creep_prefactor;
      if (tm === undefined || qc === undefined || n === undefined || ac === undefined) return null;
      if (tm <= 0 || qc <= 0 || n <= 0 || ac <= 0) return null;
      const T = Math.max(100, service.operatingTempK);
      if (T / tm < 0.35) {
        return {
          failureLimit: vals.yield_strength ?? 2000,
          serviceDemand: service.appliedStressMPa,
          inactive: true,
        };
      }
      const ts = Math.max(1, service.serviceHours) * 3600;
      const arrhenius = Math.exp(-qc / (GAS_CONSTANT_KJ * T));
      const rawLimit = Math.pow(0.01 / Math.max(1e-300, ac * ts * arrhenius), 1 / n);
      const cap = vals.yield_strength !== undefined && vals.yield_strength > 0 ? vals.yield_strength : 5000;
      return {
        failureLimit: Math.min(rawLimit, cap),
        serviceDemand: service.appliedStressMPa,
        inactive: false,
      };
    }
    case 'corrosion': {
      const rCorr = vals.corrosion_rate_ref;
      if (rCorr === undefined || rCorr <= 0) return null;
      const requiredYears = Math.max(0.01, service.serviceHours / 8760);
      if (service.corrosiveEnvSeverity <= 0) {
        return { failureLimit: 999, serviceDemand: requiredYears, inactive: true };
      }
      const thermalAccel = Math.min(25, Math.exp(0.015 * Math.max(0, service.operatingTempK - 300)));
      const effectiveRate = rCorr * service.corrosiveEnvSeverity * thermalAccel;
      const allowableLossMm = 0.5 * Math.max(0.1, service.wallThicknessMm);
      return {
        failureLimit: allowableLossMm / Math.max(1e-9, effectiveRate),
        serviceDemand: requiredYears,
        inactive: false,
      };
    }
    case 'oxidation_ablation': {
      const kp = vals.oxidation_rate_kp;
      const tm = vals.melting_point;
      if (kp === undefined || tm === undefined || kp <= 0 || tm <= 0) return null;
      if (!service.oxidizingAtmosphere) {
        return { failureLimit: 1e6, serviceDemand: service.serviceHours, inactive: true };
      }
      const tRef = vals.max_service_temp ?? 0.65 * tm;
      const tempFactor = Math.min(40, Math.max(0.05, Math.exp(8.0 * (service.operatingTempK / tRef - 1))));
      const allowableRecessionMm = 0.25 * Math.max(0.1, service.wallThicknessMm);
      return {
        failureLimit: (allowableRecessionMm * allowableRecessionMm) / Math.max(1e-12, kp * tempFactor),
        serviceDemand: service.serviceHours,
        inactive: false,
      };
    }
    case 'radiation_damage': {
      const dpaCrit = vals.dpa_swelling_threshold;
      const tm = vals.melting_point;
      if (dpaCrit === undefined || tm === undefined || dpaCrit <= 0 || tm <= 0) return null;
      if (service.neutronDoseDpa <= 0) {
        return { failureLimit: dpaCrit, serviceDemand: 0, inactive: true };
      }
      const homologous = service.operatingTempK / tm;
      const tempFactor = homologous >= 0.30 && homologous <= 0.55 ? 1.0 : 1.35;
      return {
        failureLimit: dpaCrit * tempFactor,
        serviceDemand: service.neutronDoseDpa,
        inactive: false,
      };
    }
    case 'dielectric_breakdown': {
      const ebd = vals.dielectric_strength;
      if (ebd === undefined || ebd <= 0) return null;
      const t = Math.max(0.05, service.wallThicknessMm);
      const thicknessFactor = Math.pow(1.0 / t, 0.25);
      let thermalFactor = 1.0;
      if (vals.max_service_temp !== undefined && vals.max_service_temp > 0) {
        const ratio = service.operatingTempK / vals.max_service_temp;
        if (ratio > 0.65) thermalFactor = Math.max(0.4, 1 - 1.2 * (ratio - 0.65));
      }
      return {
        failureLimit: ebd * thicknessFactor * thermalFactor,
        serviceDemand: service.electricFieldKVmm,
        inactive: false,
      };
    }
    case 'impact_energy': {
      const spl = vals.plateau_stress;
      const epsD = vals.densification_strain;
      if (spl === undefined || epsD === undefined || spl <= 0 || epsD <= 0 || epsD >= 1) return null;
      return {
        failureLimit: computeImpactEnergyBase(spl, epsD, service.impactAreaCm2, service.padThicknessMm),
        serviceDemand: service.impactEnergyJ,
        inactive: service.impactEnergyJ <= 0,
      };
    }
    case 'impact_thermal_window': {
      const spl = vals.plateau_stress;
      const epsD = vals.densification_strain;
      const tg = vals.glass_transition_temp;
      const tmax = vals.max_service_temp;
      if (spl === undefined || epsD === undefined || tg === undefined || tmax === undefined) return null;
      if (spl <= 0 || epsD <= 0 || epsD >= 1 || tg <= 0 || tmax <= 0) return null;
      const baseE = computeImpactEnergyBase(spl, epsD, service.impactAreaCm2, service.padThicknessMm);
      const fCold = computeColdImpactRetention(service.impactTempMinK, tg);
      const fHot = computeHotImpactRetention(service.impactTempMaxK, tmax);
      return {
        failureLimit: baseE * Math.min(fCold, fHot),
        serviceDemand: service.impactEnergyJ,
        inactive: service.impactEnergyJ <= 0,
      };
    }
    case 'impact_repeat_hits': {
      const spl = vals.plateau_stress;
      const epsD = vals.densification_strain;
      const cs = vals.compression_set;
      if (spl === undefined || epsD === undefined || cs === undefined) return null;
      if (spl <= 0 || epsD <= 0 || epsD >= 1 || cs <= 0) return null;
      const e1 = computeImpactEnergyBase(spl, epsD, service.impactAreaCm2, service.padThicknessMm);
      if (service.impactEnergyJ <= 0) {
        return { failureLimit: 1000, serviceDemand: service.impactRepeatCount, inactive: true };
      }
      return {
        failureLimit: computeRepeatHitLimit(e1, service.impactEnergyJ, cs),
        serviceDemand: service.impactRepeatCount,
        inactive: false,
      };
    }
  }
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
): number {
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
      return service.serviceHours / 8760;
    case 'oxidation_ablation':
      return service.serviceHours;
    case 'dielectric_breakdown':
      return service.electricFieldKVmm;
    case 'impact_energy':
    case 'impact_thermal_window':
      return service.impactEnergyJ;
    case 'impact_repeat_hits':
      return service.impactRepeatCount;
  }
}

const STATUS_SORT_ORDER: Record<ScreeningStatus, number> = {
  critical: 0,
  marginal: 1,
  nominal: 2,
  inactive: 3,
  unassessable: 4,
  excluded: 5,
};

function makeIncompleteScreening(params: {
  spec: FailureModeSpec;
  selection: TestSelectionDecision;
  status: 'excluded' | 'unassessable';
  assumedInputKeys: MaterialPropertyKey[];
  missingInputKeys: MaterialPropertyKey[];
  serviceDemand: number;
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
 * Modes excluded by Material × Use selection stay cleanly separated and are not run unless enabled.
 */
export function runFailureScreening(
  props: MaterialPropertyMap,
  service: ServiceConditions,
  options: {
    materialClass?: MaterialClass;
    useCase?: ApplicationUseCase;
    aiSuggestions?: ModeSuggestion[];
    userOverrides?: Partial<Record<FailureModeId, boolean>>;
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

    if (missingInputKeys.length > 0) {
      return makeIncompleteScreening({
        spec,
        selection,
        status: 'unassessable',
        assumedInputKeys,
        missingInputKeys,
        serviceDemand,
        warning: `Selected for this Material × Use, but missing required input(s): ${missingInputKeys.join(', ')}.`,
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

    const utilization = pt.inactive
      ? 0
      : pt.failureLimit > 0
        ? pt.serviceDemand / pt.failureLimit
        : 999;
    const safetyFactor = pt.inactive
      ? null
      : pt.serviceDemand > 0
        ? pt.failureLimit / pt.serviceDemand
        : 999;

    return {
      modeId: spec.id,
      spec,
      selection,
      status: classifyUtilization(utilization, pt.inactive),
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
    if (a.evaluable !== b.evaluable) return a.evaluable ? -1 : 1;
    if (a.status === 'inactive' && b.status !== 'inactive') return 1;
    if (b.status === 'inactive' && a.status !== 'inactive') return -1;
    if (a.evaluable && b.evaluable) {
      return (b.utilizationRatio ?? 0) - (a.utilizationRatio ?? 0);
    }
    return STATUS_SORT_ORDER[a.status] - STATUS_SORT_ORDER[b.status];
  });
}
