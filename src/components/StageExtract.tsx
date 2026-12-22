import React, { useMemo, useState } from 'react';
import { FileText, Loader2, RotateCcw, Sparkles } from 'lucide-react';
import { MATERIAL_PRESETS } from '../engine/benchmarks';
import { FAILURE_MODE_MAP } from '../engine/failureModes';
import { UploadedSourceFile } from '../engine/fileUpload';
import { formatEngineeringValue } from '../engine/simulator';
import {
  ApplicationUseCase,
  ClassFitResult,
  getRecommendedLabTest,
  isSupportedMaterialClass,
  MATERIAL_CLASS_LABELS,
  MaterialClass,
  MaterialPropertyKey,
  MaterialPropertyMap,
  PROPERTY_DEFINITIONS,
  ScreeningResult,
  ServiceConditions,
  ServiceFieldKey,
  ServiceProvenanceMap,
  USE_CASE_LABELS,
} from '../engine/types';
import { FileDropzone } from './FileDropzone';
import { ServiceConditionsPanel } from './ServiceConditionsPanel';
import { ClassFitBanner, PropertyStatusLabel } from './StatusText';

interface StageExtractProps {
  activePresetId: string | null;
  materialName: string;
  materialClass: MaterialClass;
  useCase: ApplicationUseCase;
  classFit: ClassFitResult;
  reportText: string;
  uploadedFiles: UploadedSourceFile[];
  properties: MaterialPropertyMap;
  service: ServiceConditions;
  serviceProvenance: ServiceProvenanceMap;
  screening: ScreeningResult[];
  extracting: boolean;
  extractError: string | null;
  onSelectPreset: (presetId: string) => void;
  onChangeMaterialName: (name: string) => void;
  onChangeMaterialClass: (mc: MaterialClass) => void;
  onChangeUseCase: (uc: ApplicationUseCase) => void;
  onChangeReportText: (txt: string) => void;
  onFilesLoaded: (files: UploadedSourceFile[]) => void;
  onFileRemoved: (fileId: string) => void;
  onClearInput: () => void;
  onFileError: (message: string) => void;
  onExtractWithAI: () => void;
  onApplyAssumed: (key: MaterialPropertyKey) => void;
  onResetToMissing: (key: MaterialPropertyKey) => void;
  onUpdatePropertyNumeric: (
    key: MaterialPropertyKey,
    value: number,
    min: number | null,
    max: number | null,
  ) => void;
  onUpdateService: (patch: Partial<ServiceConditions>) => void;
  onConfirmServiceFields: (keys: ServiceFieldKey[]) => void;
  onClearAssumedServiceFields: () => void;
  onAdvanceToScreen: () => void;
}

