import { useMemo } from 'react';
import { BenchmarksView } from './components/BenchmarksView';
import { StageExtract } from './components/StageExtract';
import { StageReport } from './components/StageReport';
import { StageScreen } from './components/StageScreen';
import { StageSimulate } from './components/StageSimulate';
import { formatSourceFileList } from './engine/fileUpload';
import { PROPERTY_DEFINITIONS } from './engine/types';
import { ActiveTab, useAnalysisWorkspace } from './hooks/useAnalysisWorkspace';

const NAV_ITEMS: { id: ActiveTab; label: string }[] = [
  { id: 'extract', label: '1. Extract' },
  { id: 'screen', label: '2. Screen' },
  { id: 'simulate', label: '3. Test to Failure' },
  { id: 'report', label: '4. Report' },
  { id: 'benchmarks', label: 'Benchmarks' },
];

export default function App() {
  const {
    state,
    dispatch,
    classFit,
    screening,
    simulations,
    coupledPairs,
    selectedModeId,
    handleExtractWithAI,
    handleGenerateExplanation,
  } = useAnalysisWorkspace();

  const extractedCount = useMemo(
    () => PROPERTY_DEFINITIONS.filter((d) => state.properties[d.key].status === 'extracted').length,
    [state.properties],
  );

  const handleRunBatteryCTA = () => {
    const firstActive =
      screening.find((s) => s.selection.included && s.evaluable && s.status !== 'inactive') ??
      screening.find((s) => s.selection.included) ??
      screening[0];
    if (firstActive) {
      dispatch({ type: 'SELECT_MODE', modeId: firstActive.modeId, targetTab: 'simulate' });
    } else {
      dispatch({ type: 'SET_TAB', tab: 'simulate' });
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => dispatch({ type: 'SET_TAB', tab: 'extract' })}
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700"
          >
            LimitState
          </button>

          <nav
            aria-label="Analysis stages"
            className="flex items-center gap-4 sm:gap-6 overflow-x-auto no-scrollbar"
          >
            {NAV_ITEMS.map((item) => {
              const active = state.activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => dispatch({ type: 'SET_TAB', tab: item.id })}
                  aria-current={active ? 'page' : undefined}
                  className={`py-4 text-sm font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                    active
                      ? 'border-blue-700 text-blue-800'
                      : 'border-transparent text-slate-600 hover:text-slate-900 hover:border-slate-300'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={handleRunBatteryCTA}
              className="px-4 py-2 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-1"
            >
              Run Battery
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6">
        {state.activeTab === 'extract' && (
          <StageExtract
            activePresetId={state.activePresetId}
            materialName={state.materialName}
            materialClass={state.materialClass}
            useCase={state.useCase}
            classFit={classFit}
            reportText={state.reportText}
            uploadedFiles={state.uploadedFiles}
            properties={state.properties}
            service={state.service}
            serviceProvenance={state.serviceProvenance}
            screening={screening}
            extracting={state.extracting}
            extractError={state.extractError}
            onSelectPreset={(presetId) => dispatch({ type: 'SELECT_PRESET', presetId })}
            onChangeMaterialName={(name) => dispatch({ type: 'SET_MATERIAL_NAME', name })}
            onChangeMaterialClass={(materialClass) => dispatch({ type: 'SET_MATERIAL_CLASS', materialClass })}
            onChangeUseCase={(useCase) => dispatch({ type: 'SET_USE_CASE', useCase })}
            onChangeReportText={(text) => dispatch({ type: 'SET_REPORT_TEXT', text })}
            onFilesLoaded={(files) => dispatch({ type: 'ADD_UPLOADED_FILES', files })}
            onFileRemoved={(fileId) => dispatch({ type: 'REMOVE_UPLOADED_FILE', fileId })}
            onClearInput={() => dispatch({ type: 'CLEAR_WORKSPACE_INPUT' })}
            onFileError={(error) => dispatch({ type: 'SET_EXTRACT_ERROR', error })}
            onExtractWithAI={handleExtractWithAI}
            onApplyAssumed={(key) => dispatch({ type: 'APPLY_ASSUMED', keys: [key] })}
            onResetToMissing={(key) => dispatch({ type: 'RESET_PROPERTY', key })}
            onUpdatePropertyNumeric={(key, value, min, max) =>
              dispatch({ type: 'UPDATE_PROPERTY_NUMERIC', key, value, min, max })
            }
            onUpdateService={(patch) => dispatch({ type: 'UPDATE_SERVICE', patch })}
            onConfirmServiceFields={(keys) => dispatch({ type: 'CONFIRM_SERVICE_FIELDS', keys })}
            onClearAssumedServiceFields={() => dispatch({ type: 'CLEAR_ASSUMED_SERVICE_FIELDS' })}
            onAdvanceToScreen={() => dispatch({ type: 'SET_TAB', tab: 'screen' })}
          />
        )}

        {state.activeTab === 'screen' && (
          <StageScreen
            materialName={state.materialName}
            materialClass={state.materialClass}
            useCase={state.useCase}
            classFit={classFit}
            extractedCount={extractedCount}
            screening={screening}
            hasOverrides={Object.keys(state.modeOverrides).length > 0}
            onChangeMaterialClass={(materialClass) => dispatch({ type: 'SET_MATERIAL_CLASS', materialClass })}
            onChangeUseCase={(useCase) => dispatch({ type: 'SET_USE_CASE', useCase })}
            onToggleModeOverride={(modeId, included) =>
              dispatch({ type: 'TOGGLE_MODE_OVERRIDE', modeId, included })
            }
            onResetOverrides={() => dispatch({ type: 'RESET_OVERRIDES' })}
            onApplyAssumedForKeys={(keys) => dispatch({ type: 'APPLY_ASSUMED', keys })}
            onConfirmServiceFields={(keys) => dispatch({ type: 'CONFIRM_SERVICE_FIELDS', keys })}
            onGoToExtract={() => dispatch({ type: 'SET_TAB', tab: 'extract' })}
            onInspectSimulation={(modeId) =>
              dispatch({ type: 'SELECT_MODE', modeId, targetTab: 'simulate' })
            }
          />
        )}

        {state.activeTab === 'simulate' && (
          <StageSimulate
            materialName={state.materialName}
            materialClass={state.materialClass}
            classFit={classFit}
            screening={screening}
            simulations={simulations}
            coupledPairs={coupledPairs}
            selectedModeId={selectedModeId}
            onSelectMode={(modeId) => dispatch({ type: 'SELECT_MODE', modeId })}
            onApplyAssumedForKeys={(keys) => dispatch({ type: 'APPLY_ASSUMED', keys })}
            onConfirmServiceFields={(keys) => dispatch({ type: 'CONFIRM_SERVICE_FIELDS', keys })}
            onGoToExtract={() => dispatch({ type: 'SET_TAB', tab: 'extract' })}
            onGoToReport={() => dispatch({ type: 'SET_TAB', tab: 'report' })}
          />
        )}

        {state.activeTab === 'report' && (
          <StageReport
            materialName={state.materialName}
            classification={state.classification}
            materialClass={state.materialClass}
            useCase={state.useCase}
            classFit={classFit}
            sourceFileName={formatSourceFileList(state.uploadedFiles)}
            hasReportText={state.reportText.trim().length > 0}
            service={state.service}
            serviceProvenance={state.serviceProvenance}
            properties={state.properties}
            screening={screening}
            simulations={simulations}
            coupledPairs={coupledPairs}
            narrative={state.narrative}
            explaining={state.explaining}
            explainError={state.explainError}
            onGenerateExplanation={handleGenerateExplanation}
          />
        )}

        {state.activeTab === 'benchmarks' && (
          <BenchmarksView
            onLoadBenchmarkPreset={(presetId) =>
              dispatch({ type: 'SELECT_PRESET', presetId, targetTab: 'screen' })
            }
          />
        )}
      </main>
    </div>
  );
}
