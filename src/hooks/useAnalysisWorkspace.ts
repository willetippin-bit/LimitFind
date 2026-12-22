import { useCallback, useMemo, useReducer, useRef } from 'react';
import { MATERIAL_PRESETS } from '../engine/benchmarks';
import {
  applyAssumedImpactConditions,
  applyAssumedRange,
  buildExplanationPayload,
  buildFreshServiceConditions,
  clearPropertyToMissing,
  normalizeExtractedProperties,
  RawExtractedProperty,
  verifyValueInSentence,
} from '../engine/extractor';
import { runFailureScreening } from '../engine/failureModes';
import {
  combineUploadedTextFiles,
  formatSourceFileList,
  UploadedSourceFile,
} from '../engine/fileUpload';
import { runAllSimulations, runCoupledPairAnalysis } from '../engine/simulator';
import { validateMaterialClassFit } from '../engine/testSelector';
import {
  ApplicationUseCase,
  ClassFitResult,
  CoupledPairResult,
  createConfirmedServiceProvenance,
  createEmptyPropertyMap,
  createEmptyServiceProvenance,
  createNeutralServiceConditions,
  FailureModeId,
  FailureSimulationResult,
  MaterialClass,
  MaterialPropertyKey,
  MaterialPropertyMap,
  ModeSuggestion,
  PROPERTY_DEF_MAP,
  ReportNarrative,
  ServiceConditions,
  ServiceFieldKey,
  ServiceProvenanceMap,
} from '../engine/types';

export type ActiveTab = 'extract' | 'screen' | 'simulate' | 'report' | 'benchmarks';

export interface WorkspaceState {
  activeTab: ActiveTab;
  activePresetId: string | null;
  materialName: string;
  classification: 'handbook_benchmark' | 'speculative_report';
  materialClass: MaterialClass;
  useCase: ApplicationUseCase;
  reportText: string;
  reportTextFromAiExcerpt: boolean;
  uploadedFiles: UploadedSourceFile[];
  properties: MaterialPropertyMap;
  service: ServiceConditions;
  serviceProvenance: ServiceProvenanceMap;
  aiSuggestions: ModeSuggestion[];
  modeOverrides: Partial<Record<FailureModeId, boolean>>;
  selectedModeId: FailureModeId;
  extracting: boolean;
  extractError: string | null;
  narrative: ReportNarrative | null;
  explaining: boolean;
  explainError: string | null;
}

export type WorkspaceAction =
  | { type: 'SET_TAB'; tab: ActiveTab }
  | { type: 'SELECT_PRESET'; presetId: string; targetTab?: ActiveTab }
  | { type: 'SET_MATERIAL_NAME'; name: string }
  | { type: 'SET_MATERIAL_CLASS'; materialClass: MaterialClass }
  | { type: 'SET_USE_CASE'; useCase: ApplicationUseCase }
  | { type: 'SET_REPORT_TEXT'; text: string }
  | { type: 'ADD_UPLOADED_FILES'; files: UploadedSourceFile[] }
  | { type: 'REMOVE_UPLOADED_FILE'; fileId: string }
  | { type: 'CLEAR_WORKSPACE_INPUT' }
  | { type: 'SET_EXTRACT_ERROR'; error: string | null }
  | { type: 'SET_EXTRACTING'; extracting: boolean }
  | {
      type: 'APPLY_EXTRACTION_RESULT';
      materialName?: string;
      materialClass?: MaterialClass;
      useCase?: ApplicationUseCase;
      properties: MaterialPropertyMap;
      suggestedModes?: ModeSuggestion[];
      suggestedServiceConditions?: unknown;
      documentExcerpt?: string;
    }
  | { type: 'APPLY_ASSUMED'; keys: MaterialPropertyKey[] }
  | { type: 'RESET_PROPERTY'; key: MaterialPropertyKey }
  | { type: 'UPDATE_PROPERTY_NUMERIC'; key: MaterialPropertyKey; value: number; min: number | null; max: number | null }
  | { type: 'UPDATE_SERVICE'; patch: Partial<ServiceConditions> }
  | { type: 'CONFIRM_SERVICE_FIELDS'; keys: ServiceFieldKey[] }
  | { type: 'CLEAR_ASSUMED_SERVICE_FIELDS' }
  | { type: 'TOGGLE_MODE_OVERRIDE'; modeId: FailureModeId; included: boolean }
  | { type: 'RESET_OVERRIDES' }
  | { type: 'SELECT_MODE'; modeId: FailureModeId; targetTab?: ActiveTab }
  | { type: 'SET_EXPLAINING'; explaining: boolean }
  | { type: 'SET_EXPLAIN_ERROR'; error: string | null }
  | { type: 'SET_NARRATIVE'; narrative: ReportNarrative | null };

