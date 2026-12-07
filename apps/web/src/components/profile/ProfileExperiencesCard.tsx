import React, { useState } from 'react';
import { Briefcase, Plus, Trash2 } from 'lucide-react';
import type { CandidateExperience } from '@next-opportunity/shared-types';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { api } from '../../api/client';

interface ProfileExperiencesCardProps {
  experiences: CandidateExperience[];
  onRefreshProfile?: () => void;
  onError: (msg: string | null) => void;
  onToast: (msg: string) => void;
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '8px 12px',
  borderRadius: 8,
  border: '1px solid var(--border-subtle)',
  backgroundColor: 'var(--bg-card-subtle)',
  color: 'var(--text-main)',
  fontSize: '0.86rem',
};

/**
 * Work and project experience CRUD card inside ProfileResumeTab.
 */
export const ProfileExperiencesCard: React.FC<ProfileExperiencesCardProps> = ({
  experiences,
  onRefreshProfile,
  onError,
  onToast,
}) => {
  const [title, setTitle] = useState('');
  const [company, setCompany] = useState('');
  const [startMonth, setStartMonth] = useState('');
  const [isCurrent, setIsCurrent] = useState(false);
  const [summary, setSummary] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || typeof api.createExperience !== 'function') return;
    setSubmitting(true);
    onError(null);
    try {
      const startIso =
        startMonth && !Number.isNaN(Date.parse(startMonth))
          ? new Date(startMonth).toISOString()
          : undefined;
      await api.createExperience({
        type: 'job',
        title: title.trim(),
        company: company.trim() || undefined,
        startDate: startIso,
        isCurrent,
        summary: summary.trim() || undefined,
      });
      setTitle('');
      setCompany('');
      setStartMonth('');
      setIsCurrent(false);
      setSummary('');
      onToast('Experience entry added.');
      onRefreshProfile?.();
    } catch (err: any) {
      onError(err?.message || 'Failed to add experience entry.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (typeof api.deleteExperience !== 'function') return;
    onError(null);
    try {
      await api.deleteExperience(id);
      onToast('Experience entry removed.');
      onRefreshProfile?.();
    } catch (err: any) {
      onError(err?.message || 'Failed to remove experience entry.');
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Briefcase size={16} />
          Work & Project Experience ({experiences.length})
        </CardTitle>
        <CardDescription>
          Used in AI ranking, cover letter grounding, and application autofill.
        </CardDescription>
      </CardHeader>
      <CardContent style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        {experiences.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {experiences.map((exp, idx) => (
              <div
                key={exp.id || `${exp.title}-${idx}`}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-start',
                  gap: 12,
                  padding: '10px 12px',
                  borderRadius: 8,
                  border: '1px solid var(--border-subtle)',
                  backgroundColor: 'var(--bg-card-subtle)',
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: '0.88rem', color: 'var(--text-main)' }}>
                      {exp.title}
                    </strong>
                    {exp.company && (
                      <span style={{ fontSize: '0.84rem', color: 'var(--text-dim)' }}>
                        at {exp.company}
                      </span>
                    )}
                    {exp.isCurrent && <Badge variant="green">Current</Badge>}
                  </div>
                  {exp.summary && (
                    <p
                      style={{
                        margin: '4px 0 0',
                        fontSize: '0.8rem',
                        color: 'var(--text-dim)',
                        lineHeight: 1.4,
                      }}
                    >
                      {exp.summary}
                    </p>
                  )}
                </div>
                {exp.id && (
                  <button
                    type="button"
                    aria-label={`Remove experience ${exp.title}`}
                    onClick={() => handleDelete(exp.id!)}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: '#ef4444',
                      cursor: 'pointer',
                      padding: 6,
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}

        <form onSubmit={handleAdd} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))',
              gap: 8,
            }}
          >
            <input
              aria-label="Experience title"
              style={inputStyle}
              placeholder="Role / Title (e.g. Staff Engineer)"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
            <input
              aria-label="Experience company"
              style={inputStyle}
              placeholder="Company"
              value={company}
              onChange={(e) => setCompany(e.target.value)}
            />
            <input
              aria-label="Experience start date"
              type="month"
              style={inputStyle}
              value={startMonth}
              onChange={(e) => setStartMonth(e.target.value)}
            />
          </div>
          <input
            aria-label="Experience summary"
            style={inputStyle}
            placeholder="Key scope or achievements (optional)"
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
          />
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                fontSize: '0.82rem',
                color: 'var(--text-dim)',
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={isCurrent}
                onChange={(e) => setIsCurrent(e.target.checked)}
              />
              Current role
            </label>
            <Button
              type="submit"
              variant="outline"
              size="sm"
              disabled={!title.trim() || submitting}
            >
              <Plus size={14} />
              Add experience
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
};
