import { useCallback, useMemo, useReducer } from 'react';
import { MATERIAL_PRESETS } from '../engine/benchmarks';
import {
  applyAssumedRange,
  buildExplanationPayload,
  buildFreshServiceConditions,
  clearPropertyToMissing,
  normalizeExtractedProperties,
  RawExtractedProperty,
} from '../engine/extractor';
import { runFailureScreening } from '../engine/failureModes';
import { UploadedSourceFile } from '../engine/fileUpload';
import { runAllSimulations, runCoupledPairAnalysis } from '../engine/simulator';
import {
  ApplicationUseCase,
  createEmptyPropertyMap,
  createNeutralServiceConditions,
  FailureModeId,
  MaterialClass,
  MaterialPropertyKey,
  MaterialPropertyMap,
  ModeSuggestion,
  ReportNarrative,
  ServiceConditions,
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
  uploadedFile: UploadedSourceFile | null;
  properties: MaterialPropertyMap;
  service: ServiceConditions;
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
  | { type: 'SET_UPLOADED_FILE'; file: UploadedSourceFile | null; extractedText?: string }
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
  uploadedFile: null,
  properties: INITIAL_PRESET.properties,
  service: INITIAL_PRESET.serviceConditions,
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
        uploadedFile: null,
        properties: preset.properties,
        service: preset.serviceConditions,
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

    case 'SET_USE_CASE':
      return { ...state, useCase: action.useCase, modeOverrides: {}, narrative: null };

    case 'SET_REPORT_TEXT':
      return {
        ...state,
        reportText: action.text,
        extractError: null,
      };

    case 'SET_UPLOADED_FILE': {
      if (!action.file) {
        return {
          ...state,
          uploadedFile: null,
          extractError: null,
        };
      }
      // Full clean-slate reset on any new file upload so no properties, class,
      // suggestions, or service conditions (e.g. 1720 K / oxidizing atmosphere)
      // carry over from the previous material.
      return {
        ...state,
        activePresetId: null,
        classification: 'speculative_report',
        materialName: deriveMaterialNameFromFile(action.file.name),
        materialClass: 'unsupported',
        useCase: 'general_mechanical',
        uploadedFile: action.file,
        reportText: action.extractedText !== undefined ? action.extractedText : '',
        properties: createEmptyPropertyMap(),
        service: createNeutralServiceConditions(),
        aiSuggestions: [],
        modeOverrides: {},
        extractError: null,
        explainError: null,
        narrative: null,
      };
    }

    case 'SET_EXTRACT_ERROR':
      return { ...state, extractError: action.error };

    case 'SET_EXTRACTING':
      return { ...state, extracting: action.extracting };

    case 'APPLY_EXTRACTION_RESULT': {
      const resolvedClass: MaterialClass = action.materialClass ?? 'unsupported';
      const resolvedUseCase: ApplicationUseCase = action.useCase ?? 'general_mechanical';
      return {
        ...state,
        activePresetId: null,
        classification: 'speculative_report',
        materialName: action.materialName?.trim() || state.materialName || 'Extracted Material',
        materialClass: resolvedClass,
        useCase: resolvedUseCase,
        properties: action.properties,
        aiSuggestions: action.suggestedModes ?? [],
        // Always start from clean neutral service defaults for the newly extracted material
        service: buildFreshServiceConditions(resolvedUseCase, action.suggestedServiceConditions),
        reportText:
          state.reportText.trim().length === 0 && action.documentExcerpt
            ? action.documentExcerpt
            : state.reportText,
        modeOverrides: {},
        narrative: null,
        explainError: null,
        extractError: null,
      };
    }

    case 'APPLY_ASSUMED': {
      let nextProps = state.properties;
      for (const k of action.keys) {
        nextProps = applyAssumedRange(nextProps, k, state.materialClass);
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
      return {
        ...state,
        properties: {
          ...state.properties,
          [action.key]: {
            ...current,
            status: current.status === 'missing' ? 'assumed' : current.status,
            value: action.value,
            min: action.min,
            max: action.max,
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

    case 'UPDATE_SERVICE':
      return { ...state, service: { ...state.service, ...action.patch }, narrative: null };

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

export function useAnalysisWorkspace() {
  const [state, dispatch] = useReducer(workspaceReducer, INITIAL_STATE);

  // Deterministic physics pipeline (synchronized automatically with current material & service inputs)
  const screening = useMemo(
    () =>
      runFailureScreening(state.properties, state.service, {
        materialClass: state.materialClass,
        useCase: state.useCase,
        aiSuggestions: state.aiSuggestions,
        userOverrides: state.modeOverrides,
      }),
    [state.properties, state.service, state.materialClass, state.useCase, state.aiSuggestions, state.modeOverrides],
  );

  const simulations = useMemo(
    () => runAllSimulations(state.properties, state.service, screening, 1000),
    [state.properties, state.service, screening],
  );

  const coupledPairs = useMemo(
    () => runCoupledPairAnalysis(state.properties, state.service, screening),
    [state.properties, state.service, screening],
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
    const binaryAttachment =
      state.uploadedFile && state.uploadedFile.kind !== 'text' && state.uploadedFile.dataBase64
        ? {
            name: state.uploadedFile.name,
            mimeType: state.uploadedFile.mimeType,
            dataBase64: state.uploadedFile.dataBase64,
          }
        : null;

    if (!binaryAttachment && trimmed.length < 25) {
      dispatch({
        type: 'SET_EXTRACT_ERROR',
        error:
          'Upload a datasheet file (PDF, image, or text) or paste at least 25 characters of report text before running AI extraction.',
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
          attachment: binaryAttachment,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || `Extraction failed (HTTP ${res.status}).`);
      }

      // Only pass actual user-supplied text (never the AI's own documentExcerpt) so binary PDF/image
      // extractions cannot self-verify hallucinated sentences.
      const normalized = normalizeExtractedProperties(
        (data.extractedProperties ?? []) as RawExtractedProperty[],
        binaryAttachment ? '' : trimmed,
        {
          sourceFileName: state.uploadedFile?.name ?? data.sourceFileName ?? null,
          isBinaryAttachment: Boolean(binaryAttachment),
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
  }, [state.reportText, state.uploadedFile]);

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
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || `Explanation request failed (HTTP ${res.status}).`);
      }
      dispatch({ type: 'SET_NARRATIVE', narrative: data as ReportNarrative });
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
    state.properties,
    screening,
    simulations,
    coupledPairs,
  ]);

  return {
    state,
    dispatch,
    screening,
    simulations,
    coupledPairs,
    selectedModeId: resolvedSelectedModeId,
    handleExtractWithAI,
    handleGenerateExplanation,
  };
}
