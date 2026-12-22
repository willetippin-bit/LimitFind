import {
  ALL_FAILURE_MODE_IDS,
  ApplicationUseCase,
  ClassFitResult,
  FailureModeId,
  isSupportedMaterialClass,
  MATERIAL_CLASS_LABELS,
  MaterialClass,
  MaterialPropertyMap,
  ModeSuggestion,
  SupportedMaterialClass,
  TestSelectionDecision,
  TestSelectionTier,
  USE_CASE_LABELS,
} from './types';

export const VALID_CLASS_FIT: Readonly<ClassFitResult> = Object.freeze({
  valid: true,
  reason: null,
  detectedUnsupportedTerm: null,
});

/**
 * Physical density and stiffness envelopes for every supported material class.
 * Used to catch misclassifications such as an ultra-light silica aerogel (~120 kg/m³)
 * being assigned to dense Ceramic-Matrix Composite (expected 1,800–14,000 kg/m³).
 */
export const CLASS_PHYSICAL_ENVELOPES: Record<
  SupportedMaterialClass,
  { densityRangeKgM3: [number, number]; modulusRangeGPa: [number, number] }
> = {
  austenitic_steel: { densityRangeKgM3: [7200, 8600], modulusRangeGPa: [140, 240] },
  refractory_metal: { densityRangeKgM3: [7800, 22500], modulusRangeGPa: [180, 500] },
  titanium_alloy: { densityRangeKgM3: [4000, 5100], modulusRangeGPa: [85, 145] },
  ceramic_composite: { densityRangeKgM3: [1800, 14000], modulusRangeGPa: [50, 700] },
  metallic_glass: { densityRangeKgM3: [4000, 12000], modulusRangeGPa: [50, 180] },
  polymer_composite: { densityRangeKgM3: [1000, 2400], modulusRangeGPa: [10, 260] },
  dielectric_ceramic: { densityRangeKgM3: [2000, 7500], modulusRangeGPa: [60, 700] },
  elastomer: { densityRangeKgM3: [750, 2300], modulusRangeGPa: [0.0001, 2.0] },
  polymer_foam: { densityRangeKgM3: [15, 750], modulusRangeGPa: [0.00005, 1.5] },
  general_structural: { densityRangeKgM3: [1500, 12500], modulusRangeGPa: [30, 500] },
};

const UNSUPPORTED_MATERIAL_REGEX =
  /\b(aerogel|xerogel|cryogel|silica\s+wool|ceramic\s+fiber\s+blanket|porous\s+ceramic|open[- ]cell\s+ceramic|ceramic\s+foam|hydrogel|phase[- ]change\s+material)\b/i;

/**
 * Validates that the chosen materialClass physically fits the material identity and extracted density/stiffness.
 * Rejects porous/exotic materials (e.g. aerogels) or severe density/modulus mismatches so dense composite/metal
 * assumptions are never borrowed for an incompatible material.
 */
