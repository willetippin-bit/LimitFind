export type MaterialPropertyKey =
  | 'melting_point'
  | 'max_service_temp'
  | 'glass_transition_temp'
  | 'density'
  | 'youngs_modulus'
  | 'poissons_ratio'
  | 'yield_strength'
  | 'uts'
  | 'fracture_toughness'
  | 'plateau_stress'
  | 'densification_strain'
  | 'compression_set'
  | 'thermal_conductivity'
  | 'thermal_expansion'
  | 'fatigue_limit'
  | 'basquin_exponent'
  | 'creep_activation_energy'
  | 'creep_exponent'
  | 'creep_prefactor'
  | 'dpa_swelling_threshold'
  | 'corrosion_rate_ref'
  | 'ilss'
  | 'oxidation_rate_kp'
  | 'dielectric_strength';

export type PropertyStatus = 'extracted' | 'assumed' | 'missing';

export type VerificationStatus = 'verified' | 'unverified' | 'mismatch';

export type SupportedMaterialClass =
  | 'austenitic_steel'
  | 'refractory_metal'
  | 'titanium_alloy'
  | 'ceramic_composite'
  | 'metallic_glass'
  | 'polymer_composite'
  | 'dielectric_ceramic'
  | 'elastomer'
  | 'polymer_foam'
  | 'general_structural';

export type MaterialClass = SupportedMaterialClass | 'unsupported';

export type ApplicationUseCase =
  | 'hypersonic_thermal'
  | 'nuclear_fusion'
  | 'aerospace_structural'
  | 'marine_pressure'
  | 'high_voltage_electronics'
  | 'cryogenic_vessel'
  | 'industrial_chemical'
  | 'impact_protection'
  | 'general_mechanical';

export const MATERIAL_CLASS_LABELS: Record<MaterialClass, string> = {
  austenitic_steel: 'Austenitic Stainless Steel',
  refractory_metal: 'Refractory Metal (BCC)',
  titanium_alloy: 'Titanium Structural Alloy',
  ceramic_composite: 'Ceramic-Matrix Composite',
  metallic_glass: 'Bulk Metallic Glass',
  polymer_composite: 'Polymer-Matrix Composite',
  dielectric_ceramic: 'Technical Dielectric Ceramic',
  elastomer: 'Elastomer / Viscoelastic Polymer',
  polymer_foam: 'Cellular / Impact Foam',
  general_structural: 'General Structural Alloy',
  unsupported: 'Unsupported / Unclassified Material',
};

export const USE_CASE_LABELS: Record<ApplicationUseCase, string> = {
  hypersonic_thermal: 'Hypersonic / Atmospheric Re-entry',
  nuclear_fusion: 'Nuclear Reactor / Fusion Plasma-Facing',
  aerospace_structural: 'Aerospace Thin-Wall Airframe / Rotor',
  marine_pressure: 'Deep-Sea / Marine Pressure Vessel',
  high_voltage_electronics: 'High-Voltage Power Electronics / Substrate',
  cryogenic_vessel: 'Cryogenic Storage & Thermal Cycling',
  industrial_chemical: 'High-Temp Chemical / Steam Processing',
  impact_protection: 'Impact Absorption / Protective Padding & Helmets',
  general_mechanical: 'General Mechanical / Structural Service',
};

export function isSupportedMaterialClass(mc: MaterialClass): mc is SupportedMaterialClass {
  return mc !== 'unsupported';
}

export interface PropertyDefinition {
  key: MaterialPropertyKey;
  label: string;
  symbol: string;
  canonicalUnit: string;
  category: 'thermal' | 'mechanical' | 'impact' | 'fatigue_creep' | 'environmental' | 'functional';
  description: string;
  validBounds: [number, number];
  defaultAssumedByClass: Record<
    SupportedMaterialClass,
    { value: number; min: number; max: number; note: string }
  >;
}

export interface MaterialPropertyRecord {
  key: MaterialPropertyKey;
  status: PropertyStatus;
  value: number | null;
  min: number | null;
  max: number | null;
  rawValueText: string | null;
  rawUnit: string | null;
  sourceSentence: string | null;
  assumptionNote: string | null;
  sourceVerified: boolean;
  verificationStatus?: VerificationStatus;
  verificationNote?: string | null;
  rangeWarning?: string | null;
  sourceOrigin?: 'text' | 'file';
  sourceFileName?: string | null;
}

export type MaterialPropertyMap = Record<MaterialPropertyKey, MaterialPropertyRecord>;

export type ServiceFieldKey = keyof ServiceConditions;
export type ServiceFieldStatus = 'confirmed' | 'assumed' | 'missing';
export type ServiceProvenanceMap = Record<ServiceFieldKey, ServiceFieldStatus>;

export interface ServiceConditions {
  operatingTempK: number | null;
  deltaTempK: number | null;
  appliedStressMPa: number | null;
  cyclicStressAmpMPa: number | null;
  targetCycles: number | null;
  serviceHours: number | null;
  neutronDoseDpa: number | null;
  corrosiveEnvSeverity: number | null; // 0 = inert/vacuum, 1 = marine/steam, 2.5 = aggressive acid/salt
  wallThicknessMm: number | null;
  initialFlawMm: number | null;
  geometryFactorY: number | null;
  // Domain-specific structural / electrical / thermal stressors
  unsupportedSpanMm: number | null; // for buckling
  interlaminarShearMPa: number | null; // for composites / laminates
  electricFieldKVmm: number | null; // for high-voltage dielectrics
  matingCtePpmK: number | null; // mating substrate CTE for thermal mismatch (10^-6 / K)
  oxidizingAtmosphere: boolean | null; // whether dry high-temp oxidizing gas is present
  // Impact protection stressors (elastomers & foams, EN 1621 transmitted force in kN)
  impactEnergyJ: number | null; // single-strike kinetic impact energy (J)
  impactAreaCm2: number | null; // effective striker/anvil contact footprint (cm²)
  padThicknessMm: number | null; // cushion / liner thickness (mm)
  impactTempMinK: number | null; // cold impact test extreme (K)
  impactTempMaxK: number | null; // hot impact test extreme (K)
  impactRepeatCount: number | null; // required repeated impacts on same site
  impactForceLimitKN: number | null; // EN 1621 allowable peak transmitted force (kN; e.g. 20 kN Level 2 / 35 kN Level 1)
}

export const SERVICE_FIELD_LABELS: Record<ServiceFieldKey, string> = {
  operatingTempK: 'Operating Temperature (K)',
  deltaTempK: 'Thermal Shock ΔT (K)',
  appliedStressMPa: 'Applied Structural Stress (MPa)',
  cyclicStressAmpMPa: 'Cyclic Stress Amplitude σ_a (MPa)',
  targetCycles: 'Target Fatigue Cycles (N)',
  serviceHours: 'Service Life (hr)',
  neutronDoseDpa: 'Radiation Dose (dpa)',
  corrosiveEnvSeverity: 'Corrosion Severity (×)',
  wallThicknessMm: 'Wall Thickness (mm)',
  initialFlawMm: 'Inspection Flaw Depth a_0 (mm)',
  geometryFactorY: 'Flaw Geometry Factor Y',
  unsupportedSpanMm: 'Unsupported Span (mm)',
  interlaminarShearMPa: 'Interlaminar Shear Stress (MPa)',
  electricFieldKVmm: 'Applied Electric Field (kV/mm)',
  matingCtePpmK: 'Mating Substrate CTE (ppm/K)',
  oxidizingAtmosphere: 'Oxidizing Atmosphere',
  impactEnergyJ: 'Impact Energy E_imp (J)',
  impactAreaCm2: 'Contact Footprint (cm²)',
  padThicknessMm: 'Pad Thickness (mm)',
  impactTempMinK: 'Cold Impact Temp (K)',
  impactTempMaxK: 'Hot Impact Temp (K)',
  impactRepeatCount: 'Repeat Strikes (hits)',
  impactForceLimitKN: 'EN 1621 Force Limit (kN)',
};

