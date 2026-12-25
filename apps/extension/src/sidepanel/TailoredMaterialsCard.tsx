import React, { useEffect, useId, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  RefreshCw,
} from 'lucide-react';
import { isSafeHttpUrl } from '@runglane/shared-types/url';
import type { TabTailoredMaterialsState, TailoredMaterialSlotState } from '../background';
import { BUILT_IN_MATERIALS, type MaterialUiDescriptor } from './material-registry';

const SLOW_GENERATION_THRESHOLD_MS = 8000;

export function downloadBase64File(base64: string, mimeType: string, fileName: string): void {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: mimeType || 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface TailoredMaterialsCardProps {
  jobId: string;
  materialsState: TabTailoredMaterialsState | null | undefined;
  materials?: readonly MaterialUiDescriptor[];
  safeWebBaseUrl: string | null;
  downloadingKey: string | null;
  downloadError: { key: string; message: string } | null;
  onGenerate: (materialKey: string, regenerate: boolean) => void;
  onDownloadPdf: (materialKey: string) => void;
  onRetryLoadCache: () => void;
  onToast: (message: string, variant?: 'success' | 'error') => void;
}

export const TailoredMaterialsCard: React.FC<TailoredMaterialsCardProps> = ({
  jobId,
  materialsState,
  materials = BUILT_IN_MATERIALS,
  safeWebBaseUrl,
  downloadingKey,
  downloadError,
  onGenerate,
  onDownloadPdf,
  onRetryLoadCache,
  onToast,
}) => {
  const baseId = useId();
  const [activeKey, setActiveKey] = useState<string>(() => materials[0]?.key ?? 'coverLetter');
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const activeIndex = Math.max(
    0,
    materials.findIndex((m) => m.key === activeKey),
  );
  const activeDescriptor = materials[activeIndex] ?? materials[0];
  const scopedState = materialsState?.jobId === jobId ? materialsState : null;
  const activeSlot: TailoredMaterialSlotState<unknown> = (activeDescriptor &&
    scopedState?.items?.[activeDescriptor.key]) || {
    status: 'idle',
    data: null,
    error: null,
  };

  const hasData = activeSlot.data !== null && activeSlot.data !== undefined;
  const isLoadingCache = activeSlot.status === 'loading';
  const isGenerating = activeSlot.status === 'generating';
  const isDownloading = downloadingKey === activeDescriptor?.key;
  const isExpanded = Boolean(activeDescriptor && expandedKeys[activeDescriptor.key]);
  const readyCount = materials.filter((m) => Boolean(scopedState?.items?.[m.key]?.data)).length;
  const activeError =
    activeSlot.error ||
    (downloadError?.key === activeDescriptor?.key ? downloadError.message : null);
  const showProfileLink = Boolean(
    activeError &&
    /primary cv|upload a .*cv|profile skills/i.test(activeError) &&
    safeWebBaseUrl &&
    isSafeHttpUrl(`${safeWebBaseUrl}/profile`),
  );

  useEffect(() => {
    if (!isGenerating) return;
    const timer = setInterval(() => setNowMs(Date.now()), 2000);
    return () => clearInterval(timer);
  }, [isGenerating, activeSlot.startedAt]);

  if (!activeDescriptor) return null;

  const isSlowGeneration =
    isGenerating &&
    typeof activeSlot.startedAt === 'number' &&
    nowMs - activeSlot.startedAt >= SLOW_GENERATION_THRESHOLD_MS;

  const statusLabel = isGenerating
    ? 'Generating'
    : isLoadingCache
      ? 'Checking'
      : hasData
        ? 'Ready'
        : 'Not created';

  const statusClass =
    isGenerating || isLoadingCache
      ? 'materials-status-pending'
      : hasData
        ? 'materials-status-ready'
        : 'materials-status-idle';

  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    if (materials.length < 2) return;
    let nextIdx: number | null = null;
    if (event.key === 'ArrowRight') nextIdx = (idx + 1) % materials.length;
    else if (event.key === 'ArrowLeft') nextIdx = (idx - 1 + materials.length) % materials.length;
    else if (event.key === 'Home') nextIdx = 0;
    else if (event.key === 'End') nextIdx = materials.length - 1;
    if (nextIdx === null) return;
    event.preventDefault();
    setActiveKey(materials[nextIdx].key);
    const tabEl =
      event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[
        nextIdx
      ];
    tabEl?.focus();
  };

  const handleCopy = async () => {
    if (!hasData) return;
    const text = activeDescriptor.getCopyText(activeSlot.data);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(activeDescriptor.key);
      onToast(`Copied ${activeDescriptor.label.toLowerCase()} to clipboard.`);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        setCopiedKey((curr) => (curr === activeDescriptor.key ? null : curr));
        copyTimerRef.current = null;
      }, 2000);
    } catch {
      onToast('Could not copy to clipboard.', 'error');
    }
  };

  const togglePreview = () => {
    setExpandedKeys((prev) => ({
      ...prev,
      [activeDescriptor.key]: !prev[activeDescriptor.key],
    }));
  };

  const previewId = `${baseId}-preview-${activeDescriptor.key}`;
  const tabId = (key: string) => `${baseId}-tab-${key}`;
  const panelId = (key: string) => `${baseId}-panel-${key}`;

  return (
    <section className="card materials-card" aria-label="Application Materials">
      <div className="materials-header">
        <h2 className="materials-title">Application Materials</h2>
        {readyCount > 0 && (
          <span className="materials-count-badge">
            {readyCount} / {materials.length} ready
          </span>
        )}
      </div>

      <div
        role="tablist"
        aria-label="Application material type"
        className="materials-segmented"
        style={
          {
            '--tab-count': materials.length,
            '--active-index': activeIndex,
          } as React.CSSProperties
        }
      >
        <span className="materials-thumb" aria-hidden="true" />
        {materials.map((item, idx) => {
          const isSelected = idx === activeIndex;
          const itemHasDraft = Boolean(scopedState?.items?.[item.key]?.data);
          return (
            <button
              key={item.key}
              id={tabId(item.key)}
              type="button"
              role="tab"
              aria-selected={isSelected}
              aria-controls={panelId(item.key)}
              tabIndex={isSelected ? 0 : -1}
              className={`materials-tab-btn ${isSelected ? 'active' : ''}`}
              onClick={() => setActiveKey(item.key)}
              onKeyDown={(e) => handleTabKeyDown(e, idx)}
            >
              <span>{item.label}</span>
              {itemHasDraft && <span className="materials-tab-dot" aria-label="Draft ready" />}
            </button>
          );
        })}
      </div>

      {scopedState?.cacheError && !hasData && !isGenerating && (
        <div role="alert" className="error-message materials-alert">
          <div className="materials-alert-row">
            <AlertTriangle size={13} className="materials-alert-icon" />
            <span>Could not check saved drafts: {scopedState.cacheError}</span>
          </div>
          <button type="button" className="materials-inline-link-btn" onClick={onRetryLoadCache}>
            Retry
          </button>
        </div>
      )}

      <div
        id={panelId(activeDescriptor.key)}
        role="tabpanel"
        aria-labelledby={tabId(activeDescriptor.key)}
        className="materials-panel"
      >
        <div className="materials-status-row">
          <span className={`materials-status-pill ${statusClass}`}>{statusLabel}</span>
          {hasData && !isGenerating && (
            <button
              type="button"
              className="materials-inline-link-btn"
              onClick={() => onGenerate(activeDescriptor.key, true)}
            >
              <RefreshCw size={11} />
              <span>{activeDescriptor.regenerateLabel}</span>
            </button>
          )}
        </div>

        {activeError && (
          <div role="alert" className="error-message materials-alert">
            <div className="materials-alert-row">
              <AlertTriangle size={13} className="materials-alert-icon" />
              <span>{activeError}</span>
            </div>
            {showProfileLink && safeWebBaseUrl && (
              <a
                href={`${safeWebBaseUrl}/profile`}
                target="_blank"
                rel="noreferrer"
                className="materials-inline-link"
              >
                <ExternalLink size={11} />
                <span>Open Profile</span>
              </a>
            )}
          </div>
        )}

        {isLoadingCache || isGenerating ? (
          <div className="materials-skeleton-group" aria-busy="true" aria-live="polite">
            <div className="materials-skeleton materials-skeleton-wide" />
            <div className="materials-skeleton materials-skeleton-mid" />
            {isGenerating && (
              <>
                <div className="materials-skeleton materials-skeleton-full" />
                <div className="materials-generating-note">
                  {isSlowGeneration
                    ? 'Still generating — this can take up to a minute.'
                    : `Generating ${activeDescriptor.label.toLowerCase()}...`}
                </div>
              </>
            )}
          </div>
        ) : hasData ? (
          <div key={`${jobId}-${activeDescriptor.key}-ready`} className="materials-ready-reveal">
            <div className="btn-group-row">
              {activeDescriptor.supportsPdf ? (
                <>
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={isDownloading}
                    onClick={() => onDownloadPdf(activeDescriptor.key)}
                  >
                    {isDownloading ? (
                      <RefreshCw size={13} className="spinning" />
                    ) : (
                      <Download size={13} />
                    )}
                    <span>{isDownloading ? 'Preparing...' : 'Download PDF'}</span>
                  </button>
                  <button type="button" className="btn-secondary" onClick={handleCopy}>
                    <span className="materials-copy-icon">
                      {copiedKey === activeDescriptor.key ? (
                        <Check size={13} />
                      ) : (
                        <Copy size={13} />
                      )}
                    </span>
                    <span>
                      {copiedKey === activeDescriptor.key ? 'Copied' : activeDescriptor.copyLabel}
                    </span>
                  </button>
                </>
              ) : (
                <button type="button" className="btn-primary" onClick={handleCopy}>
                  <span className="materials-copy-icon">
                    {copiedKey === activeDescriptor.key ? <Check size={13} /> : <Copy size={13} />}
                  </span>
                  <span>
                    {copiedKey === activeDescriptor.key ? 'Copied' : activeDescriptor.copyLabel}
                  </span>
                </button>
              )}
            </div>

            <button
              type="button"
              className="report-toggle-btn"
              aria-expanded={isExpanded}
              aria-controls={previewId}
              onClick={togglePreview}
            >
              <span>{isExpanded ? 'Hide Preview' : 'Preview Draft'}</span>
              <ChevronDown size={14} className={`materials-chevron ${isExpanded ? 'open' : ''}`} />
            </button>

            <div
              id={previewId}
              className={`materials-disclosure ${isExpanded ? 'open' : ''}`}
              aria-hidden={!isExpanded}
              inert={!isExpanded ? true : undefined}
            >
              <div className="materials-disclosure-inner">
                <div className="materials-preview-scroll">
                  {activeDescriptor.renderPreview(activeSlot.data)}
                </div>
              </div>
            </div>
          </div>
        ) : (
          <div className="materials-empty">
            <p className="materials-empty-text">{activeDescriptor.emptyDescription}</p>
            <button
              type="button"
              className="btn-primary"
              onClick={() => onGenerate(activeDescriptor.key, false)}
            >
              <span>{activeDescriptor.generateLabel}</span>
            </button>
          </div>
        )}
      </div>
    </section>
  );
};
