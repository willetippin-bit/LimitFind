export type MaterialPropertyKey =
  | 'melting_point'
  | 'max_service_temp'
  | 'density'
  | 'youngs_modulus'
  | 'poissons_ratio'
  | 'yield_strength'
  | 'uts'
  | 'fracture_toughness'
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

export type MaterialClass =
  | 'austenitic_steel'
  | 'refractory_metal'
  | 'titanium_alloy'
  | 'ceramic_composite'
  | 'metallic_glass'
  | 'polymer_composite'
  | 'dielectric_ceramic'
  | 'general_structural';

export type ApplicationUseCase =
  | 'hypersonic_thermal'
  | 'nuclear_fusion'
  | 'aerospace_structural'
  | 'marine_pressure'
  | 'high_voltage_electronics'
  | 'cryogenic_vessel'
  | 'industrial_chemical'
  | 'general_mechanical';

export const MATERIAL_CLASS_LABELS: Record<MaterialClass, string> = {
  austenitic_steel: 'Austenitic Stainless Steel',
  refractory_metal: 'Refractory Metal (BCC)',
  titanium_alloy: 'Titanium Structural Alloy',
  ceramic_composite: 'Ceramic-Matrix Composite',
  metallic_glass: 'Bulk Metallic Glass',
  polymer_composite: 'Polymer-Matrix Composite',
  dielectric_ceramic: 'Technical Dielectric Ceramic',
  general_structural: 'General Structural Alloy',
};

export const USE_CASE_LABELS: Record<ApplicationUseCase, string> = {
  hypersonic_thermal: 'Hypersonic / Atmospheric Re-entry',
  nuclear_fusion: 'Nuclear Reactor / Fusion Plasma-Facing',
  aerospace_structural: 'Aerospace Thin-Wall Airframe / Rotor',
  marine_pressure: 'Deep-Sea / Marine Pressure Vessel',
  high_voltage_electronics: 'High-Voltage Power Electronics / Substrate',
  cryogenic_vessel: 'Cryogenic Storage & Thermal Cycling',
  industrial_chemical: 'High-Temp Chemical / Steam Processing',
  general_mechanical: 'General Mechanical / Structural Service',
};

export interface PropertyDefinition {
  key: MaterialPropertyKey;
  label: string;
  symbol: string;
  canonicalUnit: string;
  category: 'thermal' | 'mechanical' | 'fatigue_creep' | 'environmental' | 'functional';
  description: string;
  validBounds: [number, number];
  defaultAssumedByClass: Record<
    MaterialClass,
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
  sourceOrigin?: 'text' | 'file';
  sourceFileName?: string | null;
}

export type MaterialPropertyMap = Record<MaterialPropertyKey, MaterialPropertyRecord>;

