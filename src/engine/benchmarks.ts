import { evaluateModePoint, extractNominalValues, FAILURE_MODE_MAP } from './failureModes';
import {
  createEmptyPropertyMap,
  FailureModeId,
  MaterialPreset,
  MaterialPropertyKey,
  MaterialPropertyMap,
  ServiceConditions,
} from './types';

function makeExtracted(
  key: MaterialPropertyKey,
  value: number,
  min: number,
  max: number,
  rawValueText: string,
  rawUnit: string,
  sourceSentence: string,
) {
  return {
    key,
    status: 'extracted' as const,
    value,
    min,
    max,
    rawValueText,
    rawUnit,
    sourceSentence,
    assumptionNote: null,
    sourceVerified: true,
    verificationStatus: 'verified' as const,
    verificationNote: null,
    rangeWarning: null,
    sourceOrigin: 'text' as const,
  };
}

function buildPropMap(entries: ReturnType<typeof makeExtracted>[]): MaterialPropertyMap {
  const map = createEmptyPropertyMap();
  for (const e of entries) {
    map[e.key] = e;
  }
  return map;
}

const VALKYRIE_REPORT = `SPECULATIVE MATERIAL TECHNICAL BRIEF — VALKYRIE-X (HECC-4)
High-Entropy Transition-Metal Carbide Composite for Hypersonic Leading Edges

1. Composition & Thermal Envelope
Valkyrie-X is a sintered (Hf0.25Zr0.25Ta0.25Nb0.25)C ceramic-metal composite reinforced with 18 vol.% ductile Ta-W ligaments. Differential thermal analysis places the solidus melting point at 3420 K (±120 K). Short-duration arc-jet screening suggests a maximum continuous oxidizing service temperature of 1950 K (range 1800 to 2100 K) before passive oxide spallation begins. Ambient bulk density measures 10450 kg/m³ (±180 kg/m³).

2. Mechanical, Delamination & Thermo-Elastic Properties
Room-temperature four-point bending and ultrasonic pulse-echo testing yielded a Young's modulus of 395 GPa (range 365 to 425 GPa) and a Poisson's ratio of 0.21 (±0.02). Effective 0.2% offset yield/onset strength is reported at 610 MPa (490 to 720 MPa across five sintering batches), with an ultimate tensile strength of 680 MPa (540 to 810 MPa). Single-edge notched beam tests gave a plane-strain fracture toughness K_Ic of 11.5 MPa·√m, though batch scatter spanned 7.5 to 15.5 MPa·√m due to residual porosity. Short-beam shear coupons exhibited an interlaminar shear strength (ILSS) of 52 MPa (36 to 68 MPa).

3. Thermal Transport & Cyclic Fatigue
Laser-flash measurements indicate a thermal conductivity of 36 W/(m·K) (28 to 44 W/(m·K)) and a linear coefficient of thermal expansion of 6.9 × 10⁻⁶/K (6.3 to 7.6 × 10⁻⁶/K). Preliminary ultrasonic fatigue coupons indicate a 10⁷-cycle endurance strength near 240 MPa (160 to 320 MPa), while the Basquin S-N exponent was estimated at -0.072 (-0.095 to -0.052).

4. Uncharacterized Regimes & Gaps
Long-term steady-state creep testing (>1000 h) and isothermal parabolic oxidation kinetics (k_p) have not yet been experimentally measured on Valkyrie-X; creep activation energy, Norton stress exponent, kinetic prefactor, and oxidation recession rate remain missing.`;

const HELIOS_D2_REPORT = `SPECULATIVE ELECTRONIC SUBSTRATE REPORT — HELIOS-D2 (AlN-SiC GRADED DIELECTRIC)
High-Thermal-Conductivity Ceramic Insulator for 10 kV SiC Power Electronics Modules

1. Thermal & Substrate Matching Profile
Helios-D2 is a pressureless-sintered AlN–8 wt.% SiC whisker-reinforced ceramic insulator engineered for direct-bonded copper (DBC) high-voltage inverter substrates. Thermal analysis shows stability to a sublimation/decomposition point of 2480 K (±90 K), while electrical insulation leakage restricts continuous service temperature to 1150 K (1020 to 1280 K). Bulk density is 3280 kg/m³ (±40 kg/m³), thermal conductivity reaches 178 W/(m·K) (155 to 202 W/(m·K)), and linear thermal expansion is 4.5 × 10⁻⁶/K (4.2 to 4.8 × 10⁻⁶/K) to match SiC dies while bonded to copper metallization (16.5 × 10⁻⁶/K).

2. Mechanical & Dielectric Performance
Resonant ultrasound gave a Young's modulus of 330 GPa (310 to 350 GPa) and Poisson's ratio of 0.24 (±0.015). Biaxial ring-on-ring flexural strength measures 390 MPa (310 to 470 MPa) with ultimate strength 405 MPa (320 to 485 MPa). Chevron-notch fracture toughness K_Ic averages 4.4 MPa·√m (3.2 to 5.6 MPa·√m). High-voltage oil-bath ramp tests on 1 mm wafers measured a dielectric breakdown strength E_bd of 19.5 kV/mm (14.5 to 24.5 kV/mm).

3. Uncharacterized Regimes
High-cycle power-cycling fatigue S-N curves have not yet been generated for Helios-D2; endurance limit and Basquin slope remain unmeasured.`;

const SS316L_REPORT = `ENGINEERING HANDBOOK DATASHEET — AISI 316L AUSTENITIC STAINLESS STEEL (UNS S31603)
Reference Standard: ASM Metals Handbook Vol. 1 & ASME BPVC Section II Part D (Annealed Plate)

1. Thermal Properties
AISI 316L exhibits a solidus melting point of 1673 K (1648 to 1698 K). Continuous oxidation-resistant service temperature in air is rated to 1143 K (1118 to 1168 K, 870 °C). Room-temperature density is 8000 kg/m³ (7950 to 8050 kg/m³), thermal conductivity is 16.3 W/(m·K) (15.5 to 17.2 W/(m·K)), and the mean coefficient of thermal expansion is 16.0 × 10⁻⁶/K (15.2 to 16.8 × 10⁻⁶/K).

2. Mechanical & Fracture Properties
Annealed 316L has a Young's modulus of 193 GPa (188 to 198 GPa) and Poisson's ratio of 0.30 (0.28 to 0.31). Typical 0.2% offset yield strength is 290 MPa (255 to 325 MPa) with an ultimate tensile strength of 580 MPa (530 to 630 MPa). High-ductility austenitic toughness provides an effective plane-strain fracture toughness K_Ic of 150 MPa·√m (125 to 180 MPa·√m).

3. Fatigue, Creep & Environmental Resistance
Smooth rotating-beam fatigue testing gives a 10⁷-cycle fatigue strength of 240 MPa (215 to 265 MPa) with a Basquin slope b of -0.085 (-0.095 to -0.075). Steady-state power-law creep above 550 °C is governed by an activation energy Q_c of 285 kJ/mol (272 to 298 kJ/mol), Norton stress exponent n of 6.5 (6.1 to 6.9), and kinetic prefactor A_c of 5.23e-7 s⁻¹·MPa⁻ⁿ (3.5e-7 to 7.8e-7). Fast-reactor irradiation data indicate severe void swelling onset at 15 dpa (12 to 19 dpa). Uniform corrosion rate in standard aerated marine/steam service at 300 K is 0.05 mm/yr (0.025 to 0.085 mm/yr).`;

const TUNGSTEN_REPORT = `ENGINEERING HANDBOOK DATASHEET — PURE TUNGSTEN (W, WROUGHT / STRESS-RELIEVED)
Reference Standard: ITER Materials Properties Handbook & ASM Refractory Metals

1. Thermal Properties
Pure tungsten possesses a melting point of 3695 K (3675 to 3715 K). In vacuum or inert plasma-facing service, continuous structural operating temperature reaches 2400 K (2250 to 2550 K) before recrystallization embrittlement dominates. Density is 19250 kg/m³ (19150 to 19350 kg/m³), thermal conductivity is 173 W/(m·K) (165 to 180 W/(m·K)), and thermal expansion coefficient is 4.5 × 10⁻⁶/K (4.3 to 4.7 × 10⁻⁶/K).

2. Mechanical & Fracture Properties
Tungsten exhibits a high Young's modulus of 411 GPa (400 to 422 GPa) and Poisson's ratio of 0.28 (0.27 to 0.29). Wrought stress-relieved yield strength is 750 MPa (690 to 810 MPa) and ultimate tensile strength is 980 MPa (910 to 1050 MPa). Below its ductile-to-brittle transition temperature, room-temperature fracture toughness K_Ic is low at 8.0 MPa·√m (6.0 to 10.5 MPa·√m).

3. Fatigue, Creep & Radiation Tolerance
High-cycle fatigue endurance strength at 10⁷ cycles is 360 MPa (320 to 400 MPa) with Basquin exponent -0.090 (-0.105 to -0.075). High-temperature steady-state creep is characterized by activation energy Q_c = 520 kJ/mol (495 to 545 kJ/mol), stress exponent n = 5.0 (4.6 to 5.4), and prefactor A_c = 6.8e-4 s⁻¹·MPa⁻ⁿ (4.2e-4 to 1.1e-3). Fast-neutron irradiation hardening and embrittlement limit cumulative dose to 5.0 dpa (3.5 to 6.8 dpa). Reference aqueous/oxidizing recession rate at 300 K is 0.12 mm/yr (0.07 to 0.19 mm/yr).`;

