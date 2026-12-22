import { useMemo } from 'react';
import { Download, Loader2, Printer, Sparkles } from 'lucide-react';
import { buildDeterministicReportSummary, generateMarkdownReport } from '../engine/extractor';
import { formatEngineeringValue, formatSignedPercent } from '../engine/simulator';
import {
  ApplicationUseCase,
  ClassFitResult,
  CoupledPairResult,
  FailureModeId,
  FailureSimulationResult,
  getRecommendedLabTest,
  MATERIAL_CLASS_LABELS,
  MaterialClass,
  MaterialPropertyMap,
  PROPERTY_DEF_MAP,
  PROPERTY_DEFINITIONS,
  ReportNarrative,
  ScreeningResult,
  SERVICE_FIELD_LABELS,
  ServiceConditions,
  ServiceFieldKey,
  ServiceProvenanceMap,
  USE_CASE_LABELS,
} from '../engine/types';
import { PropertyStatusLabel, ScreeningStatusLabel } from './StatusText';

interface StageReportProps {
  materialName: string;
  classification: string;
  materialClass: MaterialClass;
  useCase: ApplicationUseCase;
  classFit: ClassFitResult;
  sourceFileName: string | null;
  hasReportText: boolean;
  service: ServiceConditions;
  serviceProvenance: ServiceProvenanceMap;
  properties: MaterialPropertyMap;
  screening: ScreeningResult[];
  simulations: Record<FailureModeId, FailureSimulationResult>;
  coupledPairs: CoupledPairResult[];
  narrative: ReportNarrative | null;
  explaining: boolean;
  explainError: string | null;
  onGenerateExplanation: () => void;
}

