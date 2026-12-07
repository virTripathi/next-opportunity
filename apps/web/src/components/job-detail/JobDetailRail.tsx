import React from 'react';
import { Bookmark, Download, ExternalLink, FolderPlus } from 'lucide-react';
import {
  isSafeHttpUrl,
  type ApplicationStatus,
  type JobRecord,
  type JobWorkspaceSummary,
} from '@next-opportunity/shared-types';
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
  workspace?: JobWorkspaceSummary | null;
  hasSafeApplyUrl: boolean;
  currentStatus: ApplicationStatus | null;
  isAppliedOrFurther: boolean;
  notesDraft: string;
  setNotesDraft: (val: string) => void;
  isSavingStatus: boolean;
  isCreatingWorkspace: boolean;
  hasGoogleDrive: boolean;
  driveFolderUrl: string | null;
  onApplyJob: (job: JobRecord) => Promise<void> | void;
  onToggleBookmark: () => void;
  onStatusChange: (status: ApplicationStatus) => void;
  onSaveNotes: () => void;
  onCreateDriveWorkspace: () => void;
  onNavigateConnections: () => void;
  onDownloadBrief: () => void;
}

/**
 * Sticky right rail for JobDetailView housing application stage controls and Drive dossier export.
 */
export const JobDetailRail: React.FC<JobDetailRailProps> = ({
  job,
  workspace,
  hasSafeApplyUrl,
  currentStatus,
  isAppliedOrFurther,
  notesDraft,
  setNotesDraft,
  isSavingStatus,
  isCreatingWorkspace,
  hasGoogleDrive,
  driveFolderUrl,
  onApplyJob,
  onToggleBookmark,
  onStatusChange,
  onSaveNotes,
  onCreateDriveWorkspace,
  onNavigateConnections,
  onDownloadBrief,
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

      <Card>
        <CardHeader>
          <CardTitle as="h2">Dossier & Brief</CardTitle>
        </CardHeader>
        <CardContent style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {hasGoogleDrive ? (
            <>
              {workspace?.storageProvider === 'google_drive' &&
              driveFolderUrl &&
              isSafeHttpUrl(driveFolderUrl) ? (
                <a
                  href={driveFolderUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ textDecoration: 'none' }}
                >
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    style={{ width: '100%', justifyContent: 'center' }}
                  >
                    <ExternalLink size={14} />
                    <span>Open Drive Folder</span>
                  </Button>
                </a>
              ) : null}
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={isCreatingWorkspace}
                onClick={onCreateDriveWorkspace}
                style={{ width: '100%', justifyContent: 'center' }}
              >
                <FolderPlus size={14} />
                <span>
                  {isCreatingWorkspace
                    ? 'Saving to Drive...'
                    : workspace?.storageProvider === 'google_drive'
                      ? 'Update Drive Dossier'
                      : 'Save Dossier to Google Drive'}
                </span>
              </Button>
            </>
          ) : (
            <>
              <p
                style={{
                  margin: 0,
                  fontSize: '0.8rem',
                  color: 'var(--text-dim)',
                  lineHeight: 1.45,
                }}
              >
                Connect Google Drive to sync job dossiers directly into your Drive folder.
              </p>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={onNavigateConnections}
                style={{ width: '100%', justifyContent: 'center' }}
              >
                Connect Google Drive
              </Button>
            </>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onDownloadBrief}
            style={{ width: '100%', justifyContent: 'center' }}
          >
            <Download size={14} />
            <span>Download Brief (.md)</span>
          </Button>
        </CardContent>
      </Card>
    </aside>
  );
};
