import React, { useState, useEffect, useId } from 'react';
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
  AlertCircle,
  Clock,
  Layers,
} from 'lucide-react';
import {
  isSafeHttpUrl,
  type ApplicationStatus,
  type JobApplicationRecord,
} from '@runglane/shared-types';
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
  borderAccent: string;
}[] = [
  {
    id: 'SAVED',
    title: 'Saved / Backlog',
    icon: Bookmark,
    badgeVariant: 'default',
    borderAccent: 'var(--border-subtle)',
  },
  {
    id: 'APPLIED',
    title: 'Applied',
    icon: Send,
    badgeVariant: 'purple',
    borderAccent: 'var(--accent-primary)',
  },
  {
    id: 'INTERVIEWING',
    title: 'Interviewing',
    icon: Calendar,
    badgeVariant: 'purple',
    borderAccent: 'var(--status-purple-text)',
  },
  {
    id: 'OFFERED',
    title: 'Offer Received',
    icon: Award,
    badgeVariant: 'green',
    borderAccent: 'var(--status-green-text)',
  },
  {
    id: 'REJECTED',
    title: 'Archived / Rejected',
    icon: XCircle,
    badgeVariant: 'subtle',
    borderAccent: 'var(--border-subtle)',
  },
];

interface ApplicationTrackerViewProps {
  onApplicationsChanged?: () => void;
  onOpenJobDetail?: (jobId: string) => void;
}

