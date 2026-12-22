import { ArrowRight } from 'lucide-react';
import { formatEngineeringValue } from '../engine/simulator';
import {
  CoupledPairResult,
  FailureModeId,
  FailureSimulationResult,
  isSupportedMaterialClass,
  MaterialClass,
  MaterialPropertyKey,
  PROPERTY_DEF_MAP,
  ScreeningResult,
} from '../engine/types';
import {
  CoupledEnvelopeChart,
  MonteCarloHistogram,
  RampFailureChart,
  SensitivityTornadoChart,
} from './ScientificCharts';
import { ScreeningStatusLabel } from './StatusText';

interface StageSimulateProps {
  materialName: string;
  materialClass: MaterialClass;
  screening: ScreeningResult[];
  simulations: Record<FailureModeId, FailureSimulationResult>;
  coupledPairs: CoupledPairResult[];
  selectedModeId: FailureModeId;
  onSelectMode: (modeId: FailureModeId) => void;
  onApplyAssumedForKeys: (keys: MaterialPropertyKey[]) => void;
  onGoToReport: () => void;
}

export function StageSimulate({
  materialName,
  materialClass,
  screening,
  simulations,
  coupledPairs,
  selectedModeId,
  onSelectMode,
  onApplyAssumedForKeys,
  onGoToReport,
}: StageSimulateProps) {
  const activeModes = screening.filter((s) => s.selection.included);
  const currentScreen =
    activeModes.find((s) => s.modeId === selectedModeId) ?? activeModes[0] ?? screening[0];
  const currentSim = simulations[currentScreen.modeId];
  const isUnsupported = !isSupportedMaterialClass(materialClass);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <p className="text-xs font-mono text-slate-500">
            Stage 3 of 4 · Deterministic Test-to-Failure &amp; Coupled Envelopes
          </p>
          <h1 className="text-2xl font-semibold text-slate-900 tracking-tight mt-1">
            Stressor Ramps, 90% Failure Ranges &amp; Coupled Pairs — {materialName}
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-3xl">
            For each selected failure mode, code raises the stressor until failure across 1,000 seeded Monte Carlo
            samples of property uncertainty, ranks input sensitivities, and computes coupled worst-pair envelopes.
          </p>
        </div>

        <button
          type="button"
          onClick={onGoToReport}
          className="px-4 py-2 text-xs font-medium bg-slate-900 hover:bg-slate-800 text-white inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 self-start lg:self-end"
        >
          Compile Engineering Report
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      </div>

      {isUnsupported || activeModes.length === 0 ? (
        <div className="bg-amber-50 border border-amber-300 p-6 text-xs text-amber-950 space-y-2">
          <h2 className="text-sm font-semibold text-amber-950">
            {isUnsupported
              ? 'Unsupported Material — Simulations Disabled'
              : 'No Active Failure Modes Selected'}
          </h2>
          <p className="leading-relaxed max-w-3xl">
            {isUnsupported
              ? 'LimitState does not simulate unsupported material classes or borrow composite/metal parameters. Return to Stage 1 or Stage 2 to select a supported material family (such as Cellular / Impact Foam or Elastomer) if applicable.'
              : 'Return to Stage 2 (Screen) to include at least one physically compatible failure mode in the test battery.'}
          </p>
        </div>
      ) : (
        <>

      {/* Mode Selector Strip (only active Material × Use modes) */}
      <div className="bg-white border border-slate-200 p-3">
        <div className="text-[11px] font-mono text-slate-500 mb-2">
          Select Active Failure Mode ({activeModes.length} modes in current Material × Use battery)
        </div>
        <div className="flex flex-wrap gap-2">
          {activeModes.map((sc) => {
            const sim = simulations[sc.modeId];
            const isSelected = currentScreen.modeId === sc.modeId;
            return (
              <button
                key={sc.modeId}
                type="button"
                onClick={() => onSelectMode(sc.modeId)}
                className={`px-3 py-2 text-left border transition-colors ${
                  isSelected
                    ? 'border-blue-700 bg-blue-50/70 text-slate-900'
                    : 'border-slate-200 bg-slate-50/50 text-slate-700 hover:border-slate-400 hover:bg-white'
                }`}
              >
                <div className="text-xs font-semibold whitespace-nowrap">{sc.spec.shortName}</div>
                <div className="font-mono text-[11px] mt-0.5 whitespace-nowrap">
                  {sim.evaluable ? (
                    <span className="text-slate-600 tabular-nums">
                      P50 {formatEngineeringValue(sim.medianFailure, sc.spec.stressorUnit)}
                    </span>
                  ) : (
                    <span className="text-rose-700">○ Missing data</span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected Mode Quantitative Summary */}
      <div className="bg-white border border-slate-200 p-5">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <span className="font-mono text-slate-500">{currentScreen.spec.name}</span>
              <span aria-hidden="true" className="text-slate-300">
                ·
              </span>
              <ScreeningStatusLabel status={currentScreen.status} />
              {currentSim.usesAssumedInputs && (
                <>
                  <span aria-hidden="true" className="text-slate-300">
                    ·
                  </span>
                  <span className="font-mono text-amber-700">
                    ▲ Includes explicitly assumed input range(s)
                  </span>
                </>
              )}
            </div>
            <h2 className="text-xl font-semibold text-slate-900 font-mono tabular-nums">
              {currentSim.summaryHeadline}
            </h2>
            <p className="text-xs font-mono text-slate-600">{currentScreen.spec.equationDisplay}</p>
          </div>

          {currentSim.evaluable && (
            <div className="grid grid-cols-3 gap-6 shrink-0 border-t lg:border-t-0 lg:border-l border-slate-200 pt-3 lg:pt-0 lg:pl-6">
              <div>
                <div className="text-[11px] font-mono text-slate-500">Service Demand</div>
                <div className="text-lg font-mono font-semibold tabular-nums text-slate-900 mt-0.5">
                  {formatEngineeringValue(currentSim.serviceDemand, currentSim.spec.stressorUnit)}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-mono text-slate-500">P(Fail at Service)</div>
                <div
                  className={`text-lg font-mono font-semibold tabular-nums mt-0.5 ${
                    currentSim.probFailureAtService >= 0.2
                      ? 'text-rose-700'
                      : currentSim.probFailureAtService > 0.02
                        ? 'text-amber-700'
                        : 'text-emerald-700'
                  }`}
                >
                  {(currentSim.probFailureAtService * 100).toFixed(1)}%
                </div>
              </div>
              <div>
                <div className="text-[11px] font-mono text-slate-500">Seeded Trials</div>
                <div className="text-lg font-mono font-semibold tabular-nums text-slate-900 mt-0.5">
                  {currentSim.sampleCount.toLocaleString()}
                </div>
              </div>
            </div>
          )}
        </div>

        {!currentSim.evaluable && (
          <div className="mt-4 p-4 bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="text-xs text-slate-700">
              <strong className="font-semibold">Simulation blocked by missing properties:</strong>{' '}
              {currentSim.missingInputKeys
                .map((k) => `${PROPERTY_DEF_MAP[k].label} (${PROPERTY_DEF_MAP[k].symbol})`)
                .join(', ')}
              . LimitState does not silently fabricate inputs.
            </div>
            <button
              type="button"
              onClick={() => onApplyAssumedForKeys(currentSim.missingInputKeys)}
              className="px-3.5 py-2 text-xs font-medium border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 whitespace-nowrap shrink-0"
            >
              Apply Labeled Assumed Range(s) &amp; Simulate
            </button>
          </div>
        )}
      </div>

      {/* Primary Charts Grid */}
      {currentSim.evaluable && (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <RampFailureChart sim={currentSim} />
            <MonteCarloHistogram sim={currentSim} />
          </div>

          <SensitivityTornadoChart sim={currentSim} />
        </>
      )}

      {/* Coupled Worst-Pair Stressor Envelopes */}
      <div className="space-y-3 pt-2">
        <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Coupled Worst-Pair Stressor Envelopes
            </h2>
            <p className="text-xs text-slate-500">
              Combined stressor boundaries selected for the active Material × Use battery (shaded region = nominal safe
              zone; dashed boundary = conservative P05 envelope)
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {coupledPairs.map((pair) => (
            <CoupledEnvelopeChart key={pair.id} pair={pair} />
          ))}
        </div>
      </div>
        </>
      )}
    </div>
  );
}