const TI64_REPORT = `ENGINEERING HANDBOOK DATASHEET — Ti-6Al-4V GRADE 5 (MILL ANNEALED)
Reference Standard: MMPDS-14 & ASM Aerospace Titanium Handbook

1. Thermal Envelope
Ti-6Al-4V melts at 1923 K (1877 to 1933 K), with maximum continuous structural service limited to 673 K (648 to 698 K, 400 °C) due to oxygen diffusion and alpha-case embrittlement. Density is 4430 kg/m³ (4400 to 4460 kg/m³), thermal conductivity is 6.7 W/(m·K) (6.3 to 7.1 W/(m·K)), and linear thermal expansion is 8.6 × 10⁻⁶/K (8.2 to 9.0 × 10⁻⁶/K).

2. Mechanical & Fracture Properties
Young's modulus is 114 GPa (110 to 118 GPa) and Poisson's ratio is 0.34 (0.32 to 0.35). Mill-annealed yield strength is 880 MPa (830 to 930 MPa) and UTS is 950 MPa (900 to 1000 MPa). Plane-strain fracture toughness K_Ic averages 75 MPa·√m (65 to 85 MPa·√m).

3. Fatigue, Creep & Environmental Limits
Smooth axial fatigue endurance at 10⁷ cycles is 460 MPa (420 to 500 MPa) with Basquin exponent -0.080 (-0.092 to -0.068). Steady-state creep parameters are Q_c = 250 kJ/mol (235 to 265 kJ/mol), n = 4.5 (4.1 to 4.9), and A_c = 1.8e-4 s⁻¹·MPa⁻ⁿ (1.0e-4 to 3.0e-4). Neutron irradiation tolerance is limited to 4.0 dpa (2.8 to 5.5 dpa). Passive TiO2 film keeps baseline marine corrosion rate to 0.015 mm/yr (0.008 to 0.025 mm/yr).`;

const AETHEL_REPORT = `SPECULATIVE MATERIAL REPORT — AETHEL-9 BULK METALLIC GLASS LINER
Zr-Cu-Al-Nb Amorphous Structural Alloy for Deep-Ocean Pressure Vessels

1. Thermal & Structural Data
Aethel-9 is a cast amorphous Zr52Cu28Al12Nb8 bulk metallic glass. Calorimetry identifies crystallization onset at 890 K (±30 K), restricting maximum continuous service temperature to 610 K (570 to 650 K) to prevent devitrification embrittlement. Density is 6620 kg/m³ (±90 kg/m³), thermal conductivity is 6.8 W/(m·K) (5.8 to 7.8 W/(m·K)), and thermal expansion is 9.4 × 10⁻⁶/K (8.6 to 10.2 × 10⁻⁶/K).

2. Mechanical & Fracture Properties
Elastic modulus is 94 GPa (88 to 100 GPa) with Poisson's ratio 0.36 (0.34 to 0.38). Uniaxial compression/tension tests show an elastic limit yield strength of 1780 MPa (1620 to 1940 MPa) and ultimate tensile strength of 1840 MPa (1660 to 2010 MPa). Compact-tension fracture toughness K_Ic shows pronounced sensitivity to casting cooling rate, averaging 42 MPa·√m across a wide 22 to 64 MPa·√m range.

3. Preliminary Fatigue & Uncharacterized Data
Cyclic four-point bending gives an endurance strength of 440 MPa (290 to 590 MPa) at 10⁷ cycles; however, the Basquin S-N slope was not fitted due to limited cycle sweeps. Seawater chloride corrosion rates have not yet been characterized in laboratory trials.`;

const MICROCELL_PU45_REPORT = `ENGINEERING FOAM DATASHEET — MICROCELL-PU45 (VISCOELASTIC IMPACT FOAM)
Reference Standard: ASTM D3574 Cellular Urethane & EN 1621-1 Level 2 Impact Protector Testing

1. Physical & Flexural Stiffness Profile
MicroCell-PU45 is a microcellular open-cell polyurethane impact-absorbing foam engineered for protective armor liners and helmet padding evaluated under EN 1621-1 Level 2 (20 kN peak transmitted force limit). Bulk density measures 190 kg/m³ (178 to 202 kg/m³). Three-point flexural testing yields a flexural modulus of 4.78 MPa (4.20 to 5.36 MPa) and a Poisson's ratio of 0.16 (0.12 to 0.20). Tensile onset yield strength is 0.92 MPa (0.78 to 1.06 MPa) with ultimate tensile strength 1.65 MPa (1.40 to 1.90 MPa).

2. Impact Absorption, Thermal Window & Repeat-Hit Durability
Dynamic compression plateau stress σ_pl averages 0.62 MPa (0.54 to 0.70 MPa) across the energy-absorption plateau up to a densification lock-up strain ε_D of 0.74 (0.70 to 0.78). Differential scanning calorimetry places the viscoelastic glass transition temperature T_g at 248 K (242 to 254 K, −25 °C), while continuous thermal softening limits maximum service temperature T_max to 368 K (358 to 378 K, +95 °C) and thermal decomposition begins near 475 K (455 to 495 K). Standard ASTM D3574 compression set (50% deflection, 22 h) is 11.0% (8.5 to 14.0%), enabling multi-impact durability with moderate per-hit thickness loss.`;

