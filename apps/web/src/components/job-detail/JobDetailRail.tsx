import React from 'react';
import { Bookmark, ExternalLink } from 'lucide-react';
import { type ApplicationStatus, type JobRecord } from '@next-opportunity/shared-types';
import { Button } from '../ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';

const PIPELINE_STATUS_OPTIONS: { value: ApplicationStatus; label: string }[] = [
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
  notesDraft: string;
  setNotesDraft: (val: string) => void;
  isSavingStatus: boolean;
  onApplyJob: (job: JobRecord) => Promise<void> | void;
  onToggleBookmark: () => void;
  onStatusChange: (status: ApplicationStatus) => void;
  onSaveNotes: () => void;
}

/**
 * Sticky right rail for JobDetailView housing application stage controls.
 */
export const JobDetailRail: React.FC<JobDetailRailProps> = ({
  job,
  hasSafeApplyUrl,
  currentStatus,
  isAppliedOrFurther,
  notesDraft,
  setNotesDraft,
  isSavingStatus,
  onApplyJob,
  onToggleBookmark,
  onStatusChange,
  onSaveNotes,
}) => {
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
              Pipeline Stage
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
              {PIPELINE_STATUS_OPTIONS.map((opt) => (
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
              Notes
            </label>
            <textarea
              id="job-detail-notes"
              rows={3}
              value={notesDraft}
              onChange={(e) => setNotesDraft(e.target.value)}
              placeholder="Recruiter details, compensation notes, referral contacts..."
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
              disabled={isSavingStatus}
              onClick={onSaveNotes}
              style={{ marginTop: 8, width: '100%', justifyContent: 'center' }}
            >
              Save Notes
            </Button>
          </div>
        </CardContent>
      </Card>
    </aside>
  );
};
