import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import {
  POSTED_WITHIN_WINDOWS,
  RANKED_SENIORITY_LEVELS,
  RANKED_WORK_MODES,
  type PostedWithinWindow,
  type RankedJobsFacets,
  type RankedSeniorityLevel,
  type RankedWorkMode,
} from '@runglane/shared-types';
import { Button } from './ui/button';

export const MIN_SCORE_THRESHOLDS = ['0.6', '0.7', '0.8', '0.9'] as const;
export type MinScoreKey = (typeof MIN_SCORE_THRESHOLDS)[number];

export const MIN_SCORE_LABELS: Record<MinScoreKey, string> = {
  '0.6': '6+ / 10',
  '0.7': '7+ / 10',
  '0.8': '8+ / 10',
  '0.9': '9+ / 10',
};

export const WORK_MODE_LABELS: Record<RankedWorkMode, string> = {
  remote: 'Remote',
  hybrid: 'Hybrid',
  onsite: 'Onsite',
};

export const SENIORITY_LABELS: Record<RankedSeniorityLevel, string> = {
  entry: 'Entry',
  mid: 'Mid',
  senior: 'Senior',
  lead: 'Lead',
};

export const POSTED_WITHIN_LABELS: Record<PostedWithinWindow, string> = {
  '24h': 'Last 24 hours',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
};

interface RankedJobsFilterDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  facets: RankedJobsFacets | null;
  totalCount: number | null;
  minScore: number | undefined;
  workModes: RankedWorkMode[];
  seniority: RankedSeniorityLevel[];
  postedWithin: '' | PostedWithinWindow;
  confirmedSponsorOnly: boolean;
  hasActiveFilters: boolean;
  onChangeMinScore: (val: number | undefined) => void;
  onToggleWorkMode: (mode: RankedWorkMode) => void;
  onToggleSeniority: (level: RankedSeniorityLevel) => void;
  onChangePostedWithin: (val: '' | PostedWithinWindow) => void;
  onToggleConfirmedSponsor: () => void;
  onClearAll: () => void;
}

export function getVisibleFilterOptions(
  facets: RankedJobsFacets | null,
  selected: {
    minScore: number | undefined;
    workModes: RankedWorkMode[];
    seniority: RankedSeniorityLevel[];
    postedWithin: '' | PostedWithinWindow;
    confirmedSponsorOnly: boolean;
  },
) {
  const minScores = MIN_SCORE_THRESHOLDS.filter(
    (key) => (facets?.minScore[key] ?? 0) > 0 || selected.minScore === Number(key),
  );
  const workModes = RANKED_WORK_MODES.filter(
    (mode) => (facets?.workModes[mode] ?? 0) > 0 || selected.workModes.includes(mode),
  );
  const seniority = RANKED_SENIORITY_LEVELS.filter(
    (level) => (facets?.seniority[level] ?? 0) > 0 || selected.seniority.includes(level),
  );
  const postedWithin = POSTED_WITHIN_WINDOWS.filter(
    (win) => (facets?.postedWithin[win] ?? 0) > 0 || selected.postedWithin === win,
  );
  const showConfirmedSponsor = (facets?.confirmedSponsor ?? 0) > 0 || selected.confirmedSponsorOnly;

  return {
    minScores,
    workModes,
    seniority,
    postedWithin,
    showConfirmedSponsor,
    hasAny:
      minScores.length > 0 ||
      workModes.length > 0 ||
      seniority.length > 0 ||
      postedWithin.length > 0 ||
      showConfirmedSponsor,
  };
}

const sectionHeadingStyle: React.CSSProperties = {
  fontSize: '0.78rem',
  fontWeight: 700,
  textTransform: 'uppercase',
  letterSpacing: '0.04em',
  color: 'var(--text-dim)',
  margin: '0 0 10px',
};

const optionRowStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: 10,
  padding: '6px 0',
  cursor: 'pointer',
  fontSize: '0.88rem',
  color: 'var(--text-main)',
};

const countStyle: React.CSSProperties = {
  fontSize: '0.78rem',
  color: 'var(--text-dim)',
  fontWeight: 500,
  fontVariantNumeric: 'tabular-nums',
};