function RequiredLabTestsTable({
  items,
  propertyHeader,
  modesHeader,
}: {
  items: { key: string; label: string; symbol: string; neededByModes: string[]; testMethod: string }[];
  propertyHeader: string;
  modesHeader: string;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left border-collapse text-xs">
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50 font-mono text-[11px] text-slate-500">
            <th className="py-2 px-2.5 font-medium">{propertyHeader}</th>
            <th className="py-2 px-2.5 font-medium">Symbol</th>
            <th className="py-2 px-2.5 font-medium">{modesHeader}</th>
            <th className="py-2 px-2.5 font-medium">Recommended Laboratory Test</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {items.map((item) => (
            <tr key={item.key}>
              <td className="py-2 px-2.5 font-medium text-slate-900 whitespace-nowrap">{item.label}</td>
              <td className="py-2 px-2.5 font-mono text-slate-700">{item.symbol}</td>
              <td className="py-2 px-2.5 text-slate-600">{item.neededByModes.join(', ')}</td>
              <td className="py-2 px-2.5 text-slate-700">{item.testMethod}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function fmtKpiNum(
  val: number | null,
  unit: string,
  prov: ServiceProvenanceMap,
  key: ServiceFieldKey,
  subConfirmed: string,
): { value: string; sub: string; assumed: boolean } {
  if (val === null || prov[key] === 'missing') {
    return { value: 'Not specified', sub: 'Blank — not in report', assumed: false };
  }
  const assumed = prov[key] === 'assumed';
  return {
    value: `${formatEngineeringValue(val, unit)}`,
    sub: assumed ? 'Assumed · unconfirmed' : subConfirmed,
    assumed,
  };
}

export function StageReport({
  materialName,
  classification,
  materialClass,
  useCase,
  classFit,
  sourceFileName,
  hasReportText,
  service,
  serviceProvenance,
  properties,
  screening,
  simulations,
  coupledPairs,
  narrative,
  explaining,
  explainError,
  onGenerateExplanation,
}: StageReportProps) {
  const { includedModes, excludedModes, inactiveModes, unassessableModes, notAssessedModes, evaluatedModes } = useMemo(() => {
    const included = screening.filter((s) => s.selection.included);
    const excluded = screening.filter((s) => !s.selection.included);
    return {
      includedModes: included,
      excludedModes: excluded,
      inactiveModes: included.filter((s) => s.status === 'inactive'),
      unassessableModes: included.filter((s) => s.status === 'unassessable'),
      notAssessedModes: included.filter((s) => s.status === 'not_assessed'),
      evaluatedModes: included.filter((s) => s.evaluable && s.status !== 'inactive'),
    };
  }, [screening]);

  const summary = useMemo(
    () =>
      buildDeterministicReportSummary({
        materialName,
        classification,
        materialClass,
        useCase,
        sourceFileName,
        hasReportText,
        classFit,
        service,
        serviceProvenance,
        properties,
        screening,
        simulations,
      }),
    [
      materialName,
      classification,
      materialClass,
      useCase,
      sourceFileName,
      hasReportText,
      classFit,
      service,
      serviceProvenance,
      properties,
      screening,
      simulations,
    ],
  );

  const withholdRankings = !summary.classFitValid || summary.hasNoSourceData;
  const hasResponseModes = includedModes.some((m) => m.spec.evaluationKind === 'response_below_limit');

  const handleDownloadMarkdown = () => {
    const md = generateMarkdownReport({
      materialName,
      classification,
      materialClass,
      useCase,
      sourceFileName,
      hasReportText,
      classFit,
      service,
      serviceProvenance,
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
    const slug = materialName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    a.download = `limitstate-report-${slug || 'material'}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handlePrint = () => {
    window.print();
  };

  const tempKpi = fmtKpiNum(
    service.operatingTempK,
    'K',
    serviceProvenance,
    'operatingTempK',
    service.operatingTempK !== null ? `${(service.operatingTempK - 273.15).toFixed(0)} °C` : '',
  );
  const deltaTKpi = fmtKpiNum(service.deltaTempK, 'K', serviceProvenance, 'deltaTempK', 'Thermal shock ΔT');
  const stressKpi = fmtKpiNum(
    service.appliedStressMPa,
    'MPa',
    serviceProvenance,
    'appliedStressMPa',
    service.cyclicStressAmpMPa !== null ? `Cyclic ${service.cyclicStressAmpMPa} MPa` : 'Steady stress',
  );
  const hoursKpi = fmtKpiNum(
    service.serviceHours,
    'h',
    serviceProvenance,
    'serviceHours',
    service.serviceHours !== null
      ? `${(service.serviceHours / 8760).toFixed(2)} yr${
          service.targetCycles !== null ? ` · ${service.targetCycles.toExponential(0)} cyc` : ''
        }`
      : '',
  );
  const wallVal =
    service.wallThicknessMm !== null || service.unsupportedSpanMm !== null
      ? `${service.wallThicknessMm ?? '—'} / ${service.unsupportedSpanMm ?? '—'} mm`
      : 'Not specified';
  const flawVal = service.initialFlawMm !== null ? `${service.initialFlawMm} mm` : 'Not specified';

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
              Source Document: <strong className="text-slate-900">{summary.sourceDocumentLabel}</strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Classification:{' '}
              <strong className="text-slate-900">
                {classification === 'handbook_benchmark' ? 'Handbook Reference' : 'Speculative Engineering Report'}
              </strong>
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Active Tests: <strong className="text-slate-900">{includedModes.length}</strong> ({evaluatedModes.length}{' '}
              evaluated{inactiveModes.length > 0 ? `, ${inactiveModes.length} inactive` : ''},{' '}
              {notAssessedModes.length} not assessed, {unassessableModes.length} unassessable, {excludedModes.length}{' '}
              excluded)
            </span>
            <span aria-hidden="true">·</span>
            <span>
              Inputs: {summary.verifiedCount} verified · {summary.unverifiedCount} unverified · {summary.assumedCount}{' '}
              assumed · {summary.missingCount} missing
            </span>
          </div>
        </header>

        {/* Executive Summary & Plain-Language Conclusion (Always First) */}
        <section
          aria-label="Executive Summary and Conclusion"
          className={`p-5 border space-y-3 ${
            !summary.classFitValid || summary.hasNoSourceData
              ? 'bg-rose-50/70 border-rose-200'
              : evaluatedModes.some((m) => m.status === 'critical')
                ? 'bg-amber-50/70 border-amber-200'
                : 'bg-slate-50 border-slate-200'
          }`}
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200/80 pb-2">
            <h3 className="text-sm font-semibold text-slate-900">Executive Summary &amp; Conclusion</h3>
            <span className="font-mono text-xs font-semibold text-slate-900">{summary.headlineVerdict}</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs leading-relaxed">
            <div className="space-y-1">
              <div className="font-mono text-[11px] uppercase tracking-wider text-slate-500">What Is Known</div>
              <p className="text-slate-800">{summary.whatIsKnown}</p>
            </div>
            <div className="space-y-1">
              <div className="font-mono text-[11px] uppercase tracking-wider text-slate-500">What Is Not Known</div>
              <p className="text-slate-800">{summary.whatIsNotKnown}</p>
            </div>
          </div>
          <div className="pt-2 border-t border-slate-200/80 text-xs leading-relaxed">
            <span className="font-mono text-[11px] uppercase tracking-wider text-slate-500 mr-2">Conclusion:</span>
            <strong className="font-medium text-slate-900">{summary.conclusion}</strong>
          </div>
        </section>

        {/* When No Source Data Extracted or Material Class Mismatch -> Withhold Rankings and Show Required Data & Lab Test Plan */}
        {withholdRankings ? (
          <section className="space-y-4">
            <h3 className="text-base font-semibold text-slate-900 border-b border-slate-200 pb-1.5">
              01. Required Data &amp; Laboratory Testing Plan (Rankings Withheld)
            </h3>
            <p className="text-xs text-slate-700 leading-relaxed">
              {!summary.classFitValid
                ? `Failure rankings and margins are withheld because ${materialName} does not match the physical envelope of ${MATERIAL_CLASS_LABELS[materialClass]}. No dense-solid or composite assumptions were applied.`
                : `No measured material properties were extracted from ${summary.sourceDocumentLabel}. Issuing failure rankings from assumed values alone would mislead decision-makers. Supply the measurements and confirmed service conditions below to run a valid assessment.`}
            </p>

            {summary.requiredLabTests.length > 0 && (
              <RequiredLabTestsTable
                items={summary.requiredLabTests}
                propertyHeader="Required Property"
                modesHeader="Needed By Modes"
              />
            )}

            {summary.missingOrUnconfirmedServiceFields.length > 0 && (
              <div className="p-3.5 bg-amber-50/70 border border-amber-200 text-xs space-y-1.5">
                <div className="font-semibold text-amber-950">Service Conditions Needed Before Evaluating Margins</div>
                <ul className="list-disc pl-5 text-amber-900 space-y-0.5">
                  {summary.missingOrUnconfirmedServiceFields.map((f) => (
                    <li key={f.key}>
                      <strong>{f.label}</strong> —{' '}
                      {f.status === 'assumed'
                        ? 'populated with an unconfirmed reference default (confirm or replace)'
                        : 'blank (not stated in source report)'}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
        ) : (
          <>
            {/* AI Narrative Commentary (Strictly Grounded Explanation of Code Numbers) */}
            {narrative && (
              <section className="space-y-4 p-5 bg-slate-50 border border-slate-200">
                <div className="flex items-baseline justify-between gap-2 border-b border-slate-200 pb-2">
                  <h3 className="text-sm font-semibold text-slate-900">
                    AI Narrative Commentary (Grounded Explanation of Computed Results)
                  </h3>
                  <span className="font-mono text-[11px] text-slate-500">Explained via {narrative.model}</span>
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
                <strong>{excludedModes.length}</strong> non-applicable modes. Blank or unconfirmed service parameters
                are never defaulted to zero or treated as passing.
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-1">
                {useCase === 'impact_protection' ? (
                  <>
                    <KpiReadout
                      label="Impact Energy"
                      value={service.impactEnergyJ !== null ? `${service.impactEnergyJ} J` : 'Not specified'}
                      sub={
                        serviceProvenance.impactEnergyJ === 'assumed'
                          ? 'Assumed · unconfirmed'
                          : service.impactAreaCm2 !== null && service.padThicknessMm !== null
                            ? `${service.impactAreaCm2} cm² · ${service.padThicknessMm} mm pad`
                            : 'EN 1621 striker energy'
                      }
                      assumed={serviceProvenance.impactEnergyJ === 'assumed'}
                    />
                    <KpiReadout
                      label="EN 1621 Force Limit"
                      value={service.impactForceLimitKN !== null ? `${service.impactForceLimitKN} kN` : 'Not specified'}
                      sub={
                        serviceProvenance.impactForceLimitKN === 'assumed'
                          ? 'Assumed · unconfirmed'
                          : 'Allowable transmitted ceiling'
                      }
                      assumed={serviceProvenance.impactForceLimitKN === 'assumed'}
                    />
                    <KpiReadout
                      label="Hot / Cold Window"
                      value={
                        service.impactTempMinK !== null && service.impactTempMaxK !== null
                          ? `${service.impactTempMinK}–${service.impactTempMaxK} K`
                          : 'Not specified'
                      }
                      sub={
                        serviceProvenance.impactTempMinK === 'assumed' || serviceProvenance.impactTempMaxK === 'assumed'
                          ? 'Assumed · unconfirmed'
                          : service.impactTempMinK !== null && service.impactTempMaxK !== null
                            ? `${(service.impactTempMinK - 273.15).toFixed(0)} to ${(service.impactTempMaxK - 273.15).toFixed(0)} °C`
                            : 'Conditioning window'
                      }
                      assumed={
                        serviceProvenance.impactTempMinK === 'assumed' || serviceProvenance.impactTempMaxK === 'assumed'
                      }
                    />
                    <KpiReadout
                      label="Repeat Strikes"
                      value={service.impactRepeatCount !== null ? `${service.impactRepeatCount} hits` : 'Not specified'}
                      sub={
                        serviceProvenance.impactRepeatCount === 'assumed'
                          ? 'Assumed · unconfirmed'
                          : 'Same-spot conditioning'
                      }
                      assumed={serviceProvenance.impactRepeatCount === 'assumed'}
                    />
                  </>
                ) : (
                  <>
                    <KpiReadout label="Operating Temp" {...tempKpi} />
                    <KpiReadout label="Thermal Transient" {...deltaTKpi} />
                    <KpiReadout label="Structural Stress" {...stressKpi} />
                    <KpiReadout label="Service Duration" {...hoursKpi} />
                    <KpiReadout label="Wall / Span" value={wallVal} sub="Geometry ratio" />
                    <KpiReadout
                      label="NDT Flaw a_0"
                      value={flawVal}
                      sub={service.geometryFactorY !== null ? `Y = ${service.geometryFactorY}` : 'Geometry factor Y'}
                    />
                    {(service.electricFieldKVmm !== null ||
                      includedModes.some((m) => m.modeId === 'dielectric_breakdown')) && (
                      <KpiReadout
                        label="Electric Field"
                        value={service.electricFieldKVmm !== null ? `${service.electricFieldKVmm} kV/mm` : 'Not specified'}
                        sub={
                          service.matingCtePpmK !== null
                            ? `Mating CTE ${service.matingCtePpmK} ppm/K`
                            : 'Dielectric demand'
                        }
                      />
                    )}
                    {(service.interlaminarShearMPa !== null ||
                      includedModes.some((m) => m.modeId === 'interlaminar_delamination')) && (
                      <KpiReadout
                        label="Interlaminar Shear"
                        value={
                          service.interlaminarShearMPa !== null ? `${service.interlaminarShearMPa} MPa` : 'Not specified'
                        }
                        sub="Composite transverse shear"
                      />
                    )}
                    {(service.neutronDoseDpa !== null ||
                      includedModes.some((m) => m.modeId === 'radiation_damage')) && (
                      <KpiReadout
                        label="Radiation Dose"
                        value={service.neutronDoseDpa !== null ? `${service.neutronDoseDpa} dpa` : 'Not specified'}
                        sub="Fast-neutron displacement"
                      />
                    )}
                    {(service.oxidizingAtmosphere !== null || service.corrosiveEnvSeverity !== null) && (
                      <KpiReadout
                        label="Atmosphere / Env"
                        value={
                          service.oxidizingAtmosphere === true
                            ? 'Oxidizing Gas'
                            : service.oxidizingAtmosphere === false
                              ? 'Inert / Non-Oxidizing'
                              : 'Not specified'
                        }
                        sub={
                          service.corrosiveEnvSeverity !== null
                            ? `Corrosion mult ${service.corrosiveEnvSeverity}×`
                            : 'Corrosion not specified'
                        }
                      />
                    )}
                  </>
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
                      <th className="py-2 px-2.5 font-medium text-right">
                        {hasResponseModes ? 'Demand / EN 1621 Ceiling' : 'Service Demand'}
                      </th>
                      <th className="py-2 px-2.5 font-medium text-right">
                        {hasResponseModes ? 'Predicted / Fail P50' : 'Median Fail (P50)'}
                      </th>
                      <th className="py-2 px-2.5 font-medium text-right">90% Range (P05–P95)</th>
                      <th className="py-2 px-2.5 font-medium text-right">
                        {hasResponseModes ? 'P(Fail / Exceed)' : 'P(Fail)'}
                      </th>
                      <th className="py-2 px-2.5 font-medium">Input Provenance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {includedModes.map((sc) => {
                      const sim = simulations[sc.modeId];
                      const isResp = sc.spec.evaluationKind === 'response_below_limit';
                      const isInactive = sc.status === 'inactive';
                      const isNotAssessed = sc.status === 'not_assessed';
                      return (
                        <tr key={sc.modeId}>
                          <td className="py-2.5 px-2.5 font-medium text-slate-900">{sc.spec.name}</td>
                          <td className="py-2.5 px-2.5">
                            <ScreeningStatusLabel status={sc.status} />
                          </td>
                          <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                            {isNotAssessed
                              ? '—'
                              : isResp && sc.nominalFailureLimit !== null
                                ? `≤ ${formatEngineeringValue(sc.nominalFailureLimit, sc.spec.stressorUnit)}`
                                : sc.serviceDemand !== null
                                  ? formatEngineeringValue(sc.serviceDemand, sc.spec.stressorUnit)
                                  : '—'}
                          </td>
                          <td className="py-2.5 px-2.5 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                            {sim.evaluable && !isInactive
                              ? formatEngineeringValue(sim.medianFailure, sc.spec.stressorUnit)
                              : '—'}
                          </td>
                          <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                            {sim.evaluable && !isInactive
                              ? `${formatEngineeringValue(sim.p05Failure)} – ${formatEngineeringValue(sim.p95Failure, sc.spec.stressorUnit)}`
                              : isInactive
                                ? 'Inactive at service conditions'
                                : isNotAssessed
                                  ? 'Confirm/enter service conditions'
                                  : `Missing ${sc.missingInputKeys.map((k) => PROPERTY_DEF_MAP[k].symbol).join(', ')}`}
                          </td>
                          <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-700">
                            {sim.evaluable && !isInactive ? `${(sim.probFailureAtService * 100).toFixed(1)}%` : '—'}
                          </td>
                          <td className="py-2.5 px-2.5 font-mono text-[11px] text-slate-600">
                            {isInactive
                              ? 'Not triggered'
                              : isNotAssessed
                                ? 'Service incomplete'
                                : !sim.evaluable
                                  ? 'Lab data missing'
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

            {/* Section 3 & 4: Coupled Stressors & Dominant Sensitivities */}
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
                          {cp.limitDirection === 'below_ceiling' ? (
                            <>
                              At {formatEngineeringValue(cp.operatingPoint.x, cp.xUnit)}: Predicted{' '}
                              {formatEngineeringValue(cp.operatingPoint.y, cp.yUnit)} · EN 1621 Ceiling{' '}
                              {formatEngineeringValue(cp.ceilingY ?? 0, cp.yUnit)} · Margin{' '}
                              {cp.coupledSafetyMarginPct !== null ? formatSignedPercent(cp.coupledSafetyMarginPct) : '—'}
                            </>
                          ) : (
                            <>
                              Operating ({formatEngineeringValue(cp.operatingPoint.x, cp.xUnit)},{' '}
                              {formatEngineeringValue(cp.operatingPoint.y, cp.yUnit)}) · Allowable Limit{' '}
                              {formatEngineeringValue(cp.limitAtOperatingX ?? 0, cp.yUnit)} · Margin{' '}
                              {cp.coupledSafetyMarginPct !== null ? formatSignedPercent(cp.coupledSafetyMarginPct) : '—'}
                            </>
                          )}
                        </div>
                      ) : cp.status === 'not_assessed' ? (
                        <div className="font-mono text-[11px] text-amber-800">
                          Not assessed — confirm or enter required service conditions.
                        </div>
                      ) : (
                        <div className="font-mono text-[11px] text-rose-700">
                          Unassessable — missing{' '}
                          {cp.missingInputKeys.map((k) => PROPERTY_DEF_MAP[k].symbol).join(', ')}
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
                {evaluatedModes.length === 0 ? (
                  <p className="text-xs text-slate-600">
                    No active failure modes were evaluated yet; sensitivities will populate once required inputs and
                    service conditions are confirmed.
                  </p>
                ) : (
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
                            <span className="font-mono">{top.status}</span>): sweeps{' '}
                            {sc.spec.evaluationKind === 'response_below_limit' ? 'transmitted force' : 'limit'} from{' '}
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
                )}
              </div>
            </section>
          </>
        )}

        {/* Section 5: Extracted Data & Source Sentences */}
        <section className="space-y-3">
          <h3 className="text-base font-semibold text-slate-900 border-b border-slate-200 pb-1.5">
            {withholdRankings ? '02.' : '05.'} Extracted Material Data &amp; Assumptions Ledger
          </h3>
          {PROPERTY_DEFINITIONS.every((d) => properties[d.key].status === 'missing') ? (
            <p className="text-xs text-slate-600">No material properties are currently populated.</p>
          ) : (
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
          )}
        </section>

        {/* Section 6: Analytical Methods & Equations */}
        {!withholdRankings && (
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
        )}

        {/* Section 7: What Couldn't Be Assessed, Recommended Lab Tests & Excluded Tests */}
        <section className="space-y-4">
          <h3 className="text-base font-semibold text-slate-900 border-b border-slate-200 pb-1.5">
            {withholdRankings ? '03.' : '07.'} Unassessable Gaps, Recommended Lab Tests &amp; Excluded Tests
          </h3>

          {!withholdRankings && summary.requiredLabTests.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-semibold text-slate-900">
                Recommended Laboratory Tests to Unlock Missing Inputs ({summary.requiredLabTests.length})
              </h4>
              <RequiredLabTestsTable
                items={summary.requiredLabTests}
                propertyHeader="Missing Property"
                modesHeader="Blocks Modes"
              />
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
            <div className="space-y-2">
              <h4 className="font-semibold text-slate-900">
                Modes Unable to Be Judged ({unassessableModes.length + notAssessedModes.length})
              </h4>
              {unassessableModes.length === 0 && notAssessedModes.length === 0 ? (
                <p className="text-slate-600">
                  All modes selected for this Material × Use had complete inputs and confirmed service conditions.
                </p>
              ) : (
                <ul className="space-y-2 text-slate-700">
                  {notAssessedModes.map((na) => (
                    <li key={na.modeId}>
                      <strong className="text-slate-900">{na.spec.name} (Not Assessed):</strong>{' '}
                      {na.unconfirmedServiceFields && na.unconfirmedServiceFields.length > 0 && (
                        <>
                          unconfirmed defaults ({na.unconfirmedServiceFields.map((f) => SERVICE_FIELD_LABELS[f]).join(', ')})
                        </>
                      )}
                      {na.missingServiceFields && na.missingServiceFields.length > 0 && (
                        <>
                          {na.unconfirmedServiceFields && na.unconfirmedServiceFields.length > 0 ? '; ' : ''}
                          blank service inputs ({na.missingServiceFields.map((f) => SERVICE_FIELD_LABELS[f]).join(', ')})
                        </>
                      )}
                      .
                    </li>
                  ))}
                  {unassessableModes.map((u) => (
                    <li key={u.modeId}>
                      <strong className="text-slate-900">{u.spec.name} (Unassessable):</strong> missing{' '}
                      <span className="font-mono text-rose-700">
                        {u.missingInputKeys.map((k) => PROPERTY_DEF_MAP[k].symbol).join(', ')}
                      </span>{' '}
                      — supply via{' '}
                      {u.missingInputKeys.map((k) => `${PROPERTY_DEF_MAP[k].symbol}: ${getRecommendedLabTest(k)}`).join('; ')}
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

function KpiReadout({
  label,
  value,
  sub,
  assumed = false,
}: {
  label: string;
  value: string;
  sub: string;
  assumed?: boolean;
}) {
  return (
    <div className={`p-3 border ${assumed ? 'bg-amber-50/70 border-amber-200' : 'bg-slate-50 border-slate-200'}`}>
      <div className="text-[11px] font-mono text-slate-500">{label}</div>
      <div className="text-sm font-mono font-semibold tabular-nums text-slate-900 mt-0.5">{value}</div>
      <div className={`text-[11px] mt-0.5 truncate ${assumed ? 'text-amber-800 font-medium' : 'text-slate-500'}`}>
        {sub}
      </div>
    </div>
  );
}