export function StageExtract({
  activePresetId,
  materialName,
  materialClass,
  useCase,
  classFit,
  reportText,
  uploadedFiles,
  properties,
  service,
  serviceProvenance,
  screening,
  extracting,
  extractError,
  onSelectPreset,
  onChangeMaterialName,
  onChangeMaterialClass,
  onChangeUseCase,
  onChangeReportText,
  onFilesLoaded,
  onFileRemoved,
  onClearInput,
  onFileError,
  onExtractWithAI,
  onApplyAssumed,
  onResetToMissing,
  onUpdatePropertyNumeric,
  onUpdateService,
  onConfirmServiceFields,
  onClearAssumedServiceFields,
  onAdvanceToScreen,
}: StageExtractProps) {
  const [showAllProperties, setShowAllProperties] = useState(false);
  const [expandedKey, setExpandedKey] = useState<MaterialPropertyKey | null>(null);
  const [editingKey, setEditingKey] = useState<MaterialPropertyKey | null>(null);
  const [editVal, setEditVal] = useState('');
  const [editMin, setEditMin] = useState('');
  const [editMax, setEditMax] = useState('');

  const isUnsupportedOrMismatch = !isSupportedMaterialClass(materialClass) || !classFit.valid;

  const activeBatteryKeys = useMemo(() => {
    const keys = new Set<MaterialPropertyKey>(isUnsupportedOrMismatch ? [] : ['density']);
    for (const sc of screening) {
      if (sc.selection.included) {
        for (const k of FAILURE_MODE_MAP[sc.modeId].requiredInputs) keys.add(k);
        for (const k of FAILURE_MODE_MAP[sc.modeId].optionalInputs) keys.add(k);
      }
    }
    return keys;
  }, [screening, isUnsupportedOrMismatch]);

  const visibleDefs = useMemo(() => {
    if (showAllProperties) return PROPERTY_DEFINITIONS;
    const filtered = PROPERTY_DEFINITIONS.filter(
      (d) => activeBatteryKeys.has(d.key) || properties[d.key].status !== 'missing',
    );
    if (isUnsupportedOrMismatch) return filtered;
    return filtered.length > 0 ? filtered : PROPERTY_DEFINITIONS.slice(0, 12);
  }, [showAllProperties, activeBatteryKeys, properties, isUnsupportedOrMismatch]);

  const stats = useMemo(() => {
    let extracted = 0;
    let unverified = 0;
    let assumed = 0;
    let missing = 0;
    for (const def of PROPERTY_DEFINITIONS) {
      const rec = properties[def.key];
      if (rec.status === 'extracted') {
        extracted++;
        if (!rec.sourceVerified) unverified++;
      } else if (activeBatteryKeys.has(def.key)) {
        if (rec.status === 'assumed') assumed++;
        else missing++;
      }
    }
    return { extracted, unverified, assumed, missing };
  }, [activeBatteryKeys, properties]);

  const startEdit = (key: MaterialPropertyKey) => {
    const rec = properties[key];
    setEditingKey(key);
    setEditVal(rec.value !== null ? String(rec.value) : '');
    setEditMin(rec.min !== null ? String(rec.min) : '');
    setEditMax(rec.max !== null ? String(rec.max) : '');
  };

  const commitEdit = (key: MaterialPropertyKey) => {
    if (editVal.trim() === '') return;
    const num = Number(editVal);
    if (!Number.isFinite(num)) return;
    const lo = editMin.trim() === '' ? null : Number(editMin);
    const hi = editMax.trim() === '' ? null : Number(editMax);
    onUpdatePropertyNumeric(
      key,
      num,
      lo !== null && Number.isFinite(lo) ? lo : null,
      hi !== null && Number.isFinite(hi) ? hi : null,
    );
    setEditingKey(null);
  };

  const handleEditKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, key: MaterialPropertyKey) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitEdit(key);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setEditingKey(null);
    }
  };

  const binaryFileCount = uploadedFiles.filter((f) => f.kind !== 'text').length;
  const hasBinaryAttachments = binaryFileCount > 0;

  return (
    <div className="space-y-6">
      {/* Section Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <p className="text-xs font-mono text-slate-500">
            Stage 1 of 4 · Source-Grounded Extraction &amp; Service Envelope
          </p>
          <h1 className="text-2xl font-semibold text-slate-900 tracking-tight mt-1">
            Extract Material Properties &amp; Define Intended Use
          </h1>
          <p className="text-sm text-slate-600 mt-1 max-w-3xl">
            Upload a datasheet (PDF, image scan, or text file) or paste a technical report. Every extracted property
            keeps its exact value, units, and unit-checked source quote; missing values and blank service conditions
            stay clearly flagged.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-slate-600 shrink-0">
          <span className="text-blue-800 font-medium">{stats.extracted} Extracted</span>
          {stats.unverified > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-amber-700 font-medium">{stats.unverified} Unverified</span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span className="text-amber-700 font-medium">{stats.assumed} Assumed</span>
          <span aria-hidden="true">·</span>
          <span className="text-rose-700 font-medium">{stats.missing} Missing (for selected tests)</span>
        </div>
      </div>

      {isUnsupportedOrMismatch && (
        <ClassFitBanner materialClass={materialClass} classFit={classFit} context="extract" />
      )}

      {/* Preset Library Selector */}
      <div className="bg-white border border-slate-200 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <span className="text-xs font-semibold text-slate-700">
            Load Reference Datasheet or Speculative Report
          </span>
          <span className="text-xs text-slate-500">
            Or upload a PDF/image/text datasheet below and run AI extraction
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
          {MATERIAL_PRESETS.map((preset) => {
            const active = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onSelectPreset(preset.id)}
                className={`text-left px-3 py-2 border transition-colors ${
                  active
                    ? 'border-blue-700 bg-blue-50/70 text-slate-900'
                    : 'border-slate-200 bg-slate-50/60 text-slate-700 hover:border-slate-400 hover:bg-white'
                }`}
              >
                <div className="text-xs font-semibold truncate">{preset.name}</div>
                <div className="text-[11px] font-mono text-slate-500 truncate mt-0.5">
                  {preset.classification === 'handbook_benchmark' ? 'Handbook' : 'Speculative'} ·{' '}
                  {preset.useCase.replaceAll('_', ' ')}
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Asymmetric Split Console */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left Control & Report Column */}
        <div className="xl:col-span-4 space-y-5">
          {/* Material & Use Context Selector */}
          <div className="bg-white border border-slate-200 p-4 space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">
              Material Classification &amp; Intended Use
            </h2>
            <p className="text-xs text-slate-500">
              The screening engine checks that the selected class fits the material&rsquo;s physical envelope before
              activating tests.
            </p>
            <div className="space-y-3">
              <div>
                <label htmlFor="material-name-input" className="block text-xs font-medium text-slate-700 mb-1">
                  Material Designation
                </label>
                <input
                  id="material-name-input"
                  type="text"
                  value={materialName}
                  onChange={(e) => onChangeMaterialName(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 bg-white text-slate-900 focus:outline-none focus:border-blue-700"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="material-class-select" className="block text-xs font-medium text-slate-700 mb-1">
                    Material Family
                  </label>
                  <select
                    id="material-class-select"
                    value={materialClass}
                    onChange={(e) => onChangeMaterialClass(e.target.value as MaterialClass)}
                    className="w-full px-2.5 py-2 text-xs border border-slate-300 bg-white text-slate-900 focus:outline-none focus:border-blue-700"
                  >
                    {(Object.keys(MATERIAL_CLASS_LABELS) as MaterialClass[]).map((mc) => (
                      <option key={mc} value={mc}>
                        {MATERIAL_CLASS_LABELS[mc]}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label htmlFor="use-case-select" className="block text-xs font-medium text-slate-700 mb-1">
                    Intended Application / Use
                  </label>
                  <select
                    id="use-case-select"
                    value={useCase}
                    onChange={(e) => onChangeUseCase(e.target.value as ApplicationUseCase)}
                    className="w-full px-2.5 py-2 text-xs border border-slate-300 bg-white text-slate-900 focus:outline-none focus:border-blue-700"
                  >
                    {(Object.keys(USE_CASE_LABELS) as ApplicationUseCase[]).map((uc) => (
                      <option key={uc} value={uc}>
                        {USE_CASE_LABELS[uc]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          </div>

          {/* Source Report Upload + Textarea & AI Extractor */}
          <div className="bg-white border border-slate-200 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="report-text-input" className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                <FileText className="w-4 h-4 text-slate-500" aria-hidden="true" />
                Source Material Report
              </label>
              {(reportText.length > 0 || uploadedFiles.length > 0 || activePresetId !== null || stats.extracted > 0 || stats.assumed > 0) && (
                <button
                  type="button"
                  onClick={onClearInput}
                  className="text-xs text-slate-500 hover:text-slate-900 underline"
                >
                  Clear input
                </button>
              )}
            </div>

            <FileDropzone
              uploadedFiles={uploadedFiles}
              disabled={extracting}
              onFilesLoaded={onFilesLoaded}
              onFileRemoved={onFileRemoved}
              onFileError={onFileError}
            />

            <textarea
              id="report-text-input"
              rows={hasBinaryAttachments ? 4 : 9}
              value={reportText}
              onChange={(e) => onChangeReportText(e.target.value)}
              placeholder={
                hasBinaryAttachments
                  ? 'Optional supplemental notes or service context to combine with the attached file(s)...'
                  : 'Or paste any speculative or engineering material datasheet, paper abstract, or laboratory test summary...'
              }
              className="w-full p-3 text-xs font-mono leading-relaxed border border-slate-300 bg-slate-50/50 text-slate-800 focus:bg-white focus:outline-none focus:border-blue-700"
            />

            {extractError && (
              <div role="alert" className="p-3 bg-rose-50 border border-rose-200 text-xs text-rose-800">
                {extractError}
              </div>
            )}

            <div className="flex items-center justify-between gap-3">
              <span className="text-[11px] text-slate-500">
                AI reads files &amp; text, suggests modes &amp; quotes sources; never invents equations or fills gaps.
              </span>
              <button
                type="button"
                onClick={onExtractWithAI}
                disabled={extracting}
                className="px-4 py-2 text-xs font-medium bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                {extracting ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                    Extracting...
                  </>
                ) : (
                  <>
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    {uploadedFiles.length > 1
                      ? `Extract ${uploadedFiles.length} Files with AI`
                      : uploadedFiles.length === 1
                        ? 'Extract File with AI'
                        : 'Extract with AI'}
                  </>
                )}
              </button>
            </div>
          </div>

          <ServiceConditionsPanel
            service={service}
            serviceProvenance={serviceProvenance}
            materialClass={materialClass}
            useCase={useCase}
            onUpdateService={onUpdateService}
            onConfirmServiceFields={onConfirmServiceFields}
            onClearAssumedServiceFields={onClearAssumedServiceFields}
          />
        </div>

        {/* Right Extracted Property Ledger */}
        <div className="xl:col-span-8 bg-white border border-slate-200">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Extracted Property Ledger</h2>
              <p className="text-xs text-slate-500">
                {isUnsupportedOrMismatch
                  ? `Showing ${visibleDefs.length} extracted / reference properties (class fit blocked — no assumed ranges)`
                  : `Showing ${visibleDefs.length} properties needed by active ${USE_CASE_LABELS[useCase]} tests`}
              </p>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setShowAllProperties((v) => !v)}
                className="px-3 py-1.5 text-xs font-medium border border-slate-300 text-slate-700 hover:bg-slate-50 whitespace-nowrap"
              >
                {showAllProperties ? 'Filter to Active Tests' : `Show All ${PROPERTY_DEFINITIONS.length} Properties`}
              </button>
              <button
                type="button"
                onClick={onAdvanceToScreen}
                className="px-3 py-1.5 text-xs font-medium bg-slate-900 hover:bg-slate-800 text-white whitespace-nowrap"
              >
                Proceed to Screen →
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-mono text-slate-500">
                  <th className="py-2.5 px-2.5 font-medium">Property</th>
                  <th className="py-2.5 px-2.5 font-medium">Status</th>
                  <th className="py-2.5 px-2.5 font-medium text-right">Nominal</th>
                  <th className="py-2.5 px-2.5 font-medium text-right">Range</th>
                  <th className="py-2.5 px-2.5 font-medium text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {visibleDefs.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 px-4 text-center text-slate-500">
                      No properties extracted yet. Click <span className="font-medium text-slate-700">Extract with AI</span>{' '}
                      to pull measured values from your uploaded report, or click <span className="font-medium text-slate-700">Show All {PROPERTY_DEFINITIONS.length} Properties</span> to inspect the full property catalog.
                    </td>
                  </tr>
                )}
                {visibleDefs.map((def) => {
                  const rec = properties[def.key];
                  const isExpanded = expandedKey === def.key;
                  const isEditing = editingKey === def.key;
                  const isNeededByBattery = activeBatteryKeys.has(def.key);

                  return (
                    <React.Fragment key={def.key}>
                      <tr className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-2.5">
                          <button
                            type="button"
                            onClick={() => setExpandedKey(isExpanded ? null : def.key)}
                            className="text-left group"
                            aria-expanded={isExpanded}
                          >
                            <div className="font-medium text-slate-900 group-hover:text-blue-700 flex items-center gap-1.5">
                              <span>{def.label}</span>
                              <span className="font-mono text-slate-400">({def.symbol})</span>
                            </div>
                            <div className="text-[11px] text-slate-500 mt-0.5 truncate max-w-[240px]">
                              {rec.status === 'extracted' && rec.sourceSentence
                                ? `"${rec.sourceSentence.slice(0, 62)}${rec.sourceSentence.length > 62 ? '…' : ''}"`
                                : rec.status === 'assumed' && rec.assumptionNote
                                  ? rec.assumptionNote
                                  : isNeededByBattery
                                    ? 'Required by selected test battery — unmeasured'
                                    : 'Not reported in source text'}
                            </div>
                          </button>
                        </td>

                        <td className="py-2.5 px-2.5">
                          <PropertyStatusLabel
                            status={rec.status}
                            verified={rec.sourceVerified}
                            verificationStatus={rec.verificationStatus}
                            sourceOrigin={rec.sourceOrigin}
                          />
                        </td>

                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                          {isEditing ? (
                            <input
                              type="number"
                              step="any"
                              aria-label={`Nominal value for ${def.label}`}
                              value={editVal}
                              onChange={(e) => setEditVal(e.target.value)}
                              onKeyDown={(e) => handleEditKeyDown(e, def.key)}
                              className="w-20 px-1.5 py-1 text-right border border-blue-600 text-xs"
                            />
                          ) : rec.value !== null ? (
                            <>
                              <span className="font-medium">{formatEngineeringValue(rec.value)}</span>{' '}
                              <span className="text-[11px] text-slate-400">{def.canonicalUnit}</span>
                            </>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>

                        <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          {isEditing ? (
                            <div className="flex items-center justify-end gap-1">
                              <input
                                type="number"
                                step="any"
                                aria-label={`Min value for ${def.label}`}
                                placeholder="min"
                                value={editMin}
                                onChange={(e) => setEditMin(e.target.value)}
                                onKeyDown={(e) => handleEditKeyDown(e, def.key)}
                                className="w-16 px-1 py-1 text-right border border-slate-300 text-xs"
                              />
                              <span>–</span>
                              <input
                                type="number"
                                step="any"
                                aria-label={`Max value for ${def.label}`}
                                placeholder="max"
                                value={editMax}
                                onChange={(e) => setEditMax(e.target.value)}
                                onKeyDown={(e) => handleEditKeyDown(e, def.key)}
                                className="w-16 px-1 py-1 text-right border border-slate-300 text-xs"
                              />
                            </div>
                          ) : rec.min !== null && rec.max !== null ? (
                            `${formatEngineeringValue(rec.min)} – ${formatEngineeringValue(rec.max)}`
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>

                        <td className="py-2.5 px-2.5 text-right whitespace-nowrap">
                          {isEditing ? (
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => commitEdit(def.key)}
                                className="text-xs font-medium text-blue-700 hover:underline"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingKey(null)}
                                className="text-xs text-slate-500 hover:underline"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : rec.status === 'missing' ? (
                            isSupportedMaterialClass(materialClass) && classFit.valid ? (
                              <button
                                type="button"
                                onClick={() => onApplyAssumed(def.key)}
                                className="px-2.5 py-1 text-[11px] font-medium border border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100 whitespace-nowrap"
                                aria-label={`Apply assumed range for ${def.label}`}
                              >
                                Apply Assumed Range
                              </button>
                            ) : (
                              <span className="text-[11px] font-mono text-slate-400">
                                {isSupportedMaterialClass(materialClass) ? 'Class mismatch' : 'Unsupported class'}
                              </span>
                            )
                          ) : rec.status === 'assumed' ? (
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => startEdit(def.key)}
                                className="text-[11px] text-slate-600 hover:text-slate-900 underline"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => onResetToMissing(def.key)}
                                className="text-[11px] text-rose-700 hover:underline inline-flex items-center gap-0.5"
                                aria-label={`Clear assumed value for ${def.label}`}
                              >
                                <RotateCcw className="w-3 h-3" aria-hidden="true" />
                                Clear
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => startEdit(def.key)}
                              className="text-[11px] text-slate-500 hover:text-slate-900 underline"
                            >
                              Edit
                            </button>
                          )}
                        </td>
                      </tr>

                      {isExpanded && (
                        <tr className="bg-slate-50/80">
                          <td colSpan={5} className="px-4 py-3 text-xs border-t border-slate-100">
                            <div className="space-y-1.5">
                              <div className="text-slate-600">{def.description}</div>
                              {rec.status === 'extracted' && rec.sourceSentence && (
                                <div className="font-mono text-[11px] text-slate-800 bg-white border border-slate-200 p-2.5">
                                  <span className="text-slate-400">
                                    {rec.sourceFileName ? `Source (${rec.sourceFileName}): ` : 'Source sentence: '}
                                  </span>
                                  &ldquo;{rec.sourceSentence}&rdquo;
                                  {rec.rawValueText && (
                                    <span className="text-slate-500 ml-2">
                                      [Raw: {rec.rawValueText} {rec.rawUnit}]
                                    </span>
                                  )}
                                </div>
                              )}
                              {rec.verificationNote && (
                                <div className="font-mono text-[11px] text-amber-900 bg-amber-50 border border-amber-200 p-2">
                                  Verification note: {rec.verificationNote}
                                </div>
                              )}
                              {rec.rangeWarning && (
                                <div className="font-mono text-[11px] text-amber-900 bg-amber-50 border border-amber-200 p-2">
                                  Range advisory: {rec.rangeWarning}
                                </div>
                              )}
                              {rec.status === 'assumed' && (
                                <div className="font-mono text-[11px] text-amber-900 bg-amber-50/70 border border-amber-200 p-2.5">
                                  Explicit Assumed Range ({MATERIAL_CLASS_LABELS[materialClass]}):{' '}
                                  {rec.assumptionNote}
                                </div>
                              )}
                              {rec.status === 'missing' && (
                                <div className="space-y-1 font-mono text-[11px] text-slate-600">
                                  <div>
                                    <span className="text-slate-800 font-semibold">Recommended lab test:</span>{' '}
                                    {getRecommendedLabTest(def.key)}
                                  </div>
                                  {isSupportedMaterialClass(materialClass) && classFit.valid ? (
                                    <div>
                                      Default labeled assumption if enabled for {MATERIAL_CLASS_LABELS[materialClass]}:{' '}
                                      {formatEngineeringValue(def.defaultAssumedByClass[materialClass].value)} (
                                      {formatEngineeringValue(def.defaultAssumedByClass[materialClass].min)}–
                                      {formatEngineeringValue(def.defaultAssumedByClass[materialClass].max)}{' '}
                                      {def.canonicalUnit}) — {def.defaultAssumedByClass[materialClass].note}
                                    </div>
                                  ) : (
                                    <div>
                                      No default assumed range available while material class is unsupported or
                                      mismatched.
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
