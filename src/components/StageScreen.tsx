import { useMemo } from 'react';
import { ArrowRight, Check, RotateCcw } from 'lucide-react';
import { formatEngineeringValue } from '../engine/simulator';
import { getUseCaseSummary } from '../engine/testSelector';
import {
  ApplicationUseCase,
  ClassFitResult,
  FailureModeId,
  getRecommendedLabTest,
  isSupportedMaterialClass,
  MATERIAL_CLASS_LABELS,
  MaterialClass,
  MaterialPropertyKey,
  PROPERTY_DEF_MAP,
  ScreeningResult,
  SERVICE_FIELD_LABELS,
  ServiceFieldKey,
  USE_CASE_LABELS,
} from '../engine/types';
import { ClassFitBanner, ScreeningStatusLabel } from './StatusText';

interface StageScreenProps {
  materialName: string;
  materialClass: MaterialClass;
  useCase: ApplicationUseCase;
  classFit: ClassFitResult;
  extractedCount: number;
  screening: ScreeningResult[];
  hasOverrides: boolean;
  onChangeMaterialClass: (mc: MaterialClass) => void;
  onChangeUseCase: (uc: ApplicationUseCase) => void;
  onToggleModeOverride: (modeId: FailureModeId, included: boolean) => void;
  onResetOverrides: () => void;
  onApplyAssumedForKeys: (keys: MaterialPropertyKey[]) => void;
  onConfirmServiceFields: (keys: ServiceFieldKey[]) => void;
  onGoToExtract: () => void;
  onInspectSimulation: (modeId: FailureModeId) => void;
}

