import { useState } from 'react';
import { Check, ChevronDown, ChevronRight } from 'lucide-react';
import {
  ApplicationUseCase,
  MaterialClass,
  ServiceConditions,
  ServiceFieldKey,
  ServiceProvenanceMap,
} from '../engine/types';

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
  { id: 'svc-impact-flim', key: 'impactForceLimitKN', label: 'EN 1621 Force Limit', unit: 'kN', step: 1, min: 1 },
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
  serviceProvenance: ServiceProvenanceMap;
  materialClass: MaterialClass;
  useCase: ApplicationUseCase;
  onUpdateService: (patch: Partial<ServiceConditions>) => void;
  onConfirmServiceFields: (keys: ServiceFieldKey[]) => void;
  onClearAssumedServiceFields: () => void;
}

export function ServiceConditionsPanel({
  service,
  serviceProvenance,
  materialClass,
  useCase,
  onUpdateService,
  onConfirmServiceFields,
  onClearAssumedServiceFields,
}: ServiceConditionsPanelProps) {
  const [expanded, setExpanded] = useState(true);
  const showImpactFirst =
    useCase === 'impact_protection' ||
    materialClass === 'polymer_foam' ||
    materialClass === 'elastomer' ||
    (service.impactEnergyJ !== null && service.impactEnergyJ > 0);

  const assumedKeys = (Object.keys(serviceProvenance) as ServiceFieldKey[]).filter(
    (k) => serviceProvenance[k] === 'assumed' && service[k] !== null,
  );

  const renderField = (field: NumericServiceField) => {
    const val = service[field.key];
    const status = serviceProvenance[field.key];
    const isAssumed = status === 'assumed' && val !== null;

    return (
      <div key={field.id}>
        <div className="flex items-center justify-between gap-1 mb-1">
          <label htmlFor={field.id} className="block text-[11px] font-medium text-slate-600 truncate">
            {field.label} <span className="font-mono text-slate-400">({field.unit})</span>
          </label>
          {isAssumed && (
            <button
              type="button"
              onClick={() => onConfirmServiceFields([field.key])}
              className="text-[10px] font-mono font-semibold text-amber-800 hover:text-amber-950 underline shrink-0"
              title="Click to confirm this assumed EN 1621 reference condition"
            >
              Assumed · Confirm
            </button>
          )}
        </div>
        <input
          id={field.id}
          type="number"
          step={field.step}
          min={field.min}
          value={val === null ? '' : val}
          placeholder="Not specified"
          onChange={(e) => {
            const raw = e.target.value.trim();
            if (raw === '') {
              onUpdateService({ [field.key]: null });
              return;
            }
            const n = Number(raw);
            if (Number.isFinite(n)) onUpdateService({ [field.key]: n });
          }}
          className={`w-full px-2.5 py-1.5 text-xs font-mono tabular-nums border focus:outline-none focus:border-blue-700 ${
            isAssumed
              ? 'border-amber-400 bg-amber-50/70 text-amber-950'
              : val === null
                ? 'border-slate-200 bg-slate-50/70 text-slate-700 placeholder:text-slate-400'
                : 'border-slate-300 bg-white text-slate-900'
          }`}
        />
      </div>
    );
  };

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
            Blank fields stay &ldquo;Not Assessed&rdquo; until real operating conditions are entered or confirmed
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
          {assumedKeys.length > 0 && (
            <div
              role="status"
              className="p-3 bg-amber-50 border border-amber-300 text-xs text-amber-950 space-y-2"
            >
              <div>
                <strong className="font-semibold">Assumed Reference Conditions ({assumedKeys.length} unconfirmed):</strong>{' '}
                EN 1621-1 Level 2 defaults were prefilled because the source report did not specify impact test
                conditions. Affected impact modes remain <strong>Not Assessed</strong> until you edit or confirm them.
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onConfirmServiceFields(assumedKeys)}
                  className="px-2.5 py-1 text-[11px] font-medium bg-amber-700 hover:bg-amber-800 text-white inline-flex items-center gap-1"
                >
                  <Check className="w-3 h-3" aria-hidden="true" />
                  Confirm Assumed Impact Conditions
                </button>
                <button
                  type="button"
                  onClick={onClearAssumedServiceFields}
                  className="px-2.5 py-1 text-[11px] font-medium border border-amber-300 bg-white hover:bg-amber-100 text-amber-900"
                >
                  Clear to Blank
                </button>
              </div>
            </div>
          )}

          {showImpactFirst && (
            <div className="space-y-2 pb-3 border-b border-slate-100">
              <div className="text-[11px] font-mono font-semibold text-blue-800">
                EN 1621 Impact Protection Envelope (Transmitted Force kN · Hot/Cold · Repeat Hits)
              </div>
              <div className="grid grid-cols-2 gap-3">
                {IMPACT_SERVICE_FIELDS.map(renderField)}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            {GENERAL_SERVICE_FIELDS.map(renderField)}

            <div>
              <label htmlFor="svc-ox-select" className="block text-[11px] font-medium text-slate-600 mb-1">
                Oxidizing Atmosphere
              </label>
              <select
                id="svc-ox-select"
                value={
                  service.oxidizingAtmosphere === null
                    ? 'unknown'
                    : service.oxidizingAtmosphere
                      ? 'yes'
                      : 'no'
                }
                onChange={(e) => {
                  const v = e.target.value;
                  onUpdateService({
                    oxidizingAtmosphere: v === 'unknown' ? null : v === 'yes',
                  });
                }}
                className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-300 bg-white text-slate-900 focus:outline-none focus:border-blue-700"
              >
                <option value="unknown">Not specified</option>
                <option value="yes">Yes (Oxidizing gas / air)</option>
                <option value="no">No (Inert / vacuum)</option>
              </select>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