export interface ServiceConditions {
  operatingTempK: number;
  deltaTempK: number;
  appliedStressMPa: number;
  cyclicStressAmpMPa: number;
  targetCycles: number;
  serviceHours: number;
  neutronDoseDpa: number;
  corrosiveEnvSeverity: number; // 0 = inert/vacuum, 1 = marine/steam, 2.5 = aggressive acid/salt
  wallThicknessMm: number;
  initialFlawMm: number;
  geometryFactorY: number;
  // Additional domain-specific service stressors
  unsupportedSpanMm: number; // for buckling
  interlaminarShearMPa: number; // for composites / laminates
  electricFieldKVmm: number; // for high-voltage dielectrics
  matingCtePpmK: number; // mating substrate CTE for thermal mismatch (10^-6 / K)
  oxidizingAtmosphere: boolean; // whether dry high-temp oxidizing gas is present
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
  | 'dielectric_breakdown';

export interface FailureModeSpec {
  id: FailureModeId;
  name: string;
  shortName: string;
  domain: 'thermal' | 'mechanical' | 'cyclic_creep' | 'environmental' | 'electrical';
  stressorName: string;
  stressorSymbol: string;
  stressorUnit: string;
  equationDisplay: string;
  requiredInputs: MaterialPropertyKey[];
  optionalInputs: MaterialPropertyKey[];
  validRangeSummary: string;
  methodNotes: string;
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
  serviceDemand: number;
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
  evaluable: boolean;
  included: boolean;
  usesAssumedInputs: boolean;
  missingInputKeys: MaterialPropertyKey[];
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
  id: 'heat_load' | 'shock_stress' | 'radiation_fracture' | 'heat_dielectric';
  title: string;
  subtitle: string;
  xLabel: string;
  xUnit: string;
  yLabel: string;
  yUnit: string;
  equationNote: string;
  evaluable: boolean;
  missingInputKeys: MaterialPropertyKey[];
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
    validBounds: [300, 5000],
    defaultAssumedByClass: {
      austenitic_steel: { value: 1673, min: 1640, max: 1700, note: 'Assumed 300-series austenitic steel solidus.' },
      refractory_metal: { value: 3000, min: 2600, max: 3500, note: 'Assumed BCC refractory metal melting range.' },
      titanium_alloy: { value: 1900, min: 1850, max: 1950, note: 'Assumed alpha-beta titanium alloy solidus.' },
      ceramic_composite: { value: 2600, min: 2200, max: 3100, note: 'Assumed ultra-high-temperature carbide composite ceiling.' },
      metallic_glass: { value: 850, min: 700, max: 1050, note: 'Assumed glass crystallization ceiling T_x.' },
      polymer_composite: { value: 590, min: 520, max: 660, note: 'Assumed high-temp thermoset/PEEK matrix decomposition.' },
      dielectric_ceramic: { value: 2400, min: 2050, max: 2800, note: 'Assumed nitride/alumina ceramic sublimation/melting ceiling.' },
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
    validBounds: [250, 4500],
    defaultAssumedByClass: {
      austenitic_steel: { value: 1120, min: 1050, max: 1170, note: 'Assumed continuous oxidation/scaling ceiling.' },
      refractory_metal: { value: 2200, min: 1800, max: 2500, note: 'Assumed inert/vacuum refractory ceiling.' },
      titanium_alloy: { value: 673, min: 620, max: 720, note: 'Assumed alpha-case oxidation limit for Ti alloys.' },
      ceramic_composite: { value: 1950, min: 1650, max: 2250, note: 'Assumed ceramic composite oxidation-limited service ceiling.' },
      metallic_glass: { value: 620, min: 540, max: 700, note: 'Assumed safe margin below glass transition T_g.' },
      polymer_composite: { value: 450, min: 400, max: 510, note: 'Assumed matrix glass-transition T_g ceiling.' },
      dielectric_ceramic: { value: 1300, min: 1050, max: 1550, note: 'Assumed electrical-insulation thermal ceiling.' },
      general_structural: { value: 1000, min: 800, max: 1200, note: 'Assumed ~0.67 T_m service ceiling.' },
    },
  },
  {
    key: 'density',
    label: 'Density',
    symbol: 'ρ',
    canonicalUnit: 'kg/m³',
    category: 'mechanical',
    description: 'Bulk mass density at reference ambient conditions.',
    validBounds: [500, 23000],
    defaultAssumedByClass: {
      austenitic_steel: { value: 8000, min: 7900, max: 8100, note: 'Assumed austenitic stainless steel density.' },
      refractory_metal: { value: 16500, min: 10200, max: 19300, note: 'Assumed refractory metal density band.' },
      titanium_alloy: { value: 4430, min: 4380, max: 4480, note: 'Assumed Ti-6Al-4V density.' },
      ceramic_composite: { value: 6800, min: 5200, max: 8400, note: 'Assumed carbide-metal composite density.' },
      metallic_glass: { value: 6500, min: 5800, max: 7400, note: 'Assumed Zr-based bulk metallic glass density.' },
      polymer_composite: { value: 1600, min: 1450, max: 1850, note: 'Assumed CFRP laminate bulk density.' },
      dielectric_ceramic: { value: 3300, min: 3000, max: 4000, note: 'Assumed technical nitride/oxide ceramic density.' },
      general_structural: { value: 7200, min: 5000, max: 9000, note: 'Assumed general structural alloy density.' },
    },
  },
  {
    key: 'youngs_modulus',
    label: "Young's Modulus",
    symbol: 'E',
    canonicalUnit: 'GPa',
    category: 'mechanical',
    description: 'Elastic tensile stiffness modulus.',
    validBounds: [1, 1200],
    defaultAssumedByClass: {
      austenitic_steel: { value: 193, min: 185, max: 205, note: 'Assumed austenitic steel elastic modulus.' },
      refractory_metal: { value: 360, min: 300, max: 420, note: 'Assumed refractory BCC elastic modulus.' },
      titanium_alloy: { value: 114, min: 108, max: 120, note: 'Assumed titanium alloy modulus.' },
      ceramic_composite: { value: 340, min: 260, max: 430, note: 'Assumed carbide-matrix composite stiffness.' },
      metallic_glass: { value: 95, min: 80, max: 115, note: 'Assumed amorphous alloy elastic modulus.' },
      polymer_composite: { value: 68, min: 48, max: 95, note: 'Assumed quasi-isotropic CFRP elastic modulus.' },
      dielectric_ceramic: { value: 320, min: 270, max: 380, note: 'Assumed technical ceramic stiffness.' },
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
    validBounds: [0.05, 0.49],
    defaultAssumedByClass: {
      austenitic_steel: { value: 0.30, min: 0.27, max: 0.32, note: 'Assumed metallic Poisson ratio.' },
      refractory_metal: { value: 0.28, min: 0.26, max: 0.31, note: 'Assumed BCC metal Poisson ratio.' },
      titanium_alloy: { value: 0.34, min: 0.31, max: 0.36, note: 'Assumed Ti alloy Poisson ratio.' },
      ceramic_composite: { value: 0.22, min: 0.17, max: 0.27, note: 'Assumed ceramic-composite Poisson ratio.' },
      metallic_glass: { value: 0.36, min: 0.33, max: 0.39, note: 'Assumed metallic glass Poisson ratio.' },
      polymer_composite: { value: 0.31, min: 0.25, max: 0.36, note: 'Assumed quasi-isotropic laminate Poisson ratio.' },
      dielectric_ceramic: { value: 0.24, min: 0.20, max: 0.28, note: 'Assumed AlN/alumina ceramic Poisson ratio.' },
      general_structural: { value: 0.30, min: 0.25, max: 0.35, note: 'Assumed generic isotropic Poisson ratio.' },
    },
  },
  {
    key: 'yield_strength',
    label: 'Yield / Flexural Onset Strength',
    symbol: 'σ_y',
    canonicalUnit: 'MPa',
    category: 'mechanical',
    description: '0.2% offset tensile yield stress (or flexural/matrix onset for ceramics and composites).',
    validBounds: [10, 6000],
    defaultAssumedByClass: {
      austenitic_steel: { value: 290, min: 240, max: 340, note: 'Assumed annealed 316-class yield strength.' },
      refractory_metal: { value: 650, min: 500, max: 850, note: 'Assumed wrought refractory yield strength.' },
      titanium_alloy: { value: 880, min: 825, max: 940, note: 'Assumed Ti-6Al-4V annealed yield strength.' },
      ceramic_composite: { value: 520, min: 340, max: 720, note: 'Assumed ceramic composite fracture/yield onset.' },
      metallic_glass: { value: 1700, min: 1400, max: 2000, note: 'Assumed BMG elastic limit stress.' },
      polymer_composite: { value: 620, min: 450, max: 820, note: 'Assumed quasi-isotropic composite strength.' },
      dielectric_ceramic: { value: 340, min: 250, max: 440, note: 'Assumed flexural fracture strength for sintered ceramic.' },
      general_structural: { value: 400, min: 250, max: 600, note: 'Assumed mid-strength structural alloy.' },
    },
  },
  {
    key: 'uts',
    label: 'Ultimate Tensile Strength',
    symbol: 'σ_uts',
    canonicalUnit: 'MPa',
    category: 'mechanical',
    description: 'Peak engineering tensile strength before necking or fracture.',
    validBounds: [20, 7000],
    defaultAssumedByClass: {
      austenitic_steel: { value: 580, min: 515, max: 650, note: 'Assumed austenitic stainless UTS.' },
      refractory_metal: { value: 850, min: 680, max: 1050, note: 'Assumed refractory alloy UTS.' },
      titanium_alloy: { value: 950, min: 895, max: 1020, note: 'Assumed Ti-6Al-4V UTS.' },
      ceramic_composite: { value: 580, min: 380, max: 780, note: 'Assumed ceramic composite tensile peak.' },
      metallic_glass: { value: 1850, min: 1500, max: 2150, note: 'Assumed BMG tensile strength.' },
      polymer_composite: { value: 680, min: 500, max: 900, note: 'Assumed laminate ultimate tensile strength.' },
      dielectric_ceramic: { value: 350, min: 260, max: 460, note: 'Assumed ceramic tensile/flexural limit.' },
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
    validBounds: [0.5, 400],
    defaultAssumedByClass: {
      austenitic_steel: { value: 140, min: 110, max: 180, note: 'Assumed ductile austenitic fracture toughness.' },
      refractory_metal: { value: 10, min: 6, max: 16, note: 'Assumed low-temperature BCC refractory toughness.' },
      titanium_alloy: { value: 75, min: 60, max: 90, note: 'Assumed mill-annealed Ti-6Al-4V K_Ic.' },
      ceramic_composite: { value: 11, min: 6, max: 18, note: 'Assumed toughened carbide composite K_Ic range.' },
      metallic_glass: { value: 38, min: 18, max: 65, note: 'Assumed Zr-BMG toughness band (process sensitive).' },
      polymer_composite: { value: 28, min: 16, max: 42, note: 'Assumed laminate translaminar toughness.' },
      dielectric_ceramic: { value: 3.6, min: 2.5, max: 5.0, note: 'Assumed sintered nitride/oxide ceramic K_Ic.' },
      general_structural: { value: 45, min: 25, max: 75, note: 'Assumed generic metallic K_Ic range.' },
    },
  },
  {
    key: 'thermal_conductivity',
    label: 'Thermal Conductivity',
    symbol: 'k',
    canonicalUnit: 'W/(m·K)',
    category: 'thermal',
    description: 'Steady-state heat conduction coefficient.',
    validBounds: [0.1, 600],
    defaultAssumedByClass: {
      austenitic_steel: { value: 16.3, min: 14.5, max: 18.5, note: 'Assumed 316L ambient-to-mid thermal conductivity.' },
      refractory_metal: { value: 150, min: 120, max: 175, note: 'Assumed refractory metal thermal conductivity.' },
      titanium_alloy: { value: 6.7, min: 6.0, max: 7.5, note: 'Assumed Ti-6Al-4V low thermal conductivity.' },
      ceramic_composite: { value: 42, min: 24, max: 68, note: 'Assumed carbide composite conductivity.' },
      metallic_glass: { value: 6.5, min: 4.5, max: 9.0, note: 'Assumed disordered amorphous alloy conductivity.' },
      polymer_composite: { value: 5.0, min: 1.5, max: 12.0, note: 'Assumed through-plane/in-plane CFRP conductivity.' },
      dielectric_ceramic: { value: 160, min: 90, max: 220, note: 'Assumed AlN/Si3N4 high-k electronic ceramic.' },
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
    validBounds: [0.1, 80],
    defaultAssumedByClass: {
      austenitic_steel: { value: 16.0, min: 15.0, max: 17.5, note: 'Assumed austenitic steel CTE.' },
      refractory_metal: { value: 4.8, min: 4.2, max: 5.5, note: 'Assumed refractory metal low CTE.' },
      titanium_alloy: { value: 8.6, min: 8.1, max: 9.2, note: 'Assumed Ti-6Al-4V CTE.' },
      ceramic_composite: { value: 6.8, min: 5.4, max: 8.5, note: 'Assumed carbide composite CTE.' },
      metallic_glass: { value: 9.5, min: 8.0, max: 11.5, note: 'Assumed Zr-BMG thermal expansion.' },
      polymer_composite: { value: 2.5, min: 0.8, max: 5.0, note: 'Assumed quasi-isotropic CFRP CTE.' },
      dielectric_ceramic: { value: 4.6, min: 3.8, max: 5.5, note: 'Assumed AlN ceramic CTE.' },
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
    validBounds: [10, 2500],
    defaultAssumedByClass: {
      austenitic_steel: { value: 240, min: 200, max: 280, note: 'Assumed ~0.41 UTS stainless endurance strength.' },
      refractory_metal: { value: 340, min: 260, max: 420, note: 'Assumed wrought refractory fatigue strength.' },
      titanium_alloy: { value: 460, min: 400, max: 520, note: 'Assumed smooth Ti-6Al-4V 10⁷-cycle strength.' },
      ceramic_composite: { value: 220, min: 130, max: 320, note: 'Assumed conservative 0.38 UTS composite cyclic limit.' },
      metallic_glass: { value: 420, min: 260, max: 620, note: 'Assumed BMG fatigue band (highly flaw-sensitive).' },
      polymer_composite: { value: 280, min: 190, max: 380, note: 'Assumed laminate 10⁷-cycle endurance band.' },
      dielectric_ceramic: { value: 160, min: 100, max: 220, note: 'Assumed ceramic cyclic stress threshold.' },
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
    validBounds: [60, 900],
    defaultAssumedByClass: {
      austenitic_steel: { value: 285, min: 260, max: 310, note: 'Assumed Fe-Cr-Ni lattice self-diffusion Q_c.' },
      refractory_metal: { value: 520, min: 470, max: 570, note: 'Assumed refractory metal creep activation energy.' },
      titanium_alloy: { value: 250, min: 220, max: 280, note: 'Assumed alpha-beta Ti creep Q_c.' },
      ceramic_composite: { value: 440, min: 340, max: 540, note: 'Assumed high-entropy carbide creep activation energy.' },
      metallic_glass: { value: 180, min: 140, max: 230, note: 'Assumed homogeneous flow activation near T_g.' },
      polymer_composite: { value: 110, min: 80, max: 145, note: 'Assumed viscoelastic polymer matrix creep Q_c.' },
      dielectric_ceramic: { value: 480, min: 380, max: 580, note: 'Assumed grain-boundary ceramic creep Q_c.' },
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
    validBounds: [0.1, 200],
    defaultAssumedByClass: {
      austenitic_steel: { value: 15, min: 10, max: 22, note: 'Assumed austenitic stainless swelling onset dose.' },
      refractory_metal: { value: 5.0, min: 3.0, max: 8.0, note: 'Assumed BCC tungsten irradiation hardening limit.' },
      titanium_alloy: { value: 4.0, min: 2.0, max: 7.0, note: 'Assumed Ti alloy radiation embrittlement threshold.' },
      ceramic_composite: { value: 12, min: 4, max: 25, note: 'Assumed unverified carbide irradiation tolerance band.' },
      metallic_glass: { value: 3.5, min: 1.5, max: 7.5, note: 'Assumed irradiation-induced crystallization range.' },
      polymer_composite: { value: 0.4, min: 0.1, max: 1.0, note: 'Assumed organic radiolysis/scission low dpa threshold.' },
      dielectric_ceramic: { value: 8.0, min: 3.0, max: 15.0, note: 'Assumed ceramic amorphization/swelling dose.' },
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
    validBounds: [5, 600],
    defaultAssumedByClass: {
      austenitic_steel: { value: 165, min: 140, max: 195, note: 'Isotropic metal (shear governed by 0.577·σ_y).' },
      refractory_metal: { value: 380, min: 300, max: 460, note: 'Isotropic refractory metal shear estimate.' },
      titanium_alloy: { value: 500, min: 450, max: 550, note: 'Isotropic Ti alloy shear estimate.' },
      ceramic_composite: { value: 48, min: 28, max: 72, note: 'Assumed CMC interlaminar shear delamination band.' },
      metallic_glass: { value: 900, min: 750, max: 1050, note: 'Monolithic amorphous alloy (non-laminated).' },
      polymer_composite: { value: 65, min: 42, max: 88, note: 'Assumed epoxy/PEEK CFRP short-beam shear strength.' },
      dielectric_ceramic: { value: 95, min: 60, max: 135, note: 'Assumed metallized ceramic interface shear bond.' },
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
      general_structural: { value: 0.5, min: 0.5, max: 0.5, note: 'Conductive structural metal.' },
    },
  },
];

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
    };
  }
  return map;
}