export function StageScreen({
  materialName,
  materialClass,
  useCase,
  classFit,
  extractedCount,
  screening,
  hasOverrides,
  onChangeMaterialClass,
  onChangeUseCase,
  onToggleModeOverride,
  onResetOverrides,
  onApplyAssumedForKeys,
  onConfirmServiceFields,
  onGoToExtract,
  onInspectSimulation,
}: StageScreenProps) {
  const { activeModes, excludedModes, evaluableCount, inactiveCount, notAssessedCount, unassessableCount } = useMemo(() => {
    const active = screening.filter((s) => s.selection.included);
    const excluded = screening.filter((s) => !s.selection.included);
    const evaluable = active.filter((s) => s.evaluable && s.status !== 'inactive').length;
    const inactive = active.filter((s) => s.status === 'inactive').length;
    const notAssessed = active.filter((s) => s.status === 'not_assessed').length;
    const unassessable = active.filter((s) => s.status === 'unassessable').length;
    return {
      activeModes: active,
      excludedModes: excluded,
      evaluableCount: evaluable,
      inactiveCount: inactive,
      notAssessedCount: notAssessed,
      unassessableCount: unassessable,
    };
  }, [screening]);

  const classBlocked = !isSupportedMaterialClass(materialClass) || !classFit.valid;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <p className="text-xs font-mono text-slate-500">
            Stage 2 of 4 · Adaptive Test Selection &amp; Vulnerability Screening
          </p>
          <h1 className="text-2xl font-semibold text-slate-900 tracking-tight mt-1">
            Material × Use Failure Mode Screening — {materialName}
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-3xl">
            Tests are selected from the 15-mode closed physics library after checking material-class fit, then ranked
            only when required material properties and confirmed service conditions are available.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-slate-600 shrink-0">
          <span className="text-slate-900 font-semibold">{activeModes.length} Active Tests</span>
          <span aria-hidden="true">·</span>
          <span className="text-blue-800">{evaluableCount} Evaluated</span>
          {inactiveCount > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-slate-500">{inactiveCount} Inactive</span>
            </>
          )}
          {notAssessedCount > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-amber-800">{notAssessedCount} Not Assessed</span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span className="text-rose-700">{unassessableCount} Missing Inputs</span>
          <span aria-hidden="true">·</span>
          <span className="text-slate-500">{excludedModes.length} Excluded</span>
        </div>
      </div>

      {extractedCount === 0 && !classBlocked && (
        <div role="status" className="p-4 bg-amber-50 border border-amber-300 text-xs text-amber-950 space-y-1">
          <div className="font-semibold">No Source Material Data Extracted Yet</div>
          <p className="leading-relaxed">
            Zero properties have been extracted from a source report. Any filled values below are assumed placeholders
            only — the compiled report will withhold failure rankings and issue a Required Data &amp; Lab Testing Plan
            until measured properties are provided.
          </p>
        </div>
      )}

      {/* Material × Use Adaptive Selector Strip */}
      <div className="bg-white border border-slate-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end flex-1 max-w-2xl">
          <div>
            <label htmlFor="screen-mat-class" className="block text-[11px] font-mono text-slate-500 mb-1 whitespace-nowrap">
              Material Family (Compatibility)
            </label>
            <select
              id="screen-mat-class"
              value={materialClass}
              onChange={(e) => onChangeMaterialClass(e.target.value as MaterialClass)}
              className="w-full px-3 py-2 text-xs font-medium border border-slate-300 bg-white text-slate-900 focus:outline-none focus:border-blue-700"
            >
              {(Object.keys(MATERIAL_CLASS_LABELS) as MaterialClass[]).map((mc) => (
                <option key={mc} value={mc}>
                  {MATERIAL_CLASS_LABELS[mc]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="screen-use-case" className="block text-[11px] font-mono text-slate-500 mb-1 whitespace-nowrap">
              Intended Use (Governing Stressors)
            </label>
            <select
              id="screen-use-case"
              value={useCase}
              onChange={(e) => onChangeUseCase(e.target.value as ApplicationUseCase)}
              className="w-full px-3 py-2 text-xs font-medium border border-slate-300 bg-white text-slate-900 focus:outline-none focus:border-blue-700"
            >
              {(Object.keys(USE_CASE_LABELS) as ApplicationUseCase[]).map((uc) => (
                <option key={uc} value={uc}>
                  {USE_CASE_LABELS[uc]}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex-1 text-xs text-slate-600 lg:border-l lg:border-slate-200 lg:pl-4">
          <div className="font-medium text-slate-900">Active Battery Scope</div>
          <div className="mt-0.5">{getUseCaseSummary(useCase)}</div>
          {hasOverrides && (
            <button
              type="button"
              onClick={onResetOverrides}
              className="mt-1.5 text-blue-700 hover:underline inline-flex items-center gap-1 font-medium"
            >
              <RotateCcw className="w-3 h-3" aria-hidden="true" />
              Reset manual test overrides
            </button>
          )}
        </div>
      </div>

      {/* Active Selected Modes Ranked Matrix */}
      <div className="space-y-3">
        <div className="flex items-baseline justify-between">
          <h2 className="text-base font-semibold text-slate-900">
            Selected Failure Modes — Ranked by Service Proximity
          </h2>
          <span className="text-xs font-mono text-slate-500">
            Utilization = Demand / Limit (or F_peak / F_allow for EN 1621)
          </span>
        </div>

        <div className="divide-y divide-slate-200 border border-slate-200 bg-white">
          {classBlocked ? (
            <ClassFitBanner
              materialClass={materialClass}
              classFit={classFit}
              context="screen"
              className="p-6 bg-amber-50/70 text-xs text-amber-950 space-y-1.5"
            />
          ) : activeModes.length === 0 ? (
            <div className="p-6 text-xs text-slate-600">
              No failure modes are currently active. Enable compatible modes below or reset manual overrides.
            </div>
          ) : (
            activeModes.map((sc, idx) => {
              const isResponseMode = sc.spec.evaluationKind === 'response_below_limit';
              const utilPct = sc.utilizationRatio !== null ? sc.utilizationRatio * 100 : null;
              const barWidth = utilPct !== null ? Math.min(100, Math.max(0, utilPct)) : 0;

              return (
                <div key={sc.modeId} className="p-4 hover:bg-slate-50/50 transition-colors">
                  <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                    {/* Left Info & Equation */}
                    <div className="space-y-1.5 flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="font-mono text-xs text-slate-400 tabular-nums">
                          {String(idx + 1).padStart(2, '0')}.
                        </span>
                        <h3 className="text-sm font-semibold text-slate-900">{sc.spec.name}</h3>
                        <span aria-hidden="true" className="text-slate-300">
                          ·
                        </span>
                        <ScreeningStatusLabel status={sc.status} />
                        {sc.usesAssumedInputs && (
                          <>
                            <span aria-hidden="true" className="text-slate-300">
                              ·
                            </span>
                            <span className="font-mono text-[11px] text-amber-700">
                              Uses assumed: {sc.assumedInputKeys.map((k) => PROPERTY_DEF_MAP[k].symbol).join(', ')}
                            </span>
                          </>
                        )}
                      </div>

                      <div className="font-mono text-xs text-slate-700 bg-slate-50 border border-slate-200/80 px-2.5 py-1.5 overflow-x-auto">
                        {sc.spec.equationDisplay}
                      </div>

                      <div className="text-xs text-slate-600 flex flex-wrap gap-x-4 gap-y-1">
                        <span>
                          <strong className="font-medium text-slate-800">Selection:</strong> {sc.selection.reason}
                        </span>
                      </div>

                      <div className="text-[11px] text-slate-500">
                        <strong className="font-medium text-slate-700">Valid range:</strong> {sc.spec.validRangeSummary}
                      </div>

                      {sc.governingSubMode && (
                        <div className="text-[11px] font-mono text-slate-600">
                          Mechanism: {sc.governingSubMode}
                        </div>
                      )}

                      {sc.validityWarnings.length > 0 && (
                        <div className="text-[11px] text-amber-800 font-mono">
                          Note: {sc.validityWarnings.join(' ')}
                        </div>
                      )}

                      {sc.status === 'unassessable' && sc.missingInputKeys.length > 0 && (
                        <div className="pt-1 text-[11px] text-slate-700 space-y-0.5">
                          <div className="font-semibold text-slate-800">Laboratory tests needed to run this mode:</div>
                          {sc.missingInputKeys.map((k) => (
                            <div key={k} className="font-mono text-slate-600">
                              • {PROPERTY_DEF_MAP[k].label} ({PROPERTY_DEF_MAP[k].symbol}): {getRecommendedLabTest(k)}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Right Quantitative Readout & Actions */}
                    <div className="lg:w-76 shrink-0 flex flex-col justify-between gap-3">
                      {sc.evaluable && sc.status !== 'inactive' && sc.nominalFailureLimit !== null && sc.serviceDemand !== null ? (
                        <div className="space-y-1.5">
                          <div className="flex items-baseline justify-between font-mono text-xs tabular-nums">
                            <span className="text-slate-500">
                              {isResponseMode ? 'Transmitted / EN 1621' : 'Demand / Limit'}
                            </span>
                            <span className="font-semibold text-slate-900">
                              {formatEngineeringValue(sc.serviceDemand)} /{' '}
                              {formatEngineeringValue(sc.nominalFailureLimit, sc.spec.stressorUnit)}
                            </span>
                          </div>

                          <div className="h-2 w-full bg-slate-100 border border-slate-200 overflow-hidden">
                            <div
                              className={`h-full ${
                                sc.status === 'critical'
                                  ? 'bg-rose-600'
                                  : sc.status === 'marginal'
                                    ? 'bg-amber-500'
                                    : 'bg-blue-700'
                              }`}
                              style={{ width: `${barWidth}%` }}
                            />
                          </div>

                          <div className="flex items-center justify-between font-mono text-[11px] tabular-nums text-slate-500">
                            <span>Utilization {utilPct !== null ? `${utilPct.toFixed(1)}%` : '—'}</span>
                            <span>
                              {sc.safetyFactor !== null
                                ? `SF ${sc.safetyFactor > 50 ? '>50' : sc.safetyFactor.toFixed(2)}×`
                                : '—'}
                            </span>
                          </div>
                        </div>
                      ) : sc.status === 'inactive' ? (
                        <div className="p-2.5 bg-slate-50 border border-slate-200 text-[11px] font-mono text-slate-600">
                          Inactive under confirmed service conditions ({sc.governingSubMode ?? 'not activated'}).
                        </div>
                      ) : sc.status === 'not_assessed' ? (
                        <div className="p-2.5 bg-amber-50/70 border border-amber-200 space-y-2">
                          <div className="text-[11px] font-mono text-amber-900">
                            {sc.unconfirmedServiceFields && sc.unconfirmedServiceFields.length > 0 && (
                              <div>
                                Unconfirmed assumed:{' '}
                                {sc.unconfirmedServiceFields.map((f) => SERVICE_FIELD_LABELS[f]).join(', ')}
                              </div>
                            )}
                            {sc.missingServiceFields && sc.missingServiceFields.length > 0 && (
                              <div>
                                Missing service:{' '}
                                {sc.missingServiceFields.map((f) => SERVICE_FIELD_LABELS[f]).join(', ')}
                              </div>
                            )}
                          </div>
                          {sc.unconfirmedServiceFields && sc.unconfirmedServiceFields.length > 0 &&
                          (!sc.missingServiceFields || sc.missingServiceFields.length === 0) ? (
                            <button
                              type="button"
                              onClick={() => onConfirmServiceFields(sc.unconfirmedServiceFields!)}
                              className="w-full px-2.5 py-1.5 text-[11px] font-medium bg-amber-700 hover:bg-amber-800 text-white inline-flex items-center justify-center gap-1"
                            >
                              <Check className="w-3 h-3" aria-hidden="true" />
                              Confirm Assumed Conditions
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={onGoToExtract}
                              className="w-full px-2.5 py-1.5 text-[11px] font-medium border border-slate-300 bg-white hover:bg-slate-50 text-slate-800"
                            >
                              Enter Service Conditions (Stage 1)
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="p-2.5 bg-slate-50 border border-slate-200 space-y-2">
                          <div className="text-[11px] font-mono text-rose-700">
                            Missing: {sc.missingInputKeys.map((k) => PROPERTY_DEF_MAP[k].symbol).join(', ')}
                          </div>
                          {classFit.valid && (
                            <button
                              type="button"
                              onClick={() => onApplyAssumedForKeys(sc.missingInputKeys)}
                              className="w-full px-2.5 py-1.5 text-[11px] font-medium border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100"
                            >
                              Apply Labeled Assumed Range(s)
                            </button>
                          )}
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => onToggleModeOverride(sc.modeId, false)}
                          className="text-[11px] text-slate-500 hover:text-slate-900 underline"
                          aria-label={`Exclude ${sc.spec.shortName} from active battery`}
                        >
                          Exclude test
                        </button>

                        {sc.evaluable && sc.status !== 'inactive' && (
                          <button
                            type="button"
                            onClick={() => onInspectSimulation(sc.modeId)}
                            className="px-3 py-1.5 text-xs font-medium bg-slate-900 hover:bg-slate-800 text-white inline-flex items-center gap-1 whitespace-nowrap"
                            aria-label={`Test to failure for ${sc.spec.shortName}`}
                          >
                            Test to Failure
                            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Excluded / Non-Applicable Tests Ledger */}
      <div className="bg-white border border-slate-200">
        <div className="p-4 border-b border-slate-200">
          <h2 className="text-sm font-semibold text-slate-900">
            Excluded &amp; Optional Tests ({excludedModes.length} modes not run for this Material × Use)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Physically incompatible modes cannot be enabled for this material class. Optional secondary modes can be
            included if your specific use case demands them.
          </p>
        </div>

        <div className="divide-y divide-slate-100">
          {excludedModes.map((sc) => (
            <div
              key={sc.modeId}
              className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
            >
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <span className="font-medium text-slate-700">{sc.spec.name}</span>
                  <span aria-hidden="true" className="text-slate-300">
                    ·
                  </span>
                  <span className="font-mono text-[11px] text-slate-500">
                    {sc.selection.materialCompatible ? 'Optional / Out-of-scope for Use' : 'Physically Incompatible'}
                  </span>
                </div>
                <div className="text-slate-500">{sc.selection.reason}</div>
              </div>

              <div className="shrink-0">
                {sc.selection.materialCompatible && classFit.valid ? (
                  <button
                    type="button"
                    onClick={() => onToggleModeOverride(sc.modeId, true)}
                    className="px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    aria-label={`Include ${sc.spec.shortName} in active battery`}
                  >
                    Include in Battery
                  </button>
                ) : (
                  <span className="font-mono text-[11px] text-slate-400">
                    Blocked by material physics
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