export function validateMaterialClassFit(
  materialClass: MaterialClass,
  materialName: string,
  reportText: string,
  properties: MaterialPropertyMap,
): ClassFitResult {
  if (!isSupportedMaterialClass(materialClass)) {
    return {
      valid: false,
      reason:
        'Material is classified as Unsupported / Unclassified. LimitState will not borrow composite or structural alloy assumptions.',
      detectedUnsupportedTerm: null,
      mismatchField: 'material_type',
    };
  }

  // 1. Keyword check for explicitly unsupported porous / exotic material classes (aerogel, xerogel, etc.)
  const headerText = `${materialName}\n${reportText.slice(0, 1500)}`;
  const kwMatch = UNSUPPORTED_MATERIAL_REGEX.exec(headerText) ?? UNSUPPORTED_MATERIAL_REGEX.exec(reportText);
  if (kwMatch) {
    const term = kwMatch[1];
    return {
      valid: false,
      reason: `Material describes "${term}", which has no calibrated porous-ceramic/aerogel model in LimitState. Modeling it as ${MATERIAL_CLASS_LABELS[materialClass]} would assign unrealistic dense-solid properties and is blocked.`,
      detectedUnsupportedTerm: term,
      mismatchField: 'material_type',
    };
  }

  const env = CLASS_PHYSICAL_ENVELOPES[materialClass];

  // 2. Extracted density physical fit check
  const densityRec = properties.density;
  if (densityRec.status === 'extracted' && densityRec.value !== null && Number.isFinite(densityRec.value)) {
    const rho = densityRec.value;
    const [dMin, dMax] = env.densityRangeKgM3;
    if (rho < dMin || rho > dMax) {
      return {
        valid: false,
        reason: `Extracted density (${rho.toLocaleString()} kg/m³) does not fit ${MATERIAL_CLASS_LABELS[materialClass]} (expected ${dMin.toLocaleString()}–${dMax.toLocaleString()} kg/m³). Marked unsupported so dense class assumptions are not borrowed.`,
        detectedUnsupportedTerm: null,
        mismatchField: 'density',
      };
    }
  }

  // 3. Extracted Young's/flexural modulus physical fit check (with generous 0.25×–2.5× boundary margin)
  const modRec = properties.youngs_modulus;
  if (modRec.status === 'extracted' && modRec.value !== null && Number.isFinite(modRec.value)) {
    const E = modRec.value;
    const [eMin, eMax] = env.modulusRangeGPa;
    if (E < eMin * 0.25 || E > eMax * 2.5) {
      return {
        valid: false,
        reason: `Extracted modulus (${E} GPa) does not fit ${MATERIAL_CLASS_LABELS[materialClass]} (expected ${eMin}–${eMax} GPa). Marked unsupported so mismatched stiffness/strength assumptions are not borrowed.`,
        detectedUnsupportedTerm: null,
        mismatchField: 'youngs_modulus',
      };
    }
  }

  return VALID_CLASS_FIT;
}

const RIGID_IMPACT_INCOMPATIBLE: Partial<Record<FailureModeId, string>> = {
  impact_energy: 'Rigid structural metal/ceramic does not absorb impact via cellular foam/elastomer densification.',
  impact_thermal_window: 'Viscoelastic T_g hot/cold impact window applies to elastomers and polymer foams, not rigid structural materials.',
  impact_repeat_hits: 'Multi-hit cellular compression-set impact degradation applies to elastomers and foams.',
};

const MATERIAL_INCOMPATIBLE: Record<SupportedMaterialClass, Partial<Record<FailureModeId, string>>> = {
  austenitic_steel: {
    dielectric_breakdown: 'Austenitic steel is electrically conductive; dielectric breakdown does not apply.',
    interlaminar_delamination: 'Monolithic isotropic wrought steel has no laminar plies to delaminate.',
    ...RIGID_IMPACT_INCOMPATIBLE,
  },
  refractory_metal: {
    dielectric_breakdown: 'Refractory metals are electrical conductors; dielectric breakdown is excluded.',
    interlaminar_delamination: 'Monolithic sintered/wrought refractory metal has no layered composite interface.',
    ...RIGID_IMPACT_INCOMPATIBLE,
  },
  titanium_alloy: {
    dielectric_breakdown: 'Titanium alloy is electrically conductive; dielectric breakdown is excluded.',
    interlaminar_delamination: 'Monolithic wrought titanium alloy is non-laminated.',
    ...RIGID_IMPACT_INCOMPATIBLE,
  },
  metallic_glass: {
    dielectric_breakdown: 'Bulk metallic glasses are electrically conductive amorphous metals.',
    interlaminar_delamination: 'Monolithic cast amorphous alloy has no composite plies.',
    ...RIGID_IMPACT_INCOMPATIBLE,
  },
  general_structural: {
    dielectric_breakdown: 'Conductive structural alloy; dielectric breakdown does not apply.',
    interlaminar_delamination: 'Monolithic isotropic alloy has no laminar composite layers.',
    ...RIGID_IMPACT_INCOMPATIBLE,
  },
  ceramic_composite: {
    dielectric_breakdown: 'Transition-metal carbide/metal-ligament composites are semi-conductive, not high-voltage insulators.',
    ...RIGID_IMPACT_INCOMPATIBLE,
  },
  polymer_composite: {
    oxidation_ablation: 'Polymer matrices decompose at low T_m before refractory parabolic oxide scaling applies.',
    ...RIGID_IMPACT_INCOMPATIBLE,
  },
  dielectric_ceramic: {
    corrosion: 'Dense technical nitride/oxide ceramics are chemically passive in standard aqueous environments unless caustic.',
    interlaminar_delamination: 'Monolithic sintered ceramic substrate has no composite fiber plies (CTE interface mismatch covers metallization bond).',
    ...RIGID_IMPACT_INCOMPATIBLE,
  },
  elastomer: {
    oxidation_ablation: 'Organic elastomers thermally decompose well below refractory parabolic oxide scaling regimes.',
    interlaminar_delamination: 'Monolithic elastomer has no fibrous composite plies to delaminate.',
    buckling: 'Elastomeric impact pads operate in large-strain compression rather than thin-plate elastic buckling.',
    thermal_shock: 'Low-modulus viscoelastic elastomers accommodate rapid thermal gradients without brittle Kingery quench cracking.',
  },
  polymer_foam: {
    oxidation_ablation: 'Cellular polymer foams decompose at low temperatures before refractory parabolic oxide scaling applies.',
    interlaminar_delamination: 'Cellular foam has no layered composite fiber plies to delaminate.',
    dielectric_breakdown: 'Open/closed-cell air-filled cushioning foams are not rated as high-voltage solid dielectrics.',
    thermal_shock: 'Compliant low-modulus cellular foams do not fail by rigid-body Kingery elastic thermal quench cracking.',
    buckling: 'Cellular foam wall collapse is captured by EN 1621 / Gibson-Ashby plateau impact transmission rather than thin-plate buckling.',
  },
};

