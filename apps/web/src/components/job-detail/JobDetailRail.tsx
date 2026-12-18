import React, { useState } from 'react';
import { Bookmark, Check, Edit3, ExternalLink, Trash2, X } from 'lucide-react';
import { type ApplicationStatus, type JobNoteRecord, type JobRecord } from '@nextop/shared-types';
import { Button } from '../ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';

export const APPLICATION_STATUS_OPTIONS: { value: ApplicationStatus; label: string }[] = [
  { value: 'VIEWED', label: 'Viewed' },
  { value: 'SAVED', label: 'Saved' },
  { value: 'APPLIED', label: 'Applied' },
  { value: 'INTERVIEWING', label: 'Interviewing' },
  { value: 'OFFERED', label: 'Offer Received' },
  { value: 'REJECTED', label: 'Archived / Rejected' },
];

interface JobDetailRailProps {
  job: JobRecord;
  hasSafeApplyUrl: boolean;
  currentStatus: ApplicationStatus | null;
  isAppliedOrFurther: boolean;
  notes: JobNoteRecord[];
  notesDraft: string;
  setNotesDraft: (val: string) => void;
  isSavingStatus: boolean;
  isSavingNote: boolean;
  onApplyJob: (job: JobRecord) => Promise<void> | void;
  onToggleBookmark: () => void;
  onStatusChange: (status: ApplicationStatus) => void;
  onCreateNote: () => Promise<void> | void;
  onUpdateNote: (noteId: string, content: string) => Promise<void> | void;
  onDeleteNote: (noteId: string) => Promise<void> | void;
}

