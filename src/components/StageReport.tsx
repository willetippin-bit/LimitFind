import { useMemo } from 'react';
import { Download, Loader2, Printer, Sparkles } from 'lucide-react';
import { generateMarkdownReport } from '../engine/extractor';
import { formatEngineeringValue, formatSignedPercent } from '../engine/simulator';
import {
  ApplicationUseCase,
  CoupledPairResult,
  FailureModeId,
  FailureSimulationResult,
  isSupportedMaterialClass,
  MATERIAL_CLASS_LABELS,
  MaterialClass,
  MaterialPropertyMap,
  PROPERTY_DEF_MAP,
  PROPERTY_DEFINITIONS,
  ReportNarrative,
  ScreeningResult,
  ServiceConditions,
  USE_CASE_LABELS,
} from '../engine/types';
import { PropertyStatusLabel, ScreeningStatusLabel } from './StatusText';

interface StageReportProps {
  materialName: string;
  classification: string;
  materialClass: MaterialClass;
  useCase: ApplicationUseCase;
  service: ServiceConditions;
  properties: MaterialPropertyMap;
  screening: ScreeningResult[];
  simulations: Record<FailureModeId, FailureSimulationResult>;
  coupledPairs: CoupledPairResult[];
  narrative: ReportNarrative | null;
  explaining: boolean;
  explainError: string | null;
  onGenerateExplanation: () => void;
}