function deriveMaterialNameFromFile(fileName: string): string {
  const withoutExt = fileName.replace(/\.[^.]+$/, '');
  const cleaned = withoutExt.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned || 'Uploaded Material';
}

const INITIAL_PRESET = MATERIAL_PRESETS[0];

export const INITIAL_STATE: WorkspaceState = {
  activeTab: 'extract',
  activePresetId: INITIAL_PRESET.id,
  materialName: INITIAL_PRESET.name,
  classification: INITIAL_PRESET.classification,
  materialClass: INITIAL_PRESET.materialClass,
  useCase: INITIAL_PRESET.useCase,
  reportText: INITIAL_PRESET.reportText,
  reportTextFromAiExcerpt: false,
  uploadedFiles: [],
  properties: INITIAL_PRESET.properties,
  service: INITIAL_PRESET.serviceConditions,
  serviceProvenance: createConfirmedServiceProvenance(INITIAL_PRESET.serviceConditions),
  aiSuggestions: INITIAL_PRESET.aiSuggestions,
  modeOverrides: {},
  selectedModeId: 'thermal_shock',
  extracting: false,
  extractError: null,
  narrative: null,
  explaining: false,
  explainError: null,
};

export function workspaceReducer(state: WorkspaceState, action: WorkspaceAction): WorkspaceState {
  switch (action.type) {
    case 'SET_TAB':
      return { ...state, activeTab: action.tab };

    case 'SELECT_PRESET': {
      const preset = MATERIAL_PRESETS.find((p) => p.id === action.presetId);
      if (!preset) return state;
      return {
        ...state,
        activeTab: action.targetTab ?? state.activeTab,
        activePresetId: preset.id,
        materialName: preset.name,
        classification: preset.classification,
        materialClass: preset.materialClass,
        useCase: preset.useCase,
        reportText: preset.reportText,
        reportTextFromAiExcerpt: false,
        uploadedFiles: [],
        properties: preset.properties,
        service: preset.serviceConditions,
        serviceProvenance: createConfirmedServiceProvenance(preset.serviceConditions),
        aiSuggestions: preset.aiSuggestions,
        modeOverrides: {},
        extractError: null,
        explainError: null,
        narrative: null,
      };
    }

    case 'SET_MATERIAL_NAME':
      return { ...state, materialName: action.name };

    case 'SET_MATERIAL_CLASS':
      return { ...state, materialClass: action.materialClass, modeOverrides: {}, narrative: null };

    case 'SET_USE_CASE': {
      if (action.useCase === 'impact_protection') {
        const { service, provenance } = applyAssumedImpactConditions(state.service, state.serviceProvenance);
        return {
          ...state,
          useCase: action.useCase,
          service,
          serviceProvenance: provenance,
          modeOverrides: {},
          narrative: null,
        };
      }
      return { ...state, useCase: action.useCase, modeOverrides: {}, narrative: null };
    }

    case 'SET_REPORT_TEXT':
      return {
        ...state,
        reportText: action.text,
        reportTextFromAiExcerpt: false,
        extractError: null,
      };

    case 'ADD_UPLOADED_FILES': {
      if (action.files.length === 0) return state;

      // Full clean-slate reset when uploading onto a preset or empty workspace so nothing carries over
      // from a previous material (blank service fields, empty properties, unsupported class until extracted).
      if (state.uploadedFiles.length === 0) {
        const deduped: UploadedSourceFile[] = [];
        for (const f of action.files) {
          const existingIdx = deduped.findIndex((x) => x.name.toLowerCase() === f.name.toLowerCase());
          if (existingIdx >= 0) deduped[existingIdx] = f;
          else deduped.push(f);
        }
        return {
          ...state,
          activePresetId: null,
          classification: 'speculative_report',
          materialName: deriveMaterialNameFromFile(deduped[0].name),
          materialClass: 'unsupported',
          useCase: 'general_mechanical',
          uploadedFiles: deduped,
          reportText: combineUploadedTextFiles(deduped),
          reportTextFromAiExcerpt: false,
          properties: createEmptyPropertyMap(),
          service: createNeutralServiceConditions(),
          serviceProvenance: createEmptyServiceProvenance(),
          aiSuggestions: [],
          modeOverrides: {},
          extractError: null,
          explainError: null,
          narrative: null,
        };
      }

      // Appending additional files to an active multi-file upload batch
      const nextFiles = [...state.uploadedFiles];
      for (const f of action.files) {
        const existingIdx = nextFiles.findIndex((x) => x.name.toLowerCase() === f.name.toLowerCase());
        if (existingIdx >= 0) nextFiles[existingIdx] = f;
        else nextFiles.push(f);
      }

      const prevHadTextFiles = state.uploadedFiles.some((f) => f.kind === 'text');
      const incomingHasTextFiles = action.files.some((f) => f.kind === 'text');
      let nextReportText = state.reportText;
      let nextFromAiExcerpt = state.reportTextFromAiExcerpt;
      if (incomingHasTextFiles) {
        const combinedText = combineUploadedTextFiles(nextFiles);
        const manualNotes = !prevHadTextFiles && !state.reportTextFromAiExcerpt ? state.reportText.trim() : '';
        nextReportText = manualNotes ? `${combinedText}\n\n${manualNotes}` : combinedText;
        nextFromAiExcerpt = false;
      }

      return {
        ...state,
        uploadedFiles: nextFiles,
        reportText: nextReportText,
        reportTextFromAiExcerpt: nextFromAiExcerpt,
        extractError: null,
        explainError: null,
        narrative: null,
      };
    }

    case 'REMOVE_UPLOADED_FILE': {
      const removed = state.uploadedFiles.find((f) => f.id === action.fileId);
      if (!removed) return state;
      const nextFiles = state.uploadedFiles.filter((f) => f.id !== action.fileId);
      const nextReportText =
        removed.kind === 'text' ? combineUploadedTextFiles(nextFiles) : state.reportText;
      return {
        ...state,
        uploadedFiles: nextFiles,
        reportText: nextReportText,
        reportTextFromAiExcerpt: removed.kind === 'text' ? false : state.reportTextFromAiExcerpt,
        extractError: null,
      };
    }

    case 'CLEAR_WORKSPACE_INPUT':
      return {
        ...state,
        activePresetId: null,
        classification: 'speculative_report',
        materialName: '',
        materialClass: 'unsupported',
        useCase: 'general_mechanical',
        uploadedFiles: [],
        reportText: '',
        reportTextFromAiExcerpt: false,
        properties: createEmptyPropertyMap(),
        service: createNeutralServiceConditions(),
        serviceProvenance: createEmptyServiceProvenance(),
        aiSuggestions: [],
        modeOverrides: {},
        extractError: null,
        explainError: null,
        narrative: null,
      };

    case 'SET_EXTRACT_ERROR':
      return { ...state, extractError: action.error };

    case 'SET_EXTRACTING':
      return { ...state, extracting: action.extracting };

    case 'APPLY_EXTRACTION_RESULT': {
      const candidateClass: MaterialClass = action.materialClass ?? 'unsupported';
      const resolvedUseCase: ApplicationUseCase = action.useCase ?? 'general_mechanical';
      const resolvedName = action.materialName?.trim() || state.materialName || 'Extracted Material';
      const usedAiExcerpt = state.reportText.trim().length === 0 && Boolean(action.documentExcerpt);
      const nextReportText = usedAiExcerpt ? (action.documentExcerpt ?? '') : state.reportText;

      // Enforce physical class fit check (catches aerogels/porous ceramics mistakenly tagged ceramic_composite)
      const fit = validateMaterialClassFit(candidateClass, resolvedName, nextReportText, action.properties);
      const resolvedClass: MaterialClass = fit.valid ? candidateClass : 'unsupported';

      const freshSvc = buildFreshServiceConditions(resolvedUseCase, action.suggestedServiceConditions);

      return {
        ...state,
        activePresetId: null,
        classification: 'speculative_report',
        materialName: resolvedName,
        materialClass: resolvedClass,
        useCase: resolvedUseCase,
        properties: action.properties,
        aiSuggestions: action.suggestedModes ?? [],
        service: freshSvc.service,
        serviceProvenance: freshSvc.provenance,
        reportText: nextReportText,
        reportTextFromAiExcerpt: usedAiExcerpt ? true : state.reportTextFromAiExcerpt,
        modeOverrides: {},
        narrative: null,
        explainError: null,
        extractError: null,
      };
    }

    case 'APPLY_ASSUMED': {
      const classFit = validateMaterialClassFit(
        state.materialClass,
        state.materialName,
        state.reportText,
        state.properties,
      );
      if (!classFit.valid) return state;
      let nextProps = state.properties;
      for (const k of action.keys) {
        nextProps = applyAssumedRange(nextProps, k, state.materialClass, classFit);
      }
      return { ...state, properties: nextProps, narrative: null };
    }

    case 'RESET_PROPERTY':
      return {
        ...state,
        properties: clearPropertyToMissing(state.properties, action.key),
        narrative: null,
      };

    case 'UPDATE_PROPERTY_NUMERIC': {
      const current = state.properties[action.key];
      let nextMin = action.min;
      let nextMax = action.max;
      if (nextMin !== null && nextMax !== null && nextMin > nextMax) {
        [nextMin, nextMax] = [nextMax, nextMin];
      }
      if (nextMin !== null && action.value < nextMin) nextMin = action.value;
      if (nextMax !== null && action.value > nextMax) nextMax = action.value;

      const valueChanged = current.value !== action.value;
      const def = PROPERTY_DEF_MAP[action.key];
      let nextSourceVerified = current.sourceVerified;
      let nextVerificationStatus = current.verificationStatus;
      let nextVerificationNote = current.verificationNote;

      if (current.status === 'extracted' && valueChanged) {
        const stillMatchesQuote =
          current.sourceVerified &&
          verifyValueInSentence(action.key, action.value, def.canonicalUnit, current.sourceSentence);
        if (!stillMatchesQuote) {
          nextSourceVerified = false;
          nextVerificationStatus = 'unverified';
          nextVerificationNote = 'Value manually edited from extracted source quote.';
        }
      }

      return {
        ...state,
        properties: {
          ...state.properties,
          [action.key]: {
            ...current,
            status: current.status === 'missing' ? 'assumed' : current.status,
            value: action.value,
            min: nextMin,
            max: nextMax,
            sourceVerified: nextSourceVerified,
            verificationStatus: nextVerificationStatus,
            verificationNote: nextVerificationNote,
            rangeWarning: null,
            assumptionNote:
              current.status === 'missing'
                ? 'Manually entered engineering estimate'
                : current.assumptionNote,
          },
        },
        narrative: null,
      };
    }

    case 'UPDATE_SERVICE': {
      const nextService: ServiceConditions = { ...state.service, ...action.patch };
      const nextProv: ServiceProvenanceMap = { ...state.serviceProvenance };
      for (const key of Object.keys(action.patch) as ServiceFieldKey[]) {
        const val = nextService[key];
        nextProv[key] = val === null || val === undefined ? 'missing' : 'confirmed';
      }
      return {
        ...state,
        service: nextService,
        serviceProvenance: nextProv,
        narrative: null,
      };
    }

    case 'CONFIRM_SERVICE_FIELDS': {
      const nextProv: ServiceProvenanceMap = { ...state.serviceProvenance };
      for (const key of action.keys) {
        if (state.service[key] !== null && state.service[key] !== undefined) {
          nextProv[key] = 'confirmed';
        }
      }
      return { ...state, serviceProvenance: nextProv, narrative: null };
    }

    case 'CLEAR_ASSUMED_SERVICE_FIELDS': {
      const nextService: ServiceConditions = { ...state.service };
      const nextProv: ServiceProvenanceMap = { ...state.serviceProvenance };
      for (const key of Object.keys(nextProv) as ServiceFieldKey[]) {
        if (nextProv[key] === 'assumed') {
          (nextService as unknown as Record<string, number | boolean | null>)[key] = null;
          nextProv[key] = 'missing';
        }
      }
      return { ...state, service: nextService, serviceProvenance: nextProv, narrative: null };
    }

    case 'TOGGLE_MODE_OVERRIDE':
      return {
        ...state,
        modeOverrides: { ...state.modeOverrides, [action.modeId]: action.included },
        narrative: null,
      };

    case 'RESET_OVERRIDES':
      return { ...state, modeOverrides: {}, narrative: null };

    case 'SELECT_MODE':
      return {
        ...state,
        selectedModeId: action.modeId,
        activeTab: action.targetTab ?? state.activeTab,
      };

    case 'SET_EXPLAINING':
      return { ...state, explaining: action.explaining };

    case 'SET_EXPLAIN_ERROR':
      return { ...state, explainError: action.error };

    case 'SET_NARRATIVE':
      return { ...state, narrative: action.narrative };
  }
}

