import React from 'react';
import type { Seniority, WorkMode } from '@next-opportunity/shared-types';

const WORK_MODES: WorkMode[] = ['remote', 'hybrid', 'onsite'];
const SENIORITY_LEVELS: Seniority[] = ['entry', 'mid', 'senior', 'lead'];

interface WorkCriteriaFieldsProps {
  workModes: WorkMode[];
  seniority: Seniority[];
  onWorkModesChange: (modes: WorkMode[]) => void;
  onSeniorityChange: (levels: Seniority[]) => void;
}

function toggleItem<T>(items: T[], target: T): T[] {
  return items.includes(target) ? items.filter((item) => item !== target) : [...items, target];
}

/**
 * Shared toggle selectors for preferred work modes and target seniority levels.
 */
export const WorkCriteriaFields: React.FC<WorkCriteriaFieldsProps> = ({
  workModes,
  seniority,
  onWorkModesChange,
  onSeniorityChange,
}) => {
  return (
    <div
      style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
        gap: 16,
      }}
    >
      <div>
        <span
          style={{
            fontSize: '0.82rem',
            fontWeight: 600,
            color: 'var(--text-dim)',
            display: 'block',
          }}
        >
          Work Mode
        </span>
        <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
          {WORK_MODES.map((mode) => {
            const active = workModes.includes(mode);
            return (
              <button
                key={mode}
                type="button"
                aria-pressed={active}
                onClick={() => onWorkModesChange(toggleItem(workModes, mode))}
                style={{
                  padding: '6px 14px',
                  borderRadius: 9999,
                  border: active
                    ? '1px solid var(--accent-primary)'
                    : '1px solid var(--border-subtle)',
                  backgroundColor: active ? 'rgba(99, 102, 241, 0.12)' : 'transparent',
                  color: active ? 'var(--accent-primary)' : 'var(--text-dim)',
                  fontWeight: 600,
                  fontSize: '0.82rem',
                  cursor: 'pointer',
                  textTransform: 'capitalize',
                }}
              >
                {mode}
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <span
          style={{
            fontSize: '0.82rem',
            fontWeight: 600,
            color: 'var(--text-dim)',
            display: 'block',
          }}
        >
          Seniority
        </span>
        <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
          {SENIORITY_LEVELS.map((level) => {
            const active = seniority.includes(level);
            return (
              <button
                key={level}
                type="button"
                aria-pressed={active}
                onClick={() => onSeniorityChange(toggleItem(seniority, level))}
                style={{
                  padding: '6px 14px',
                  borderRadius: 9999,
                  border: active
                    ? '1px solid var(--accent-primary)'
                    : '1px solid var(--border-subtle)',
                  backgroundColor: active ? 'rgba(99, 102, 241, 0.12)' : 'transparent',
                  color: active ? 'var(--accent-primary)' : 'var(--text-dim)',
                  fontWeight: 600,
                  fontSize: '0.82rem',
                  cursor: 'pointer',
                  textTransform: 'capitalize',
                }}
              >
                {level}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
