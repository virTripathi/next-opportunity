import React, { useState, useEffect } from 'react';
import {
  Bookmark,
  Send,
  Calendar,
  Award,
  XCircle,
  ExternalLink,
  Trash2,
  Edit3,
  Check,
  RefreshCw,
  Search,
} from 'lucide-react';
import type { ApplicationStatus, JobApplicationRecord } from '@next-opportunity/shared-types';
import { api } from '../api/client';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
import { Card } from './ui/card';
import { cleanTypography } from '../utils/typography';

const STATUS_COLUMNS: {
  id: ApplicationStatus;
  title: string;
  icon: React.ComponentType<{ size?: number; style?: React.CSSProperties }>;
  badgeVariant: 'default' | 'purple' | 'green' | 'red' | 'subtle';
}[] = [
  { id: 'SAVED', title: 'Saved / Backlog', icon: Bookmark, badgeVariant: 'default' },
  { id: 'APPLIED', title: 'Applied', icon: Send, badgeVariant: 'purple' },
  { id: 'INTERVIEWING', title: 'Interviewing', icon: Calendar, badgeVariant: 'purple' },
  { id: 'OFFERED', title: 'Offer Received', icon: Award, badgeVariant: 'green' },
  { id: 'REJECTED', title: 'Archived / Rejected', icon: XCircle, badgeVariant: 'subtle' },
];