const USE_CASE_MATRIX: Record<
  ApplicationUseCase,
  { primary: FailureModeId[]; secondary: FailureModeId[]; summary: string }
> = {
  hypersonic_thermal: {
    primary: [
      'overheating',
      'thermal_shock',
      'yield_fracture',
      'oxidation_ablation',
      'interlaminar_delamination',
      'creep',
    ],
    secondary: ['fatigue', 'thermal_expansion_mismatch', 'buckling'],
    summary: 'Aerothermal heating, rapid quench transients, high-T oxidation recession, and structural/delamination loads.',
  },
  nuclear_fusion: {
    primary: [
      'radiation_damage',
      'creep',
      'thermal_shock',
      'yield_fracture',
      'overheating',
      'fatigue',
    ],
    secondary: ['corrosion', 'thermal_expansion_mismatch'],
    summary: 'Neutron displacement swelling/embrittlement, elevated-T creep, plasma thermal transients, and cyclic load.',
  },
  aerospace_structural: {
    primary: [
      'yield_fracture',
      'fatigue',
      'buckling',
      'overheating',
      'interlaminar_delamination',
    ],
    secondary: ['thermal_shock', 'corrosion', 'creep'],
    summary: 'Primary structural strength, thin-wall compressive buckling, high-cycle fatigue, and aerodynamic heating.',
  },
  marine_pressure: {
    primary: [
      'yield_fracture',
      'buckling',
      'corrosion',
      'fatigue',
      'overheating',
    ],
    secondary: ['thermal_shock', 'creep'],
    summary: 'Hydrostatic pressure collapse/buckling, flaw fracture tolerance, saline corrosion, and pressure cycling.',
  },
  high_voltage_electronics: {
    primary: [
      'dielectric_breakdown',
      'thermal_expansion_mismatch',
      'thermal_shock',
      'overheating',
      'yield_fracture',
    ],
    secondary: ['fatigue'],
    summary: 'Electrical insulation breakdown, chip-substrate CTE mismatch cracking, power-cycle thermal shock, and self-heating.',
  },
  cryogenic_vessel: {
    primary: [
      'yield_fracture',
      'thermal_shock',
      'thermal_expansion_mismatch',
      'fatigue',
      'buckling',
    ],
    secondary: ['overheating', 'interlaminar_delamination'],
    summary: 'Low-temperature brittle fracture (LEFM), extreme cool-down ΔT shock, joint CTE mismatch, and pressure cycling.',
  },
  industrial_chemical: {
    primary: [
      'corrosion',
      'creep',
      'overheating',
      'yield_fracture',
      'thermal_shock',
      'fatigue',
    ],
    secondary: ['oxidation_ablation', 'buckling'],
    summary: 'Corrosive wall thinning, elevated-temperature pressure creep, thermal transients, and cyclic piping stress.',
  },
  impact_protection: {
    primary: [
      'impact_energy',
      'impact_thermal_window',
      'impact_repeat_hits',
      'overheating',
    ],
    secondary: ['yield_fracture', 'fatigue', 'corrosion'],
    summary: 'EN 1621 peak transmitted force (kN) under ambient single-strike, hot/cold temperature extremes, and repeated same-site impacts.',
  },
  general_mechanical: {
    primary: [
      'yield_fracture',
      'fatigue',
      'overheating',
      'thermal_shock',
      'impact_energy',
      'impact_thermal_window',
      'impact_repeat_hits',
    ],
    secondary: ['buckling', 'creep', 'corrosion', 'thermal_expansion_mismatch'],
    summary: 'Core mechanical, thermal, cyclic, or (for elastomers/foams) EN 1621 impact transmission limits with optional environmental checks.',
  },
};