export const EMPTY_SERVICE_CONDITIONS: ServiceConditions = {
  operatingTempK: null,
  deltaTempK: null,
  appliedStressMPa: null,
  cyclicStressAmpMPa: null,
  targetCycles: null,
  serviceHours: null,
  neutronDoseDpa: null,
  corrosiveEnvSeverity: null,
  wallThicknessMm: null,
  initialFlawMm: null,
  geometryFactorY: null,
  unsupportedSpanMm: null,
  interlaminarShearMPa: null,
  electricFieldKVmm: null,
  matingCtePpmK: null,
  oxidizingAtmosphere: null,
  impactEnergyJ: null,
  impactAreaCm2: null,
  padThicknessMm: null,
  impactTempMinK: null,
  impactTempMaxK: null,
  impactRepeatCount: null,
  impactForceLimitKN: null,
};

/** Standard EN 1621-1 Level 2 reference impact envelope — ONLY applied as explicitly labeled "assumed" until confirmed by the user. */
export const ASSUMED_EN1621_IMPACT_CONDITIONS: Partial<ServiceConditions> = {
  impactEnergyJ: 50,
  impactAreaCm2: 35,
  padThicknessMm: 22,
  impactTempMinK: 253, // -20 °C
  impactTempMaxK: 323, // +50 °C
  impactRepeatCount: 5,
  impactForceLimitKN: 20, // EN 1621-1 Level 2 transmitted force limit
};

export function createEmptyServiceProvenance(): ServiceProvenanceMap {
  const keys = Object.keys(EMPTY_SERVICE_CONDITIONS) as ServiceFieldKey[];
  const prov = {} as ServiceProvenanceMap;
  for (const k of keys) prov[k] = 'missing';
  return prov;
}

export function createConfirmedServiceProvenance(service: ServiceConditions): ServiceProvenanceMap {
  const keys = Object.keys(EMPTY_SERVICE_CONDITIONS) as ServiceFieldKey[];
  const prov = {} as ServiceProvenanceMap;
  for (const k of keys) {
    prov[k] = service[k] !== null && service[k] !== undefined ? 'confirmed' : 'missing';
  }
  return prov;
}

/**
 * Returns a clean-slate ServiceConditions object where every unknown condition is blank (null).
 * Never substitutes 295 K, 0 MPa, or unconfirmed impact defaults as confirmed data.
 */
export function createNeutralServiceConditions(): ServiceConditions {
  return { ...EMPTY_SERVICE_CONDITIONS };
}

export type FailureModeId =
  | 'overheating'
  | 'thermal_shock'
  | 'thermal_expansion_mismatch'
  | 'yield_fracture'
  | 'buckling'
  | 'interlaminar_delamination'
  | 'fatigue'
  | 'creep'
  | 'corrosion'
  | 'oxidation_ablation'
  | 'radiation_damage'
  | 'dielectric_breakdown'
  | 'impact_energy'
  | 'impact_thermal_window'
  | 'impact_repeat_hits';

export const ALL_FAILURE_MODE_IDS: readonly FailureModeId[] = [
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
  'impact_energy',
  'impact_thermal_window',
  'impact_repeat_hits',
];

export type ModeEvaluationKind = 'capacity_above_demand' | 'response_below_limit';

export interface FailureModeSpec {
  id: FailureModeId;
  name: string;
  shortName: string;
  domain: 'thermal' | 'mechanical' | 'impact' | 'cyclic_creep' | 'environmental' | 'electrical';
  evaluationKind?: ModeEvaluationKind;
  stressorName: string;
  stressorSymbol: string;
  stressorUnit: string;
  equationDisplay: string;
  requiredInputs: MaterialPropertyKey[];
  optionalInputs: MaterialPropertyKey[];
  requiredServiceFields: ServiceFieldKey[];
  validRangeSummary: string;
  methodNotes: string;
}

export interface ClassFitResult {
  valid: boolean;
  reason: string | null;
  detectedUnsupportedTerm: string | null;
  mismatchField?: 'density' | 'youngs_modulus' | 'material_type';
}

export interface ModeSuggestion {
  modeId: FailureModeId;
  applicable: boolean;
  rationale: string;
}

export type TestSelectionTier = 'selected' | 'secondary' | 'excluded';

export interface TestSelectionDecision {
  modeId: FailureModeId;
  tier: TestSelectionTier;
  included: boolean; // whether currently active in test battery (user can toggle secondary/selected)
  materialCompatible: boolean;
  useRelevant: boolean;
  reason: string;
  aiNote?: string;
}

export type ScreeningStatus =
  | 'critical'
  | 'marginal'
  | 'nominal'
  | 'inactive'
  | 'not_assessed'
  | 'unassessable'
  | 'excluded';

export interface ScreeningResult {
  modeId: FailureModeId;
  spec: FailureModeSpec;
  selection: TestSelectionDecision;
  status: ScreeningStatus;
  evaluable: boolean;
  usesAssumedInputs: boolean;
  assumedInputKeys: MaterialPropertyKey[];
  missingInputKeys: MaterialPropertyKey[];
  missingServiceFields?: ServiceFieldKey[];
  unconfirmedServiceFields?: ServiceFieldKey[];
  serviceDemand: number | null;
  nominalFailureLimit: number | null;
  utilizationRatio: number | null;
  safetyFactor: number | null;
  governingSubMode?: string;
  validityWarnings: string[];
  aiSuggested?: ModeSuggestion;
}

export interface RampPoint {
  stressor: number;
  damageIndex: number;
  damageP05: number;
  damageP95: number;
}

export interface HistogramBin {
  binStart: number;
  binEnd: number;
  midpoint: number;
  count: number;
  frequency: number;
}

export interface SensitivityBar {
  propertyKey: MaterialPropertyKey;
  label: string;
  symbol: string;
  status: PropertyStatus;
  failureAtLow: number;
  failureAtHigh: number;
  swingMagnitude: number;
  relativeImpactPct: number;
}

export interface FailureSimulationResult {
  modeId: FailureModeId;
  spec: FailureModeSpec;
  evaluationKind?: ModeEvaluationKind;
  evaluable: boolean;
  included: boolean;
  usesAssumedInputs: boolean;
  missingInputKeys: MaterialPropertyKey[];
  missingServiceFields?: ServiceFieldKey[];
  unconfirmedServiceFields?: ServiceFieldKey[];
  sampleCount: number;
  seed: number;
  serviceDemand: number;
  nominalFailureLimit: number;
  medianFailure: number;
  meanFailure: number;
  p05Failure: number;
  p95Failure: number;
  stdDev: number;
  probFailureAtService: number;
  /** Optional secondary metric (e.g., critical impact energy J before crossing EN 1621 force ceiling). */
  criticalEnergyJ?: number;
  rampXLabel?: string;
  rampXUnit?: string;
  rampYLabel?: string;
  rampYUnit?: string;
  rampThresholdY?: number;
  summaryHeadline: string;
  rampCurve: RampPoint[];
  histogram: HistogramBin[];
  sensitivities: SensitivityBar[];
  governingSubMode?: string;
}

export interface CoupledEnvelopePoint {
  x: number;
  yNominal: number;
  yConservative: number;
  yOptimistic: number;
  governingMechanism: string;
}

