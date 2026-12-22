import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { ApplicationUseCase, MaterialClass, ServiceConditions } from '../engine/types';

type NumericServiceKey = Exclude<keyof ServiceConditions, 'oxidizingAtmosphere' | 'targetCycles' | 'geometryFactorY'>;

interface NumericServiceField {
  id: string;
  key: NumericServiceKey;
  label: string;
  unit: string;
  step: number;
  min: number;
}

const IMPACT_SERVICE_FIELDS: NumericServiceField[] = [
  { id: 'svc-impact-e', key: 'impactEnergyJ', label: 'Impact Energy E_imp', unit: 'J', step: 2, min: 0 },
  { id: 'svc-impact-area', key: 'impactAreaCm2', label: 'Contact Footprint', unit: 'cm²', step: 5, min: 1 },
  { id: 'svc-pad-t', key: 'padThicknessMm', label: 'Pad Thickness', unit: 'mm', step: 1, min: 1 },
  { id: 'svc-impact-cold', key: 'impactTempMinK', label: 'Cold Impact Temp', unit: 'K', step: 5, min: 100 },
  { id: 'svc-impact-hot', key: 'impactTempMaxK', label: 'Hot Impact Temp', unit: 'K', step: 5, min: 200 },
  { id: 'svc-impact-hits', key: 'impactRepeatCount', label: 'Repeat Strikes', unit: 'hits', step: 1, min: 1 },
];

const GENERAL_SERVICE_FIELDS: NumericServiceField[] = [
  { id: 'svc-temp', key: 'operatingTempK', label: 'Operating Temp', unit: 'K', step: 10, min: 50 },
  { id: 'svc-dt', key: 'deltaTempK', label: 'Thermal Shock ΔT', unit: 'K', step: 5, min: 0 },
  { id: 'svc-stress', key: 'appliedStressMPa', label: 'Applied Stress', unit: 'MPa', step: 10, min: 0 },
  { id: 'svc-cyclic', key: 'cyclicStressAmpMPa', label: 'Cyclic Amp σ_a', unit: 'MPa', step: 10, min: 0 },
  { id: 'svc-hours', key: 'serviceHours', label: 'Service Life', unit: 'hr', step: 500, min: 1 },
  { id: 'svc-wall', key: 'wallThicknessMm', label: 'Wall Thickness', unit: 'mm', step: 0.5, min: 0.05 },
  { id: 'svc-flaw', key: 'initialFlawMm', label: 'NDT Flaw a_0', unit: 'mm', step: 0.05, min: 0.01 },
  { id: 'svc-span', key: 'unsupportedSpanMm', label: 'Unsupported Span', unit: 'mm', step: 5, min: 5 },
  { id: 'svc-ilss', key: 'interlaminarShearMPa', label: 'Interlaminar Shear', unit: 'MPa', step: 2, min: 0 },
  { id: 'svc-efield', key: 'electricFieldKVmm', label: 'Electric Field', unit: 'kV/mm', step: 0.5, min: 0 },
  { id: 'svc-dpa', key: 'neutronDoseDpa', label: 'Radiation Dose', unit: 'dpa', step: 0.5, min: 0 },
  { id: 'svc-corr', key: 'corrosiveEnvSeverity', label: 'Corrosion Severity', unit: '×', step: 0.25, min: 0 },
  { id: 'svc-mating-cte', key: 'matingCtePpmK', label: 'Mating CTE α_sub', unit: 'ppm/K', step: 0.5, min: 0 },
];

interface ServiceConditionsPanelProps {
  service: ServiceConditions;
  materialClass: MaterialClass;
  useCase: ApplicationUseCase;
  onUpdateService: (patch: Partial<ServiceConditions>) => void;
}

export function ServiceConditionsPanel({
  service,
  materialClass,
  useCase,
  onUpdateService,
}: ServiceConditionsPanelProps) {
  const [expanded, setExpanded] = useState(true);
  const showImpactFirst =
    useCase === 'impact_protection' ||
    materialClass === 'polymer_foam' ||
    materialClass === 'elastomer' ||
    service.impactEnergyJ > 0;

  const renderField = (field: NumericServiceField) => (
    <div key={field.id}>
      <label htmlFor={field.id} className="block text-[11px] font-medium text-slate-600 mb-1">
        {field.label} <span className="font-mono text-slate-400">({field.unit})</span>
      </label>
      <input
        id={field.id}
        type="number"
        step={field.step}
        min={field.min}
        value={service[field.key]}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (Number.isFinite(n)) onUpdateService({ [field.key]: n });
        }}
        className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums border border-slate-300 bg-white text-slate-900 focus:outline-none focus:border-blue-700"
      />
    </div>
  );

  return (
    <div className="bg-white border border-slate-200 p-4">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
        className="w-full flex items-center justify-between text-left"
      >
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Expected Service Conditions</h2>
          <p className="text-xs text-slate-500">
            Environmental, impact &amp; structural loads benchmarked against failure limits
          </p>
        </div>
        {expanded ? (
          <ChevronDown className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
        ) : (
          <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" aria-hidden="true" />
        )}
      </button>

      {expanded && (
        <div className="mt-4 pt-3 border-t border-slate-100 space-y-4">
          {showImpactFirst && (
            <div className="space-y-2 pb-3 border-b border-slate-100">
              <div className="text-[11px] font-mono font-semibold text-blue-800">
                Impact Protection Envelope (Energy · Hot/Cold · Repeat Hits)
              </div>
              <div className="grid grid-cols-2 gap-3">
                {IMPACT_SERVICE_FIELDS.map(renderField)}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            {GENERAL_SERVICE_FIELDS.map(renderField)}

            <div className="flex items-end pb-1.5">
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={service.oxidizingAtmosphere}
                  onChange={(e) => onUpdateService({ oxidizingAtmosphere: e.target.checked })}
                  className="rounded border-slate-300 text-blue-700 focus:ring-blue-700"
                />
                Oxidizing Atmosphere
              </label>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