export function selectTestsForMaterialAndUse(
  materialClass: MaterialClass,
  useCase: ApplicationUseCase,
  aiSuggestions: ModeSuggestion[] = [],
  userOverrides: Partial<Record<FailureModeId, boolean>> = {},
  classFit?: ClassFitResult,
): TestSelectionDecision[] {
  if (!isSupportedMaterialClass(materialClass) || (classFit && !classFit.valid)) {
    const blockReason =
      classFit?.reason ??
      'Unsupported material class — no calibrated constitutive model or assumed property ranges exist. Select a supported material family if applicable.';
    return ALL_FAILURE_MODE_IDS.map((modeId) => ({
      modeId,
      tier: 'excluded',
      included: false,
      materialCompatible: false,
      useRelevant: false,
      reason: blockReason,
    }));
  }

  const incompatibleMap = MATERIAL_INCOMPATIBLE[materialClass] ?? {};
  const useSpec = USE_CASE_MATRIX[useCase];
  const aiMap = new Map(aiSuggestions.map((s) => [s.modeId, s]));

  return ALL_FAILURE_MODE_IDS.map((modeId) => {
    const incompatReason = incompatibleMap[modeId];
    const materialCompatible = !incompatReason;
    const isPrimaryUse = useSpec.primary.includes(modeId);
    const isSecondaryUse = useSpec.secondary.includes(modeId);
    const ai = aiMap.get(modeId);

    let tier: TestSelectionTier;
    let reason: string;

    if (!materialCompatible) {
      tier = 'excluded';
      reason = incompatReason!;
    } else if (isPrimaryUse) {
      tier = 'selected';
      reason = `Primary stressor for ${MATERIAL_CLASS_LABELS[materialClass]} in ${USE_CASE_LABELS[useCase]}.`;
    } else if (ai?.applicable && isSecondaryUse) {
      tier = 'selected';
      reason = `Promoted to active battery from report context: ${ai.rationale}`;
    } else if (isSecondaryUse) {
      tier = 'secondary';
      reason = `Secondary check for ${USE_CASE_LABELS[useCase]} (optional; enable if environment applies).`;
    } else if (ai?.applicable) {
      tier = 'secondary';
      reason = `Not standard for ${USE_CASE_LABELS[useCase]}, but flagged by report text: ${ai.rationale}`;
    } else {
      tier = 'excluded';
      reason = `Not a governing stressor for ${USE_CASE_LABELS[useCase]} service.`;
    }

    const defaultIncluded = tier === 'selected';
    const override = userOverrides[modeId];
    const included = materialCompatible ? (override !== undefined ? override : defaultIncluded) : false;

    return {
      modeId,
      tier,
      included,
      materialCompatible,
      useRelevant: isPrimaryUse || isSecondaryUse,
      reason,
      aiNote: ai?.rationale,
    };
  });
}

export function getUseCaseSummary(useCase: ApplicationUseCase): string {
  return USE_CASE_MATRIX[useCase].summary;
}
