import React, { memo, useMemo, useState } from 'react';
import { formatEngineeringValue, formatSignedPercent } from '../engine/simulator';
import {
  CoupledPairResult,
  FailureSimulationResult,
  SERVICE_FIELD_LABELS,
} from '../engine/types';

const QUARTER_FRACS = [0, 0.25, 0.5, 0.75, 1.0] as const;

function getPlotHoverIndex(
  e: React.MouseEvent<SVGSVGElement>,
  width: number,
  padLeft: number,
  plotW: number,
  length: number,
): number {
  const rect = e.currentTarget.getBoundingClientRect();
  const relX = ((e.clientX - rect.left) / rect.width) * width;
  const norm = Math.max(0, Math.min(1, (relX - padLeft) / plotW));
  return Math.round(norm * (length - 1));
}

function SvgXAxisTicks({
  minX,
  maxX,
  xScale,
  baselineY,
  withTickMarks = false,
}: {
  minX: number;
  maxX: number;
  xScale: (v: number) => number;
  baselineY: number;
  withTickMarks?: boolean;
}) {
  return (
    <>
      {QUARTER_FRACS.map((frac) => {
        const val = minX + (maxX - minX) * frac;
        const x = xScale(val);
        return (
          <g key={frac}>
            {withTickMarks && <line x1={x} y1={baselineY} x2={x} y2={baselineY + 4} stroke="#94a3b8" />}
            <text x={x} y={baselineY + 17} textAnchor="middle" className="fill-slate-500 font-mono text-[10px]">
              {formatEngineeringValue(val)}
            </text>
          </g>
        );
      })}
    </>
  );
}

function SvgAxisLabels({
  padLeft,
  padTop,
  plotW,
  plotH,
  height,
  xLabel,
  yLabel,
}: {
  padLeft: number;
  padTop: number;
  plotW: number;
  plotH: number;
  height: number;
  xLabel: string;
  yLabel?: string;
}) {
  return (
    <>
      <text x={padLeft + plotW / 2} y={height - 6} textAnchor="middle" className="fill-slate-600 text-[11px] font-medium">
        {xLabel}
      </text>
      {yLabel && (
        <text
          x={14}
          y={padTop + plotH / 2}
          textAnchor="middle"
          transform={`rotate(-90 14 ${padTop + plotH / 2})`}
          className="fill-slate-600 text-[11px] font-medium"
        >
          {yLabel}
        </text>
      )}
    </>
  );
}