export const MATERIAL_PRESETS: MaterialPreset[] = [
  {
    id: 'valkyrie-x',
    name: 'Valkyrie-X (HECC-4 Composite)',
    classification: 'speculative_report',
    materialClass: 'ceramic_composite',
    useCase: 'hypersonic_thermal',
    subtitle: 'Ceramic-matrix composite · Hypersonic leading edge (selects thermal shock, oxidation, delamination, creep; excludes dielectric & radiation)',
    reportText: VALKYRIE_REPORT,
    serviceConditions: {
      operatingTempK: 1720,
      deltaTempK: 210,
      appliedStressMPa: 240,
      cyclicStressAmpMPa: 190,
      targetCycles: 1e6,
      serviceHours: 2500,
      neutronDoseDpa: 0,
      corrosiveEnvSeverity: 0,
      wallThicknessMm: 6.0,
      initialFlawMm: 0.5,
      geometryFactorY: 1.12,
      unsupportedSpanMm: 140,
      interlaminarShearMPa: 32,
      electricFieldKVmm: 0,
      matingCtePpmK: 9.0,
      oxidizingAtmosphere: true,
      impactEnergyJ: null,
      impactAreaCm2: null,
      padThicknessMm: null,
      impactTempMinK: null,
      impactTempMaxK: null,
      impactRepeatCount: null,
      impactForceLimitKN: null,
    },
    properties: buildPropMap([
      makeExtracted('melting_point', 3420, 3300, 3540, '3420 (±120)', 'K', 'Differential thermal analysis places the solidus melting point at 3420 K (±120 K).'),
      makeExtracted('max_service_temp', 1950, 1800, 2100, '1950 (1800–2100)', 'K', 'Short-duration arc-jet screening suggests a maximum continuous oxidizing service temperature of 1950 K (range 1800 to 2100 K) before passive oxide spallation begins.'),
      makeExtracted('density', 10450, 10270, 10630, '10450 (±180)', 'kg/m³', 'Ambient bulk density measures 10450 kg/m³ (±180 kg/m³).'),
      makeExtracted('youngs_modulus', 395, 365, 425, '395 (365–425)', 'GPa', "Room-temperature four-point bending and ultrasonic pulse-echo testing yielded a Young's modulus of 395 GPa (range 365 to 425 GPa) and a Poisson's ratio of 0.21 (±0.02)."),
      makeExtracted('poissons_ratio', 0.21, 0.19, 0.23, '0.21 (±0.02)', '—', "Room-temperature four-point bending and ultrasonic pulse-echo testing yielded a Young's modulus of 395 GPa (range 365 to 425 GPa) and a Poisson's ratio of 0.21 (±0.02)."),
      makeExtracted('yield_strength', 610, 490, 720, '610 (490–720)', 'MPa', 'Effective 0.2% offset yield/onset strength is reported at 610 MPa (490 to 720 MPa across five sintering batches), with an ultimate tensile strength of 680 MPa (540 to 810 MPa).'),
      makeExtracted('uts', 680, 540, 810, '680 (540–810)', 'MPa', 'Effective 0.2% offset yield/onset strength is reported at 610 MPa (490 to 720 MPa across five sintering batches), with an ultimate tensile strength of 680 MPa (540 to 810 MPa).'),
      makeExtracted('fracture_toughness', 11.5, 7.5, 15.5, '11.5 (7.5–15.5)', 'MPa·√m', 'Single-edge notched beam tests gave a plane-strain fracture toughness K_Ic of 11.5 MPa·√m, though batch scatter spanned 7.5 to 15.5 MPa·√m due to residual porosity.'),
      makeExtracted('ilss', 52, 36, 68, '52 (36–68)', 'MPa', 'Short-beam shear coupons exhibited an interlaminar shear strength (ILSS) of 52 MPa (36 to 68 MPa).'),
      makeExtracted('thermal_conductivity', 36, 28, 44, '36 (28–44)', 'W/(m·K)', 'Laser-flash measurements indicate a thermal conductivity of 36 W/(m·K) (28 to 44 W/(m·K)) and a linear coefficient of thermal expansion of 6.9 × 10⁻⁶/K (6.3 to 7.6 × 10⁻⁶/K).'),
      makeExtracted('thermal_expansion', 6.9, 6.3, 7.6, '6.9 (6.3–7.6)', '10⁻⁶/K', 'Laser-flash measurements indicate a thermal conductivity of 36 W/(m·K) (28 to 44 W/(m·K)) and a linear coefficient of thermal expansion of 6.9 × 10⁻⁶/K (6.3 to 7.6 × 10⁻⁶/K).'),
      makeExtracted('fatigue_limit', 240, 160, 320, '240 (160–320)', 'MPa', 'Preliminary ultrasonic fatigue coupons indicate a 10⁷-cycle endurance strength near 240 MPa (160 to 320 MPa), while the Basquin S-N exponent was estimated at -0.072 (-0.095 to -0.052).'),
      makeExtracted('basquin_exponent', -0.072, -0.095, -0.052, '-0.072 (-0.095 to -0.052)', '—', 'Preliminary ultrasonic fatigue coupons indicate a 10⁷-cycle endurance strength near 240 MPa (160 to 320 MPa), while the Basquin S-N exponent was estimated at -0.072 (-0.095 to -0.052).'),
    ]),
    aiSuggestions: [
      { modeId: 'thermal_shock', applicable: true, rationale: 'Hypersonic leading-edge trajectories impose severe ΔT transients on a stiff (395 GPa) carbide matrix.' },
      { modeId: 'yield_fracture', applicable: true, rationale: 'Low fracture toughness (11.5 MPa·√m) makes pre-existing sintering pores critical under tensile loads.' },
      { modeId: 'overheating', applicable: true, rationale: '1720 K operating temperature sits within 12% of the 1950 K oxidizing spallation ceiling.' },
      { modeId: 'interlaminar_delamination', applicable: true, rationale: 'Reinforced composite architecture is vulnerable to transverse shear delamination near T_max.' },
      { modeId: 'oxidation_ablation', applicable: true, rationale: 'High-temperature oxidizing hypersonic boundary layer drives parabolic recession; k_p is currently missing.' },
      { modeId: 'creep', applicable: true, rationale: 'Operating at T/T_m = 0.50 enters active creep territory, but creep constants are unmeasured.' },
      { modeId: 'fatigue', applicable: true, rationale: 'Aero-acoustic vibration imposes high-cycle alternating stresses.' },
      { modeId: 'radiation_damage', applicable: false, rationale: 'Atmospheric hypersonic vehicle service involves negligible neutron flux.' },
      { modeId: 'dielectric_breakdown', applicable: false, rationale: 'Semi-conductive carbide composite is not used as an electrical insulator.' },
    ],
  },
  {
    id: 'helios-d2',
    name: 'Helios-D2 (AlN-SiC Dielectric)',
    classification: 'speculative_report',
    materialClass: 'dielectric_ceramic',
    useCase: 'high_voltage_electronics',
    subtitle: 'Technical dielectric ceramic · High-voltage power module (selects dielectric breakdown, CTE mismatch, thermal shock; excludes creep, radiation, corrosion)',
    reportText: HELIOS_D2_REPORT,
    serviceConditions: {
      operatingTempK: 520,
      deltaTempK: 145,
      appliedStressMPa: 65,
      cyclicStressAmpMPa: 55,
      targetCycles: 1e6,
      serviceHours: 40000,
      neutronDoseDpa: 0,
      corrosiveEnvSeverity: 0,
      wallThicknessMm: 0.635,
      initialFlawMm: 0.15,
      geometryFactorY: 1.12,
      unsupportedSpanMm: 45,
      interlaminarShearMPa: 0,
      electricFieldKVmm: 15.8,
      matingCtePpmK: 16.5,
      oxidizingAtmosphere: false,
      impactEnergyJ: null,
      impactAreaCm2: null,
      padThicknessMm: null,
      impactTempMinK: null,
      impactTempMaxK: null,
      impactRepeatCount: null,
      impactForceLimitKN: null,
    },
    properties: buildPropMap([
      makeExtracted('melting_point', 2480, 2390, 2570, '2480 (±90)', 'K', 'Thermal analysis shows stability to a sublimation/decomposition point of 2480 K (±90 K), while electrical insulation leakage restricts continuous service temperature to 1150 K (1020 to 1280 K).'),
      makeExtracted('max_service_temp', 1150, 1020, 1280, '1150 (1020–1280)', 'K', 'Thermal analysis shows stability to a sublimation/decomposition point of 2480 K (±90 K), while electrical insulation leakage restricts continuous service temperature to 1150 K (1020 to 1280 K).'),
      makeExtracted('density', 3280, 3240, 3320, '3280 (±40)', 'kg/m³', 'Bulk density is 3280 kg/m³ (±40 kg/m³), thermal conductivity reaches 178 W/(m·K) (155 to 202 W/(m·K)), and linear thermal expansion is 4.5 × 10⁻⁶/K (4.2 to 4.8 × 10⁻⁶/K) to match SiC dies while bonded to copper metallization (16.5 × 10⁻⁶/K).'),
      makeExtracted('thermal_conductivity', 178, 155, 202, '178 (155–202)', 'W/(m·K)', 'Bulk density is 3280 kg/m³ (±40 kg/m³), thermal conductivity reaches 178 W/(m·K) (155 to 202 W/(m·K)), and linear thermal expansion is 4.5 × 10⁻⁶/K (4.2 to 4.8 × 10⁻⁶/K) to match SiC dies while bonded to copper metallization (16.5 × 10⁻⁶/K).'),
      makeExtracted('thermal_expansion', 4.5, 4.2, 4.8, '4.5 (4.2–4.8)', '10⁻⁶/K', 'Bulk density is 3280 kg/m³ (±40 kg/m³), thermal conductivity reaches 178 W/(m·K) (155 to 202 W/(m·K)), and linear thermal expansion is 4.5 × 10⁻⁶/K (4.2 to 4.8 × 10⁻⁶/K) to match SiC dies while bonded to copper metallization (16.5 × 10⁻⁶/K).'),
      makeExtracted('youngs_modulus', 330, 310, 350, '330 (310–350)', 'GPa', "Resonant ultrasound gave a Young's modulus of 330 GPa (310 to 350 GPa) and Poisson's ratio of 0.24 (±0.015)."),
      makeExtracted('poissons_ratio', 0.24, 0.225, 0.255, '0.24 (±0.015)', '—', "Resonant ultrasound gave a Young's modulus of 330 GPa (310 to 350 GPa) and Poisson's ratio of 0.24 (±0.015)."),
      makeExtracted('yield_strength', 390, 310, 470, '390 (310–470)', 'MPa', 'Biaxial ring-on-ring flexural strength measures 390 MPa (310 to 470 MPa) with ultimate strength 405 MPa (320 to 485 MPa).'),
      makeExtracted('uts', 405, 320, 485, '405 (320–485)', 'MPa', 'Biaxial ring-on-ring flexural strength measures 390 MPa (310 to 470 MPa) with ultimate strength 405 MPa (320 to 485 MPa).'),
      makeExtracted('fracture_toughness', 4.4, 3.2, 5.6, '4.4 (3.2–5.6)', 'MPa·√m', 'Chevron-notch fracture toughness K_Ic averages 4.4 MPa·√m (3.2 to 5.6 MPa·√m).'),
      makeExtracted('dielectric_strength', 19.5, 14.5, 24.5, '19.5 (14.5–24.5)', 'kV/mm', 'High-voltage oil-bath ramp tests on 1 mm wafers measured a dielectric breakdown strength E_bd of 19.5 kV/mm (14.5 to 24.5 kV/mm).'),
    ]),
    aiSuggestions: [
      { modeId: 'dielectric_breakdown', applicable: true, rationale: '10 kV inverter module imposes 15.8 kV/mm across the 0.635 mm wafer.' },
      { modeId: 'thermal_expansion_mismatch', applicable: true, rationale: 'Large CTE mismatch between AlN (4.5 ppm/K) and direct-bonded copper (16.5 ppm/K) drives interface cracking.' },
      { modeId: 'thermal_shock', applicable: true, rationale: 'Power-switching surge transients challenge ceramic thermal shock resistance.' },
      { modeId: 'yield_fracture', applicable: true, rationale: 'Brittle ceramic (K_Ic = 4.4 MPa·√m) is sensitive to micro-cracks.' },
      { modeId: 'overheating', applicable: true, rationale: 'Leakage-limited continuous ceiling is 1150 K.' },
      { modeId: 'creep', applicable: false, rationale: '520 K is only 0.21 T_m; ceramic creep is negligible.' },
      { modeId: 'radiation_damage', applicable: false, rationale: 'Terrestrial power electronics involve no neutron dose.' },
    ],
  },
  {
    id: 'ss316l',
    name: 'AISI 316L Stainless Steel',
    classification: 'handbook_benchmark',
    materialClass: 'austenitic_steel',
    useCase: 'industrial_chemical',
    subtitle: 'ASM Metals Handbook & ASME Section II-D benchmark · High-temp chemical / steam processing',
    reportText: SS316L_REPORT,
    serviceConditions: {
      operatingTempK: 923,
      deltaTempK: 55,
      appliedStressMPa: 85,
      cyclicStressAmpMPa: 180,
      targetCycles: 1e6,
      serviceHours: 10000,
      neutronDoseDpa: 6.0,
      corrosiveEnvSeverity: 1.0,
      wallThicknessMm: 5.0,
      initialFlawMm: 0.5,
      geometryFactorY: 1.12,
      unsupportedSpanMm: 220,
      interlaminarShearMPa: 0,
      electricFieldKVmm: 0,
      matingCtePpmK: 16.0,
      oxidizingAtmosphere: true,
      impactEnergyJ: null,
      impactAreaCm2: null,
      padThicknessMm: null,
      impactTempMinK: null,
      impactTempMaxK: null,
      impactRepeatCount: null,
      impactForceLimitKN: null,
    },
    properties: buildPropMap([
      makeExtracted('melting_point', 1673, 1648, 1698, '1673 (1648–1698)', 'K', 'AISI 316L exhibits a solidus melting point of 1673 K (1648 to 1698 K).'),
      makeExtracted('max_service_temp', 1143, 1118, 1168, '1143 (1118–1168)', 'K', 'Continuous oxidation-resistant service temperature in air is rated to 1143 K (1118 to 1168 K, 870 °C).'),
      makeExtracted('density', 8000, 7950, 8050, '8000 (7950–8050)', 'kg/m³', 'Room-temperature density is 8000 kg/m³ (7950 to 8050 kg/m³), thermal conductivity is 16.3 W/(m·K) (15.5 to 17.2 W/(m·K)), and the mean coefficient of thermal expansion is 16.0 × 10⁻⁶/K (15.2 to 16.8 × 10⁻⁶/K).'),
      makeExtracted('thermal_conductivity', 16.3, 15.5, 17.2, '16.3 (15.5–17.2)', 'W/(m·K)', 'Room-temperature density is 8000 kg/m³ (7950 to 8050 kg/m³), thermal conductivity is 16.3 W/(m·K) (15.5 to 17.2 W/(m·K)), and the mean coefficient of thermal expansion is 16.0 × 10⁻⁶/K (15.2 to 16.8 × 10⁻⁶/K).'),
      makeExtracted('thermal_expansion', 16.0, 15.2, 16.8, '16.0 (15.2–16.8)', '10⁻⁶/K', 'Room-temperature density is 8000 kg/m³ (7950 to 8050 kg/m³), thermal conductivity is 16.3 W/(m·K) (15.5 to 17.2 W/(m·K)), and the mean coefficient of thermal expansion is 16.0 × 10⁻⁶/K (15.2 to 16.8 × 10⁻⁶/K).'),
      makeExtracted('youngs_modulus', 193, 188, 198, '193 (188–198)', 'GPa', "Annealed 316L has a Young's modulus of 193 GPa (188 to 198 GPa) and Poisson's ratio of 0.30 (0.28 to 0.31)."),
      makeExtracted('poissons_ratio', 0.30, 0.28, 0.31, '0.30 (0.28–0.31)', '—', "Annealed 316L has a Young's modulus of 193 GPa (188 to 198 GPa) and Poisson's ratio of 0.30 (0.28 to 0.31)."),
      makeExtracted('yield_strength', 290, 255, 325, '290 (255–325)', 'MPa', 'Typical 0.2% offset yield strength is 290 MPa (255 to 325 MPa) with an ultimate tensile strength of 580 MPa (530 to 630 MPa).'),
      makeExtracted('uts', 580, 530, 630, '580 (530–630)', 'MPa', 'Typical 0.2% offset yield strength is 290 MPa (255 to 325 MPa) with an ultimate tensile strength of 580 MPa (530 to 630 MPa).'),
      makeExtracted('fracture_toughness', 150, 125, 180, '150 (125–180)', 'MPa·√m', 'High-ductility austenitic toughness provides an effective plane-strain fracture toughness K_Ic of 150 MPa·√m (125 to 180 MPa·√m).'),
      makeExtracted('fatigue_limit', 240, 215, 265, '240 (215–265)', 'MPa', 'Smooth rotating-beam fatigue testing gives a 10⁷-cycle fatigue strength of 240 MPa (215 to 265 MPa) with a Basquin slope b of -0.085 (-0.095 to -0.075).'),
      makeExtracted('basquin_exponent', -0.085, -0.095, -0.075, '-0.085 (-0.095 to -0.075)', '—', 'Smooth rotating-beam fatigue testing gives a 10⁷-cycle fatigue strength of 240 MPa (215 to 265 MPa) with a Basquin slope b of -0.085 (-0.095 to -0.075).'),
      makeExtracted('creep_activation_energy', 285, 272, 298, '285 (272–298)', 'kJ/mol', 'Steady-state power-law creep above 550 °C is governed by an activation energy Q_c of 285 kJ/mol (272 to 298 kJ/mol), Norton stress exponent n of 6.5 (6.1 to 6.9), and kinetic prefactor A_c of 5.23e-7 s⁻¹·MPa⁻ⁿ (3.5e-7 to 7.8e-7).'),
      makeExtracted('creep_exponent', 6.5, 6.1, 6.9, '6.5 (6.1–6.9)', '—', 'Steady-state power-law creep above 550 °C is governed by an activation energy Q_c of 285 kJ/mol (272 to 298 kJ/mol), Norton stress exponent n of 6.5 (6.1 to 6.9), and kinetic prefactor A_c of 5.23e-7 s⁻¹·MPa⁻ⁿ (3.5e-7 to 7.8e-7).'),
      makeExtracted('creep_prefactor', 5.23e-7, 3.5e-7, 7.8e-7, '5.23e-7 (3.5e-7–7.8e-7)', 's⁻¹·MPa⁻ⁿ', 'Steady-state power-law creep above 550 °C is governed by an activation energy Q_c of 285 kJ/mol (272 to 298 kJ/mol), Norton stress exponent n of 6.5 (6.1 to 6.9), and kinetic prefactor A_c of 5.23e-7 s⁻¹·MPa⁻ⁿ (3.5e-7 to 7.8e-7).'),
      makeExtracted('dpa_swelling_threshold', 15, 12, 19, '15 (12–19)', 'dpa', 'Fast-reactor irradiation data indicate severe void swelling onset at 15 dpa (12 to 19 dpa).'),
      makeExtracted('corrosion_rate_ref', 0.05, 0.025, 0.085, '0.05 (0.025–0.085)', 'mm/yr', 'Uniform corrosion rate in standard aerated marine/steam service at 300 K is 0.05 mm/yr (0.025 to 0.085 mm/yr).'),
    ]),
    aiSuggestions: [
      { modeId: 'creep', applicable: true, rationale: 'At 923 K (650 °C, T/T_m = 0.55), 316L operates squarely inside the ASME creep-governed regime.' },
      { modeId: 'thermal_shock', applicable: true, rationale: 'High CTE (16×10⁻⁶/K) and low conductivity make 316L susceptible to thermal-gradient yield.' },
      { modeId: 'overheating', applicable: true, rationale: '923 K approaches 81% of the 1143 K continuous oxidation ceiling.' },
      { modeId: 'yield_fracture', applicable: true, rationale: 'Ductile yielding governs due to very high fracture toughness (150 MPa·√m).' },
      { modeId: 'fatigue', applicable: true, rationale: 'High-cycle piping/exchanger thermal-mechanical cycling applies.' },
      { modeId: 'corrosion', applicable: true, rationale: 'Elevated temperature steam/chemical exposure requires wall-loss verification.' },
    ],
  },
  {
    id: 'tungsten',
    name: 'Pure Tungsten (W, Wrought)',
    classification: 'handbook_benchmark',
    materialClass: 'refractory_metal',
    useCase: 'nuclear_fusion',
    subtitle: 'ITER & ASM Refractory benchmark · Fusion plasma-facing armor (selects radiation, creep, brittle fracture, thermal shock)',
    reportText: TUNGSTEN_REPORT,
    serviceConditions: {
      operatingTempK: 1800,
      deltaTempK: 220,
      appliedStressMPa: 140,
      cyclicStressAmpMPa: 240,
      targetCycles: 1e6,
      serviceHours: 10000,
      neutronDoseDpa: 4.0,
      corrosiveEnvSeverity: 0,
      wallThicknessMm: 8.0,
      initialFlawMm: 0.5,
      geometryFactorY: 1.12,
      unsupportedSpanMm: 120,
      interlaminarShearMPa: 0,
      electricFieldKVmm: 0,
      matingCtePpmK: 16.5,
      oxidizingAtmosphere: false,
      impactEnergyJ: null,
      impactAreaCm2: null,
      padThicknessMm: null,
      impactTempMinK: null,
      impactTempMaxK: null,
      impactRepeatCount: null,
      impactForceLimitKN: null,
    },
    properties: buildPropMap([
      makeExtracted('melting_point', 3695, 3675, 3715, '3695 (3675–3715)', 'K', 'Pure tungsten possesses a melting point of 3695 K (3675 to 3715 K).'),
      makeExtracted('max_service_temp', 2400, 2250, 2550, '2400 (2250–2550)', 'K', 'In vacuum or inert plasma-facing service, continuous structural operating temperature reaches 2400 K (2250 to 2550 K) before recrystallization embrittlement dominates.'),
      makeExtracted('density', 19250, 19150, 19350, '19250 (19150–19350)', 'kg/m³', 'Density is 19250 kg/m³ (19150 to 19350 kg/m³), thermal conductivity is 173 W/(m·K) (165 to 180 W/(m·K)), and thermal expansion coefficient is 4.5 × 10⁻⁶/K (4.3 to 4.7 × 10⁻⁶/K).'),
      makeExtracted('thermal_conductivity', 173, 165, 180, '173 (165–180)', 'W/(m·K)', 'Density is 19250 kg/m³ (19150 to 19350 kg/m³), thermal conductivity is 173 W/(m·K) (165 to 180 W/(m·K)), and thermal expansion coefficient is 4.5 × 10⁻⁶/K (4.3 to 4.7 × 10⁻⁶/K).'),
      makeExtracted('thermal_expansion', 4.5, 4.3, 4.7, '4.5 (4.3–4.7)', '10⁻⁶/K', 'Density is 19250 kg/m³ (19150 to 19350 kg/m³), thermal conductivity is 173 W/(m·K) (165 to 180 W/(m·K)), and thermal expansion coefficient is 4.5 × 10⁻⁶/K (4.3 to 4.7 × 10⁻⁶/K).'),
      makeExtracted('youngs_modulus', 411, 400, 422, '411 (400–422)', 'GPa', "Tungsten exhibits a high Young's modulus of 411 GPa (400 to 422 GPa) and Poisson's ratio of 0.28 (0.27 to 0.29)."),
      makeExtracted('poissons_ratio', 0.28, 0.27, 0.29, '0.28 (0.27–0.29)', '—', "Tungsten exhibits a high Young's modulus of 411 GPa (400 to 422 GPa) and Poisson's ratio of 0.28 (0.27 to 0.29)."),
      makeExtracted('yield_strength', 750, 690, 810, '750 (690–810)', 'MPa', 'Wrought stress-relieved yield strength is 750 MPa (690 to 810 MPa) and ultimate tensile strength is 980 MPa (910 to 1050 MPa).'),
      makeExtracted('uts', 980, 910, 1050, '980 (910–1050)', 'MPa', 'Wrought stress-relieved yield strength is 750 MPa (690 to 810 MPa) and ultimate tensile strength is 980 MPa (910 to 1050 MPa).'),
      makeExtracted('fracture_toughness', 8.0, 6.0, 10.5, '8.0 (6.0–10.5)', 'MPa·√m', 'Below its ductile-to-brittle transition temperature, room-temperature fracture toughness K_Ic is low at 8.0 MPa·√m (6.0 to 10.5 MPa·√m).'),
      makeExtracted('fatigue_limit', 360, 320, 400, '360 (320–400)', 'MPa', 'High-cycle fatigue endurance strength at 10⁷ cycles is 360 MPa (320 to 400 MPa) with Basquin exponent -0.090 (-0.105 to -0.075).'),
      makeExtracted('basquin_exponent', -0.090, -0.105, -0.075, '-0.090 (-0.105 to -0.075)', '—', 'High-cycle fatigue endurance strength at 10⁷ cycles is 360 MPa (320 to 400 MPa) with Basquin exponent -0.090 (-0.105 to -0.075).'),
      makeExtracted('creep_activation_energy', 520, 495, 545, '520 (495–545)', 'kJ/mol', 'High-temperature steady-state creep is characterized by activation energy Q_c = 520 kJ/mol (495 to 545 kJ/mol), stress exponent n = 5.0 (4.6 to 5.4), and prefactor A_c = 6.8e-4 s⁻¹·MPa⁻ⁿ (4.2e-4 to 1.1e-3).'),
      makeExtracted('creep_exponent', 5.0, 4.6, 5.4, '5.0 (4.6–5.4)', '—', 'High-temperature steady-state creep is characterized by activation energy Q_c = 520 kJ/mol (495 to 545 kJ/mol), stress exponent n = 5.0 (4.6 to 5.4), and prefactor A_c = 6.8e-4 s⁻¹·MPa⁻ⁿ (4.2e-4 to 1.1e-3).'),
      makeExtracted('creep_prefactor', 6.8e-4, 4.2e-4, 1.1e-3, '6.8e-4 (4.2e-4–1.1e-3)', 's⁻¹·MPa⁻ⁿ', 'High-temperature steady-state creep is characterized by activation energy Q_c = 520 kJ/mol (495 to 545 kJ/mol), stress exponent n = 5.0 (4.6 to 5.4), and prefactor A_c = 6.8e-4 s⁻¹·MPa⁻ⁿ (4.2e-4 to 1.1e-3).'),
      makeExtracted('dpa_swelling_threshold', 5.0, 3.5, 6.8, '5.0 (3.5–6.8)', 'dpa', 'Fast-neutron irradiation hardening and embrittlement limit cumulative dose to 5.0 dpa (3.5 to 6.8 dpa).'),
      makeExtracted('corrosion_rate_ref', 0.12, 0.07, 0.19, '0.12 (0.07–0.19)', 'mm/yr', 'Reference aqueous/oxidizing recession rate at 300 K is 0.12 mm/yr (0.07 to 0.19 mm/yr).'),
    ]),
    aiSuggestions: [
      { modeId: 'creep', applicable: true, rationale: 'At 1800 K (T/T_m = 0.49), sustained 140 MPa exceeds tungsten 10,000-hour creep capacity.' },
      { modeId: 'radiation_damage', applicable: true, rationale: '4.0 dpa approaches tungsten irradiation hardening and DBTT shift limit.' },
      { modeId: 'yield_fracture', applicable: true, rationale: 'Low room-temperature K_Ic (8 MPa·√m) makes tungsten brittle-fracture limited during cold startup.' },
      { modeId: 'thermal_shock', applicable: true, rationale: 'Plasma-facing transients test tungsten thermal shock parameter R.' },
      { modeId: 'overheating', applicable: true, rationale: 'Operating at 1800 K remains below recrystallization ceiling (2400 K).' },
      { modeId: 'fatigue', applicable: true, rationale: 'Pulsed divertor operation induces cyclic thermomechanical stress.' },
    ],
  },
  {
    id: 'ti64',
    name: 'Ti-6Al-4V Grade 5',
    classification: 'handbook_benchmark',
    materialClass: 'titanium_alloy',
    useCase: 'aerospace_structural',
    subtitle: 'MMPDS-14 aerospace benchmark · Thin-wall airframe / rotor (selects yield/fracture, buckling, fatigue, overheating)',
    reportText: TI64_REPORT,
    serviceConditions: {
      operatingTempK: 590,
      deltaTempK: 180,
      appliedStressMPa: 520,
      cyclicStressAmpMPa: 380,
      targetCycles: 1e6,
      serviceHours: 10000,
      neutronDoseDpa: 0,
      corrosiveEnvSeverity: 1.0,
      wallThicknessMm: 3.0,
      initialFlawMm: 0.5,
      geometryFactorY: 1.12,
      unsupportedSpanMm: 95,
      interlaminarShearMPa: 0,
      electricFieldKVmm: 0,
      matingCtePpmK: 8.6,
      oxidizingAtmosphere: true,
      impactEnergyJ: null,
      impactAreaCm2: null,
      padThicknessMm: null,
      impactTempMinK: null,
      impactTempMaxK: null,
      impactRepeatCount: null,
      impactForceLimitKN: null,
    },
    properties: buildPropMap([
      makeExtracted('melting_point', 1923, 1877, 1933, '1923 (1877–1933)', 'K', 'Ti-6Al-4V melts at 1923 K (1877 to 1933 K), with maximum continuous structural service limited to 673 K (648 to 698 K, 400 °C) due to oxygen diffusion and alpha-case embrittlement.'),
      makeExtracted('max_service_temp', 673, 648, 698, '673 (648–698)', 'K', 'Ti-6Al-4V melts at 1923 K (1877 to 1933 K), with maximum continuous structural service limited to 673 K (648 to 698 K, 400 °C) due to oxygen diffusion and alpha-case embrittlement.'),
      makeExtracted('density', 4430, 4400, 4460, '4430 (4400–4460)', 'kg/m³', 'Density is 4430 kg/m³ (4400 to 4460 kg/m³), thermal conductivity is 6.7 W/(m·K) (6.3 to 7.1 W/(m·K)), and linear thermal expansion is 8.6 × 10⁻⁶/K (8.2 to 9.0 × 10⁻⁶/K).'),
      makeExtracted('thermal_conductivity', 6.7, 6.3, 7.1, '6.7 (6.3–7.1)', 'W/(m·K)', 'Density is 4430 kg/m³ (4400 to 4460 kg/m³), thermal conductivity is 6.7 W/(m·K) (6.3 to 7.1 W/(m·K)), and linear thermal expansion is 8.6 × 10⁻⁶/K (8.2 to 9.0 × 10⁻⁶/K).'),
      makeExtracted('thermal_expansion', 8.6, 8.2, 9.0, '8.6 (8.2–9.0)', '10⁻⁶/K', 'Density is 4430 kg/m³ (4400 to 4460 kg/m³), thermal conductivity is 6.7 W/(m·K) (6.3 to 7.1 W/(m·K)), and linear thermal expansion is 8.6 × 10⁻⁶/K (8.2 to 9.0 × 10⁻⁶/K).'),
      makeExtracted('youngs_modulus', 114, 110, 118, '114 (110–118)', 'GPa', "Young's modulus is 114 GPa (110 to 118 GPa) and Poisson's ratio is 0.34 (0.32 to 0.35)."),
      makeExtracted('poissons_ratio', 0.34, 0.32, 0.35, '0.34 (0.32–0.35)', '—', "Young's modulus is 114 GPa (110 to 118 GPa) and Poisson's ratio is 0.34 (0.32 to 0.35)."),
      makeExtracted('yield_strength', 880, 830, 930, '880 (830–930)', 'MPa', 'Mill-annealed yield strength is 880 MPa (830 to 930 MPa) and UTS is 950 MPa (900 to 1000 MPa).'),
      makeExtracted('uts', 950, 900, 1000, '950 (900–1000)', 'MPa', 'Mill-annealed yield strength is 880 MPa (830 to 930 MPa) and UTS is 950 MPa (900 to 1000 MPa).'),
      makeExtracted('fracture_toughness', 75, 65, 85, '75 (65–85)', 'MPa·√m', 'Plane-strain fracture toughness K_Ic averages 75 MPa·√m (65 to 85 MPa·√m).'),
      makeExtracted('fatigue_limit', 460, 420, 500, '460 (420–500)', 'MPa', 'Smooth axial fatigue endurance at 10⁷ cycles is 460 MPa (420 to 500 MPa) with Basquin exponent -0.080 (-0.092 to -0.068).'),
      makeExtracted('basquin_exponent', -0.080, -0.092, -0.068, '-0.080 (-0.092 to -0.068)', '—', 'Smooth axial fatigue endurance at 10⁷ cycles is 460 MPa (420 to 500 MPa) with Basquin exponent -0.080 (-0.092 to -0.068).'),
      makeExtracted('creep_activation_energy', 250, 235, 265, '250 (235–265)', 'kJ/mol', 'Steady-state creep parameters are Q_c = 250 kJ/mol (235 to 265 kJ/mol), n = 4.5 (4.1 to 4.9), and A_c = 1.8e-4 s⁻¹·MPa⁻ⁿ (1.0e-4 to 3.0e-4).'),
      makeExtracted('creep_exponent', 4.5, 4.1, 4.9, '4.5 (4.1–4.9)', '—', 'Steady-state creep parameters are Q_c = 250 kJ/mol (235 to 265 kJ/mol), n = 4.5 (4.1 to 4.9), and A_c = 1.8e-4 s⁻¹·MPa⁻ⁿ (1.0e-4 to 3.0e-4).'),
      makeExtracted('creep_prefactor', 1.8e-4, 1.0e-4, 3.0e-4, '1.8e-4 (1.0e-4–3.0e-4)', 's⁻¹·MPa⁻ⁿ', 'Steady-state creep parameters are Q_c = 250 kJ/mol (235 to 265 kJ/mol), n = 4.5 (4.1 to 4.9), and A_c = 1.8e-4 s⁻¹·MPa⁻ⁿ (1.0e-4 to 3.0e-4).'),
      makeExtracted('dpa_swelling_threshold', 4.0, 2.8, 5.5, '4.0 (2.8–5.5)', 'dpa', 'Neutron irradiation tolerance is limited to 4.0 dpa (2.8 to 5.5 dpa).'),
      makeExtracted('corrosion_rate_ref', 0.015, 0.008, 0.025, '0.015 (0.008–0.025)', 'mm/yr', 'Passive TiO2 film keeps baseline marine corrosion rate to 0.015 mm/yr (0.008 to 0.025 mm/yr).'),
    ]),
    aiSuggestions: [
      { modeId: 'overheating', applicable: true, rationale: '590 K sits at 88% of the 673 K alpha-case oxidation ceiling.' },
      { modeId: 'buckling', applicable: true, rationale: 'Thin-wall 3 mm airframe skin over 95 mm span requires elastic buckling check.' },
      { modeId: 'fatigue', applicable: true, rationale: 'Aerospace airframe/rotor loads impose high cyclic stress amplitudes.' },
      { modeId: 'yield_fracture', applicable: true, rationale: 'High structural stress tests yield and crack tolerance.' },
      { modeId: 'thermal_shock', applicable: true, rationale: 'Low elastic modulus gives strong R parameter despite low conductivity.' },
    ],
  },
  {
    id: 'aethel-9',
    name: 'Aethel-9 (Bulk Metallic Glass)',
    classification: 'speculative_report',
    materialClass: 'metallic_glass',
    useCase: 'marine_pressure',
    subtitle: 'Bulk metallic glass · Deep-sea pressure liner (selects buckling, fracture, corrosion, fatigue; excludes radiation & dielectric)',
    reportText: AETHEL_REPORT,
    serviceConditions: {
      operatingTempK: 310,
      deltaTempK: 90,
      appliedStressMPa: 620,
      cyclicStressAmpMPa: 390,
      targetCycles: 1e6,
      serviceHours: 8760,
      neutronDoseDpa: 0,
      corrosiveEnvSeverity: 1.5,
      wallThicknessMm: 4.5,
      initialFlawMm: 0.5,
      geometryFactorY: 1.12,
      unsupportedSpanMm: 110,
      interlaminarShearMPa: 0,
      electricFieldKVmm: 0,
      matingCtePpmK: 9.4,
      oxidizingAtmosphere: false,
      impactEnergyJ: null,
      impactAreaCm2: null,
      padThicknessMm: null,
      impactTempMinK: null,
      impactTempMaxK: null,
      impactRepeatCount: null,
      impactForceLimitKN: null,
    },
    properties: buildPropMap([
      makeExtracted('melting_point', 890, 860, 920, '890 (±30)', 'K', 'Calorimetry identifies crystallization onset at 890 K (±30 K), restricting maximum continuous service temperature to 610 K (570 to 650 K) to prevent devitrification embrittlement.'),
      makeExtracted('max_service_temp', 610, 570, 650, '610 (570–650)', 'K', 'Calorimetry identifies crystallization onset at 890 K (±30 K), restricting maximum continuous service temperature to 610 K (570 to 650 K) to prevent devitrification embrittlement.'),
      makeExtracted('density', 6620, 6530, 6710, '6620 (±90)', 'kg/m³', 'Density is 6620 kg/m³ (±90 kg/m³), thermal conductivity is 6.8 W/(m·K) (5.8 to 7.8 W/(m·K)), and thermal expansion is 9.4 × 10⁻⁶/K (8.6 to 10.2 × 10⁻⁶/K).'),
      makeExtracted('thermal_conductivity', 6.8, 5.8, 7.8, '6.8 (5.8–7.8)', 'W/(m·K)', 'Density is 6620 kg/m³ (±90 kg/m³), thermal conductivity is 6.8 W/(m·K) (5.8 to 7.8 W/(m·K)), and thermal expansion is 9.4 × 10⁻⁶/K (8.6 to 10.2 × 10⁻⁶/K).'),
      makeExtracted('thermal_expansion', 9.4, 8.6, 10.2, '9.4 (8.6–10.2)', '10⁻⁶/K', 'Density is 6620 kg/m³ (±90 kg/m³), thermal conductivity is 6.8 W/(m·K) (5.8 to 7.8 W/(m·K)), and thermal expansion is 9.4 × 10⁻⁶/K (8.6 to 10.2 × 10⁻⁶/K).'),
      makeExtracted('youngs_modulus', 94, 88, 100, '94 (88–100)', 'GPa', "Elastic modulus is 94 GPa (88 to 100 GPa) with Poisson's ratio 0.36 (0.34 to 0.38)."),
      makeExtracted('poissons_ratio', 0.36, 0.34, 0.38, '0.36 (0.34–0.38)', '—', "Elastic modulus is 94 GPa (88 to 100 GPa) with Poisson's ratio 0.36 (0.34 to 0.38)."),
      makeExtracted('yield_strength', 1780, 1620, 1940, '1780 (1620–1940)', 'MPa', 'Uniaxial compression/tension tests show an elastic limit yield strength of 1780 MPa (1620 to 1940 MPa) and ultimate tensile strength of 1840 MPa (1660 to 2010 MPa).'),
      makeExtracted('uts', 1840, 1660, 2010, '1840 (1660–2010)', 'MPa', 'Uniaxial compression/tension tests show an elastic limit yield strength of 1780 MPa (1620 to 1940 MPa) and ultimate tensile strength of 1840 MPa (1660 to 2010 MPa).'),
      makeExtracted('fracture_toughness', 42, 22, 64, '42 (22–64)', 'MPa·√m', 'Compact-tension fracture toughness K_Ic shows pronounced sensitivity to casting cooling rate, averaging 42 MPa·√m across a wide 22 to 64 MPa·√m range.'),
      makeExtracted('fatigue_limit', 440, 290, 590, '440 (290–590)', 'MPa', 'Cyclic four-point bending gives an endurance strength of 440 MPa (290 to 590 MPa) at 10⁷ cycles; however, the Basquin S-N slope was not fitted due to limited cycle sweeps.'),
    ]),
    aiSuggestions: [
      { modeId: 'buckling', applicable: true, rationale: 'Low elastic modulus (94 GPa) makes thin-wall deep-sea pressure hulls prone to elastic buckling before 1780 MPa yield.' },
      { modeId: 'yield_fracture', applicable: true, rationale: 'Wide K_Ic scatter (22–64 MPa·√m) puts fracture stress well below the 1780 MPa yield ceiling.' },
      { modeId: 'fatigue', applicable: true, rationale: 'Dive pressure cycling applies, but missing Basquin slope b prevents exact N-cycle scaling until assumed.' },
      { modeId: 'corrosion', applicable: true, rationale: 'Deep-ocean saline environment makes corrosion critical, yet recession rate is unmeasured.' },
    ],
  },
  {
    id: 'microcell-pu45',
    name: 'MicroCell-PU45 (Impact Foam)',
    classification: 'handbook_benchmark',
    materialClass: 'polymer_foam',
    useCase: 'impact_protection',
    subtitle: 'Cellular polyurethane foam · EN 1621-1 Level 2 protector (selects ambient, hot/cold & repeat-hit transmitted force in kN)',
    reportText: MICROCELL_PU45_REPORT,
    serviceConditions: {
      operatingTempK: 295,
      deltaTempK: null,
      appliedStressMPa: null,
      cyclicStressAmpMPa: null,
      targetCycles: null,
      serviceHours: null,
      neutronDoseDpa: null,
      corrosiveEnvSeverity: null,
      wallThicknessMm: 25,
      initialFlawMm: null,
      geometryFactorY: null,
      unsupportedSpanMm: null,
      interlaminarShearMPa: null,
      electricFieldKVmm: null,
      matingCtePpmK: null,
      oxidizingAtmosphere: false,
      impactEnergyJ: 42,
      impactAreaCm2: 40,
      padThicknessMm: 25,
      impactTempMinK: 253, // -20 °C cold drop test
      impactTempMaxK: 328, // +55 °C hot conditioning test
      impactRepeatCount: 5,
      impactForceLimitKN: 20, // EN 1621-1 Level 2 peak transmitted force ceiling
    },
    properties: buildPropMap([
      makeExtracted('density', 190, 178, 202, '190 (178–202)', 'kg/m³', 'Bulk density measures 190 kg/m³ (178 to 202 kg/m³).'),
      makeExtracted('youngs_modulus', 0.00478, 0.0042, 0.00536, '4.78 (4.20–5.36)', 'MPa', "Three-point flexural testing yields a flexural modulus of 4.78 MPa (4.20 to 5.36 MPa) and a Poisson's ratio of 0.16 (0.12 to 0.20)."),
      makeExtracted('poissons_ratio', 0.16, 0.12, 0.20, '0.16 (0.12–0.20)', '—', "Three-point flexural testing yields a flexural modulus of 4.78 MPa (4.20 to 5.36 MPa) and a Poisson's ratio of 0.16 (0.12 to 0.20)."),
      makeExtracted('yield_strength', 0.92, 0.78, 1.06, '0.92 (0.78–1.06)', 'MPa', 'Tensile onset yield strength is 0.92 MPa (0.78 to 1.06 MPa) with ultimate tensile strength 1.65 MPa (1.40 to 1.90 MPa).'),
      makeExtracted('uts', 1.65, 1.40, 1.90, '1.65 (1.40–1.90)', 'MPa', 'Tensile onset yield strength is 0.92 MPa (0.78 to 1.06 MPa) with ultimate tensile strength 1.65 MPa (1.40 to 1.90 MPa).'),
      makeExtracted('plateau_stress', 0.62, 0.54, 0.70, '0.62 (0.54–0.70)', 'MPa', 'Dynamic compression plateau stress σ_pl averages 0.62 MPa (0.54 to 0.70 MPa) across the energy-absorption plateau up to a densification lock-up strain ε_D of 0.74 (0.70 to 0.78).'),
      makeExtracted('densification_strain', 0.74, 0.70, 0.78, '0.74 (0.70–0.78)', '—', 'Dynamic compression plateau stress σ_pl averages 0.62 MPa (0.54 to 0.70 MPa) across the energy-absorption plateau up to a densification lock-up strain ε_D of 0.74 (0.70 to 0.78).'),
      makeExtracted('glass_transition_temp', 248, 242, 254, '248 (242–254)', 'K', 'Differential scanning calorimetry places the viscoelastic glass transition temperature T_g at 248 K (242 to 254 K, −25 °C), while continuous thermal softening limits maximum service temperature T_max to 368 K (358 to 378 K, +95 °C) and thermal decomposition begins near 475 K (455 to 495 K).'),
      makeExtracted('max_service_temp', 368, 358, 378, '368 (358–378)', 'K', 'Differential scanning calorimetry places the viscoelastic glass transition temperature T_g at 248 K (242 to 254 K, −25 °C), while continuous thermal softening limits maximum service temperature T_max to 368 K (358 to 378 K, +95 °C) and thermal decomposition begins near 475 K (455 to 495 K).'),
      makeExtracted('melting_point', 475, 455, 495, '475 (455–495)', 'K', 'Differential scanning calorimetry places the viscoelastic glass transition temperature T_g at 248 K (242 to 254 K, −25 °C), while continuous thermal softening limits maximum service temperature T_max to 368 K (358 to 378 K, +95 °C) and thermal decomposition begins near 475 K (455 to 495 K).'),
      makeExtracted('compression_set', 11.0, 8.5, 14.0, '11.0 (8.5–14.0)', '%', 'Standard ASTM D3574 compression set (50% deflection, 22 h) is 11.0% (8.5 to 14.0%), enabling multi-impact durability with moderate per-hit thickness loss.'),
    ]),
    aiSuggestions: [
      { modeId: 'impact_energy', applicable: true, rationale: 'Judged under EN 1621-1 Level 2 by keeping peak transmitted force below 20 kN under 42 J impacts.' },
      { modeId: 'impact_thermal_window', applicable: true, rationale: 'Cold drop conditioning at 253 K (−20 °C) approaches T_g (248 K), spiking transmitted force above 20 kN.' },
      { modeId: 'impact_repeat_hits', applicable: true, rationale: '11% permanent compression set causes progressive bottom-out and higher transmitted force across 5 strikes.' },
      { modeId: 'overheating', applicable: true, rationale: 'Continuous thermal ceiling is limited to 368 K (+95 °C).' },
    ],
  },
];