export interface CoupledPairResult {
  id:
    | 'heat_load'
    | 'shock_stress'
    | 'radiation_fracture'
    | 'heat_dielectric'
    | 'impact_temp_energy'
    | 'impact_repeat_energy';
  title: string;
  subtitle: string;
  xLabel: string;
  xUnit: string;
  yLabel: string;
  yUnit: string;
  /** 'below_curve' (standard allowable limit curve) or 'below_ceiling' (EN 1621 transmitted force kN staying below horizontal ceilingY). */
  limitDirection?: 'below_curve' | 'below_ceiling';
  ceilingY?: number;
  equationNote: string;
  evaluable: boolean;
  missingInputKeys: MaterialPropertyKey[];
  missingServiceFields?: ServiceFieldKey[];
  unconfirmedServiceFields?: ServiceFieldKey[];
  usesAssumedInputs: boolean;
  operatingPoint: { x: number; y: number };
  xMax: number;
  yMax: number;
  envelope: CoupledEnvelopePoint[];
  coupledUtilizationAtService: number | null;
  coupledSafetyMarginPct: number | null;
  limitAtOperatingX: number | null;
  status: ScreeningStatus;
}

export interface ReportNarrative {
  executiveSummary: string;
  dominantVulnerabilities: string;
  uncertaintyAndLimits: string;
  verificationRecommendations: string;
  generatedAt: string;
  model: string;
}

export interface MaterialPreset {
  id: string;
  name: string;
  classification: 'handbook_benchmark' | 'speculative_report';
  materialClass: MaterialClass;
  useCase: ApplicationUseCase;
  subtitle: string;
  reportText: string;
  serviceConditions: ServiceConditions;
  properties: MaterialPropertyMap;
  aiSuggestions: ModeSuggestion[];
}