export const RampFailureChart = memo(function RampFailureChart({ sim }: { sim: FailureSimulationResult }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 540;
  const height = 256;
  const pad = { top: 26, right: 24, bottom: 42, left: 54 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const isResponseMode = sim.evaluationKind === 'response_below_limit';
  const thresholdY = sim.rampThresholdY ?? 1.0;

  const geom = useMemo(() => {
    if (!sim.evaluable || sim.rampCurve.length === 0) return null;
    const minX = sim.rampCurve[0].stressor;
    const maxX = Math.max(
      ...sim.rampCurve.map((p) => p.stressor),
      isResponseMode ? 1 : sim.serviceDemand * 1.1,
      minX + 1,
    );
    const maxY = isResponseMode
      ? Math.max(
          thresholdY * 1.55,
          ...sim.rampCurve.map((p) => p.damageP95),
          sim.p95Failure * 1.15,
          25,
        )
      : 1.6;
    const xScale = (v: number) =>
      pad.left + ((Math.max(minX, Math.min(v, maxX)) - minX) / Math.max(1e-6, maxX - minX)) * plotW;
    const yScale = (v: number) => pad.top + plotH - (Math.min(Math.max(v, 0), maxY) / maxY) * plotH;

    const medianPath = sim.rampCurve
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${xScale(p.stressor).toFixed(1)} ${yScale(p.damageIndex).toFixed(1)}`)
      .join(' ');
    const bandUpper = sim.rampCurve.map((p) => `${xScale(p.stressor).toFixed(1)},${yScale(p.damageP95).toFixed(1)}`);
    const bandLower = [...sim.rampCurve]
      .reverse()
      .map((p) => `${xScale(p.stressor).toFixed(1)},${yScale(p.damageP05).toFixed(1)}`);
    return {
      minX,
      maxX,
      maxY,
      xScale,
      yScale,
      medianPath,
      bandPolygon: [...bandUpper, ...bandLower].join(' '),
      failY: yScale(thresholdY),
      serviceX: isResponseMode ? null : xScale(sim.serviceDemand),
      p50X: isResponseMode
        ? sim.criticalEnergyJ !== undefined && sim.modeId !== 'impact_repeat_hits'
          ? xScale(sim.criticalEnergyJ)
          : null
        : xScale(sim.medianFailure),
      p05X: isResponseMode ? null : xScale(sim.p05Failure),
      p95X: isResponseMode ? null : xScale(sim.p95Failure),
    };
  }, [sim, isResponseMode, thresholdY, pad.left, pad.top, plotW, plotH]);

  if (!geom) {
    return (
      <div className="h-64 flex items-center justify-center border border-slate-200 bg-slate-50 text-sm text-slate-500">
        No simulation curve available.
      </div>
    );
  }

  const { minX, maxX, maxY, xScale, yScale, medianPath, bandPolygon, failY, serviceX, p50X, p05X, p95X } = geom;
  const activePoint = hoverIdx !== null ? sim.rampCurve[hoverIdx] : null;
  const xLabel = sim.rampXLabel ?? sim.spec.stressorName;
  const xUnit = sim.rampXUnit ?? sim.spec.stressorUnit;
  const yLabel = sim.rampYLabel ?? 'Damage Index D';
  const yTicks = isResponseMode
    ? [0, maxY * 0.25, maxY * 0.5, maxY * 0.75, maxY]
    : [0, 0.5, 1.0, 1.5];

  const handleMove = (e: React.MouseEvent<SVGSVGElement>) => {
    setHoverIdx(getPlotHoverIndex(e, width, pad.left, plotW, sim.rampCurve.length));
  };

  return (
    <div className="bg-white border border-slate-200 p-4">
      <div className="flex items-baseline justify-between gap-4 mb-2">
        <div>
          <h4 className="text-sm font-semibold text-slate-900">
            {isResponseMode ? 'EN 1621 Peak Transmitted Force Ramp' : 'Stressor Ramp-to-Failure Curve'}
          </h4>
          <p className="text-xs text-slate-500">
            {isResponseMode
              ? `Peak transmitted force (kN) vs ${xLabel.toLowerCase()} against ${formatEngineeringValue(thresholdY, 'kN')} EN 1621 ceiling`
              : 'Damage index D = Stressor / Limit (90% uncertainty band shaded)'}
          </p>
        </div>
        <div className="font-mono text-xs tabular-nums text-slate-600 text-right">
          {activePoint ? (
            isResponseMode ? (
              <span>
                {formatEngineeringValue(activePoint.stressor, xUnit)} →{' '}
                {formatEngineeringValue(activePoint.damageIndex, 'kN')}
              </span>
            ) : (
              <span>
                {sim.spec.stressorSymbol} = {formatEngineeringValue(activePoint.stressor, xUnit)} · D ={' '}
                {activePoint.damageIndex.toFixed(2)}
              </span>
            )
          ) : (
            <span>Hover curve to probe</span>
          )}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto cursor-crosshair select-none"
        onMouseMove={handleMove}
        onMouseLeave={() => setHoverIdx(null)}
        role="img"
        aria-label={`Ramp to failure chart for ${sim.spec.name}`}
      >
        {/* Horizontal grid lines */}
        {yTicks.map((tick, idx) => (
          <g key={idx}>
            <line
              x1={pad.left}
              y1={yScale(tick)}
              x2={width - pad.right}
              y2={yScale(tick)}
              stroke={!isResponseMode && tick === 1.0 ? '#be123c' : '#e2e8f0'}
              strokeWidth={!isResponseMode && tick === 1.0 ? 1.25 : 1}
              strokeDasharray={!isResponseMode && tick === 1.0 ? '4 3' : undefined}
            />
            <text
              x={pad.left - 8}
              y={yScale(tick) + 4}
              textAnchor="end"
              className="fill-slate-500 font-mono text-[10px]"
            >
              {isResponseMode ? formatEngineeringValue(tick) : tick.toFixed(1)}
            </text>
          </g>
        ))}

        {/* Failure zone shading above threshold */}
        <rect
          x={pad.left}
          y={pad.top}
          width={plotW}
          height={Math.max(0, failY - pad.top)}
          fill="#fff1f2"
          opacity={0.55}
        />

        {/* EN 1621 ceiling line for response mode */}
        {isResponseMode && (
          <line
            x1={pad.left}
            y1={failY}
            x2={width - pad.right}
            y2={failY}
            stroke="#be123c"
            strokeWidth={1.5}
            strokeDasharray="4 3"
          />
        )}

        {/* 90% uncertainty band */}
        <polygon points={bandPolygon} fill="#2563eb" opacity={0.14} />

        {/* Median ramp line */}
        <path d={medianPath} fill="none" stroke="#1d4ed8" strokeWidth={2} />

        {/* 90% failure crossing bracket */}
        {!isResponseMode && p05X !== null && p95X !== null && p50X !== null && (
          <>
            <line x1={p05X} y1={failY} x2={p95X} y2={failY} stroke="#1d4ed8" strokeWidth={3} />
            <circle cx={p50X} cy={failY} r={4} fill="#1d4ed8" stroke="#ffffff" strokeWidth={1.5} />
          </>
        )}

        {isResponseMode && p50X !== null && (
          <circle cx={p50X} cy={failY} r={4} fill="#be123c" stroke="#ffffff" strokeWidth={1.5} />
        )}

        {/* Current Service Demand vertical marker */}
        {serviceX !== null && (
          <>
            <line
              x1={serviceX}
              y1={pad.top}
              x2={serviceX}
              y2={pad.top + plotH}
              stroke="#0f172a"
              strokeWidth={1.25}
              strokeDasharray="3 3"
            />
            <text
              x={Math.min(width - pad.right - 36, Math.max(pad.left + 36, serviceX))}
              y={pad.top - 7}
              textAnchor="middle"
              className="fill-slate-800 font-mono text-[10px] font-semibold"
            >
              Service ({formatEngineeringValue(sim.serviceDemand)})
            </text>
          </>
        )}

        {/* Failure threshold label */}
        <text
          x={width - pad.right - 4}
          y={Math.max(pad.top + 10, failY - 5)}
          textAnchor="end"
          className="fill-rose-700 font-mono text-[10px] font-semibold"
        >
          {isResponseMode
            ? `EN 1621 Limit = ${formatEngineeringValue(thresholdY, 'kN')}`
            : 'Failure D = 1.0'}
        </text>

        {/* Interactive crosshair */}
        {activePoint && (
          <g>
            <line
              x1={xScale(activePoint.stressor)}
              y1={pad.top}
              x2={xScale(activePoint.stressor)}
              y2={pad.top + plotH}
              stroke="#64748b"
              strokeWidth={1}
            />
            <circle
              cx={xScale(activePoint.stressor)}
              cy={yScale(activePoint.damageIndex)}
              r={4}
              fill="#0f172a"
            />
          </g>
        )}

        <SvgXAxisTicks minX={minX} maxX={maxX} xScale={xScale} baselineY={pad.top + plotH} withTickMarks />
        <SvgAxisLabels
          padLeft={pad.left}
          padTop={pad.top}
          plotW={plotW}
          plotH={plotH}
          height={height}
          xLabel={`${xLabel} (${xUnit})`}
          yLabel={isResponseMode ? `${yLabel} (kN)` : yLabel}
        />
      </svg>
    </div>
  );
});

export const MonteCarloHistogram = memo(function MonteCarloHistogram({ sim }: { sim: FailureSimulationResult }) {
  const [hoverBin, setHoverBin] = useState<number | null>(null);

  if (!sim.evaluable || sim.histogram.length === 0) {
    return null;
  }

  const isResponseMode = sim.evaluationKind === 'response_below_limit';
  const refLineVal = isResponseMode ? sim.nominalFailureLimit : sim.serviceDemand;

  const width = 540;
  const height = 250;
  const pad = { top: 24, right: 24, bottom: 42, left: 50 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const minX = Math.min(sim.histogram[0].binStart, refLineVal * 0.92);
  const maxX = Math.max(sim.histogram[sim.histogram.length - 1].binEnd, refLineVal * 1.06);
  const spanX = Math.max(maxX - minX, 1e-6);
  const maxCount = Math.max(...sim.histogram.map((b) => b.count), 1);

  const xScale = (v: number) => pad.left + ((v - minX) / spanX) * plotW;
  const yScale = (c: number) => pad.top + plotH - (c / maxCount) * plotH;

  const p05X = xScale(sim.p05Failure);
  const p50X = xScale(sim.medianFailure);
  const p95X = xScale(sim.p95Failure);
  const refX = xScale(refLineVal);

  const active = hoverBin !== null ? sim.histogram[hoverBin] : null;

  return (
    <div className="bg-white border border-slate-200 p-4">
      <div className="flex items-baseline justify-between gap-4 mb-2">
        <div>
          <h4 className="text-sm font-semibold text-slate-900">
            {isResponseMode
              ? `Peak Transmitted Force Distribution (N = ${sim.sampleCount.toLocaleString()})`
              : `Failure Threshold Distribution (N = ${sim.sampleCount.toLocaleString()})`}
          </h4>
          <p className="text-xs text-slate-500">
            Seeded Monte Carlo propagation across property uncertainty intervals
          </p>
        </div>
        <div className="font-mono text-xs tabular-nums text-slate-600 text-right">
          {active ? (
            <span>
              {formatEngineeringValue(active.binStart)}–{formatEngineeringValue(active.binEnd, sim.spec.stressorUnit)} ·{' '}
              {active.count} trials ({(active.frequency * 100).toFixed(1)}%)
            </span>
          ) : (
            <span>
              90% CI: {formatEngineeringValue(sim.p05Failure)}–{formatEngineeringValue(sim.p95Failure, sim.spec.stressorUnit)}
            </span>
          )}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto select-none"
        role="img"
        aria-label={`Monte Carlo distribution for ${sim.spec.name}`}
      >
        {/* 90% confidence interval background highlight */}
        <rect
          x={p05X}
          y={pad.top}
          width={Math.max(1, p95X - p05X)}
          height={plotH}
          fill="#eff6ff"
        />

        {/* Bars */}
        {sim.histogram.map((bin, idx) => {
          const x1 = xScale(bin.binStart);
          const x2 = xScale(bin.binEnd);
          const barW = Math.max(2, x2 - x1 - 1.5);
          const y = yScale(bin.count);
          const h = pad.top + plotH - y;
          const isFailing = isResponseMode
            ? bin.midpoint >= sim.nominalFailureLimit
            : bin.midpoint <= sim.serviceDemand;
          return (
            <rect
              key={idx}
              x={x1}
              y={y}
              width={barW}
              height={Math.max(0, h)}
              fill={
                hoverBin === idx
                  ? '#1e40af'
                  : isFailing
                    ? '#e11d48'
                    : '#3b82f6'
              }
              opacity={hoverBin === idx ? 1 : 0.82}
              onMouseEnter={() => setHoverBin(idx)}
              onMouseLeave={() => setHoverBin(null)}
            />
          );
        })}

        {/* Baseline */}
        <line
          x1={pad.left}
          y1={pad.top + plotH}
          x2={width - pad.right}
          y2={pad.top + plotH}
          stroke="#94a3b8"
        />

        {/* P05 / P50 / P95 markers */}
        <line x1={p05X} y1={pad.top} x2={p05X} y2={pad.top + plotH} stroke="#1d4ed8" strokeWidth={1} strokeDasharray="3 2" />
        <line x1={p50X} y1={pad.top} x2={p50X} y2={pad.top + plotH} stroke="#1e3a8a" strokeWidth={1.75} />
        <line x1={p95X} y1={pad.top} x2={p95X} y2={pad.top + plotH} stroke="#1d4ed8" strokeWidth={1} strokeDasharray="3 2" />

        <text x={p05X} y={pad.top - 6} textAnchor="middle" className="fill-blue-700 font-mono text-[9px]">
          P05
        </text>
        <text x={p50X} y={pad.top - 6} textAnchor="middle" className="fill-blue-950 font-mono text-[10px] font-semibold">
          P50
        </text>
        <text x={p95X} y={pad.top - 6} textAnchor="middle" className="fill-blue-700 font-mono text-[9px]">
          P95
        </text>

        {/* Reference threshold line */}
        {refX >= pad.left && refX <= width - pad.right && (
          <g>
            <line
              x1={refX}
              y1={pad.top}
              x2={refX}
              y2={pad.top + plotH}
              stroke={isResponseMode ? '#be123c' : '#0f172a'}
              strokeWidth={1.5}
              strokeDasharray="4 3"
            />
            <text
              x={Math.min(width - pad.right - 4, Math.max(pad.left + 4, refX + 4))}
              y={pad.top + 14}
              className={`${isResponseMode ? 'fill-rose-700' : 'fill-slate-900'} font-mono text-[10px] font-semibold`}
            >
              {isResponseMode ? 'EN 1621 Limit' : 'Service'}
            </text>
          </g>
        )}

        <SvgXAxisTicks minX={minX} maxX={minX + spanX} xScale={xScale} baselineY={pad.top + plotH} />
        <SvgAxisLabels
          padLeft={pad.left}
          padTop={pad.top}
          plotW={plotW}
          plotH={plotH}
          height={height}
          xLabel={
            isResponseMode
              ? `Peak Transmitted Force (${sim.spec.stressorUnit}) — Red bars exceed EN 1621 limit`
              : `Failure Limit (${sim.spec.stressorUnit}) — Red bars fall below service demand`
          }
        />
      </svg>
    </div>
  );
});

export const SensitivityTornadoChart = memo(function SensitivityTornadoChart({ sim }: { sim: FailureSimulationResult }) {
  if (!sim.evaluable || sim.sensitivities.length === 0) {
    return (
      <div className="bg-white border border-slate-200 p-4 text-sm text-slate-500">
        No uncertain input sensitivities recorded for this mode.
      </div>
    );
  }

  const isResponseMode = sim.evaluationKind === 'response_below_limit';
  const nominalVal = isResponseMode ? sim.serviceDemand : sim.nominalFailureLimit;

  const minVal = Math.min(
    ...sim.sensitivities.flatMap((s) => [s.failureAtLow, s.failureAtHigh]),
    nominalVal,
  );
  const maxVal = Math.max(
    ...sim.sensitivities.flatMap((s) => [s.failureAtLow, s.failureAtHigh]),
    nominalVal,
  );
  const span = Math.max(maxVal - minVal, 1e-6);

  return (
    <div className="bg-white border border-slate-200 p-4">
      <div className="flex items-baseline justify-between gap-4 mb-3">
        <div>
          <h4 className="text-sm font-semibold text-slate-900">
            One-At-a-Time (OAT) Property Sensitivity Ranking
          </h4>
          <p className="text-xs text-slate-500">
            {isResponseMode
              ? `Shift in ${sim.spec.shortName} transmitted force (kN) across each property's uncertainty bound`
              : `Shift in ${sim.spec.shortName} failure limit when each property sweeps from its lower to upper uncertainty bound`}
          </p>
        </div>
        <span className="font-mono text-xs text-slate-600 tabular-nums">
          Nominal: {formatEngineeringValue(nominalVal, sim.spec.stressorUnit)}
        </span>
      </div>

      <div className="space-y-3">
        {sim.sensitivities.map((s) => {
          const lo = Math.min(s.failureAtLow, s.failureAtHigh);
          const hi = Math.max(s.failureAtLow, s.failureAtHigh);
          const leftPct = ((lo - minVal) / span) * 100;
          const widthPct = Math.max(2, ((hi - lo) / span) * 100);
          const nomPct = ((nominalVal - minVal) / span) * 100;

          return (
            <div key={s.propertyKey} className="grid grid-cols-12 items-center gap-3 text-xs">
              <div className="col-span-4 min-w-0">
                <div className="font-medium text-slate-900 truncate">
                  {s.label}{' '}
                  <span className="font-mono text-slate-500">({s.symbol})</span>
                </div>
                <div className="font-mono text-[11px] text-slate-500">
                  {s.status === 'assumed' ? '▲ Assumed input' : 'Extracted input'} ·{' '}
                  {s.relativeImpactPct.toFixed(0)}% variance share
                </div>
              </div>

              <div className="col-span-5 relative h-6 bg-slate-100 border border-slate-200">
                <div
                  className={`absolute top-0.5 bottom-0.5 ${
                    s.status === 'assumed' ? 'bg-amber-500/80' : 'bg-blue-600/80'
                  }`}
                  style={{ left: `${leftPct}%`, width: `${widthPct}%` }}
                />
                <div
                  className="absolute top-0 bottom-0 w-0.5 bg-slate-900"
                  style={{ left: `${nomPct}%` }}
                />
              </div>

              <div className="col-span-3 font-mono text-right tabular-nums text-slate-700 whitespace-nowrap">
                {formatEngineeringValue(lo)} – {formatEngineeringValue(hi, sim.spec.stressorUnit)}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
});

export const CoupledEnvelopeChart = memo(function CoupledEnvelopeChart({ pair }: { pair: CoupledPairResult }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 520;
  const height = 240;
  const pad = { top: 20, right: 24, bottom: 42, left: 56 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const isCeilingMode = pair.limitDirection === 'below_ceiling' && pair.ceilingY !== undefined;

  const geom = useMemo(() => {
    if (!pair.evaluable || pair.envelope.length === 0) return null;
    const minX = pair.envelope[0].x;
    const maxX = Math.max(pair.xMax, pair.envelope[pair.envelope.length - 1].x, pair.operatingPoint.x * 1.05);
    const maxY = Math.max(pair.yMax, pair.operatingPoint.y * 1.15, (pair.ceilingY ?? 0) * 1.3, 10);

    const xScale = (v: number) =>
      pad.left + ((Math.max(minX, Math.min(maxX, v)) - minX) / Math.max(1e-6, maxX - minX)) * plotW;
    const yScale = (v: number) => pad.top + plotH - (Math.max(0, Math.min(maxY, v)) / maxY) * plotH;

    const nomPath = pair.envelope
      .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xScale(pt.x).toFixed(1)} ${yScale(pt.yNominal).toFixed(1)}`)
      .join(' ');
    const consPath = pair.envelope
      .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xScale(pt.x).toFixed(1)} ${yScale(isCeilingMode ? pt.yOptimistic : pt.yConservative).toFixed(1)}`)
      .join(' ');
    const safeArea = [
      ...pair.envelope.map((pt) => `${xScale(pt.x).toFixed(1)},${yScale(pt.yNominal).toFixed(1)}`),
      `${xScale(pair.envelope[pair.envelope.length - 1].x).toFixed(1)},${(pad.top + plotH).toFixed(1)}`,
      `${xScale(pair.envelope[0].x).toFixed(1)},${(pad.top + plotH).toFixed(1)}`,
    ].join(' ');
    const bandPolygon = [
      ...pair.envelope.map((pt) => `${xScale(pt.x).toFixed(1)},${yScale(pt.yOptimistic).toFixed(1)}`),
      ...[...pair.envelope]
        .reverse()
        .map((pt) => `${xScale(pt.x).toFixed(1)},${yScale(pt.yConservative).toFixed(1)}`),
    ].join(' ');

    return {
      minX,
      maxX,
      maxY,
      xScale,
      yScale,
      nomPath,
      consPath,
      safeArea,
      bandPolygon,
      ceilingPxY: pair.ceilingY !== undefined ? yScale(pair.ceilingY) : null,
      opX: xScale(pair.operatingPoint.x),
      opY: yScale(pair.operatingPoint.y),
    };
  }, [pair, isCeilingMode, pad.left, pad.top, plotW, plotH]);

  if (!geom) {
    const missingSvc = (pair.missingServiceFields ?? []).map((f) => SERVICE_FIELD_LABELS[f]);
    const unconfSvc = (pair.unconfirmedServiceFields ?? []).map((f) => SERVICE_FIELD_LABELS[f]);
    return (
      <div className="bg-white border border-slate-200 p-4">
        <h4 className="text-sm font-semibold text-slate-900">{pair.title}</h4>
        <p className="text-xs text-slate-500 mt-1">{pair.subtitle}</p>
        <div className="mt-4 p-4 bg-slate-50 border border-slate-200 text-xs text-slate-600 font-mono">
          {pair.status === 'not_assessed'
            ? `○ Not Assessed — ${
                [
                  missingSvc.length > 0 ? `missing service condition(s): ${missingSvc.join(', ')}` : '',
                  unconfSvc.length > 0 ? `unconfirmed assumed condition(s): ${unconfSvc.join(', ')}` : '',
                ]
                  .filter(Boolean)
                  .join('; ')
              }`
            : `○ Unassessable — missing required inputs: ${pair.missingInputKeys.join(', ')}`}
        </div>
      </div>
    );
  }

  const { minX, maxX, maxY, xScale, yScale, nomPath, consPath, safeArea, bandPolygon, ceilingPxY, opX, opY } = geom;
  const active = hoverIdx !== null ? pair.envelope[hoverIdx] : null;

  const handleMove = (e: React.MouseEvent<SVGSVGElement>) => {
    setHoverIdx(getPlotHoverIndex(e, width, pad.left, plotW, pair.envelope.length));
  };

  return (
    <div className="bg-white border border-slate-200 p-4">
      <div className="flex items-start justify-between gap-4 mb-2">
        <div>
          <h4 className="text-sm font-semibold text-slate-900">{pair.title}</h4>
          <p className="text-xs text-slate-500">{pair.subtitle}</p>
        </div>
        <div className="text-right font-mono text-xs tabular-nums shrink-0">
          {pair.coupledSafetyMarginPct !== null && (
            <span
              className={
                pair.status === 'critical'
                  ? 'text-rose-700 font-semibold'
                  : pair.status === 'marginal'
                    ? 'text-amber-700 font-semibold'
                    : 'text-emerald-700 font-medium'
              }
            >
              Margin {formatSignedPercent(pair.coupledSafetyMarginPct)}
            </span>
          )}
        </div>
      </div>

      <div className="font-mono text-[11px] text-slate-500 mb-2 flex items-center justify-between gap-2">
        <span className="truncate">{pair.equationNote}</span>
        {active && (
          <span className="text-slate-800 whitespace-nowrap">
            {formatEngineeringValue(active.x, pair.xUnit)} → {formatEngineeringValue(active.yNominal, pair.yUnit)} ({active.governingMechanism})
          </span>
        )}
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto cursor-crosshair select-none"
        onMouseMove={handleMove}
        onMouseLeave={() => setHoverIdx(null)}
        role="img"
        aria-label={`Coupled failure envelope: ${pair.title}`}
      >
        {/* Grid */}
        {[0, 0.25, 0.5, 0.75, 1.0].map((f) => (
          <g key={f}>
            <line
              x1={pad.left}
              y1={yScale(maxY * f)}
              x2={width - pad.right}
              y2={yScale(maxY * f)}
              stroke="#e2e8f0"
            />
            <text
              x={pad.left - 8}
              y={yScale(maxY * f) + 4}
              textAnchor="end"
              className="fill-slate-500 font-mono text-[10px]"
            >
              {formatEngineeringValue(maxY * f)}
            </text>
          </g>
        ))}

        {/* Safe / fail zone fill */}
        {isCeilingMode && ceilingPxY !== null ? (
          <>
            <rect
              x={pad.left}
              y={ceilingPxY}
              width={plotW}
              height={Math.max(0, pad.top + plotH - ceilingPxY)}
              fill="#10b981"
              opacity={0.07}
            />
            <rect
              x={pad.left}
              y={pad.top}
              width={plotW}
              height={Math.max(0, ceilingPxY - pad.top)}
              fill="#fff1f2"
              opacity={0.55}
            />
            <line
              x1={pad.left}
              y1={ceilingPxY}
              x2={width - pad.right}
              y2={ceilingPxY}
              stroke="#be123c"
              strokeWidth={1.5}
              strokeDasharray="4 3"
            />
            <text
              x={width - pad.right - 4}
              y={Math.max(pad.top + 10, ceilingPxY - 5)}
              textAnchor="end"
              className="fill-rose-700 font-mono text-[10px] font-semibold"
            >
              EN 1621 Limit ({formatEngineeringValue(pair.ceilingY!, pair.yUnit)})
            </text>
          </>
        ) : (
          <polygon points={safeArea} fill="#10b981" opacity={0.08} />
        )}

        {/* Uncertainty envelope */}
        <polygon points={bandPolygon} fill="#2563eb" opacity={0.14} />

        {/* Conservative & Nominal curves */}
        <path d={consPath} fill="none" stroke="#64748b" strokeWidth={1.25} strokeDasharray="4 3" />
        <path d={nomPath} fill="none" stroke="#1d4ed8" strokeWidth={2} />

        {/* Hover probe */}
        {active && (
          <g>
            <line
              x1={xScale(active.x)}
              y1={pad.top}
              x2={xScale(active.x)}
              y2={pad.top + plotH}
              stroke="#94a3b8"
              strokeWidth={1}
            />
            <circle cx={xScale(active.x)} cy={yScale(active.yNominal)} r={3.5} fill="#1d4ed8" />
          </g>
        )}

        {/* Operating point crosshair */}
        <line x1={opX} y1={pad.top} x2={opX} y2={pad.top + plotH} stroke="#0f172a" strokeWidth={1} strokeDasharray="2 2" opacity={0.45} />
        <line x1={pad.left} y1={opY} x2={width - pad.right} y2={opY} stroke="#0f172a" strokeWidth={1} strokeDasharray="2 2" opacity={0.45} />
        <circle
          cx={opX}
          cy={opY}
          r={5}
          fill={pair.status === 'critical' ? '#be123c' : pair.status === 'marginal' ? '#d97706' : '#059669'}
          stroke="#ffffff"
          strokeWidth={1.75}
        />
        <text
          x={Math.min(width - pad.right - 70, opX + 8)}
          y={Math.max(pad.top + 12, opY - 6)}
          className="fill-slate-900 font-mono text-[10px] font-semibold"
        >
          {isCeilingMode ? 'Worst Case' : 'Operating Pt'}
        </text>

        <SvgXAxisTicks minX={minX} maxX={maxX} xScale={xScale} baselineY={pad.top + plotH} />
        <SvgAxisLabels
          padLeft={pad.left}
          padTop={pad.top}
          plotW={plotW}
          plotH={plotH}
          height={height}
          xLabel={`${pair.xLabel} (${pair.xUnit})`}
          yLabel={`${pair.yLabel} (${pair.yUnit})`}
        />
      </svg>
    </div>
  );
});