export function StageReport({
  materialName,
  classification,
  materialClass,
  useCase,
  service,
  properties,
  screening,
  simulations,
  coupledPairs,
  narrative,
  explaining,
  explainError,
  onGenerateExplanation,
}: StageReportProps) {
  const { includedModes, excludedModes, unassessableModes, evaluatedModes } = useMemo(() => {
    const included = screening.filter((s) => s.selection.included);
    const excluded = screening.filter((s) => !s.selection.included);
    return {
      includedModes: included,
      excludedModes: excluded,
      unassessableModes: included.filter((s) => !s.evaluable),
      evaluatedModes: included.filter((s) => s.evaluable),
    };
  }, [screening]);

  const isUnsupported = !isSupportedMaterialClass(materialClass);

  const { extractedCount, verifiedCount, unverifiedCount, assumedCount, missingCount } = useMemo(() => {
    let extracted = 0;
    let verified = 0;
    let assumed = 0;
    let missing = 0;
    for (const def of PROPERTY_DEFINITIONS) {
      const rec = properties[def.key];
      if (rec.status === 'extracted') {
        extracted++;
        if (rec.sourceVerified) verified++;
      } else if (rec.status === 'assumed') assumed++;
      else missing++;
    }
    return {
      extractedCount: extracted,
      verifiedCount: verified,
      unverifiedCount: extracted - verified,
      assumedCount: assumed,
      missingCount: missing,
    };
  }, [properties]);

  const handleDownloadMarkdown = () => {
    const md = generateMarkdownReport({
      materialName,
      classification,
      materialClass,
      useCase,
      service,
      properties,
      screening,
      simulations,
      coupledPairs,
      narrative,
    });
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `limitstate-report-${materialName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-6">
      {/* Action Toolbar */}
      <div className="no-print flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <p className="text-xs font-mono text-slate-500">
            Stage 4 of 4 · Auditable Engineering Report
          </p>
          <h1 className="text-2xl font-semibold text-slate-900 tracking-tight mt-1">
            Technical Vulnerability &amp; Failure Report
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-3xl">
            Every table, interval, and margin below is generated deterministically by code. AI narrative commentary
            explains the computed figures without altering numbers or concealing data gaps.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onGenerateExplanation}
            disabled={explaining}
            className="px-3.5 py-2 text-xs font-medium bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            {explaining ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                Drafting Narrative...
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                {narrative ? 'Regenerate AI Explanation' : 'Generate AI Explanation'}
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleDownloadMarkdown}
            className="px-3.5 py-2 text-xs font-medium border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Download Markdown
          </button>

          <button
            type="button"
            onClick={handlePrint}
            className="px-3.5 py-2 text-xs font-medium border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
            Print / PDF
          </button>
        </div>
      </div>

      {explainError && (
        <div role="alert" className="p-3 bg-rose-50 border border-rose-200 text-xs text-rose-800">
          {explainError}
        </div>
      )}

      {/* Printable Engineering Document Container */}
      <article className="bg-white border border-slate-200 p-6 lg:p-10 space-y-10 max-w-5xl mx-auto">
        {/* Report Title Block */}
        <header className="border-b border-slate-300 pb-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono text-slate-500">
            <span>LimitState Deterministic Failure Assessment</span>
            <span>
              {MATERIAL_CLASS_LABELS[materialClass]} · {USE_CASE_LABELS[useCase]}
            </span>
          </div>
          <h2 className="text-2xl lg:text-3xl font-semibold text-slate-900 tracking-tight">
            {materialName}
          </h2>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono text-slate-600">
            <span>
              Classification:{' '}
              <strong className="text-slate-900">
                {classification === 'handbook_benchmark' ? 'Handbook Reference' : 'Speculative Engineering Report'}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Active Tests: <strong className="text-slate-900">{includedModes.length}</strong> ({evaluatedModes.length}{' '}
              evaluated, {unassessableModes.length} unassessable, {excludedModes.length} excluded)
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Inputs: {verifiedCount} verified · {unverifiedCount} unverified · {assumedCount} assumed · {missingCount} missing
            </span>
          </div>
        </header>

        {/* Upfront Limits Banner (always visible at top of speculative/unsupported reports or when assumptions/unverified items exist) */}
        {(isUnsupported ||
          classification === 'speculative_report' ||
          assumedCount > 0 ||
          unverifiedCount > 0 ||
          unassessableModes.length > 0) && (
          <section className="p-4 bg-amber-50/70 border border-amber-200 space-y-1.5">
            <h3 className="text-xs font-semibold font-mono text-amber-900">
              {isUnsupported
                ? 'Unsupported Material Class — Assessment Halted'
                : 'Upfront Analytical Reliability & Input Limitations'}
            </h3>
            <p className="text-xs text-amber-950 leading-relaxed">
              {isUnsupported ? (
                <>
                  <strong>{materialName}</strong> is classified as an unsupported material class. LimitState refuses to
                  borrow composite or metal assumptions or run uncalibrated equations. Extracted properties are logged
                  below for auditability only.
                </>
              ) : (
                <>
                  The computed failure bounds for <strong>{materialName}</strong> are strictly bounded by the fidelity
                  of its source inputs. Currently <strong>{unverifiedCount}</strong> extracted parameter(s) are
                  unverified against raw text, <strong>{assumedCount}</strong> parameter(s) use explicitly labeled
                  assumed ranges, and <strong>{unassessableModes.length}</strong> selected failure mode(s) remain
                  unassessable due to missing laboratory measurements. Treat speculative predictions as preliminary
                  screening envelopes requiring coupon validation.
                </>
              )}
            </p>
          </section>
        )}

        {/* AI Narrative Commentary (Strictly Grounded Explanation of Code Numbers) */}
        {narrative && (
          <section className="space-y-4 p-5 bg-slate-50 border border-slate-200">
            <div className="flex items-baseline justify-between gap-2 border-b border-slate-200 pb-2">
              <h3 className="text-sm font-semibold text-slate-900">
                Executive Narrative Commentary (AI Explanation of Code-Computed Results)
              </h3>
              <span className="font-mono text-[11px] text-slate-500">
                Explained via {narrative.model}
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs leading-relaxed text-slate-700">
              <div className="space-y-1.5">
                <h4 className="font-semibold text-slate-900">Summary</h4>
                <p>{narrative.executiveSummary}</p>
              </div>
              <div className="space-y-1.5">
                <h4 className="font-semibold text-slate-900">Dominant Vulnerabilities</h4>
                <p>{narrative.dominantVulnerabilities}</p>
              </div>
              <div className="space-y-1.5">
                <h4 className="font-semibold text-slate-900">Uncertainty &amp; Assessment Limits</h4>
                <p>{narrative.uncertaintyAndLimits}</p>
              </div>
              <div className="space-y-1.5">
                <h4 className="font-semibold text-slate-900">Recommended Verification Tests</h4>
                <p>{narrative.verificationRecommendations}</p>
              </div>
            </div>
          </section>
        )}

        {/* Section 1: Scope & Service Envelope */}
        <section className="space-y-3">
          <h3 className="text-base font-semibold text-slate-900 border-b border-slate-200 pb-1.5">
            01. Scope, Adaptive Test Selection &amp; Service Envelope
          </h3>
          <p className="text-xs text-slate-600 leading-relaxed">
            Based on material family <strong>{MATERIAL_CLASS_LABELS[materialClass]}</strong> and intended use{' '}
            <strong>{USE_CASE_LABELS[useCase]}</strong>, the deterministic test selector activated{' '}
            <strong>{includedModes.length}</strong> applicable physical failure modes and excluded{' '}
            <strong>{excludedModes.length}</strong> non-applicable modes.
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-1">
            <KpiReadout label="Operating Temp" value={`${service.operatingTempK} K`} sub={`${(service.operatingTempK - 273.15).toFixed(0)} °C`} />
            <KpiReadout label="Thermal Transient" value={`${service.deltaTempK} K`} sub="Severe quench ΔT" />
            <KpiReadout label="Structural Stress" value={`${service.appliedStressMPa} MPa`} sub={`Cyclic ${service.cyclicStressAmpMPa} MPa`} />
            <KpiReadout label="Service Duration" value={`${service.serviceHours.toLocaleString()} h`} sub={`${(service.serviceHours / 8760).toFixed(2)} yr · ${service.targetCycles.toExponential(0)} cyc`} />
            <KpiReadout label="Wall / Span" value={`${service.wallThicknessMm} / ${service.unsupportedSpanMm} mm`} sub="Geometry ratio" />
            <KpiReadout label="NDT Flaw a_0" value={`${service.initialFlawMm} mm`} sub={`Y = ${service.geometryFactorY}`} />
            {(service.electricFieldKVmm > 0 || includedModes.some((m) => m.modeId === 'dielectric_breakdown')) && (
              <KpiReadout label="Electric Field" value={`${service.electricFieldKVmm} kV/mm`} sub={`Mating CTE ${service.matingCtePpmK} ppm/K`} />
            )}
            {(service.interlaminarShearMPa > 0 || includedModes.some((m) => m.modeId === 'interlaminar_delamination')) && (
              <KpiReadout label="Interlaminar Shear" value={`${service.interlaminarShearMPa} MPa`} sub="Composite transverse shear" />
            )}
            {(service.neutronDoseDpa > 0 || includedModes.some((m) => m.modeId === 'radiation_damage')) && (
              <KpiReadout label="Radiation Dose" value={`${service.neutronDoseDpa} dpa`} sub="Fast-neutron displacement" />
            )}
            {(service.impactEnergyJ > 0 || useCase === 'impact_protection') && (
              <>
                <KpiReadout
                  label="Impact Energy"
                  value={`${service.impactEnergyJ} J`}
                  sub={`${service.impactAreaCm2} cm² · ${service.padThicknessMm} mm pad`}
                />
                <KpiReadout
                  label="Hot / Cold Window"
                  value={`${service.impactTempMinK}–${service.impactTempMaxK} K`}
                  sub={`${service.impactRepeatCount} repeat strike(s)`}
                />
              </>
            )}
            {(service.oxidizingAtmosphere || service.corrosiveEnvSeverity > 0) && (
              <KpiReadout
                label="Atmosphere / Env"
                value={service.oxidizingAtmosphere ? 'Oxidizing Gas' : `Corrosion ${service.corrosiveEnvSeverity}×`}
                sub={`Corrosion mult ${service.corrosiveEnvSeverity}×`}
              />
            )}
          </div>
        </section>

        {/* Section 2: Failure Points & 90% Uncertainty Bounds */}
        <section className="space-y-3">
          <h3 className="text-base font-semibold text-slate-900 border-b border-slate-200 pb-1.5">
            02. Computed Failure Points &amp; 90% Confidence Bounds (N = 1,000 Monte Carlo)
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 font-mono text-[11px] text-slate-500">
                  <th className="py-2 px-2.5 font-medium">Mode</th>
                  <th className="py-2 px-2.5 font-medium">Status</th>
                  <th className="py-2 px-2.5 font-medium text-right">Service</th>
                  <th className="py-2 px-2.5 font-medium text-right">Median Fail (P50)</th>
                  <th className="py-2 px-2.5 font-medium text-right">90% Range (P05–P95)</th>
                  <th className="py-2 px-2.5 font-medium text-right">P(Fail)</th>
                  <th className="py-2 px-2.5 font-medium">Input Provenance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {includedModes.map((sc) => {
                  const sim = simulations[sc.modeId];
                  return (
                    <tr key={sc.modeId}>
                      <td className="py-2.5 px-2.5 font-medium text-slate-900">{sc.spec.name}</td>
                      <td className="py-2.5 px-2.5">
                        <ScreeningStatusLabel status={sc.status} />
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {formatEngineeringValue(sc.serviceDemand, sc.spec.stressorUnit)}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        {sim.evaluable ? formatEngineeringValue(sim.medianFailure, sc.spec.stressorUnit) : '—'}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                        {sim.evaluable
                          ? `${formatEngineeringValue(sim.p05Failure)} – ${formatEngineeringValue(sim.p95Failure, sc.spec.stressorUnit)}`
                          : `Missing ${sc.missingInputKeys.map((k) => PROPERTY_DEF_MAP[k].symbol).join(', ')}`}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-700">
                        {sim.evaluable ? `${(sim.probFailureAtService * 100).toFixed(1)}%` : '—'}
                      </td>
                      <td className="py-2.5 px-2.5 font-mono text-[11px] text-slate-600">
                        {!sim.evaluable
                          ? 'Incomplete'
                          : sc.usesAssumedInputs
                            ? '▲ Contains assumed'
                            : '✓ Extracted only'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Section 3: Coupled Stressors & Dominant Sensitivities */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-3">
            <h3 className="text-base font-semibold text-slate-900 border-b border-slate-200 pb-1.5">
              03. Coupled Worst-Pair Margins
            </h3>
            <div className="space-y-2.5">
              {coupledPairs.map((cp) => (
                <div key={cp.id} className="p-3 border border-slate-200 bg-slate-50/50 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">{cp.title}</span>
                    <ScreeningStatusLabel status={cp.status} />
                  </div>
                  {cp.evaluable ? (
                    <div className="font-mono text-[11px] text-slate-600 tabular-nums">
                      Operating ({formatEngineeringValue(cp.operatingPoint.x, cp.xUnit)},{' '}
                      {formatEngineeringValue(cp.operatingPoint.y, cp.yUnit)}) · Allowable{' '}
                      {formatEngineeringValue(cp.limitAtOperatingX ?? 0, cp.yUnit)} · Margin{' '}
                      {cp.coupledSafetyMarginPct !== null
                        ? formatSignedPercent(cp.coupledSafetyMarginPct)
                        : '—'}
                    </div>
                  ) : (
                    <div className="font-mono text-[11px] text-rose-700">
                      Unassessable — missing {cp.missingInputKeys.join(', ')}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-3">
            <h3 className="text-base font-semibold text-slate-900 border-b border-slate-200 pb-1.5">
              04. Dominant Uncertainty Sensitivities
            </h3>
            <div className="space-y-2">
              {evaluatedModes.map((sc) => {
                const top = simulations[sc.modeId].sensitivities[0];
                if (!top) return null;
                return (
                  <div key={sc.modeId} className="p-3 border border-slate-200 text-xs space-y-0.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">{sc.spec.shortName}</span>
                      <span className="font-mono text-[11px] text-blue-800 tabular-nums">
                        {top.relativeImpactPct.toFixed(0)}% variance share
                      </span>
                    </div>
                    <div className="text-slate-600">
                      Driven by <strong>{top.label}</strong> ({top.symbol},{' '}
                      <span className="font-mono">{top.status}</span>): sweeps limit from{' '}
                      <span className="font-mono tabular-nums">
                        {formatEngineeringValue(top.failureAtLow)} to{' '}
                        {formatEngineeringValue(top.failureAtHigh, sc.spec.stressorUnit)}
                      </span>
                      .
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </section>

        {/* Section 5: Extracted Data & Source Sentences */}
        <section className="space-y-3">
          <h3 className="text-base font-semibold text-slate-900 border-b border-slate-200 pb-1.5">
            05. Extracted Material Data &amp; Assumptions Ledger
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 font-mono text-[11px] text-slate-500">
                  <th className="py-2 px-2.5 font-medium">Property</th>
                  <th className="py-2 px-2.5 font-medium">Status</th>
                  <th className="py-2 px-2.5 font-medium text-right">Value (Range)</th>
                  <th className="py-2 px-2.5 font-medium">Verbatim Source / Assumption Note</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {PROPERTY_DEFINITIONS.filter((d) => properties[d.key].status !== 'missing').map((def) => {
                  const rec = properties[def.key];
                  return (
                    <tr key={def.key}>
                      <td className="py-2 px-2.5 font-medium text-slate-900 whitespace-nowrap">
                        {def.label} <span className="font-mono text-slate-400">({def.symbol})</span>
                      </td>
                      <td className="py-2 px-2.5">
                        <PropertyStatusLabel
                          status={rec.status}
                          verified={rec.sourceVerified}
                          verificationStatus={rec.verificationStatus}
                          sourceOrigin={rec.sourceOrigin}
                        />
                      </td>
                      <td className="py-2 px-2.5 text-right font-mono tabular-nums whitespace-nowrap text-slate-800">
                        {rec.value !== null ? formatEngineeringValue(rec.value, def.canonicalUnit) : '—'}
                        {rec.min !== null && rec.max !== null && (
                          <span className="text-slate-400 ml-1">
                            [{formatEngineeringValue(rec.min)}–{formatEngineeringValue(rec.max)}]
                          </span>
                        )}
                      </td>
                      <td className="py-2 px-2.5 text-[11px] text-slate-600 max-w-md">
                        {rec.status === 'extracted'
                          ? `${rec.sourceFileName ? `[${rec.sourceFileName}] ` : ''}"${rec.sourceSentence}"${rec.verificationNote ? ` — ${rec.verificationNote}` : ''}`
                          : `[ASSUMED] ${rec.assumptionNote}`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Section 6: Analytical Methods & Equations */}
        <section className="space-y-3">
          <h3 className="text-base font-semibold text-slate-900 border-b border-slate-200 pb-1.5">
            06. Closed Analytical Equations &amp; Valid Ranges
          </h3>
          <div className="space-y-2.5">
            {includedModes.map((sc) => (
              <div key={sc.modeId} className="text-xs border-b border-slate-100 pb-2.5 last:border-b-0">
                <div className="font-semibold text-slate-900">{sc.spec.name}</div>
                <div className="font-mono text-[11px] text-slate-700 mt-0.5">{sc.spec.equationDisplay}</div>
                <div className="text-slate-500 mt-0.5">{sc.spec.methodNotes}</div>
              </div>
            ))}
          </div>
        </section>

        {/* Section 7: What Couldn't Be Assessed & Excluded Tests */}
        <section className="space-y-3">
          <h3 className="text-base font-semibold text-slate-900 border-b border-slate-200 pb-1.5">
            07. Unassessable Gaps &amp; Excluded Tests
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
            <div className="space-y-2">
              <h4 className="font-semibold text-slate-900">
                Selected Modes Unable to Run ({unassessableModes.length})
              </h4>
              {unassessableModes.length === 0 ? (
                <p className="text-slate-600">
                  All modes selected for this Material × Use had complete extracted or explicitly assumed inputs.
                </p>
              ) : (
                <ul className="space-y-1.5 text-slate-700">
                  {unassessableModes.map((u) => (
                    <li key={u.modeId}>
                      <strong className="text-slate-900">{u.spec.name}:</strong> missing{' '}
                      <span className="font-mono text-rose-700">
                        {u.missingInputKeys.map((k) => PROPERTY_DEF_MAP[k].symbol).join(', ')}
                      </span>
                      .
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="space-y-2">
              <h4 className="font-semibold text-slate-900">
                Excluded by Material × Use Selection ({excludedModes.length})
              </h4>
              <ul className="space-y-1.5 text-slate-600">
                {excludedModes.map((ex) => (
                  <li key={ex.modeId}>
                    <strong className="text-slate-800">{ex.spec.shortName}:</strong> {ex.selection.reason}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      </article>
    </div>
  );
}

function KpiReadout({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="p-3 bg-slate-50 border border-slate-200">
      <div className="text-[11px] font-mono text-slate-500">{label}</div>
      <div className="text-sm font-mono font-semibold tabular-nums text-slate-900 mt-0.5">{value}</div>
      <div className="text-[11px] text-slate-500 mt-0.5 truncate">{sub}</div>
    </div>
  );
}