export const PROPERTY_DEFINITIONS: PropertyDefinition[] = [
  {
    key: 'melting_point',
    label: 'Melting / Decomposition Temp',
    symbol: 'T_m',
    canonicalUnit: 'K',
    category: 'thermal',
    description: 'Solidus melting point, crystallization onset, or thermal decomposition ceiling.',
    validBounds: [200, 5000],
    defaultAssumedByClass: {
      austenitic_steel: { value: 1673, min: 1640, max: 1700, note: 'Assumed 300-series austenitic steel solidus.' },
      refractory_metal: { value: 3000, min: 2600, max: 3500, note: 'Assumed BCC refractory metal melting range.' },
      titanium_alloy: { value: 1900, min: 1850, max: 1950, note: 'Assumed alpha-beta titanium alloy solidus.' },
      ceramic_composite: { value: 2600, min: 2200, max: 3100, note: 'Assumed ultra-high-temperature carbide composite ceiling.' },
      metallic_glass: { value: 850, min: 700, max: 1050, note: 'Assumed glass crystallization ceiling T_x.' },
      polymer_composite: { value: 590, min: 520, max: 660, note: 'Assumed high-temp thermoset/PEEK matrix decomposition.' },
      dielectric_ceramic: { value: 2400, min: 2050, max: 2800, note: 'Assumed nitride/alumina ceramic sublimation/melting ceiling.' },
      elastomer: { value: 510, min: 450, max: 580, note: 'Assumed elastomer thermal decomposition onset.' },
      polymer_foam: { value: 470, min: 410, max: 530, note: 'Assumed polyurethane/EVA foam decomposition ceiling.' },
      general_structural: { value: 1500, min: 1200, max: 1800, note: 'Assumed generic structural alloy melting range.' },
    },
  },
  {
    key: 'max_service_temp',
    label: 'Max Continuous Service Temp',
    symbol: 'T_max',
    canonicalUnit: 'K',
    category: 'thermal',
    description: 'Maximum continuous operating temperature prior to severe softening, oxidation, or phase instability.',
    validBounds: [150, 4500],
    defaultAssumedByClass: {
      austenitic_steel: { value: 1120, min: 1050, max: 1170, note: 'Assumed continuous oxidation/scaling ceiling.' },
      refractory_metal: { value: 2200, min: 1800, max: 2500, note: 'Assumed inert/vacuum refractory ceiling.' },
      titanium_alloy: { value: 673, min: 620, max: 720, note: 'Assumed alpha-case oxidation limit for Ti alloys.' },
      ceramic_composite: { value: 1950, min: 1650, max: 2250, note: 'Assumed ceramic composite oxidation-limited service ceiling.' },
      metallic_glass: { value: 620, min: 540, max: 700, note: 'Assumed safe margin below glass transition T_g.' },
      polymer_composite: { value: 450, min: 400, max: 510, note: 'Assumed matrix glass-transition T_g ceiling.' },
      dielectric_ceramic: { value: 1300, min: 1050, max: 1550, note: 'Assumed electrical-insulation thermal ceiling.' },
      elastomer: { value: 393, min: 355, max: 435, note: 'Assumed elastomer continuous heat-aging limit (120 °C).' },
      polymer_foam: { value: 363, min: 340, max: 390, note: 'Assumed cellular impact foam thermal softening limit (90 °C).' },
      general_structural: { value: 1000, min: 800, max: 1200, note: 'Assumed ~0.67 T_m service ceiling.' },
    },
  },
  {
    key: 'glass_transition_temp',
    label: 'Glass Transition Temp',
    symbol: 'T_g',
    canonicalUnit: 'K',
    category: 'impact',
    description: 'Viscoelastic glass-to-rubber transition temperature below which elastomers and foams stiffen and lose impact compliance.',
    validBounds: [100, 900],
    defaultAssumedByClass: {
      austenitic_steel: { value: 100, min: 100, max: 100, note: 'Not applicable — crystalline metal.' },
      refractory_metal: { value: 100, min: 100, max: 100, note: 'Not applicable — crystalline metal.' },
      titanium_alloy: { value: 100, min: 100, max: 100, note: 'Not applicable — crystalline metal.' },
      ceramic_composite: { value: 100, min: 100, max: 100, note: 'Not applicable — crystalline ceramic composite.' },
      metallic_glass: { value: 680, min: 620, max: 740, note: 'Assumed metallic glass T_g.' },
      polymer_composite: { value: 430, min: 380, max: 480, note: 'Assumed thermoset epoxy/PEEK matrix T_g.' },
      dielectric_ceramic: { value: 100, min: 100, max: 100, note: 'Not applicable — sintered crystalline ceramic.' },
      elastomer: { value: 225, min: 200, max: 250, note: 'Assumed elastomer cold stiffening T_g (−48 °C).' },
      polymer_foam: { value: 245, min: 220, max: 268, note: 'Assumed viscoelastic PU/EVA impact foam T_g (−28 °C).' },
      general_structural: { value: 100, min: 100, max: 100, note: 'Not applicable — structural metal.' },
    },
  },
  {
    key: 'density',
    label: 'Density',
    symbol: 'ρ',
    canonicalUnit: 'kg/m³',
    category: 'mechanical',
    description: 'Bulk mass density at reference ambient conditions.',
    validBounds: [10, 23000],
    defaultAssumedByClass: {
      austenitic_steel: { value: 8000, min: 7900, max: 8100, note: 'Assumed austenitic stainless steel density.' },
      refractory_metal: { value: 16500, min: 10200, max: 19300, note: 'Assumed refractory metal density band.' },
      titanium_alloy: { value: 4430, min: 4380, max: 4480, note: 'Assumed Ti-6Al-4V density.' },
      ceramic_composite: { value: 6800, min: 5200, max: 8400, note: 'Assumed carbide-metal composite density.' },
      metallic_glass: { value: 6500, min: 5800, max: 7400, note: 'Assumed Zr-based bulk metallic glass density.' },
      polymer_composite: { value: 1600, min: 1450, max: 1850, note: 'Assumed CFRP laminate bulk density.' },
      dielectric_ceramic: { value: 3300, min: 3000, max: 4000, note: 'Assumed technical nitride/oxide ceramic density.' },
      elastomer: { value: 1150, min: 950, max: 1350, note: 'Assumed solid polyurethane/silicone elastomer density.' },
      polymer_foam: { value: 160, min: 60, max: 320, note: 'Assumed medium-density closed/microcellular impact foam.' },
      general_structural: { value: 7200, min: 5000, max: 9000, note: 'Assumed general structural alloy density.' },
    },
  },
  {
    key: 'youngs_modulus',
    label: "Young's / Flexural Modulus",
    symbol: 'E',
    canonicalUnit: 'GPa',
    category: 'mechanical',
    description: 'Elastic tensile, compressive, or flexural stiffness modulus (converted to GPa; e.g. 4.78 MPa = 0.00478 GPa).',
    validBounds: [0.00001, 1200],
    defaultAssumedByClass: {
      austenitic_steel: { value: 193, min: 185, max: 205, note: 'Assumed austenitic steel elastic modulus.' },
      refractory_metal: { value: 360, min: 300, max: 420, note: 'Assumed refractory BCC elastic modulus.' },
      titanium_alloy: { value: 114, min: 108, max: 120, note: 'Assumed titanium alloy modulus.' },
      ceramic_composite: { value: 340, min: 260, max: 430, note: 'Assumed carbide-matrix composite stiffness.' },
      metallic_glass: { value: 95, min: 80, max: 115, note: 'Assumed amorphous alloy elastic modulus.' },
      polymer_composite: { value: 68, min: 48, max: 95, note: 'Assumed quasi-isotropic CFRP elastic modulus.' },
      dielectric_ceramic: { value: 320, min: 270, max: 380, note: 'Assumed technical ceramic stiffness.' },
      elastomer: { value: 0.015, min: 0.003, max: 0.05, note: 'Assumed elastomer elastic modulus (15 MPa).' },
      polymer_foam: { value: 0.006, min: 0.001, max: 0.025, note: 'Assumed cellular impact foam modulus (6 MPa).' },
      general_structural: { value: 200, min: 140, max: 260, note: 'Assumed generic structural modulus.' },
    },
  },
  {
    key: 'poissons_ratio',
    label: "Poisson's Ratio",
    symbol: 'ν',
    canonicalUnit: '—',
    category: 'mechanical',
    description: 'Lateral-to-axial elastic strain ratio.',
    validBounds: [0.0, 0.499],
    defaultAssumedByClass: {
      austenitic_steel: { value: 0.30, min: 0.27, max: 0.32, note: 'Assumed metallic Poisson ratio.' },
      refractory_metal: { value: 0.28, min: 0.26, max: 0.31, note: 'Assumed BCC metal Poisson ratio.' },
      titanium_alloy: { value: 0.34, min: 0.31, max: 0.36, note: 'Assumed Ti alloy Poisson ratio.' },
      ceramic_composite: { value: 0.22, min: 0.17, max: 0.27, note: 'Assumed ceramic-composite Poisson ratio.' },
      metallic_glass: { value: 0.36, min: 0.33, max: 0.39, note: 'Assumed metallic glass Poisson ratio.' },
      polymer_composite: { value: 0.31, min: 0.25, max: 0.36, note: 'Assumed quasi-isotropic laminate Poisson ratio.' },
      dielectric_ceramic: { value: 0.24, min: 0.20, max: 0.28, note: 'Assumed AlN/alumina ceramic Poisson ratio.' },
      elastomer: { value: 0.48, min: 0.45, max: 0.495, note: 'Assumed nearly incompressible elastomer Poisson ratio.' },
      polymer_foam: { value: 0.18, min: 0.05, max: 0.32, note: 'Assumed compressible cellular foam Poisson ratio.' },
      general_structural: { value: 0.30, min: 0.25, max: 0.35, note: 'Assumed generic isotropic Poisson ratio.' },
    },
  },
  {
    key: 'yield_strength',
    label: 'Yield / Flexural Onset Strength',
    symbol: 'σ_y',
    canonicalUnit: 'MPa',
    category: 'mechanical',
    description: '0.2% offset tensile yield stress (or flexural/matrix onset for ceramics, elastomers, and foams).',
    validBounds: [0.01, 6000],
    defaultAssumedByClass: {
      austenitic_steel: { value: 290, min: 240, max: 340, note: 'Assumed annealed 316-class yield strength.' },
      refractory_metal: { value: 650, min: 500, max: 850, note: 'Assumed wrought refractory yield strength.' },
      titanium_alloy: { value: 880, min: 825, max: 940, note: 'Assumed Ti-6Al-4V annealed yield strength.' },
      ceramic_composite: { value: 520, min: 340, max: 720, note: 'Assumed ceramic composite fracture/yield onset.' },
      metallic_glass: { value: 1700, min: 1400, max: 2000, note: 'Assumed BMG elastic limit stress.' },
      polymer_composite: { value: 620, min: 450, max: 820, note: 'Assumed quasi-isotropic composite strength.' },
      dielectric_ceramic: { value: 340, min: 250, max: 440, note: 'Assumed flexural fracture strength for sintered ceramic.' },
      elastomer: { value: 6.0, min: 2.5, max: 14.0, note: 'Assumed elastomer elastic/tear onset stress.' },
      polymer_foam: { value: 0.75, min: 0.25, max: 2.0, note: 'Assumed cellular foam tensile/flexural yield stress.' },
      general_structural: { value: 400, min: 250, max: 600, note: 'Assumed mid-strength structural alloy.' },
    },
  },
  {
    key: 'uts',
    label: 'Ultimate Tensile Strength',
    symbol: 'σ_uts',
    canonicalUnit: 'MPa',
    category: 'mechanical',
    description: 'Peak engineering tensile strength before necking, tearing, or fracture.',
    validBounds: [0.02, 7000],
    defaultAssumedByClass: {
      austenitic_steel: { value: 580, min: 515, max: 650, note: 'Assumed austenitic stainless UTS.' },
      refractory_metal: { value: 850, min: 680, max: 1050, note: 'Assumed refractory alloy UTS.' },
      titanium_alloy: { value: 950, min: 895, max: 1020, note: 'Assumed Ti-6Al-4V UTS.' },
      ceramic_composite: { value: 580, min: 380, max: 780, note: 'Assumed ceramic composite tensile peak.' },
      metallic_glass: { value: 1850, min: 1500, max: 2150, note: 'Assumed BMG tensile strength.' },
      polymer_composite: { value: 680, min: 500, max: 900, note: 'Assumed laminate ultimate tensile strength.' },
      dielectric_ceramic: { value: 350, min: 260, max: 460, note: 'Assumed ceramic tensile/flexural limit.' },
      elastomer: { value: 18.0, min: 8.0, max: 35.0, note: 'Assumed polyurethane/rubber ultimate tensile strength.' },
      polymer_foam: { value: 1.4, min: 0.5, max: 3.5, note: 'Assumed structural impact foam ultimate tensile strength.' },
      general_structural: { value: 550, min: 380, max: 750, note: 'Assumed general alloy UTS.' },
    },
  },
  {
    key: 'fracture_toughness',
    label: 'Plane-Strain Fracture Toughness',
    symbol: 'K_Ic',
    canonicalUnit: 'MPa·√m',
    category: 'mechanical',
    description: 'Mode-I critical stress intensity factor for unstable crack propagation.',
    validBounds: [0.01, 400],
    defaultAssumedByClass: {
      austenitic_steel: { value: 140, min: 110, max: 180, note: 'Assumed ductile austenitic fracture toughness.' },
      refractory_metal: { value: 10, min: 6, max: 16, note: 'Assumed low-temperature BCC refractory toughness.' },
      titanium_alloy: { value: 75, min: 60, max: 90, note: 'Assumed mill-annealed Ti-6Al-4V K_Ic.' },
      ceramic_composite: { value: 11, min: 6, max: 18, note: 'Assumed toughened carbide composite K_Ic range.' },
      metallic_glass: { value: 38, min: 18, max: 65, note: 'Assumed Zr-BMG toughness band (process sensitive).' },
      polymer_composite: { value: 28, min: 16, max: 42, note: 'Assumed laminate translaminar toughness.' },
      dielectric_ceramic: { value: 3.6, min: 2.5, max: 5.0, note: 'Assumed sintered nitride/oxide ceramic K_Ic.' },
      elastomer: { value: 0.8, min: 0.3, max: 1.8, note: 'Assumed elastomer effective tear/fracture toughness.' },
      polymer_foam: { value: 0.15, min: 0.06, max: 0.35, note: 'Assumed cellular foam mode-I crack toughness.' },
      general_structural: { value: 45, min: 25, max: 75, note: 'Assumed generic metallic K_Ic range.' },
    },
  },
  {
    key: 'plateau_stress',
    label: 'Compressive Plateau / Crush Stress',
    symbol: 'σ_pl',
    canonicalUnit: 'MPa',
    category: 'impact',
    description: 'Gibson-Ashby cellular collapse plateau stress (or elastomer compressive energy-dissipation stress at 25–50% deflection).',
    validBounds: [0.005, 50],
    defaultAssumedByClass: {
      austenitic_steel: { value: 290, min: 240, max: 340, note: 'Not a cellular cushion material.' },
      refractory_metal: { value: 650, min: 500, max: 850, note: 'Not a cellular cushion material.' },
      titanium_alloy: { value: 880, min: 825, max: 940, note: 'Not a cellular cushion material.' },
      ceramic_composite: { value: 520, min: 340, max: 720, note: 'Not a cellular cushion material.' },
      metallic_glass: { value: 1700, min: 1400, max: 2000, note: 'Not a cellular cushion material.' },
      polymer_composite: { value: 45, min: 25, max: 70, note: 'Not an elastomeric impact cushion.' },
      dielectric_ceramic: { value: 340, min: 250, max: 440, note: 'Not a cellular cushion material.' },
      elastomer: { value: 2.4, min: 1.0, max: 5.0, note: 'Assumed impact-grade elastomer compressive plateau stress.' },
      polymer_foam: { value: 0.55, min: 0.25, max: 1.1, note: 'Assumed protective impact foam plateau crush stress (550 kPa).' },
      general_structural: { value: 400, min: 250, max: 600, note: 'Not a cellular cushion material.' },
    },
  },
  {
    key: 'densification_strain',
    label: 'Densification / Lock-Up Strain',
    symbol: 'ε_D',
    canonicalUnit: '—',
    category: 'impact',
    description: 'Fractional compressive strain (0–0.95) at which foam cells collapse fully or elastomer bottoms out and transmitted G-load spikes.',
    validBounds: [0.1, 0.95],
    defaultAssumedByClass: {
      austenitic_steel: { value: 0.2, min: 0.15, max: 0.25, note: 'Not a cellular cushion material.' },
      refractory_metal: { value: 0.15, min: 0.1, max: 0.2, note: 'Not a cellular cushion material.' },
      titanium_alloy: { value: 0.15, min: 0.1, max: 0.2, note: 'Not a cellular cushion material.' },
      ceramic_composite: { value: 0.1, min: 0.05, max: 0.15, note: 'Not a cellular cushion material.' },
      metallic_glass: { value: 0.1, min: 0.05, max: 0.15, note: 'Not a cellular cushion material.' },
      polymer_composite: { value: 0.2, min: 0.15, max: 0.25, note: 'Not a cellular cushion material.' },
      dielectric_ceramic: { value: 0.1, min: 0.05, max: 0.15, note: 'Not a cellular cushion material.' },
      elastomer: { value: 0.45, min: 0.35, max: 0.55, note: 'Assumed elastomer effective compression stroke before lock-up.' },
      polymer_foam: { value: 0.72, min: 0.62, max: 0.80, note: 'Assumed Gibson-Ashby foam densification strain (72%).' },
      general_structural: { value: 0.2, min: 0.15, max: 0.25, note: 'Not a cellular cushion material.' },
    },
  },
  {
    key: 'compression_set',
    label: 'Permanent Compression Set',
    symbol: 'CS',
    canonicalUnit: '%',
    category: 'impact',
    description: 'Permanent residual thickness loss (%) after standardized compression/impact (ASTM D3574 / D395); governs repeat-hit degradation.',
    validBounds: [0.5, 95],
    defaultAssumedByClass: {
      austenitic_steel: { value: 50, min: 40, max: 60, note: 'Not applicable — plastic metal.' },
      refractory_metal: { value: 50, min: 40, max: 60, note: 'Not applicable — rigid metal.' },
      titanium_alloy: { value: 50, min: 40, max: 60, note: 'Not applicable — rigid metal.' },
      ceramic_composite: { value: 80, min: 60, max: 95, note: 'Not applicable — brittle ceramic.' },
      metallic_glass: { value: 50, min: 40, max: 60, note: 'Not applicable — rigid metallic glass.' },
      polymer_composite: { value: 40, min: 25, max: 60, note: 'Not applicable — rigid composite.' },
      dielectric_ceramic: { value: 80, min: 60, max: 95, note: 'Not applicable — brittle ceramic.' },
      elastomer: { value: 8.0, min: 4.0, max: 15.0, note: 'Assumed vulcanized/TPU elastomer ASTM D395 compression set.' },
      polymer_foam: { value: 14.0, min: 7.0, max: 28.0, note: 'Assumed recoverable impact foam ASTM D3574 compression set.' },
      general_structural: { value: 50, min: 40, max: 60, note: 'Not applicable — rigid structural metal.' },
    },
  },
  {
    key: 'thermal_conductivity',
    label: 'Thermal Conductivity',
    symbol: 'k',
    canonicalUnit: 'W/(m·K)',
    category: 'thermal',
    description: 'Steady-state heat conduction coefficient.',
    validBounds: [0.01, 600],
    defaultAssumedByClass: {
      austenitic_steel: { value: 16.3, min: 14.5, max: 18.5, note: 'Assumed 316L ambient-to-mid thermal conductivity.' },
      refractory_metal: { value: 150, min: 120, max: 175, note: 'Assumed refractory metal thermal conductivity.' },
      titanium_alloy: { value: 6.7, min: 6.0, max: 7.5, note: 'Assumed Ti-6Al-4V low thermal conductivity.' },
      ceramic_composite: { value: 42, min: 24, max: 68, note: 'Assumed carbide composite conductivity.' },
      metallic_glass: { value: 6.5, min: 4.5, max: 9.0, note: 'Assumed disordered amorphous alloy conductivity.' },
      polymer_composite: { value: 5.0, min: 1.5, max: 12.0, note: 'Assumed through-plane/in-plane CFRP conductivity.' },
      dielectric_ceramic: { value: 160, min: 90, max: 220, note: 'Assumed AlN/Si3N4 high-k electronic ceramic.' },
      elastomer: { value: 0.22, min: 0.14, max: 0.35, note: 'Assumed elastomer thermal conductivity.' },
      polymer_foam: { value: 0.045, min: 0.025, max: 0.08, note: 'Assumed insulating cellular foam thermal conductivity.' },
      general_structural: { value: 30, min: 15, max: 55, note: 'Assumed structural alloy thermal conductivity.' },
    },
  },
  {
    key: 'thermal_expansion',
    label: 'Coefficient of Thermal Expansion',
    symbol: 'α',
    canonicalUnit: '10⁻⁶/K',
    category: 'thermal',
    description: 'Linear thermal expansion coefficient (CTE).',
    validBounds: [0.1, 400],
    defaultAssumedByClass: {
      austenitic_steel: { value: 16.0, min: 15.0, max: 17.5, note: 'Assumed austenitic steel CTE.' },
      refractory_metal: { value: 4.8, min: 4.2, max: 5.5, note: 'Assumed refractory metal low CTE.' },
      titanium_alloy: { value: 8.6, min: 8.1, max: 9.2, note: 'Assumed Ti-6Al-4V CTE.' },
      ceramic_composite: { value: 6.8, min: 5.4, max: 8.5, note: 'Assumed carbide composite CTE.' },
      metallic_glass: { value: 9.5, min: 8.0, max: 11.5, note: 'Assumed Zr-BMG thermal expansion.' },
      polymer_composite: { value: 2.5, min: 0.8, max: 5.0, note: 'Assumed quasi-isotropic CFRP CTE.' },
      dielectric_ceramic: { value: 4.6, min: 3.8, max: 5.5, note: 'Assumed AlN ceramic CTE.' },
      elastomer: { value: 160, min: 110, max: 240, note: 'Assumed rubbery elastomer CTE.' },
      polymer_foam: { value: 85, min: 50, max: 140, note: 'Assumed cellular polymer foam CTE.' },
      general_structural: { value: 12.0, min: 9.0, max: 15.0, note: 'Assumed generic metallic CTE.' },
    },
  },
  {
    key: 'fatigue_limit',
    label: 'Fatigue Strength (10⁷ cycles)',
    symbol: 'σ_e',
    canonicalUnit: 'MPa',
    category: 'fatigue_creep',
    description: 'Fully reversed (R = -1) cyclic stress amplitude at 10⁷ cycles.',
    validBounds: [0.05, 2500],
    defaultAssumedByClass: {
      austenitic_steel: { value: 240, min: 200, max: 280, note: 'Assumed ~0.41 UTS stainless endurance strength.' },
      refractory_metal: { value: 340, min: 260, max: 420, note: 'Assumed wrought refractory fatigue strength.' },
      titanium_alloy: { value: 460, min: 400, max: 520, note: 'Assumed smooth Ti-6Al-4V 10⁷-cycle strength.' },
      ceramic_composite: { value: 220, min: 130, max: 320, note: 'Assumed conservative 0.38 UTS composite cyclic limit.' },
      metallic_glass: { value: 420, min: 260, max: 620, note: 'Assumed BMG fatigue band (highly flaw-sensitive).' },
      polymer_composite: { value: 280, min: 190, max: 380, note: 'Assumed laminate 10⁷-cycle endurance band.' },
      dielectric_ceramic: { value: 160, min: 100, max: 220, note: 'Assumed ceramic cyclic stress threshold.' },
      elastomer: { value: 3.2, min: 1.5, max: 6.5, note: 'Assumed elastomer cyclic tear/flex endurance strength.' },
      polymer_foam: { value: 0.35, min: 0.12, max: 0.85, note: 'Assumed cellular foam cyclic compression fatigue limit.' },
      general_structural: { value: 220, min: 150, max: 300, note: 'Assumed 0.40 UTS structural endurance limit.' },
    },
  },
  {
    key: 'basquin_exponent',
    label: 'Basquin S-N Exponent',
    symbol: 'b',
    canonicalUnit: '—',
    category: 'fatigue_creep',
    description: 'Negative log-log slope of the high-cycle fatigue S-N curve.',
    validBounds: [-0.25, -0.02],
    defaultAssumedByClass: {
      austenitic_steel: { value: -0.085, min: -0.105, max: -0.068, note: 'Assumed austenitic Basquin slope.' },
      refractory_metal: { value: -0.09, min: -0.115, max: -0.07, note: 'Assumed refractory Basquin slope.' },
      titanium_alloy: { value: -0.08, min: -0.10, max: -0.065, note: 'Assumed Ti alloy Basquin slope.' },
      ceramic_composite: { value: -0.065, min: -0.095, max: -0.04, note: 'Assumed ceramic-matrix S-N slope.' },
      metallic_glass: { value: -0.11, min: -0.15, max: -0.08, note: 'Assumed amorphous alloy S-N exponent.' },
      polymer_composite: { value: -0.075, min: -0.11, max: -0.05, note: 'Assumed CFRP S-N slope.' },
      dielectric_ceramic: { value: -0.055, min: -0.085, max: -0.035, note: 'Assumed brittle ceramic fatigue slope.' },
      elastomer: { value: -0.10, min: -0.14, max: -0.07, note: 'Assumed elastomer cyclic fatigue S-N slope.' },
      polymer_foam: { value: -0.095, min: -0.135, max: -0.065, note: 'Assumed cellular foam cyclic fatigue slope.' },
      general_structural: { value: -0.09, min: -0.12, max: -0.065, note: 'Assumed generic metallic Basquin exponent.' },
    },
  },
  {
    key: 'creep_activation_energy',
    label: 'Creep Activation Energy',
    symbol: 'Q_c',
    canonicalUnit: 'kJ/mol',
    category: 'fatigue_creep',
    description: 'Thermal activation barrier for steady-state dislocation/diffusional creep.',
    validBounds: [40, 900],
    defaultAssumedByClass: {
      austenitic_steel: { value: 285, min: 260, max: 310, note: 'Assumed Fe-Cr-Ni lattice self-diffusion Q_c.' },
      refractory_metal: { value: 520, min: 470, max: 570, note: 'Assumed refractory metal creep activation energy.' },
      titanium_alloy: { value: 250, min: 220, max: 280, note: 'Assumed alpha-beta Ti creep Q_c.' },
      ceramic_composite: { value: 440, min: 340, max: 540, note: 'Assumed high-entropy carbide creep activation energy.' },
      metallic_glass: { value: 180, min: 140, max: 230, note: 'Assumed homogeneous flow activation near T_g.' },
      polymer_composite: { value: 110, min: 80, max: 145, note: 'Assumed viscoelastic polymer matrix creep Q_c.' },
      dielectric_ceramic: { value: 480, min: 380, max: 580, note: 'Assumed grain-boundary ceramic creep Q_c.' },
      elastomer: { value: 75, min: 55, max: 100, note: 'Assumed viscoelastic elastomer relaxation Q_c.' },
      polymer_foam: { value: 70, min: 50, max: 95, note: 'Assumed cellular polymer creep activation energy.' },
      general_structural: { value: 270, min: 220, max: 330, note: 'Assumed generic alloy creep Q_c.' },
    },
  },
  {
    key: 'creep_exponent',
    label: 'Norton Creep Stress Exponent',
    symbol: 'n',
    canonicalUnit: '—',
    category: 'fatigue_creep',
    description: 'Power-law stress sensitivity exponent in Norton-Arrhenius creep.',
    validBounds: [1.0, 12.0],
    defaultAssumedByClass: {
      austenitic_steel: { value: 6.5, min: 5.5, max: 7.5, note: 'Assumed dislocation-climb exponent for 316L.' },
      refractory_metal: { value: 5.0, min: 4.3, max: 5.8, note: 'Assumed BCC refractory power-law exponent.' },
      titanium_alloy: { value: 4.5, min: 3.8, max: 5.2, note: 'Assumed Ti-6Al-4V power-law exponent.' },
      ceramic_composite: { value: 4.2, min: 3.0, max: 5.6, note: 'Assumed grain-boundary/composite creep exponent.' },
      metallic_glass: { value: 2.2, min: 1.4, max: 3.2, note: 'Assumed viscous-to-non-Newtonian flow exponent.' },
      polymer_composite: { value: 2.5, min: 1.6, max: 3.6, note: 'Assumed viscoelastic matrix creep exponent.' },
      dielectric_ceramic: { value: 3.0, min: 2.0, max: 4.2, note: 'Assumed diffusional ceramic creep exponent.' },
      elastomer: { value: 1.8, min: 1.2, max: 2.6, note: 'Assumed viscoelastic elastomer flow exponent.' },
      polymer_foam: { value: 2.0, min: 1.3, max: 3.0, note: 'Assumed cellular wall viscoelastic creep exponent.' },
      general_structural: { value: 5.0, min: 3.8, max: 6.5, note: 'Assumed climb-controlled creep exponent.' },
    },
  },
  {
    key: 'creep_prefactor',
    label: 'Norton Creep Prefactor',
    symbol: 'A_c',
    canonicalUnit: 's⁻¹·MPa⁻ⁿ',
    category: 'fatigue_creep',
    description: 'Arrhenius kinetic prefactor calibrated to steady-state creep rate.',
    validBounds: [1e-18, 1e6],
    defaultAssumedByClass: {
      austenitic_steel: { value: 5.2e-7, min: 2.0e-7, max: 1.4e-6, note: 'Assumed 316L ASME-calibrated Norton prefactor.' },
      refractory_metal: { value: 6.8e-4, min: 2.2e-4, max: 2.0e-3, note: 'Assumed refractory Norton prefactor.' },
      titanium_alloy: { value: 1.8e-4, min: 6.0e-5, max: 5.5e-4, note: 'Assumed Ti-6Al-4V Norton prefactor.' },
      ceramic_composite: { value: 3.5e-5, min: 6.0e-6, max: 2.0e-4, note: 'Assumed high-uncertainty carbide composite prefactor.' },
      metallic_glass: { value: 2.5e-2, min: 4.0e-3, max: 1.5e-1, note: 'Assumed near-T_g viscous flow prefactor.' },
      polymer_composite: { value: 1.2e-2, min: 2.0e-3, max: 8.0e-2, note: 'Assumed polymer creep kinetic prefactor.' },
      dielectric_ceramic: { value: 2.0e-6, min: 4.0e-7, max: 1.0e-5, note: 'Assumed refractory dielectric creep prefactor.' },
      elastomer: { value: 2.0e-2, min: 4.0e-3, max: 1.0e-1, note: 'Assumed elastomer viscoelastic creep prefactor.' },
      polymer_foam: { value: 4.0e-2, min: 8.0e-3, max: 2.0e-1, note: 'Assumed cellular foam creep kinetic prefactor.' },
      general_structural: { value: 1.0e-5, min: 2.0e-6, max: 5.0e-5, note: 'Assumed generic structural Norton prefactor.' },
    },
  },
  {
    key: 'dpa_swelling_threshold',
    label: 'Radiation Damage Threshold',
    symbol: 'dpa_crit',
    canonicalUnit: 'dpa',
    category: 'environmental',
    description: 'Displacement-per-atom dose threshold for severe void swelling (>5%) or embrittlement.',
    validBounds: [0.01, 200],
    defaultAssumedByClass: {
      austenitic_steel: { value: 15, min: 10, max: 22, note: 'Assumed austenitic stainless swelling onset dose.' },
      refractory_metal: { value: 5.0, min: 3.0, max: 8.0, note: 'Assumed BCC tungsten irradiation hardening limit.' },
      titanium_alloy: { value: 4.0, min: 2.0, max: 7.0, note: 'Assumed Ti alloy radiation embrittlement threshold.' },
      ceramic_composite: { value: 12, min: 4, max: 25, note: 'Assumed unverified carbide irradiation tolerance band.' },
      metallic_glass: { value: 3.5, min: 1.5, max: 7.5, note: 'Assumed irradiation-induced crystallization range.' },
      polymer_composite: { value: 0.4, min: 0.1, max: 1.0, note: 'Assumed organic radiolysis/scission low dpa threshold.' },
      dielectric_ceramic: { value: 8.0, min: 3.0, max: 15.0, note: 'Assumed ceramic amorphization/swelling dose.' },
      elastomer: { value: 0.1, min: 0.03, max: 0.25, note: 'Assumed organic elastomer chain-scission radiolysis ceiling.' },
      polymer_foam: { value: 0.1, min: 0.03, max: 0.25, note: 'Assumed organic polymer foam radiolysis ceiling.' },
      general_structural: { value: 8.0, min: 3.0, max: 15.0, note: 'Assumed generic metallic dpa tolerance.' },
    },
  },
  {
    key: 'corrosion_rate_ref',
    label: 'Reference Uniform Corrosion Rate',
    symbol: 'r_corr',
    canonicalUnit: 'mm/yr',
    category: 'environmental',
    description: 'Uniform surface recession rate at 300 K in baseline aqueous/chemical service (S_env = 1.0).',
    validBounds: [0.0001, 20],
    defaultAssumedByClass: {
      austenitic_steel: { value: 0.05, min: 0.02, max: 0.10, note: 'Assumed passive 316L marine/steam corrosion rate.' },
      refractory_metal: { value: 0.12, min: 0.05, max: 0.30, note: 'Assumed refractory oxidation/aqueous recession baseline.' },
      titanium_alloy: { value: 0.015, min: 0.005, max: 0.035, note: 'Assumed passive TiO2 film corrosion rate.' },
      ceramic_composite: { value: 0.08, min: 0.02, max: 0.25, note: 'Assumed baseline hydrothermal recession.' },
      metallic_glass: { value: 0.04, min: 0.01, max: 0.15, note: 'Assumed amorphous passive film corrosion rate.' },
      polymer_composite: { value: 0.03, min: 0.01, max: 0.10, note: 'Assumed moisture/hydrolytic surface degradation rate.' },
      dielectric_ceramic: { value: 0.005, min: 0.001, max: 0.02, note: 'Assumed chemically inert technical ceramic rate.' },
      elastomer: { value: 0.04, min: 0.01, max: 0.12, note: 'Assumed hydrolytic/ozone elastomer surface degradation rate.' },
      polymer_foam: { value: 0.06, min: 0.02, max: 0.18, note: 'Assumed moisture/chemical degradation rate in cellular polymer.' },
      general_structural: { value: 0.15, min: 0.05, max: 0.40, note: 'Assumed unvalidated structural corrosion rate.' },
    },
  },
  {
    key: 'ilss',
    label: 'Interlaminar Shear Strength (ILSS)',
    symbol: 'τ_ILSS',
    canonicalUnit: 'MPa',
    category: 'mechanical',
    description: 'Matrix-dominated shear delamination limit for layered composites and coatings.',
    validBounds: [0.5, 600],
    defaultAssumedByClass: {
      austenitic_steel: { value: 165, min: 140, max: 195, note: 'Isotropic metal (shear governed by 0.577·σ_y).' },
      refractory_metal: { value: 380, min: 300, max: 460, note: 'Isotropic refractory metal shear estimate.' },
      titanium_alloy: { value: 500, min: 450, max: 550, note: 'Isotropic Ti alloy shear estimate.' },
      ceramic_composite: { value: 48, min: 28, max: 72, note: 'Assumed CMC interlaminar shear delamination band.' },
      metallic_glass: { value: 900, min: 750, max: 1050, note: 'Monolithic amorphous alloy (non-laminated).' },
      polymer_composite: { value: 65, min: 42, max: 88, note: 'Assumed epoxy/PEEK CFRP short-beam shear strength.' },
      dielectric_ceramic: { value: 95, min: 60, max: 135, note: 'Assumed metallized ceramic interface shear bond.' },
      elastomer: { value: 3.5, min: 1.5, max: 7.0, note: 'Non-laminated monolithic elastomer.' },
      polymer_foam: { value: 0.5, min: 0.2, max: 1.2, note: 'Non-laminated cellular foam.' },
      general_structural: { value: 120, min: 80, max: 180, note: 'Assumed structural interface shear strength.' },
    },
  },
  {
    key: 'oxidation_rate_kp',
    label: 'Parabolic Oxidation Constant',
    symbol: 'k_p',
    canonicalUnit: 'mm²/hr',
    category: 'environmental',
    description: 'High-temperature parabolic oxide/ablation recession rate constant at reference oxidizing temp.',
    validBounds: [1e-10, 10],
    defaultAssumedByClass: {
      austenitic_steel: { value: 2.0e-6, min: 5.0e-7, max: 8.0e-6, note: 'Assumed chromia-scale parabolic growth.' },
      refractory_metal: { value: 8.0e-4, min: 2.0e-4, max: 3.0e-3, note: 'Assumed rapid refractory oxide volatilization in air.' },
      titanium_alloy: { value: 1.5e-5, min: 4.0e-6, max: 5.0e-5, note: 'Assumed alpha-case oxygen diffusion rate.' },
      ceramic_composite: { value: 6.5e-5, min: 1.5e-5, max: 2.5e-4, note: 'Assumed hypersonic UHTC parabolic oxide growth constant.' },
      metallic_glass: { value: 5.0e-6, min: 1.0e-6, max: 2.0e-5, note: 'Assumed low-temp Zr-oxide parabolic rate.' },
      polymer_composite: { value: 4.0e-4, min: 1.0e-4, max: 1.5e-3, note: 'Assumed polymer char/oxidative erosion constant.' },
      dielectric_ceramic: { value: 1.0e-7, min: 2.0e-8, max: 5.0e-7, note: 'Assumed oxide/nitride passive surface stability.' },
      elastomer: { value: 1.0e-3, min: 2.0e-4, max: 4.0e-3, note: 'Not applicable — organic elastomer decomposes before refractory oxidation.' },
      polymer_foam: { value: 1.0e-3, min: 2.0e-4, max: 4.0e-3, note: 'Not applicable — cellular polymer decomposes before refractory oxidation.' },
      general_structural: { value: 1.0e-5, min: 2.0e-6, max: 5.0e-5, note: 'Assumed generic alloy oxidation constant.' },
    },
  },
  {
    key: 'dielectric_strength',
    label: 'Dielectric Breakdown Strength',
    symbol: 'E_bd',
    canonicalUnit: 'kV/mm',
    category: 'functional',
    description: 'Intrinsic electric field breakdown threshold at 1 mm reference thickness.',
    validBounds: [0.5, 500],
    defaultAssumedByClass: {
      austenitic_steel: { value: 0.5, min: 0.5, max: 0.5, note: 'Not applicable — electrically conductive metal.' },
      refractory_metal: { value: 0.5, min: 0.5, max: 0.5, note: 'Not applicable — electrically conductive metal.' },
      titanium_alloy: { value: 0.5, min: 0.5, max: 0.5, note: 'Not applicable — electrically conductive metal.' },
      ceramic_composite: { value: 4.0, min: 1.5, max: 8.0, note: 'Semi-conductive carbide composite (not a primary dielectric).' },
      metallic_glass: { value: 0.5, min: 0.5, max: 0.5, note: 'Not applicable — electrically conductive amorphous metal.' },
      polymer_composite: { value: 22, min: 12, max: 36, note: 'Assumed glass-fiber/polymer dielectric strength.' },
      dielectric_ceramic: { value: 18, min: 13, max: 24, note: 'Assumed sintered AlN / Al2O3 1-mm breakdown strength.' },
      elastomer: { value: 18, min: 12, max: 26, note: 'Assumed silicone/EPDM elastomer dielectric breakdown.' },
      polymer_foam: { value: 3.5, min: 1.5, max: 6.5, note: 'Air-filled cellular foam (low breakdown strength).' },
      general_structural: { value: 0.5, min: 0.5, max: 0.5, note: 'Conductive structural metal.' },
    },
  },
];