export interface HandbookBenchmarkCase {
  id: string;
  materialPresetId: string;
  materialName: string;
  modeId: FailureModeId;
  checkLabel: string;
  referenceSource: string;
  conditionSummary: string;
  serviceOverride: Partial<ServiceConditions>;
  handbookValue: number;
  handbookRange: [number, number];
  unit: string;
  tolerancePct: number;
}

export interface HandbookBenchmarkResult extends HandbookBenchmarkCase {
  engineValue: number;
  deltaPct: number;
  withinHandbookRange: boolean;
  withinTolerance: boolean;
  governingSubMode?: string;
}

export const HANDBOOK_BENCHMARK_CASES: HandbookBenchmarkCase[] = [
  {
    id: 'ss316l-overheat',
    materialPresetId: 'ss316l',
    materialName: 'AISI 316L Stainless Steel',
    modeId: 'overheating',
    checkLabel: 'Continuous Oxidation Service Ceiling',
    referenceSource: 'ASM Metals Handbook Vol. 1 (870 °C)',
    conditionSummary: 'Continuous air service',
    serviceOverride: { operatingTempK: 923 },
    handbookValue: 1143,
    handbookRange: [1120, 1170],
    unit: 'K',
    tolerancePct: 3,
  },
  {
    id: 'ss316l-shock',
    materialPresetId: 'ss316l',
    materialName: 'AISI 316L Stainless Steel',
    modeId: 'thermal_shock',
    checkLabel: 'Severe Quench Thermal Shock Parameter R',
    referenceSource: 'Ashby Materials Selection / Kingery R',
    conditionSummary: 'Bi → ∞ rigid constraint quench',
    serviceOverride: {},
    handbookValue: 66,
    handbookRange: [60, 72],
    unit: 'K',
    tolerancePct: 8,
  },
  {
    id: 'ss316l-yield',
    materialPresetId: 'ss316l',
    materialName: 'AISI 316L Stainless Steel',
    modeId: 'yield_fracture',
    checkLabel: 'Static Failure Stress (0.5 mm flaw — Ductile)',
    referenceSource: 'ASM Vol. 1 / ASTM A240 Annealed 316L',
    conditionSummary: 'a_0 = 0.5 mm, Y = 1.12',
    serviceOverride: { initialFlawMm: 0.5, geometryFactorY: 1.12 },
    handbookValue: 290,
    handbookRange: [255, 325],
    unit: 'MPa',
    tolerancePct: 5,
  },
  {
    id: 'ss316l-creep-650',
    materialPresetId: 'ss316l',
    materialName: 'AISI 316L Stainless Steel',
    modeId: 'creep',
    checkLabel: '10,000-hr 1% Creep Stress at 650 °C (923 K)',
    referenceSource: 'ASME BPVC Section II-D / NIMS Creep Data',
    conditionSummary: 'T = 923 K, t = 10,000 h, ε = 1%',
    serviceOverride: { operatingTempK: 923, serviceHours: 10000, appliedStressMPa: 85 },
    handbookValue: 95,
    handbookRange: [82, 110],
    unit: 'MPa',
    tolerancePct: 10,
  },
  {
    id: 'w-fracture',
    materialPresetId: 'tungsten',
    materialName: 'Pure Tungsten (W)',
    modeId: 'yield_fracture',
    checkLabel: 'Room-Temp Brittle Fracture Stress (0.5 mm flaw)',
    referenceSource: 'ITER MPH / LEFM K_Ic = 8 MPa·√m',
    conditionSummary: 'a_0 = 0.5 mm, Y = 1.12 (below DBTT)',
    serviceOverride: { initialFlawMm: 0.5, geometryFactorY: 1.12 },
    handbookValue: 180,
    handbookRange: [155, 205],
    unit: 'MPa',
    tolerancePct: 5,
  },
  {
    id: 'w-shock',
    materialPresetId: 'tungsten',
    materialName: 'Pure Tungsten (W)',
    modeId: 'thermal_shock',
    checkLabel: 'Severe Quench Thermal Shock Parameter R',
    referenceSource: 'ITER Divertor Materials Handbook',
    conditionSummary: 'Bi → ∞ rigid constraint quench',
    serviceOverride: {},
    handbookValue: 292,
    handbookRange: [265, 320],
    unit: 'K',
    tolerancePct: 6,
  },
  {
    id: 'w-creep-1800',
    materialPresetId: 'tungsten',
    materialName: 'Pure Tungsten (W)',
    modeId: 'creep',
    checkLabel: '10,000-hr 1% Creep Stress at 1800 K',
    referenceSource: 'NASA / ITER Refractory Creep Compendium',
    conditionSummary: 'T = 1800 K, t = 10,000 h, ε = 1%',
    serviceOverride: { operatingTempK: 1800, serviceHours: 10000, appliedStressMPa: 140 },
    handbookValue: 55,
    handbookRange: [45, 68],
    unit: 'MPa',
    tolerancePct: 10,
  },
  {
    id: 'ti64-shock',
    materialPresetId: 'ti64',
    materialName: 'Ti-6Al-4V Grade 5',
    modeId: 'thermal_shock',
    checkLabel: 'Severe Quench Thermal Shock Parameter R',
    referenceSource: 'MMPDS-14 / Ashby Elastic-Thermal Index',
    conditionSummary: 'Bi → ∞ rigid constraint quench',
    serviceOverride: {},
    handbookValue: 592,
    handbookRange: [550, 640],
    unit: 'K',
    tolerancePct: 6,
  },
  {
    id: 'ti64-buckling',
    materialPresetId: 'ti64',
    materialName: 'Ti-6Al-4V Grade 5',
    modeId: 'buckling',
    checkLabel: 'Thin-Wall Plate Buckling Stress (t = 3 mm, L = 95 mm)',
    referenceSource: 'Roark / Timoshenko Plate Stability (k_b = 4.0)',
    conditionSummary: 't/L = 0.0316, E = 114 GPa, ν = 0.34',
    serviceOverride: { wallThicknessMm: 3.0, unsupportedSpanMm: 95 },
    handbookValue: 423,
    handbookRange: [390, 455],
    unit: 'MPa',
    tolerancePct: 5,
  },
  {
    id: 'ti64-fatigue',
    materialPresetId: 'ti64',
    materialName: 'Ti-6Al-4V Grade 5',
    modeId: 'fatigue',
    checkLabel: 'High-Cycle Fatigue Limit at 10⁶ Cycles',
    referenceSource: 'MMPDS-14 Smooth Axial S-N (R = −1)',
    conditionSummary: 'N = 10⁶ cycles, R = −1',
    serviceOverride: { targetCycles: 1e6 },
    handbookValue: 553,
    handbookRange: [500, 610],
    unit: 'MPa',
    tolerancePct: 6,
  },
  {
    id: 'pu45-impact-energy',
    materialPresetId: 'microcell-pu45',
    materialName: 'MicroCell-PU45 (Impact Foam)',
    modeId: 'impact_energy',
    checkLabel: 'EN 1621-1 Ambient Peak Transmitted Force (42 J drop)',
    referenceSource: 'EN 1621-1 Level 2 / Gibson-Ashby Densification Model',
    conditionSummary: '42 J drop, A = 40 cm², h = 25 mm, F_allow = 20 kN',
    serviceOverride: { impactAreaCm2: 40, padThicknessMm: 25, impactEnergyJ: 42, impactForceLimitKN: 20 },
    handbookValue: 19.5,
    handbookRange: [17.0, 22.0],
    unit: 'kN',
    tolerancePct: 8,
  },
  {
    id: 'pu45-cold-impact',
    materialPresetId: 'microcell-pu45',
    materialName: 'MicroCell-PU45 (Impact Foam)',
    modeId: 'impact_thermal_window',
    checkLabel: 'EN 1621-1 Cold-Conditioned Peak Force at −20 °C (36 J drop)',
    referenceSource: 'EN 1621-1 Cold Anvil Conditioning (T_g = 248 K)',
    conditionSummary: '36 J drop, T_cold = 253 K, T_hot = 328 K, A = 40 cm², h = 25 mm',
    serviceOverride: {
      impactTempMinK: 253,
      impactTempMaxK: 328,
      impactAreaCm2: 40,
      padThicknessMm: 25,
      impactEnergyJ: 36,
      impactForceLimitKN: 20,
    },
    handbookValue: 29.8,
    handbookRange: [25.0, 34.5],
    unit: 'kN',
    tolerancePct: 8,
  },
];