const EMPTY_SIMULATIONS = {} as Record<FailureModeId, FailureSimulationResult>;
const EMPTY_COUPLED_PAIRS: CoupledPairResult[] = [];

async function parseJsonResponse(res: Response, fallbackLabel: string): Promise<Record<string, unknown>> {
  const raw = await res.text();
  let data: Record<string, unknown> | null = null;
  if (raw.trim().length > 0) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        data = parsed as Record<string, unknown>;
      }
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const serverMsg = typeof data?.error === 'string' ? data.error : null;
    throw new Error(serverMsg || `${fallbackLabel} (HTTP ${res.status}).`);
  }
  if (!data) {
    throw new Error(`${fallbackLabel}: server returned an unexpected non-JSON response.`);
  }
  return data;
}

export function useAnalysisWorkspace() {
  const [state, dispatch] = useReducer(workspaceReducer, INITIAL_STATE);

  // Material-class physical fit validation with structural referential stability
  // so typing in reportText / materialName never invalidates downstream physics memos.
  const prevClassFitRef = useRef<ClassFitResult | null>(null);
  const classFit = useMemo(() => {
    const next = validateMaterialClassFit(
      state.materialClass,
      state.materialName,
      state.reportText,
      state.properties,
    );
    const prev = prevClassFitRef.current;
    if (
      prev &&
      prev.valid === next.valid &&
      prev.reason === next.reason &&
      prev.detectedUnsupportedTerm === next.detectedUnsupportedTerm &&
      prev.mismatchField === next.mismatchField
    ) {
      return prev;
    }
    prevClassFitRef.current = next;
    return next;
  }, [state.materialClass, state.materialName, state.reportText, state.properties]);

  // Deterministic screening (fast, runs across all stages)
  const screening = useMemo(
    () =>
      runFailureScreening(state.properties, state.service, {
        materialClass: state.materialClass,
        useCase: state.useCase,
        aiSuggestions: state.aiSuggestions,
        userOverrides: state.modeOverrides,
        serviceProvenance: state.serviceProvenance,
        classFit,
      }),
    [
      state.properties,
      state.service,
      state.materialClass,
      state.useCase,
      state.aiSuggestions,
      state.modeOverrides,
      state.serviceProvenance,
      classFit,
    ],
  );

  // Lazy Monte Carlo & coupled envelopes: only compute when Stage 3 (Simulate) or Stage 4 (Report) is active,
  // avoiding 15,000 unnecessary trials per edit while working in Stage 1, Stage 2, or Benchmarks.
  const needsSimulation = state.activeTab === 'simulate' || state.activeTab === 'report';

  const simulations = useMemo(
    () =>
      needsSimulation
        ? runAllSimulations(state.properties, state.service, screening, 1000, state.serviceProvenance)
        : EMPTY_SIMULATIONS,
    [needsSimulation, state.properties, state.service, screening, state.serviceProvenance],
  );

  const coupledPairs = useMemo(
    () =>
      needsSimulation
        ? runCoupledPairAnalysis(state.properties, state.service, screening, state.serviceProvenance)
        : EMPTY_COUPLED_PAIRS,
    [needsSimulation, state.properties, state.service, screening, state.serviceProvenance],
  );

  // Keep selectedModeId always resolved to a valid active mode without extra state churn
  const resolvedSelectedModeId = useMemo(() => {
    const active = screening.filter((s) => s.selection.included);
    if (active.some((s) => s.modeId === state.selectedModeId)) {
      return state.selectedModeId;
    }
    return (active.find((s) => s.evaluable) ?? active[0] ?? screening[0]).modeId;
  }, [screening, state.selectedModeId]);

  const handleExtractWithAI = useCallback(async () => {
    const trimmed = state.reportText.trim();
    const binaryAttachments = state.uploadedFiles
      .filter((f) => f.kind !== 'text' && Boolean(f.dataBase64))
      .map((f) => ({
        name: f.name,
        mimeType: f.mimeType,
        dataBase64: f.dataBase64!,
      }));
    const binaryFileNames = binaryAttachments.map((a) => a.name);
    const textFileNames = state.uploadedFiles.filter((f) => f.kind === 'text').map((f) => f.name);

    if (binaryAttachments.length === 0 && trimmed.length < 25) {
      dispatch({
        type: 'SET_EXTRACT_ERROR',
        error:
          'Upload one or more datasheet files (PDF, image, or text) or paste at least 25 characters of report text before running AI extraction.',
      });
      return;
    }

    dispatch({ type: 'SET_EXTRACTING', extracting: true });
    dispatch({ type: 'SET_EXTRACT_ERROR', error: null });

    try {
      const res = await fetch('/api/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reportText: trimmed,
          attachments: binaryAttachments,
        }),
      });
      const data = await parseJsonResponse(res, 'Extraction failed');

      // Only pass actual user-supplied text (never an AI-generated documentExcerpt) so binary PDF/image
      // extractions cannot self-verify hallucinated sentences, while text files in a mixed batch still verify.
      const verifiableText = state.reportTextFromAiExcerpt ? '' : trimmed;
      const normalized = normalizeExtractedProperties(
        (data.extractedProperties ?? []) as RawExtractedProperty[],
        verifiableText,
        {
          sourceFileName:
            formatSourceFileList(state.uploadedFiles) ??
            (typeof data.sourceFileName === 'string' ? data.sourceFileName : null),
          isBinaryAttachment: binaryAttachments.length > 0 && verifiableText.length === 0,
          binaryFileNames,
          textFileNames,
        },
      );

      dispatch({
        type: 'APPLY_EXTRACTION_RESULT',
        materialName: typeof data.materialName === 'string' ? data.materialName : undefined,
        materialClass: data.materialClass as MaterialClass | undefined,
        useCase: data.useCase as ApplicationUseCase | undefined,
        properties: normalized,
        suggestedModes: Array.isArray(data.suggestedModes)
          ? (data.suggestedModes as ModeSuggestion[])
          : undefined,
        suggestedServiceConditions: data.suggestedServiceConditions,
        documentExcerpt: typeof data.documentExcerpt === 'string' ? data.documentExcerpt : undefined,
      });
    } catch (err) {
      dispatch({
        type: 'SET_EXTRACT_ERROR',
        error: err instanceof Error ? err.message : 'Unable to extract properties.',
      });
    } finally {
      dispatch({ type: 'SET_EXTRACTING', extracting: false });
    }
  }, [state.reportText, state.reportTextFromAiExcerpt, state.uploadedFiles]);

  const handleGenerateExplanation = useCallback(async () => {
    dispatch({ type: 'SET_EXPLAINING', explaining: true });
    dispatch({ type: 'SET_EXPLAIN_ERROR', error: null });

    try {
      const payload = buildExplanationPayload({
        materialName: state.materialName,
        classification: state.classification,
        materialClass: state.materialClass,
        useCase: state.useCase,
        service: state.service,
        serviceProvenance: state.serviceProvenance,
        classFit,
        sourceFileName: formatSourceFileList(state.uploadedFiles),
        hasReportText: state.reportText.trim().length > 0,
        properties: state.properties,
        screening,
        simulations,
        coupledPairs,
      });

      const res = await fetch('/api/explain-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await parseJsonResponse(res, 'Explanation request failed');
      dispatch({ type: 'SET_NARRATIVE', narrative: data as unknown as ReportNarrative });
    } catch (err) {
      dispatch({
        type: 'SET_EXPLAIN_ERROR',
        error: err instanceof Error ? err.message : 'Unable to generate explanation.',
      });
    } finally {
      dispatch({ type: 'SET_EXPLAINING', explaining: false });
    }
  }, [
    state.materialName,
    state.classification,
    state.materialClass,
    state.useCase,
    state.service,
    state.serviceProvenance,
    state.uploadedFiles,
    state.reportText,
    classFit,
    state.properties,
    screening,
    simulations,
    coupledPairs,
  ]);

  return {
    state,
    dispatch,
    classFit,
    screening,
    simulations,
    coupledPairs,
    selectedModeId: resolvedSelectedModeId,
    handleExtractWithAI,
    handleGenerateExplanation,
  };
}