export const RECOMMENDED_LAB_TESTS: Record<MaterialPropertyKey, string> = {
  melting_point: 'Differential Scanning Calorimetry (DSC, ASTM E794) or TGA / DTA thermal decomposition',
  max_service_temp: 'Isothermal heat-aging / thermal stability screening (UL 746B / ASTM D3045 / furnace exposure)',
  glass_transition_temp: 'Dynamic Mechanical Analysis (DMA, ASTM D4065, tan δ peak) or DSC (ASTM E1356)',
  density: 'Archimedes / pycnometer density (ASTM D792) or cellular bulk density (ASTM D3574 Test A / ISO 845)',
  youngs_modulus: 'Tensile or 3-point flexural modulus (ASTM E111 / D638 / D790 / ISO 527)',
  poissons_ratio: 'Biaxial strain-gauge or DIC tensile test (ASTM E132 / D638)',
  yield_strength: 'Uniaxial tensile or compressive 0.2% offset yield test (ASTM E8 / D638 / D695)',
  uts: 'Uniaxial tensile test to rupture (ASTM E8 / D638 / D412)',
  fracture_toughness: 'Compact-tension (CT) or SENB plane-strain fracture toughness (ASTM E399 / D5045)',
  plateau_stress: 'Compressive stress–strain plateau / CLD curve (ASTM D3574 Test C / ISO 3386, 25–70% deflection)',
  densification_strain: 'Full compressive stress–strain curve to densification lock-up knee (ASTM D3574 / ISO 3386)',
  compression_set: 'Constant-deflection compression set (ASTM D3574 Test D / ISO 1856, 50% strain, 22 h @ 70 °C)',
  thermal_conductivity: 'Laser-flash diffusivity (ASTM E1461) or guarded hot-plate (ASTM C177)',
  thermal_expansion: 'Push-rod dilatometry or TMA linear CTE (ASTM E228 / E831)',
  fatigue_limit: 'Force-controlled axial/rotating-beam S–N fatigue testing (ASTM E466, R = −1 to 10⁷ cycles)',
  basquin_exponent: 'Multi-stress-level S–N curve regression across 10⁴–10⁷ cycles (ASTM E466)',
  creep_activation_energy: 'Multi-temperature constant-load creep testing (ASTM E139) for Arrhenius Q_c fit',
  creep_exponent: 'Multi-stress isothermal steady-state creep testing (ASTM E139) for Norton slope n',
  creep_prefactor: 'Steady-state secondary creep rate calibration (ASTM E139 / ASME BPVC)',
  dpa_swelling_threshold: 'Ion-beam or test-reactor irradiation swelling & post-irradiation tensile testing (ASTM E521)',
  corrosion_rate_ref: 'Immersion weight-loss or potentiodynamic polarization corrosion testing (ASTM G31 / G59)',
  ilss: 'Short-beam shear interlaminar strength test (ASTM D2344 / ISO 14130)',
  oxidation_rate_kp: 'Isothermal thermogravimetric analysis (TGA) in dry air at target operating temperature',
  dielectric_strength: 'Short-time dielectric breakdown voltage test on 1 mm plaque (ASTM D149 / IEC 60243)',
};

export function getRecommendedLabTest(key: MaterialPropertyKey): string {
  return RECOMMENDED_LAB_TESTS[key];
}

export const PROPERTY_DEF_MAP: Record<MaterialPropertyKey, PropertyDefinition> =
  PROPERTY_DEFINITIONS.reduce(
    (acc, def) => {
      acc[def.key] = def;
      return acc;
    },
    {} as Record<MaterialPropertyKey, PropertyDefinition>,
  );

export function createEmptyPropertyMap(): MaterialPropertyMap {
  const map = {} as MaterialPropertyMap;
  for (const def of PROPERTY_DEFINITIONS) {
    map[def.key] = {
      key: def.key,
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
    };
  }
  return map;
}