export const ApplicationTrackerView: React.FC<ApplicationTrackerViewProps> = ({
  onApplicationsChanged,
  onOpenJobDetail,
}) => {
  const filterInputId = useId();
  const [applications, setApplications] = useState<JobApplicationRecord[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchFilter, setSearchFilter] = useState('');
  const [activeMobileStage, setActiveMobileStage] = useState<ApplicationStatus>('SAVED');
  const [editingNotesId, setEditingNotesId] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [dragOverColumn, setDragOverColumn] = useState<ApplicationStatus | null>(null);
  const [draggingAppId, setDraggingAppId] = useState<string | null>(null);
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
      onApplicationsChanged?.();
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to update application status.');
    }
  };

  const handleSaveNotes = async (appId: string) => {
    try {
      const updated = await api.updateApplication(appId, {
        notes: notesDraft,
      });
      setApplications((prev) => prev.map((item) => (item.id === appId ? updated : item)));
      onApplicationsChanged?.();
      setEditingNotesId(null);
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to save notes.');
    }
  };

  const handleDelete = async (appId: string) => {
    try {
      await api.deleteApplication(appId);
      setApplications((prev) => prev.filter((item) => item.id !== appId));
      setConfirmDeleteId(null);
      onApplicationsChanged?.();
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to delete application.');
    }
  };

  // HTML5 Drag and Drop handlers
  const handleDragStart = (e: React.DragEvent, appId: string) => {
    e.dataTransfer.setData('text/plain', appId);
    setDraggingAppId(appId);
  };

  const handleDragEnd = () => {
    setDraggingAppId(null);
    setDragOverColumn(null);
  };

  const handleDragOver = (e: React.DragEvent, colId: ApplicationStatus) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dragOverColumn !== colId) {
      setDragOverColumn(colId);
    }
  };

  const handleDragLeave = (e: React.DragEvent, colId: ApplicationStatus) => {
    e.preventDefault();
    if (dragOverColumn === colId) {
      setDragOverColumn(null);
    }
  };

  const handleDrop = async (e: React.DragEvent, targetStatus: ApplicationStatus) => {
    e.preventDefault();
    setDragOverColumn(null);
    const appId = e.dataTransfer.getData('text/plain') || draggingAppId;
    if (!appId) return;

    const currentApp = applications.find((a) => a.id === appId);
    if (!currentApp || currentApp.status === targetStatus) return;

    await handleStatusChange(appId, targetStatus);
  };

  const filteredApps = applications.filter((app) => {
    if (!searchFilter.trim()) return true;
    const term = searchFilter.toLowerCase();
    const title = app.job?.title?.toLowerCase() || '';
    const company = app.job?.company?.toLowerCase() || '';
    const allNotes = [app.notes || '', ...(app.notesList?.map((n) => n.content) ?? [])]
      .join(' ')
      .toLowerCase();
    return title.includes(term) || company.includes(term) || allNotes.includes(term);
  });

  const activePipelineCount = applications.filter(
    (a) => a.status === 'APPLIED' || a.status === 'INTERVIEWING',
  ).length;
  const offersCount = applications.filter((a) => a.status === 'OFFERED').length;
  const viewedApps = filteredApps.filter((a) => a.status === 'VIEWED');

  return (
    <div style={{ maxWidth: 1440, margin: '0 auto', padding: '24px 24px 60px 24px' }}>
      {/* Header and Controls */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 16,
          marginBottom: 20,
        }}
      >
        <div>
          <h1 style={{ fontSize: '1.85rem', fontWeight: 800, letterSpacing: '-0.02em', margin: 0 }}>
            Application Tracker
          </h1>
          <p
            style={{ fontSize: '0.88rem', color: 'var(--text-dim)', marginTop: 4, marginBottom: 0 }}
          >
            Track your applications from saved jobs to offers.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          {/* Search bar */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              backgroundColor: 'var(--bg-card)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 8,
              padding: '6px 12px',
              flex: '1 1 200px',
              minWidth: 0,
            }}
          >
            <Search size={15} style={{ color: 'var(--text-dim)', flexShrink: 0 }} />
            <label htmlFor={filterInputId} className="sr-only">
              Filter tracked applications
            </label>
            <input
              id={filterInputId}
              type="text"
              aria-label="Filter tracked applications"
              placeholder="Filter by company, role..."
              value={searchFilter}
              onChange={(e) => setSearchFilter(e.target.value)}
              style={{
                border: 'none',
                outline: 'none',
                background: 'transparent',
                color: 'var(--text-main)',
                fontSize: '0.86rem',
                width: '100%',
                minWidth: 160,
              }}
            />
          </div>

          <Button
            variant="secondary"
            size="sm"
            onClick={fetchApplications}
            disabled={isLoading}
            style={{ display: 'flex', alignItems: 'center', gap: 6 }}
          >
            <RefreshCw size={14} className={isLoading ? 'animate-spin' : undefined} />
            <span>Refresh</span>
          </Button>
        </div>
      </div>

      {/* Pipeline Metrics Overview */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: 12,
          marginBottom: 24,
        }}
      >
        <div
          style={{
            padding: '12px 16px',
            borderRadius: 8,
            backgroundColor: 'var(--bg-card)',
            border: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Layers size={18} style={{ color: 'var(--text-dim)' }} />
            <span style={{ fontSize: '0.85rem', fontWeight: 600 }}>Total applications</span>
          </div>
          <span style={{ fontSize: '1.2rem', fontWeight: 800 }}>{applications.length}</span>
        </div>

        <div
          style={{
            padding: '12px 16px',
            borderRadius: 8,
            backgroundColor: 'var(--bg-card)',
            border: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Clock size={18} style={{ color: 'var(--accent-text)' }} />
            <span style={{ fontSize: '0.85rem', fontWeight: 600 }}>Active in Pipeline</span>
          </div>
          <span style={{ fontSize: '1.2rem', fontWeight: 800, color: 'var(--accent-text)' }}>
            {activePipelineCount}
          </span>
        </div>

        <div
          style={{
            padding: '12px 16px',
            borderRadius: 8,
            backgroundColor: 'var(--bg-card)',
            border: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Award size={18} style={{ color: 'var(--status-green-text)' }} />
            <span style={{ fontSize: '0.85rem', fontWeight: 600 }}>Offers Received</span>
          </div>
          <span style={{ fontSize: '1.2rem', fontWeight: 800, color: 'var(--status-green-text)' }}>
            {offersCount}
          </span>
        </div>
      </div>

      {isLoading && applications.length === 0 && (
        <div
          role="status"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10,
            padding: '18px 16px',
            marginBottom: 16,
            borderRadius: 8,
            border: '1px solid var(--border-subtle)',
            backgroundColor: 'var(--bg-card)',
            color: 'var(--text-dim)',
            fontSize: '0.88rem',
            fontWeight: 500,
          }}
        >
          <RefreshCw size={16} className="animate-spin" />
          <span>Loading tracked applications...</span>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          style={{
            backgroundColor: 'rgba(239, 68, 68, 0.08)',
            border: '1px solid rgba(239, 68, 68, 0.25)',
            color: 'var(--status-red-text)',
            padding: '12px 16px',
            borderRadius: 8,
            marginBottom: 20,
            fontSize: '0.86rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertCircle size={16} />
            <span>{errorMsg}</span>
          </div>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={() => setErrorMsg(null)}
            style={{
              background: 'none',
              border: 'none',
              color: 'var(--status-red-text)',
              cursor: 'pointer',
              fontWeight: 700,
              minWidth: 28,
              minHeight: 28,
            }}
          >
            ×
          </button>
        </div>
      )}

      {/* Recently Viewed (Outbound Clicks Awaiting Confirmation) */}
      {viewedApps.length > 0 && (
        <Card style={{ marginBottom: 20, padding: '14px 18px' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 10,
              flexWrap: 'wrap',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Clock size={15} style={{ color: 'var(--text-dim)' }} />
              <span style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--text-main)' }}>
                Recently Viewed ({viewedApps.length})
              </span>
              <span style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>
                Opened external listing without confirming submission
              </span>
            </div>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
              gap: 10,
            }}
          >
            {viewedApps.map((app) => (
              <div
                key={app.id}
                style={{
                  padding: '10px 12px',
                  borderRadius: 8,
                  border: '1px solid var(--border-subtle)',
                  backgroundColor: 'var(--bg-card-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 8,
                }}
              >
                <div>
                  <button
                    type="button"
                    onClick={() => app.jobId && onOpenJobDetail?.(app.jobId)}
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: 0,
                      textAlign: 'left',
                      fontWeight: 700,
                      fontSize: '0.86rem',
                      color: 'var(--text-main)',
                      cursor: onOpenJobDetail ? 'pointer' : 'default',
                    }}
                  >
                    {cleanTypography(app.job?.title || 'Job Application')}
                  </button>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>
                    {cleanTypography(app.job?.company || 'Company')}
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => handleStatusChange(app.id, 'APPLIED')}
                    style={{ height: 26, fontSize: '0.74rem', padding: '0 10px' }}
                  >
                    Mark Applied
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => handleStatusChange(app.id, 'SAVED')}
                    style={{ height: 26, fontSize: '0.74rem', padding: '0 10px' }}
                  >
                    Save
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => handleDelete(app.id)}
                    style={{ height: 26, fontSize: '0.74rem', padding: '0 8px' }}
                  >
                    Dismiss
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* Mobile Stage Filter Tabs */}
      <div role="tablist" aria-label="Pipeline stages" className="tracker-mobile-tabs">
        {STATUS_COLUMNS.map((col) => {
          const count = filteredApps.filter((a) => a.status === col.id).length;
          const isSelected = activeMobileStage === col.id;
          return (
            <button
              key={col.id}
              type="button"
              id={`stage-${col.id}`}
              role="tab"
              aria-controls={`stage-panel-${col.id}`}
              tabIndex={isSelected ? 0 : -1}
              aria-selected={isSelected}
              onKeyDown={(event) => {
                const index = STATUS_COLUMNS.indexOf(col);
                const count = STATUS_COLUMNS.length;
                const next: Record<string, number> = {
                  ArrowRight: (index + 1) % count,
                  ArrowLeft: (index + count - 1) % count,
                  Home: 0,
                  End: count - 1,
                };
                const stage = STATUS_COLUMNS[next[event.key]];
                if (!stage) return;
                event.preventDefault();
                setActiveMobileStage(stage.id);
                document.getElementById(`stage-${stage.id}`)?.focus();
              }}
              onClick={() => setActiveMobileStage(col.id)}
              className={`filter-chip ${isSelected ? 'active' : ''}`}
              style={{ flexShrink: 0 }}
            >
              {`${col.title} (${count})`}
            </button>
          );
        })}
      </div>

      {/* Kanban Board with Drag & Drop */}
      <div className="tracker-board-grid">
        {STATUS_COLUMNS.map((col) => {
          const colApps = filteredApps.filter((a) => a.status === col.id);
          const Icon = col.icon;
          const isOver = dragOverColumn === col.id;
          const isMobileActive = activeMobileStage === col.id;

          return (
            <div
              key={col.id}
              id={`stage-panel-${col.id}`}
              role="tabpanel"
              aria-labelledby={`stage-${col.id}`}
              className={`tracker-column ${isMobileActive ? 'tracker-column-active' : 'tracker-column-inactive'}`}
              onDragOver={(e) => handleDragOver(e, col.id)}
              onDragLeave={(e) => handleDragLeave(e, col.id)}
              onDrop={(e) => handleDrop(e, col.id)}
              style={{
                backgroundColor: isOver ? 'rgba(99, 102, 241, 0.06)' : 'var(--bg-card-subtle)',
                borderRadius: 12,
                border: isOver
                  ? '2px dashed var(--accent-primary)'
                  : '1px solid var(--border-subtle)',
                display: 'flex',
                flexDirection: 'column',
                transition: 'all 0.15s ease',
              }}
            >
              {/* Column Header */}
              <div
                style={{
                  padding: '12px 16px',
                  borderBottom: '1px solid var(--border-subtle)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  backgroundColor: 'var(--bg-card)',
                  borderTopLeftRadius: 11,
                  borderTopRightRadius: 11,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Icon size={16} style={{ color: 'var(--text-dim)' }} />
                  <span style={{ fontWeight: 700, fontSize: '0.88rem' }}>{col.title}</span>
                </div>
                <Badge variant={col.badgeVariant} style={{ fontSize: '0.72rem' }}>
                  {colApps.length}
                </Badge>
              </div>

              {/* Cards List */}
              <div
                style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 12, flex: 1 }}
              >
                {colApps.length === 0 ? (
                  <div
                    style={{
                      textAlign: 'center',
                      padding: '40px 12px',
                      color: 'var(--text-dim)',
                      fontSize: '0.82rem',
                    }}
                  >
                    No applications in {col.title}
                  </div>
                ) : (
                  colApps.map((app) => {
                    const isDragging = draggingAppId === app.id;
                    const isDeleting = confirmDeleteId === app.id;

                    return (
                      <Card
                        key={app.id}
                        draggable={!isDeleting && editingNotesId !== app.id}
                        onDragStart={(e) => handleDragStart(e, app.id)}
                        onDragEnd={handleDragEnd}
                        style={{
                          padding: 14,
                          boxShadow: 'var(--shadow-card)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 10,
                          cursor: editingNotesId === app.id ? 'default' : 'grab',
                          opacity: isDragging ? 0.4 : 1,
                          borderLeft: `3px solid ${col.borderAccent}`,
                        }}
                      >
                        {/* Job Header */}
                        <div>
                          {onOpenJobDetail ? (
                            <button
                              type="button"
                              onClick={() => onOpenJobDetail(app.jobId)}
                              style={{
                                background: 'none',
                                border: 'none',
                                padding: 0,
                                textAlign: 'left',
                                fontWeight: 700,
                                fontSize: '0.92rem',
                                marginBottom: 2,
                                color: 'var(--text-main)',
                                cursor: 'pointer',
                              }}
                            >
                              {cleanTypography(app.job?.title || 'Job Application')}
                            </button>
                          ) : (
                            <div style={{ fontWeight: 700, fontSize: '0.92rem', marginBottom: 2 }}>
                              {cleanTypography(app.job?.title || 'Job Application')}
                            </div>
                          )}
                          <div style={{ fontSize: '0.82rem', color: 'var(--text-dim)' }}>
                            {cleanTypography(app.job?.company || 'Company')}
                            {app.job?.location && ` • ${app.job.location}`}
                          </div>
                        </div>

                        {/* Metadata Tags */}
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                            flexWrap: 'wrap',
                          }}
                        >
                          {app.job?.workMode && (
                            <Badge
                              variant="subtle"
                              style={{ fontSize: '0.68rem', textTransform: 'capitalize' }}
                            >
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
                              aria-label={`Application notes for ${cleanTypography(app.job?.title || 'Job Application')}`}
                              value={notesDraft}
                              onChange={(e) => setNotesDraft(e.target.value)}
                              placeholder="Add recruiter contacts, salary details, interview schedule..."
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
                                outline: 'none',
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
                          <button
                            type="button"
                            aria-label={`Edit notes for ${cleanTypography(app.job?.title || 'Job Application')}`}
                            onClick={() => {
                              setEditingNotesId(app.id);
                              setNotesDraft(app.notesList?.[0]?.content || app.notes || '');
                            }}
                            style={{
                              width: '100%',
                              textAlign: 'left',
                              border: 'none',
                              fontSize: '0.78rem',
                              color:
                                app.notesList?.[0]?.content || app.notes
                                  ? 'var(--text-main)'
                                  : 'var(--text-dim)',
                              backgroundColor: 'var(--bg-card-subtle)',
                              padding: '6px 8px',
                              borderRadius: 6,
                              cursor: 'pointer',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 6,
                              minHeight: 32,
                            }}
                            title="Click to edit notes"
                          >
                            <span
                              style={{
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {app.notesList?.[0]?.content ||
                                app.notes ||
                                'Add notes or interview schedule...'}
                            </span>
                            <div
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 4,
                                flexShrink: 0,
                              }}
                            >
                              {(app.notesList?.length ?? 0) > 1 && (
                                <Badge variant="subtle" style={{ fontSize: '0.66rem' }}>
                                  {app.notesList!.length} notes
                                </Badge>
                              )}
                              <Edit3 size={11} style={{ opacity: 0.7 }} />
                            </div>
                          </button>
                        )}

                        {/* Delete Confirmation Banner */}
                        {isDeleting && (
                          <div
                            style={{
                              padding: '8px 10px',
                              borderRadius: 6,
                              backgroundColor: 'rgba(239, 68, 68, 0.08)',
                              border: '1px solid rgba(239, 68, 68, 0.2)',
                              fontSize: '0.78rem',
                              display: 'flex',
                              flexDirection: 'column',
                              gap: 6,
                            }}
                          >
                            <span>Remove this application from tracking?</span>
                            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setConfirmDeleteId(null)}
                                style={{ height: 24, fontSize: '0.72rem', padding: '0 8px' }}
                              >
                                Keep
                              </Button>
                              <Button
                                size="sm"
                                onClick={() => handleDelete(app.id)}
                                style={{
                                  height: 24,
                                  fontSize: '0.72rem',
                                  padding: '0 8px',
                                  backgroundColor: '#b91c1c',
                                  color: '#ffffff',
                                }}
                              >
                                Confirm Delete
                              </Button>
                            </div>
                          </div>
                        )}

                        {/* Action Row */}
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            borderTop: '1px solid var(--border-subtle)',
                            paddingTop: 8,
                            marginTop: 2,
                          }}
                        >
                          {/* Stage Transition Selector */}
                          <select
                            aria-label={`Change stage for ${cleanTypography(app.job?.title || 'Job Application')}`}
                            value={app.status}
                            onChange={(e) =>
                              handleStatusChange(app.id, e.target.value as ApplicationStatus)
                            }
                            style={{
                              fontSize: '0.75rem',
                              fontWeight: 600,
                              padding: '3px 6px',
                              borderRadius: 6,
                              border: '1px solid var(--border-subtle)',
                              backgroundColor: 'var(--bg-page)',
                              color: 'var(--text-main)',
                              cursor: 'pointer',
                              outline: 'none',
                            }}
                          >
                            {STATUS_COLUMNS.map((c) => (
                              <option key={c.id} value={c.id}>
                                Move to: {c.title}
                              </option>
                            ))}
                          </select>

                          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            {isSafeHttpUrl(app.job?.applyUrl || app.job?.canonicalUrl) && (
                              <a
                                href={(app.job?.applyUrl || app.job?.canonicalUrl)!}
                                target="_blank"
                                rel="noreferrer"
                                aria-label={`Open original job posting for ${cleanTypography(app.job?.title || 'Job Application')}`}
                                style={{
                                  color: 'var(--text-dim)',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  minWidth: 32,
                                  minHeight: 32,
                                }}
                                title="Open original job posting"
                              >
                                <ExternalLink size={14} />
                              </a>
                            )}
                            <button
                              type="button"
                              aria-label={`Delete ${cleanTypography(app.job?.title || 'Job Application')} from tracker`}
                              onClick={() => setConfirmDeleteId(app.id)}
                              style={{
                                background: 'none',
                                border: 'none',
                                cursor: 'pointer',
                                color: 'var(--text-dim)',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                minWidth: 32,
                                minHeight: 32,
                                padding: 4,
                              }}
                              title="Delete from tracker"
                            >
                              <Trash2 size={14} style={{ color: 'var(--text-dim)' }} />
                            </button>
                          </div>
                        </div>
                      </Card>
                    );
                  })
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