export const ApplicationTrackerView: React.FC = () => {
  const [applications, setApplications] = useState<JobApplicationRecord[]>([]);
  const [, setIsLoading] = useState(true);
  const [searchFilter, setSearchFilter] = useState('');
  const [editingNotesId, setEditingNotesId] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const fetchApplications = async () => {
    setIsLoading(true);
    setErrorMsg(null);
    try {
      const data = await api.getApplications();
      setApplications(data);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to load tracked applications.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchApplications();
  }, []);

  const handleStatusChange = async (appId: string, newStatus: ApplicationStatus) => {
    try {
      const updated = await api.updateApplication(appId, {
        status: newStatus,
        appliedAt: newStatus === 'APPLIED' ? new Date().toISOString() : undefined,
      });
      setApplications((prev) => prev.map((item) => (item.id === appId ? updated : item)));
    } catch (err: any) {
      alert(err.message || 'Failed to update application status.');
    }
  };

  const handleSaveNotes = async (appId: string) => {
    try {
      const updated = await api.updateApplication(appId, {
        notes: notesDraft,
      });
      setApplications((prev) => prev.map((item) => (item.id === appId ? updated : item)));
      setEditingNotesId(null);
    } catch (err: any) {
      alert(err.message || 'Failed to save notes.');
    }
  };

  const handleDelete = async (appId: string) => {
    if (!confirm('Are you sure you want to remove this job from your tracker?')) return;
    try {
      await api.deleteApplication(appId);
      setApplications((prev) => prev.filter((item) => item.id !== appId));
    } catch (err: any) {
      alert(err.message || 'Failed to delete application.');
    }
  };

  const filteredApps = applications.filter((app) => {
    if (!searchFilter.trim()) return true;
    const term = searchFilter.toLowerCase();
    const title = app.job?.title?.toLowerCase() || '';
    const company = app.job?.company?.toLowerCase() || '';
    const notes = app.notes?.toLowerCase() || '';
    return title.includes(term) || company.includes(term) || notes.includes(term);
  });

  return (
    <div style={{ maxWidth: 1400, margin: '0 auto', padding: '24px 24px 60px 24px' }}>
      {/* Header */}
      <div style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexWrap: 'wrap',
        gap: 16,
        marginBottom: 24,
      }}>
        <div>
          <h1 style={{ fontSize: '2rem', fontWeight: 800, letterSpacing: '-0.02em', marginBottom: 4 }}>
            Application Tracker
          </h1>
          <p style={{ fontSize: '0.92rem', color: 'var(--text-dim)' }}>
            Real-time, persistent tracking for all your job pursuits with local SQLite durability.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          {/* Search bar */}
          <div style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            backgroundColor: 'var(--bg-card)',
            border: '1px solid var(--border-subtle)',
            borderRadius: 8,
            padding: '6px 12px',
          }}>
            <Search size={15} style={{ color: 'var(--text-dim)' }} />
            <input
              type="text"
              placeholder="Filter by company, role..."
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
              style={{
                border: 'none',
                outline: 'none',
                background: 'transparent',
                color: 'var(--text-main)',
                fontSize: '0.86rem',
                width: 180,
              }}
            />
          </div>

          <Button variant="secondary" size="sm" onClick={fetchApplications}>
            <RefreshCw size={14} style={{ marginRight: 6 }} /> Refresh
          </Button>
        </div>
      </div>

      {errorMsg && (
        <div style={{
          backgroundColor: 'rgba(239, 68, 68, 0.1)',
          color: '#ef4444',
          padding: '12px 16px',
          borderRadius: 8,
          marginBottom: 20,
          fontSize: '0.88rem',
        }}>
          {errorMsg}
        </div>
      )}

      {/* Kanban Board */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
        gap: 16,
        alignItems: 'start',
      }}>
        {STATUS_COLUMNS.map((col) => {
          const colApps = filteredApps.filter((a) => a.status === col.id);
          const Icon = col.icon;

          return (
            <div
              key={col.id}
              style={{
                backgroundColor: 'var(--bg-card-subtle)',
                borderRadius: 12,
                border: '1px solid var(--border-subtle)',
                display: 'flex',
                flexDirection: 'column',
                minHeight: 500,
              }}
            >
              {/* Column Header */}
              <div style={{
                padding: '12px 16px',
                borderBottom: '1px solid var(--border-subtle)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Icon size={16} style={{ color: 'var(--text-dim)' }} />
                  <span style={{ fontWeight: 700, fontSize: '0.88rem' }}>{col.title}</span>
                </div>
                <Badge variant={col.badgeVariant} style={{ fontSize: '0.72rem' }}>
                  {colApps.length}
                </Badge>
              </div>

              {/* Cards List */}
              <div style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 12, flex: 1 }}>
                {colApps.length === 0 ? (
                  <div style={{
                    textAlign: 'center',
                    padding: '30px 12px',
                    color: 'var(--text-dim)',
                    fontSize: '0.82rem',
                    fontStyle: 'italic',
                  }}>
                    No applications in {col.title}
                  </div>
                ) : (
                  colApps.map((app) => (
                    <Card
                      key={app.id}
                      style={{
                        padding: 14,
                        boxShadow: 'var(--vira-shadow-sm)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 10,
                      }}
                    >
                      {/* Job Header */}
                      <div>
                        <div style={{ fontWeight: 700, fontSize: '0.92rem', marginBottom: 2 }}>
                          {cleanTypography(app.job?.title || 'Unknown Title')}
                        </div>
                        <div style={{ fontSize: '0.82rem', color: 'var(--text-dim)' }}>
                          {cleanTypography(app.job?.company || 'Company')}
                          {app.job?.location && ` • ${app.job.location}`}
                        </div>
                      </div>

                      {/* Work Mode & Dates */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        {app.job?.workMode && (
                          <Badge variant="subtle" style={{ fontSize: '0.68rem' }}>
                            {app.job.workMode}
                          </Badge>
                        )}
                        {app.appliedAt && (
                          <span style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>
                            Applied: {new Date(app.appliedAt).toLocaleDateString()}
                          </span>
                        )}
                      </div>

                      {/* Personal Notes */}
                      {editingNotesId === app.id ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                          <textarea
                            value={notesDraft}
                            onChange={(e) => setNotesDraft(e.target.value)}
                            placeholder="Add notes, recruiter contacts, interview dates..."
                            rows={3}
                            style={{
                              width: '100%',
                              padding: 8,
                              fontSize: '0.82rem',
                              borderRadius: 6,
                              border: '1px solid var(--border-subtle)',
                              background: 'var(--bg-page)',
                              color: 'var(--text-main)',
                              resize: 'vertical',
                            }}
                          />
                          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setEditingNotesId(null)}
                              style={{ height: 26, fontSize: '0.75rem' }}
                            >
                              Cancel
                            </Button>
                            <Button
                              size="sm"
                              onClick={() => handleSaveNotes(app.id)}
                              style={{ height: 26, fontSize: '0.75rem' }}
                            >
                              <Check size={12} style={{ marginRight: 4 }} /> Save
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div
                          onClick={() => {
                            setEditingNotesId(app.id);
                            setNotesDraft(app.notes || '');
                          }}
                          style={{
                            fontSize: '0.78rem',
                            color: app.notes ? 'var(--text-main)' : 'var(--text-dim)',
                            backgroundColor: 'var(--bg-card-subtle)',
                            padding: '6px 8px',
                            borderRadius: 6,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            minHeight: 28,
                          }}
                          title="Click to edit notes"
                        >
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {app.notes || 'Click to add notes...'}
                          </span>
                          <Edit3 size={11} style={{ opacity: 0.6, flexShrink: 0, marginLeft: 4 }} />
                        </div>
                      )}

                      {/* Action Row */}
                      <div style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        borderTop: '1px solid var(--border-subtle)',
                        paddingTop: 8,
                        marginTop: 4,
                      }}>
                        {/* Status Mover Dropdown */}
                        <select
                          value={app.status}
                          onChange={(e) => handleStatusChange(app.id, e.target.value as ApplicationStatus)}
                          style={{
                            fontSize: '0.75rem',
                            fontWeight: 600,
                            padding: '3px 6px',
                            borderRadius: 6,
                            border: '1px solid var(--border-subtle)',
                            backgroundColor: 'var(--bg-page)',
                            color: 'var(--text-main)',
                            cursor: 'pointer',
                          }}
                        >
                          {STATUS_COLUMNS.map((c) => (
                            <option key={c.id} value={c.id}>
                              Move to: {c.title}
                            </option>
                          ))}
                        </select>

                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          {app.job?.canonicalUrl && (
                            <a
                              href={app.job.applyUrl || app.job.canonicalUrl}
                              target="_blank"
                              rel="noreferrer"
                              style={{ color: 'var(--text-dim)', display: 'flex', alignItems: 'center' }}
                              title="Open original job posting"
                            >
                              <ExternalLink size={14} />
                            </a>
                          )}
                          <button
                            onClick={() => handleDelete(app.id)}
                            style={{
                              background: 'none',
                              border: 'none',
                              cursor: 'pointer',
                              color: 'var(--text-dim)',
                              display: 'flex',
                              alignItems: 'center',
                              padding: 2,
                            }}
                            title="Remove from tracker"
                          >
                            <Trash2 size={14} style={{ color: '#ef4444' }} />
                          </button>
                        </div>
                      </div>
                    </Card>
                  ))
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