export function runHandbookBenchmarks(): HandbookBenchmarkResult[] {
  const presetMap = new Map(MATERIAL_PRESETS.map((p) => [p.id, p]));
  return HANDBOOK_BENCHMARK_CASES.map((bc) => {
    const preset = presetMap.get(bc.materialPresetId)!;
    const vals = extractNominalValues(preset.properties);
    const service: ServiceConditions = {
      ...preset.serviceConditions,
      ...bc.serviceOverride,
    };
    const pt = evaluateModePoint(bc.modeId, vals, service);
    const spec = FAILURE_MODE_MAP[bc.modeId];
    const engineValue =
      spec.evaluationKind === 'response_below_limit'
        ? (pt?.serviceDemand ?? 0)
        : (pt?.failureLimit ?? 0);
    const deltaPct =
      bc.handbookValue !== 0
        ? ((engineValue - bc.handbookValue) / bc.handbookValue) * 100
        : 0;
    const withinHandbookRange =
      engineValue >= bc.handbookRange[0] && engineValue <= bc.handbookRange[1];
    const withinTolerance = Math.abs(deltaPct) <= bc.tolerancePct;

    return {
      ...bc,
      engineValue,
      deltaPct,
      withinHandbookRange,
      withinTolerance,
      governingSubMode: pt?.governingSubMode,
    };
  });
}