function formatNoteDate(raw: string | Date): string {
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/**
 * Sticky right rail for JobDetailView housing application status controls and multi-note feed.
 */
export const JobDetailRail: React.FC<JobDetailRailProps> = ({
  job,
  hasSafeApplyUrl,
  currentStatus,
  isAppliedOrFurther,
  notes,
  notesDraft,
  setNotesDraft,
  isSavingStatus,
  isSavingNote,
  onApplyJob,
  onToggleBookmark,
  onStatusChange,
  onCreateNote,
  onUpdateNote,
  onDeleteNote,
}) => {
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [editingContent, setEditingContent] = useState('');

  const handleStartEdit = (note: JobNoteRecord) => {
    setEditingNoteId(note.id);
    setEditingContent(note.content);
  };

  const handleConfirmEdit = async (noteId: string) => {
    const trimmed = editingContent.trim();
    if (!trimmed) return;
    await onUpdateNote(noteId, trimmed);
    setEditingNoteId(null);
    setEditingContent('');
  };

  return (
    <aside className="job-detail-rail">
      <Card>
        <CardHeader>
          <CardTitle as="h2">Application</CardTitle>
        </CardHeader>
        <CardContent style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {hasSafeApplyUrl ? (
            <Button
              type="button"
              onClick={() => onApplyJob(job)}
              style={{ width: '100%', justifyContent: 'center', fontWeight: 700 }}
            >
              <ExternalLink size={15} />
              <span>
                {isAppliedOrFurther
                  ? 'Open Listing Again'
                  : currentStatus === 'VIEWED'
                    ? 'Apply Externally (Viewed)'
                    : 'Apply Externally'}
              </span>
            </Button>
          ) : (
            <div style={{ fontSize: '0.82rem', color: 'var(--text-dim)' }}>
              No valid external application URL is available for this listing.
            </div>
          )}

          <div style={{ display: 'flex', gap: 8 }}>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={isSavingStatus}
              onClick={onToggleBookmark}
              style={{ flex: 1, justifyContent: 'center' }}
            >
              <Bookmark size={14} fill={currentStatus === 'SAVED' ? 'currentColor' : 'none'} />
              <span>{currentStatus === 'SAVED' ? 'Saved' : 'Save'}</span>
            </Button>
          </div>

          <div>
            <label
              htmlFor="job-detail-status"
              style={{
                display: 'block',
                fontSize: '0.78rem',
                fontWeight: 600,
                color: 'var(--text-dim)',
                marginBottom: 6,
              }}
            >
              Status
            </label>
            <select
              id="job-detail-status"
              value={currentStatus || ''}
              disabled={isSavingStatus}
              onChange={(e) => {
                if (e.target.value) {
                  onStatusChange(e.target.value as ApplicationStatus);
                }
              }}
              style={{
                width: '100%',
                padding: '8px 10px',
                borderRadius: 8,
                border: '1px solid var(--border-subtle)',
                backgroundColor: 'var(--bg-page)',
                color: 'var(--text-main)',
                fontSize: '0.86rem',
                fontWeight: 600,
              }}
            >
              <option value="" disabled>
                Not tracked yet
              </option>
              {APPLICATION_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="job-detail-notes"
              style={{
                display: 'block',
                fontSize: '0.78rem',
                fontWeight: 600,
                color: 'var(--text-dim)',
                marginBottom: 6,
              }}
            >
              Notes{notes.length > 0 ? ` (${notes.length})` : ''}
            </label>
            <textarea
              id="job-detail-notes"
              rows={3}
              value={notesDraft}
              onChange={(e) => setNotesDraft(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter' && notesDraft.trim()) {
                  e.preventDefault();
                  void onCreateNote();
                }
              }}
              placeholder="Add a note (recruiter details, compensation, interview prep)..."
              style={{
                width: '100%',
                padding: '8px 10px',
                borderRadius: 8,
                border: '1px solid var(--border-subtle)',
                backgroundColor: 'var(--bg-page)',
                color: 'var(--text-main)',
                fontSize: '0.84rem',
                resize: 'vertical',
                boxSizing: 'border-box',
              }}
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={isSavingNote || !notesDraft.trim()}
              onClick={() => void onCreateNote()}
              style={{ marginTop: 8, width: '100%', justifyContent: 'center' }}
            >
              {isSavingNote ? 'Saving...' : 'Save Note'}
            </Button>

            <div
              aria-label="Note Feed"
              style={{
                marginTop: 12,
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
                maxHeight: 320,
                overflowY: 'auto',
              }}
            >
              {notes.length === 0 ? (
                <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>
                  No notes added yet.
                </div>
              ) : (
                notes.map((note) => {
                  const isEditing = editingNoteId === note.id;
                  return (
                    <div
                      key={note.id}
                      style={{
                        padding: '8px 10px',
                        borderRadius: 8,
                        border: '1px solid var(--border-subtle)',
                        backgroundColor: 'var(--bg-card-subtle)',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 6,
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                        }}
                      >
                        <span style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>
                          {formatNoteDate(note.updatedAt || note.createdAt)}
                        </span>
                        {!isEditing && (
                          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            <button
                              type="button"
                              aria-label="Edit note"
                              disabled={isSavingNote}
                              onClick={() => handleStartEdit(note)}
                              style={{
                                background: 'none',
                                border: 'none',
                                padding: 2,
                                color: 'var(--text-dim)',
                                cursor: 'pointer',
                                display: 'inline-flex',
                              }}
                            >
                              <Edit3 size={12} />
                            </button>
                            <button
                              type="button"
                              aria-label="Delete note"
                              disabled={isSavingNote}
                              onClick={() => void onDeleteNote(note.id)}
                              style={{
                                background: 'none',
                                border: 'none',
                                padding: 2,
                                color: 'var(--text-dim)',
                                cursor: 'pointer',
                                display: 'inline-flex',
                              }}
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        )}
                      </div>

                      {isEditing ? (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                          <textarea
                            rows={2}
                            value={editingContent}
                            onChange={(e) => setEditingContent(e.target.value)}
                            style={{
                              width: '100%',
                              padding: '6px 8px',
                              borderRadius: 6,
                              border: '1px solid var(--border-subtle)',
                              backgroundColor: 'var(--bg-page)',
                              color: 'var(--text-main)',
                              fontSize: '0.82rem',
                              resize: 'vertical',
                              boxSizing: 'border-box',
                            }}
                          />
                          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => setEditingNoteId(null)}
                              style={{ height: 24, fontSize: '0.74rem', padding: '0 8px' }}
                            >
                              <X size={12} />
                              <span>Cancel</span>
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              aria-label="Save edited note"
                              disabled={isSavingNote || !editingContent.trim()}
                              onClick={() => void handleConfirmEdit(note.id)}
                              style={{ height: 24, fontSize: '0.74rem', padding: '0 8px' }}
                            >
                              <Check size={12} />
                              <span>Save</span>
                            </Button>
                          </div>
                        </div>
                      ) : (
                        <div
                          style={{
                            fontSize: '0.82rem',
                            lineHeight: 1.5,
                            color: 'var(--text-main)',
                            whiteSpace: 'pre-wrap',
                            wordBreak: 'break-word',
                          }}
                        >
                          {note.content}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </CardContent>
      </Card>
    </aside>
  );
};
