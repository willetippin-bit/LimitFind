import { useMemo } from 'react';
import { ArrowRight } from 'lucide-react';
import { runHandbookBenchmarks } from '../engine/benchmarks';
import { formatEngineeringValue, formatSignedPercent } from '../engine/simulator';

interface BenchmarksViewProps {
  onLoadBenchmarkPreset: (presetId: string) => void;
}

export function BenchmarksView({ onLoadBenchmarkPreset }: BenchmarksViewProps) {
  const results = useMemo(() => runHandbookBenchmarks(), []);
  const passedCount = results.filter((r) => r.withinTolerance && r.withinHandbookRange).length;
  const maxAbsDelta = Math.max(...results.map((r) => Math.abs(r.deltaPct)));

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <p className="text-xs font-mono text-slate-500">
            Engine Verification &amp; Calibration Audit
          </p>
          <h1 className="text-2xl font-semibold text-slate-900 tracking-tight mt-1">
            Handbook Benchmark Validation (316L, Tungsten, Ti-6Al-4V &amp; Impact Foam)
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-3xl">
            Before trusting failure envelopes on speculative materials, every core physics equation in LimitState is
            verified live against published ASM Metals Handbook, ASME BPVC Section II-D, ITER, MMPDS-14, and Gibson–Ashby
            cellular-foam values.
          </p>
        </div>

        <div className="flex items-center gap-4 text-xs font-mono shrink-0">
          <span className="text-emerald-700 font-semibold">
            ✓ {passedCount} / {results.length} Benchmarks Calibrated
          </span>
          <span aria-hidden="true" className="text-slate-300">
            ·
          </span>
          <span className="text-slate-600 tabular-nums">
            Max |Δ| = {maxAbsDelta.toFixed(1)}%
          </span>
        </div>
      </div>

      {/* Quick Load Benchmark Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            id: 'ss316l',
            title: 'AISI 316L Stainless Steel',
            ref: 'ASM Metals Handbook Vol. 1 · ASME Section II-D',
            note: 'Verifies ductile yield dominance (290 MPa), severe thermal shock R (~66 K), 1143 K ceiling, and 650 °C 10,000-hr creep (~95 MPa).',
          },
          {
            id: 'tungsten',
            title: 'Pure Tungsten (W, Wrought)',
            ref: 'ITER Materials Properties Handbook · NASA Creep',
            note: 'Verifies brittle LEFM fracture dominance below DBTT (~180 MPa for 0.5 mm flaw), high thermal shock R (~292 K), and 1800 K creep (~55 MPa).',
          },
          {
            id: 'ti64',
            title: 'Ti-6Al-4V Grade 5',
            ref: 'MMPDS-14 · Roark Plate Stability',
            note: 'Verifies high thermal shock R (~592 K), thin-wall plate buckling (~423 MPa), and smooth axial 10⁶-cycle fatigue (~553 MPa).',
          },
          {
            id: 'microcell-pu45',
            title: 'MicroCell-PU45 (Impact Foam)',
            ref: 'Gibson & Ashby Cellular Solids · ASTM D3574 / EN 1621',
            note: 'Verifies 4.78 MPa modulus retention, EN 1621-1 peak transmitted force (19.5 kN at 42 J ambient; 29.8 kN at −20 °C), and multi-strike degradation.',
          },
        ].map((card) => (
          <div key={card.id} className="bg-white border border-slate-200 p-4 flex flex-col justify-between gap-3">
            <div className="space-y-1">
              <div className="text-xs font-mono text-slate-500">{card.ref}</div>
              <h2 className="text-sm font-semibold text-slate-900">{card.title}</h2>
              <p className="text-xs text-slate-600 leading-relaxed">{card.note}</p>
            </div>
            <button
              type="button"
              onClick={() => onLoadBenchmarkPreset(card.id)}
              className="self-start text-xs font-medium text-blue-700 hover:text-blue-900 inline-flex items-center gap-1"
            >
              Load into Workbench
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        ))}
      </div>

      {/* Benchmark Comparison Table */}
      <div className="bg-white border border-slate-200 overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 font-mono text-[11px] text-slate-500">
              <th className="py-3 px-4 font-medium">Material &amp; Check</th>
              <th className="py-3 px-4 font-medium">Handbook Reference</th>
              <th className="py-3 px-4 font-medium text-right">Engine Output</th>
              <th className="py-3 px-4 font-medium text-right">Handbook Target (Range)</th>
              <th className="py-3 px-4 font-medium text-right">Delta</th>
              <th className="py-3 px-4 font-medium text-right">Calibration</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {results.map((r) => (
              <tr key={r.id} className="hover:bg-slate-50/70">
                <td className="py-3 px-4">
                  <div className="font-semibold text-slate-900">{r.materialName}</div>
                  <div className="text-slate-600">{r.checkLabel}</div>
                  <div className="font-mono text-[11px] text-slate-400 mt-0.5">{r.conditionSummary}</div>
                </td>
                <td className="py-3 px-4 text-slate-600">{r.referenceSource}</td>
                <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                  {formatEngineeringValue(r.engineValue, r.unit)}
                </td>
                <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                  {formatEngineeringValue(r.handbookValue, r.unit)}{' '}
                  <span className="text-slate-400">
                    [{r.handbookRange[0]}–{r.handbookRange[1]}]
                  </span>
                </td>
                <td className="py-3 px-4 text-right font-mono tabular-nums whitespace-nowrap text-slate-700">
                  {formatSignedPercent(r.deltaPct)}
                </td>
                <td className="py-3 px-4 text-right font-mono whitespace-nowrap">
                  {r.withinTolerance && r.withinHandbookRange ? (
                    <span className="text-emerald-700 font-semibold">✓ Calibrated</span>
                  ) : (
                    <span className="text-rose-700 font-semibold">✖ Drift</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
