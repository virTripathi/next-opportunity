import React, { useState, useEffect } from 'react';
import {
  AlertTriangle,
  BookmarkCheck,
  CheckCircle,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import type {
  AiSuggestedFieldResult,
  AutofillProposalItem,
  FillFieldInstruction,
  PendingSubmittedAnswerCandidate,
  ScannedFieldOption,
} from '@next-opportunity/shared-types';
import type { TabAutofillState } from '../background';
import { SearchableOptionInput } from './SearchableOptionInput';

interface AutofillPanelProps {
  tabId: number | null;
  user: { id: string; email: string } | null;
  autofillState: TabAutofillState | undefined;
  scanning: boolean;
  error: string | null;
  onScanAutofill: (options?: { manualOverride?: boolean; refreshProfile?: boolean }) => void;
  onRequireSignIn: () => void;
  onToast: (msg: string) => void;
}

export function isProposalReady(item: AutofillProposalItem): boolean {
  return (
    item.confidenceTier !== 'BLOCKED' &&
    (item.proposedValue.trim().length > 0 || item.proposedChecked !== undefined)
  );
}

export const AutofillPanel: React.FC<AutofillPanelProps> = ({
  tabId,
  user,
  autofillState,
  scanning,
  error,
  onScanAutofill,
  onRequireSignIn,
  onToast,
}) => {
  const [draftProposals, setDraftProposals] = useState<AutofillProposalItem[]>([]);
  const [filling, setFilling] = useState(false);
  const [aiDrafting, setAiDrafting] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [savingAnswers, setSavingAnswers] = useState(false);
  const [pendingDrafts, setPendingDrafts] = useState<PendingSubmittedAnswerCandidate[]>([]);
  const [loadingOptionsKeys, setLoadingOptionsKeys] = useState<Record<string, boolean>>({});
  const [loadedOptionsKeys, setLoadedOptionsKeys] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setDraftProposals(autofillState?.proposals || []);
    setAiError(null);
  }, [autofillState?.scannedAt]);

  useEffect(() => {
    setLoadingOptionsKeys({});
    setLoadedOptionsKeys({});
  }, [autofillState?.scannedAt]);

  useEffect(() => {
    setPendingDrafts(autofillState?.pendingSaveAnswers?.answers || []);
  }, [autofillState?.pendingSaveAnswers]);

  const gate = autofillState?.gate;
  const lastReport = autofillState?.lastReport;
  const canUndo = Boolean(autofillState?.canUndo);
  const pendingMeta = autofillState?.pendingSaveAnswers;

  const readyCount = draftProposals.filter(isProposalReady).length;
  const unresolvedFields = draftProposals.filter(
    (p) =>
      p.confidenceTier !== 'BLOCKED' &&
      p.controlKind !== 'file' &&
      p.proposedValue.trim().length === 0 &&
      p.proposedChecked === undefined,
  );
  const needsInputCount = draftProposals.filter(
    (p) =>
      p.confidenceTier !== 'BLOCKED' &&
      p.proposedValue.trim().length === 0 &&
      p.proposedChecked === undefined,
  ).length;
  const blockedCount = draftProposals.filter((p) => p.confidenceTier === 'BLOCKED').length;

  const updateProposalValue = (fieldKey: string, value: string) => {
    setDraftProposals((prev) =>
      prev.map((item) =>
        item.fieldKey === fieldKey
          ? {
              ...item,
              proposedValue: value,
              suggestionOrigin:
                value.trim().length > 0 && item.suggestionOrigin !== 'ai_draft'
                  ? 'user'
                  : item.suggestionOrigin,
              selectedForFill: value.trim().length > 0 && item.confidenceTier !== 'BLOCKED',
            }
          : item,
      ),
    );
  };

  const requestFieldOptions = (item: AutofillProposalItem) => {
    if (!tabId || typeof chrome === 'undefined' || !chrome.runtime) return;
    if (loadingOptionsKeys[item.fieldKey]) return;

    setLoadingOptionsKeys((prev) => ({ ...prev, [item.fieldKey]: true }));
    chrome.runtime.sendMessage(
      {
        type: 'LOAD_TAB_FIELD_OPTIONS',
        tabId,
        frameId: item.frameId,
        fieldKey: item.fieldKey,
      },
      (res) => {
        const runtimeErr = chrome.runtime.lastError?.message;
        setLoadingOptionsKeys((prev) => ({ ...prev, [item.fieldKey]: false }));
        setLoadedOptionsKeys((prev) => ({ ...prev, [item.fieldKey]: true }));

        if (!runtimeErr && res?.success && Array.isArray(res.data?.options)) {
          const loaded: ScannedFieldOption[] = res.data.options;
          setDraftProposals((prev) =>
            prev.map((p) => (p.fieldKey === item.fieldKey ? { ...p, options: loaded } : p)),
          );
        } else if (runtimeErr || res?.error) {
          onToast(runtimeErr || res.error || 'Could not load dropdown options');
        }
      },
    );
  };

  const handleDraftWithAi = () => {
    if (!tabId || typeof chrome === 'undefined' || !chrome.runtime) return;
    if (unresolvedFields.length === 0) return;

    const selectedResumeId = draftProposals.find(
      (p) => p.canonicalSlot === 'resumeFile',
    )?.proposedValue;
    setAiDrafting(true);
    setAiError(null);

    chrome.runtime.sendMessage(
      {
        type: 'SUGGEST_TAB_AUTOFILL_AI',
        tabId,
        resumeId: selectedResumeId || undefined,
        fields: unresolvedFields.map((f) => ({
          fieldKey: f.fieldKey,
          label: f.label,
          sectionTitle: f.sectionTitle,
          controlKind: f.controlKind,
          required: f.required,
          options: f.options,
        })),
      },
      (res) => {
        const runtimeErr = chrome.runtime.lastError?.message;
        setAiDrafting(false);

        if (runtimeErr || !res?.success || !res.data) {
          const errMsg = runtimeErr || res?.error || 'Failed to generate AI field suggestions';
          setAiError(errMsg);
          onToast(errMsg);
          return;
        }

        const suggestions: AiSuggestedFieldResult[] = res.data.suggestions || [];
        const suggestionMap = new Map(suggestions.map((s) => [s.fieldKey, s]));
        let answeredCount = 0;

        setDraftProposals((prev) =>
          prev.map((item) => {
            const sug = suggestionMap.get(item.fieldKey);
            if (!sug || sug.status !== 'answered' || !sug.value.trim()) {
              return item;
            }
            if (item.proposedValue.trim().length > 0) {
              return item;
            }
            answeredCount += 1;
            return {
              ...item,
              proposedValue: sug.value,
              confidenceTier: sug.confidence,
              sourceLabel: sug.confidence === 'HIGH' ? 'AI Suggestion (CV)' : 'AI Draft — Review',
              suggestionOrigin: 'ai_draft',
              aiReason: sug.reason,
              selectedForFill: true,
            };
          }),
        );

        if (answeredCount > 0) {
          onToast(
            `AI drafted ${answeredCount} field(s) using CV & preferences (${res.data.provider})`,
          );
        } else {
          onToast('AI found no additional profile facts to fill remaining fields.');
        }
      },
    );
  };

  const handleExecuteFill = () => {
    if (!tabId || typeof chrome === 'undefined' || !chrome.runtime) return;

    const instructions: FillFieldInstruction[] = draftProposals
      .filter(isProposalReady)
      .map((p) => ({
        fieldKey: p.fieldKey,
        frameId: p.frameId,
        controlKind: p.controlKind,
        safetyCategory: p.safetyCategory,
        value: p.proposedValue,
        checked: p.proposedChecked,
        documentId: p.controlKind === 'file' ? p.proposedValue : undefined,
      }));

    if (instructions.length === 0) {
      onToast('No fields have values ready to fill.');
      return;
    }

    setFilling(true);
    chrome.runtime.sendMessage(
      {
        type: 'EXECUTE_TAB_AUTOFILL',
        tabId,
        instructions,
      },
      (res) => {
        const runtimeErr = chrome.runtime.lastError?.message;
        setFilling(false);
        if (!runtimeErr && res?.success && res.data) {
          onToast(
            `Filled ${res.data.filled.length} fields (${res.data.skipped.length} skipped, ${res.data.failed.length} failed)`,
          );
          onScanAutofill();
        } else {
          onToast(runtimeErr || res?.error || 'Autofill failed');
        }
      },
    );
  };

  const handleUndo = () => {
    if (!tabId || typeof chrome === 'undefined' || !chrome.runtime) return;
    chrome.runtime.sendMessage({ type: 'UNDO_TAB_AUTOFILL', tabId }, (res) => {
      const runtimeErr = chrome.runtime.lastError?.message;
      if (!runtimeErr && res?.success) {
        onToast(`Restored ${res.data?.restored ?? 0} fields`);
        onScanAutofill();
      } else {
        onToast(runtimeErr || res?.error || 'Failed to undo autofill');
      }
    });
  };

  const handleSavePendingAnswers = () => {
    if (!tabId || typeof chrome === 'undefined' || !chrome.runtime) return;
    const valid = pendingDrafts.filter((d) => d.questionText.trim() && d.answerText.trim());
    if (valid.length === 0) return;

    setSavingAnswers(true);
    chrome.runtime.sendMessage(
      {
        type: 'SAVE_SUBMITTED_ANSWERS',
        tabId,
        payload: {
          answers: valid.map((d) => ({
            questionText: d.questionText,
            answerText: d.answerText,
            canonicalSlot: d.canonicalSlot ?? null,
            answerFormat:
              d.controlKind === 'select' ||
              d.controlKind === 'radio' ||
              d.controlKind === 'custom_combobox'
                ? 'option'
                : d.controlKind === 'checkbox'
                  ? 'boolean'
                  : 'text',
            source: d.source,
          })),
          jobUrl: pendingMeta?.jobUrl,
          jobTitle: pendingMeta?.jobTitle,
          company: pendingMeta?.company,
        },
      },
      (res) => {
        const runtimeErr = chrome.runtime.lastError?.message;
        setSavingAnswers(false);
        if (!runtimeErr && res?.success) {
          onToast(
            `Saved ${res.data?.savedCount ?? valid.length} answer(s) for future applications`,
          );
          setPendingDrafts([]);
        } else {
          onToast(runtimeErr || res?.error || 'Failed to save answers to Q&A bank');
        }
      },
    );
  };

  const handleDismissPendingAnswers = () => {
    if (!tabId || typeof chrome === 'undefined' || !chrome.runtime) {
      setPendingDrafts([]);
      return;
    }
    chrome.runtime.sendMessage({ type: 'DISMISS_PENDING_ANSWERS', tabId }, () => {
      setPendingDrafts([]);
    });
  };

  const pendingSaveCard =
    pendingDrafts.length > 0 && user ? (
      <div className="card af-pending-save-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div className="status-badge status-detected">
            <BookmarkCheck size={12} />
            <span>Save Submitted Answers ({pendingDrafts.length})</span>
          </div>
          <button
            type="button"
            className="icon-btn"
            title="Dismiss"
            onClick={handleDismissPendingAnswers}
          >
            <X size={13} />
          </button>
        </div>
        <p style={{ fontSize: '11px', color: 'var(--text-muted)', margin: 0 }}>
          Save these submitted answers to your Q&amp;A bank so similar questions autofill
          automatically next time.
        </p>
        <div className="af-field-list">
          {pendingDrafts.map((item) => (
            <div key={item.fieldKey} className="af-pending-row">
              <div className="af-field-header">
                <span className="af-field-title">{item.questionText}</span>
                <button
                  type="button"
                  className="icon-btn"
                  title="Exclude this answer"
                  onClick={() =>
                    setPendingDrafts((prev) => prev.filter((p) => p.fieldKey !== item.fieldKey))
                  }
                >
                  <X size={12} />
                </button>
              </div>
              <textarea
                className="text-input"
                rows={2}
                value={item.answerText}
                onChange={(e) => {
                  const next = e.target.value;
                  setPendingDrafts((prev) =>
                    prev.map((p) =>
                      p.fieldKey === item.fieldKey ? { ...p, answerText: next } : p,
                    ),
                  );
                }}
              />
              <div className="af-field-meta">
                {item.source === 'ai_draft'
                  ? 'AI Drafted'
                  : item.source === 'saved_answer'
                    ? 'Saved Q&A Reused'
                    : 'Entered Answer'}
              </div>
            </div>
          ))}
        </div>
        <div className="btn-group-row">
          <button
            type="button"
            className="btn-primary"
            onClick={handleSavePendingAnswers}
            disabled={savingAnswers}
          >
            <BookmarkCheck size={13} />
            {savingAnswers ? 'Saving...' : `Save to Q&A Bank (${pendingDrafts.length})`}
          </button>
          <button
            type="button"
            className="btn-secondary"
            style={{ width: 'auto' }}
            onClick={handleDismissPendingAnswers}
          >
            Dismiss
          </button>
        </div>
      </div>
    ) : null;

  if (error) {
    return (
      <>
        {pendingSaveCard}
        <div className="card">
          <div className="error-message">{error}</div>
          {!user && (
            <button className="btn-primary" onClick={onRequireSignIn}>
              Sign In to Load Profile
            </button>
          )}
        </div>
      </>
    );
  }

  if (gate?.isAuthWall) {
    return (
      <>
        {pendingSaveCard}
        <div className="card">
          <div className="status-badge status-unsupported">
            <Lock size={12} />
            <span>ATS Sign-In Screen ({gate.atsPlatform})</span>
          </div>
          <p style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            Sign in to your {gate.atsPlatform} portal account first, then scan the application form.
          </p>
          <button className="btn-secondary" onClick={() => onScanAutofill()}>
            <RefreshCw size={13} /> Rescan After Login
          </button>
        </div>
      </>
    );
  }

  if (!gate?.isJobApplicationForm) {
    return (
      <>
        {pendingSaveCard}
        <div className="card" style={{ textAlign: 'center', padding: '20px 14px' }}>
          <div className="status-badge status-unsupported" style={{ margin: '0 auto 8px auto' }}>
            <AlertTriangle size={12} />
            <span>No Job Application Form Detected</span>
          </div>
          <p style={{ fontSize: '12px', color: 'var(--text-muted)', marginBottom: '10px' }}>
            Autofill stays dormant on non-job pages to protect your data and avoid unnecessary
            calls.
          </p>
          <button
            className="btn-secondary"
            onClick={() => onScanAutofill({ manualOverride: true })}
            disabled={scanning}
          >
            <Wand2 size={13} />
            {scanning ? 'Scanning...' : 'Activate Autofill on This Page'}
          </button>
        </div>
      </>
    );
  }

  if (!user) {
    return (
      <div className="card">
        <div className="status-badge status-detected">
          <CheckCircle size={12} />
          <span>Application Form Ready ({gate.atsPlatform})</span>
        </div>
        <p style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
          Sign in with your Next-Opportunity account to populate fields from your profile.
        </p>
        <button className="btn-primary" onClick={onRequireSignIn}>
          Sign In to Autofill
        </button>
      </div>
    );
  }

  return (
    <>
      {pendingSaveCard}

      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div className="status-badge status-detected">
            <CheckCircle size={12} />
            <span>ATS: {gate.atsPlatform}</span>
          </div>
          <button
            className="icon-btn"
            title="Refresh Profile & Rescan"
            onClick={() => onScanAutofill({ refreshProfile: true })}
            disabled={scanning}
          >
            <RefreshCw size={14} className={scanning ? 'spinning' : ''} />
          </button>
        </div>

        <div className="autofill-summary-row">
          <span className="af-pill af-pill-high">{readyCount} Ready</span>
          <span className="af-pill af-pill-low">{needsInputCount} Needs Input</span>
          <span className="af-pill af-pill-blocked">{blockedCount} Manual/Legal</span>
        </div>

        <div className="btn-group-row">
          <button
            className="btn-primary"
            onClick={handleExecuteFill}
            disabled={filling || readyCount === 0}
          >
            <Wand2 size={14} />
            {filling ? 'Filling...' : `Fill Ready Fields (${readyCount})`}
          </button>
          {canUndo && (
            <button className="btn-secondary" style={{ width: 'auto' }} onClick={handleUndo}>
              <RotateCcw size={13} /> Undo
            </button>
          )}
        </div>

        {unresolvedFields.length > 0 && (
          <button
            type="button"
            className="btn-secondary"
            onClick={handleDraftWithAi}
            disabled={aiDrafting || scanning}
          >
            <Sparkles size={13} className={aiDrafting ? 'spinning' : ''} />
            {aiDrafting
              ? 'Drafting Missing with AI...'
              : `Draft Missing with AI (${unresolvedFields.length})`}
          </button>
        )}

        {aiError && <div className="error-message">{aiError}</div>}

        {lastReport && (
          <div className="af-report-box">
            <strong>Last Fill:</strong> {lastReport.filled.length} filled,{' '}
            {lastReport.skipped.length} skipped, {lastReport.failed.length} failed
            {lastReport.failed.length > 0 && (
              <ul className="af-failure-list">
                {lastReport.failed.map((f) => (
                  <li key={f.fieldKey}>
                    {f.label}: {f.reason}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      <div className="card" style={{ gap: '8px' }}>
        <div className="skills-label">Detected Form Fields ({draftProposals.length})</div>
        {draftProposals.length === 0 ? (
          <p style={{ fontSize: '12px', color: 'var(--text-muted)' }}>
            No fillable controls found in visible form frames.
          </p>
        ) : (
          <div className="af-field-list">
            {draftProposals.map((item) => (
              <div key={item.fieldKey} className="af-field-row">
                <div className="af-field-header">
                  <span className="af-field-title">
                    {item.label}
                    {item.required ? ' *' : ''}
                  </span>
                  <span className={`af-tier af-tier-${item.confidenceTier.toLowerCase()}`}>
                    {item.confidenceTier}
                  </span>
                </div>

                {item.confidenceTier === 'BLOCKED' ? (
                  <div className="af-blocked-note">
                    <ShieldAlert size={12} />
                    <span>{item.sourceLabel}</span>
                  </div>
                ) : (item.options && item.options.length > 0) ||
                  item.controlKind === 'select' ||
                  item.controlKind === 'radio' ||
                  item.controlKind === 'custom_combobox' ||
                  item.controlKind === 'file' ? (
                  <SearchableOptionInput
                    value={item.proposedValue}
                    options={item.options || []}
                    preferLabelAsValue={item.controlKind === 'custom_combobox'}
                    loadingOptions={Boolean(loadingOptionsKeys[item.fieldKey])}
                    canLoadOptions={item.controlKind === 'custom_combobox'}
                    optionsLoaded={Boolean(loadedOptionsKeys[item.fieldKey])}
                    placeholder={
                      item.controlKind === 'file'
                        ? item.options && item.options.length > 0
                          ? `Select CV (${item.options.length})...`
                          : 'No CV uploaded — upload in web app'
                        : item.options && item.options.length > 0
                          ? 'Search and select option...'
                          : item.controlKind === 'custom_combobox'
                            ? 'Click to load & search options...'
                            : 'Enter or select option...'
                    }
                    onChange={(nextVal) => updateProposalValue(item.fieldKey, nextVal)}
                    onRequestOptions={() => requestFieldOptions(item)}
                  />
                ) : item.controlKind === 'textarea' ? (
                  <div className="af-inline-input-wrap">
                    <textarea
                      className="text-input af-inline-clearable"
                      rows={2}
                      value={item.proposedValue}
                      placeholder="Enter value..."
                      onChange={(e) => updateProposalValue(item.fieldKey, e.target.value)}
                    />
                    {item.proposedValue && (
                      <button
                        type="button"
                        className="af-inline-clear-btn"
                        title="Skip / clear value"
                        onClick={() => updateProposalValue(item.fieldKey, '')}
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="af-inline-input-wrap">
                    <input
                      className="text-input af-inline-clearable"
                      type="text"
                      value={item.proposedValue}
                      placeholder="Missing in profile — enter value"
                      onChange={(e) => updateProposalValue(item.fieldKey, e.target.value)}
                    />
                    {item.proposedValue && (
                      <button
                        type="button"
                        className="af-inline-clear-btn"
                        title="Skip / clear value"
                        onClick={() => updateProposalValue(item.fieldKey, '')}
                      >
                        <X size={12} />
                      </button>
                    )}
                  </div>
                )}

                <div className="af-field-meta">
                  {item.aiReason ? `${item.sourceLabel} • ${item.aiReason}` : item.sourceLabel}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </>
  );
};
