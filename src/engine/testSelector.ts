import {
  ApplicationUseCase,
  FailureModeId,
  MATERIAL_CLASS_LABELS,
  MaterialClass,
  ModeSuggestion,
  TestSelectionDecision,
  TestSelectionTier,
  USE_CASE_LABELS,
} from './types';

const ALL_MODES: FailureModeId[] = [
  'overheating',
  'thermal_shock',
  'thermal_expansion_mismatch',
  'yield_fracture',
  'buckling',
  'interlaminar_delamination',
  'fatigue',
  'creep',
  'corrosion',
  'oxidation_ablation',
  'radiation_damage',
  'dielectric_breakdown',
];

/**
 * Physical material compatibility rules: certain tests are physically meaningless
 * for certain material classes (e.g., dielectric breakdown on conductive metals,
 * interlaminar delamination on monolithic isotropic metals).
 */
const MATERIAL_INCOMPATIBLE: Record<MaterialClass, Partial<Record<FailureModeId, string>>> = {
  austenitic_steel: {
    dielectric_breakdown: 'Austenitic steel is electrically conductive; dielectric breakdown does not apply.',
    interlaminar_delamination: 'Monolithic isotropic wrought steel has no laminar plies to delaminate.',
  },
  refractory_metal: {
    dielectric_breakdown: 'Refractory metals are electrical conductors; dielectric breakdown is excluded.',
    interlaminar_delamination: 'Monolithic sintered/wrought refractory metal has no layered composite interface.',
  },
  titanium_alloy: {
    dielectric_breakdown: 'Titanium alloy is electrically conductive; dielectric breakdown is excluded.',
    interlaminar_delamination: 'Monolithic wrought titanium alloy is non-laminated.',
  },
  metallic_glass: {
    dielectric_breakdown: 'Bulk metallic glasses are electrically conductive amorphous metals.',
    interlaminar_delamination: 'Monolithic cast amorphous alloy has no composite plies.',
  },
  general_structural: {
    dielectric_breakdown: 'Conductive structural alloy; dielectric breakdown does not apply.',
    interlaminar_delamination: 'Monolithic isotropic alloy has no laminar composite layers.',
  },
  ceramic_composite: {
    dielectric_breakdown: 'Transition-metal carbide/metal-ligament composites are semi-conductive, not high-voltage insulators.',
  },
  polymer_composite: {
    oxidation_ablation: 'Polymer matrices decompose at low T_m before refractory parabolic oxide scaling applies.',
  },
  dielectric_ceramic: {
    corrosion: 'Dense technical nitride/oxide ceramics are chemically passive in standard aqueous environments unless caustic.',
    interlaminar_delamination: 'Monolithic sintered ceramic substrate has no composite fiber plies (CTE interface mismatch covers metallization bond).',
  },
};

/**
 * Primary and secondary test selection matrix driven by Intended Application / Use Case.
 */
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
  general_mechanical: {
    primary: [
      'yield_fracture',
      'fatigue',
      'overheating',
      'thermal_shock',
    ],
    secondary: ['buckling', 'creep', 'corrosion', 'thermal_expansion_mismatch'],
    summary: 'Core mechanical, thermal, and cyclic structural limits with optional environmental checks.',
  },
};

/**
 * Deterministic Material × Use Test Selection Engine.
 * Selects the appropriate subset of tests from the 12-mode closed library based on
 * physical material compatibility, intended use case, AI report recommendations, and user overrides.
 */
export function selectTestsForMaterialAndUse(
  materialClass: MaterialClass,
  useCase: ApplicationUseCase,
  aiSuggestions: ModeSuggestion[] = [],
  userOverrides: Partial<Record<FailureModeId, boolean>> = {},
): TestSelectionDecision[] {
  const incompatibleMap = MATERIAL_INCOMPATIBLE[materialClass] ?? {};
  const useSpec = USE_CASE_MATRIX[useCase];
  const aiMap = new Map(aiSuggestions.map((s) => [s.modeId, s]));

  return ALL_MODES.map((modeId) => {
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
    // Never force-enable a physically incompatible test (e.g. dielectric test on copper/steel) unless material class changes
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