export const RankedJobsFilterDrawer: React.FC<RankedJobsFilterDrawerProps> = ({
  isOpen,
  onClose,
  facets,
  totalCount,
  minScore,
  workModes,
  seniority,
  postedWithin,
  confirmedSponsorOnly,
  hasActiveFilters,
  onChangeMinScore,
  onToggleWorkMode,
  onToggleSeniority,
  onChangePostedWithin,
  onToggleConfirmedSponsor,
  onClearAll,
}) => {
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    closeBtnRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      prevFocus?.focus?.();
    };
  }, [isOpen, onClose]);

  if (!isOpen) {
    return null;
  }

  const visible = getVisibleFilterOptions(facets, {
    minScore,
    workModes,
    seniority,
    postedWithin,
    confirmedSponsorOnly,
  });

  const footerLabel =
    totalCount === null ? 'Done' : `Show ${totalCount} ${totalCount === 1 ? 'job' : 'jobs'}`;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 60,
        display: 'flex',
        justifyContent: 'flex-end',
      }}
    >
      <div
        aria-hidden="true"
        onClick={onClose}
        style={{
          position: 'fixed',
          inset: 0,
          backgroundColor: 'rgba(15, 23, 42, 0.45)',
        }}
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label="Filters"
        style={{
          position: 'relative',
          zIndex: 61,
          width: 'min(360px, 100vw)',
          height: '100%',
          backgroundColor: 'var(--bg-card)',
          borderLeft: '1px solid var(--border-subtle)',
          boxShadow: '0 12px 40px rgba(15, 23, 42, 0.2)',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '16px 20px',
            borderBottom: '1px solid var(--border-subtle)',
          }}
        >
          <h2
            style={{
              margin: 0,
              fontSize: '1.05rem',
              fontWeight: 700,
              color: 'var(--text-main)',
            }}
          >
            Filters
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            aria-label="Close filters"
            onClick={onClose}
            style={{
              background: 'transparent',
              border: '1px solid var(--border-subtle)',
              borderRadius: 8,
              color: 'var(--text-dim)',
              width: 32,
              height: 32,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '18px 20px',
            display: 'flex',
            flexDirection: 'column',
            gap: 22,
          }}
        >
          {visible.minScores.length > 0 && (
            <fieldset style={{ border: 'none', margin: 0, padding: 0 }}>
              <legend style={sectionHeadingStyle}>Minimum score</legend>
              <label style={optionRowStyle}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                  <input
                    type="radio"
                    name="ranked-min-score"
                    checked={minScore === undefined}
                    onChange={() => onChangeMinScore(undefined)}
                  />
                  <span>Any score</span>
                </span>
                {facets && <span style={countStyle}>{facets.total}</span>}
              </label>
              {visible.minScores.map((key) => {
                const numeric = Number(key);
                const count = facets?.minScore[key];
                return (
                  <label key={key} style={optionRowStyle}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                      <input
                        type="radio"
                        name="ranked-min-score"
                        checked={minScore === numeric}
                        onChange={() => onChangeMinScore(numeric)}
                      />
                      <span>{MIN_SCORE_LABELS[key]}</span>
                    </span>
                    {count !== undefined && <span style={countStyle}>{count}</span>}
                  </label>
                );
              })}
            </fieldset>
          )}

          {visible.workModes.length > 0 && (
            <fieldset style={{ border: 'none', margin: 0, padding: 0 }}>
              <legend style={sectionHeadingStyle}>Work mode</legend>
              {visible.workModes.map((mode) => {
                const count = facets?.workModes[mode];
                return (
                  <label key={mode} style={optionRowStyle}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                      <input
                        type="checkbox"
                        checked={workModes.includes(mode)}
                        onChange={() => onToggleWorkMode(mode)}
                      />
                      <span>{WORK_MODE_LABELS[mode]}</span>
                    </span>
                    {count !== undefined && <span style={countStyle}>{count}</span>}
                  </label>
                );
              })}
            </fieldset>
          )}

          {visible.seniority.length > 0 && (
            <fieldset style={{ border: 'none', margin: 0, padding: 0 }}>
              <legend style={sectionHeadingStyle}>Seniority</legend>
              {visible.seniority.map((level) => {
                const count = facets?.seniority[level];
                return (
                  <label key={level} style={optionRowStyle}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                      <input
                        type="checkbox"
                        checked={seniority.includes(level)}
                        onChange={() => onToggleSeniority(level)}
                      />
                      <span>{SENIORITY_LABELS[level]}</span>
                    </span>
                    {count !== undefined && <span style={countStyle}>{count}</span>}
                  </label>
                );
              })}
            </fieldset>
          )}

          {visible.postedWithin.length > 0 && (
            <fieldset style={{ border: 'none', margin: 0, padding: 0 }}>
              <legend style={sectionHeadingStyle}>Posted within</legend>
              <label style={optionRowStyle}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                  <input
                    type="radio"
                    name="ranked-posted-within"
                    checked={postedWithin === ''}
                    onChange={() => onChangePostedWithin('')}
                  />
                  <span>Any time</span>
                </span>
                {facets && <span style={countStyle}>{facets.total}</span>}
              </label>
              {visible.postedWithin.map((win) => {
                const count = facets?.postedWithin[win];
                return (
                  <label key={win} style={optionRowStyle}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                      <input
                        type="radio"
                        name="ranked-posted-within"
                        checked={postedWithin === win}
                        onChange={() => onChangePostedWithin(win)}
                      />
                      <span>{POSTED_WITHIN_LABELS[win]}</span>
                    </span>
                    {count !== undefined && <span style={countStyle}>{count}</span>}
                  </label>
                );
              })}
            </fieldset>
          )}

          {visible.showConfirmedSponsor && (
            <fieldset style={{ border: 'none', margin: 0, padding: 0 }}>
              <legend style={sectionHeadingStyle}>Sponsorship</legend>
              <label style={optionRowStyle}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                  <input
                    type="checkbox"
                    checked={confirmedSponsorOnly}
                    onChange={onToggleConfirmedSponsor}
                  />
                  <span>Confirmed sponsor only</span>
                </span>
                {facets && <span style={countStyle}>{facets.confirmedSponsor}</span>}
              </label>
            </fieldset>
          )}
        </div>

        {/* Footer */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            padding: '14px 20px',
            borderTop: '1px solid var(--border-subtle)',
          }}
        >
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!hasActiveFilters}
            onClick={onClearAll}
          >
            Clear all
          </Button>
          <Button type="button" size="sm" onClick={onClose}>
            {footerLabel}
          </Button>
        </div>
      </div>
    </div>
  );
};
