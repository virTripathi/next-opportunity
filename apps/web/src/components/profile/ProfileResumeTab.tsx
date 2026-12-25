import React, { useState, useEffect } from 'react';
import { FileText, Upload, CheckCircle2, AlertCircle, Trash2, Sparkles } from 'lucide-react';
import type {
  CandidateProfile,
  CandidateSkill,
  DocumentExtractionResult,
  OnboardingReadiness,
  Seniority,
  WorkMode,
} from '@runglane/shared-types';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { ConfirmButton } from '../ui/confirm-button';
import { api } from '../../api/client';
import { byokVaultStore } from '../../crypto/byok-vault.store';
import { ResumeExtractionError, useResumeIngestion } from '../../hooks/useResumeIngestion';
import { SkillsChipsEditor } from './SkillsChipsEditor';
import { TargetRolesEditor } from './TargetRolesEditor';
import { ProfileExperiencesCard } from './ProfileExperiencesCard';

interface ProfileResumeTabProps {
  userProfile?: CandidateProfile | null;
  onRefreshProfile?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}

function serializeResumeDraft(
  skills: CandidateSkill[],
  targetTitles: string[],
  headline: string,
  bio: string,
): string {
  return JSON.stringify({ skills, targetTitles, headline, bio });
}

/**
 * Resume upload, extraction sync, skills list, and target roles editor inside the Profile hub.
 */
export const ProfileResumeTab: React.FC<ProfileResumeTabProps> = ({
  userProfile,
  onRefreshProfile,
  onDirtyChange,
}) => {
  const { isWorking, statusMessage, parseResume, storeResumeOnly, saveCandidateSetup } =
    useResumeIngestion();

  const [skills, setSkills] = useState<CandidateSkill[]>(userProfile?.skills || []);
  const [targetTitles, setTargetTitles] = useState<string[]>(userProfile?.targetTitles || []);
  const [headline, setHeadline] = useState<string>(userProfile?.headline || '');
  const [bio, setBio] = useState<string>(userProfile?.bio || '');
  const [readiness, setReadiness] = useState<OnboardingReadiness | null>(null);
  const [isByokUnlocked, setIsByokUnlocked] = useState<boolean>(byokVaultStore.isUnlocked());
  const [extractingDocId, setExtractingDocId] = useState<string | null>(null);
  const [savedSnapshot, setSavedSnapshot] = useState<string>(() =>
    serializeResumeDraft(
      userProfile?.skills || [],
      userProfile?.targetTitles || [],
      userProfile?.headline || '',
      userProfile?.bio || '',
    ),
  );
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [retryDoc, setRetryDoc] = useState<ResumeExtractionError | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!userProfile) return;
    const nextSkills = userProfile.skills || [];
    const nextTitles = userProfile.targetTitles || [];
    const nextHeadline = userProfile.headline || '';
    const nextBio = userProfile.bio || '';
    setSkills(nextSkills);
    setTargetTitles(nextTitles);
    setHeadline(nextHeadline);
    setBio(nextBio);
    setSavedSnapshot(serializeResumeDraft(nextSkills, nextTitles, nextHeadline, nextBio));
  }, [userProfile]);

  useEffect(() => {
    const dirty = serializeResumeDraft(skills, targetTitles, headline, bio) !== savedSnapshot;
    onDirtyChange?.(dirty);
  }, [skills, targetTitles, headline, bio, savedSnapshot, onDirtyChange]);

  const refreshReadiness = () => {
    void api
      .getOnboardingReadiness()
      .then(setReadiness)
      .catch((err: unknown) => setErrorMsg(err instanceof Error ? err.message : String(err)));
  };

  useEffect(() => {
    setIsByokUnlocked(byokVaultStore.isUnlocked());
    const unsub = byokVaultStore.subscribe(() => {
      setIsByokUnlocked(byokVaultStore.isUnlocked());
    });
    refreshReadiness();
    return unsub;
  }, []);

  const docs = userProfile?.documents ?? [];
  const doc =
    docs.find((d) => d.type === 'cv' && d.isPrimary) ??
    docs.find((d) => d.type === 'cv') ??
    docs[0];
  const activeFileName = doc?.fileName || doc?.title || 'No resume uploaded';

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const applyAndSaveExtraction = async (
    documentId: string | null,
    extraction: DocumentExtractionResult,
    successToast: string,
  ) => {
    const nextSkills: CandidateSkill[] =
      extraction.skills && extraction.skills.length > 0
        ? extraction.skills.map((s) => ({
            name: s.name,
            ...(s.years !== undefined ? { years: s.years } : {}),
            category: s.category as CandidateSkill['category'],
          }))
        : skills;

    const nextTitles =
      extraction.targetTitles && extraction.targetTitles.length > 0
        ? extraction.targetTitles
        : targetTitles;

    const nextHeadline = extraction.headline || headline;
    const nextBio = extraction.bioSummary || bio;
    const nextWorkModes = (extraction.inferredWorkModes as WorkMode[] | undefined)?.length
      ? (extraction.inferredWorkModes as WorkMode[])
      : (userProfile?.targetWorkModes as WorkMode[]) || ['remote'];
    const nextSeniority = (extraction.inferredSeniority as Seniority[] | undefined)?.length
      ? (extraction.inferredSeniority as Seniority[])
      : (userProfile?.targetSeniority as Seniority[]) || ['senior'];

    setSkills(nextSkills);
    setTargetTitles(nextTitles);
    setHeadline(nextHeadline);
    setBio(nextBio);

    await saveCandidateSetup({
      name: userProfile?.name || 'Candidate',
      headline: nextHeadline,
      bio: nextBio,
      targetCompensation: userProfile?.targetCompensation || undefined,
      skills: nextSkills,
      targetTitles: nextTitles,
      targetWorkModes: nextWorkModes,
      targetSeniority: nextSeniority,
      documentId,
    });

    setSavedSnapshot(serializeResumeDraft(nextSkills, nextTitles, nextHeadline, nextBio));
    showToast(successToast);
    refreshReadiness();
    onRefreshProfile?.();
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setRetryDoc(null);

    setErrorMsg(null);
    try {
      const canRunExtraction =
        isByokUnlocked || (readiness ? readiness.freeCvExtractionAvailable : true);

      if (!canRunExtraction) {
        await storeResumeOnly(file, file.name);
        showToast(
          `Stored ${file.name}. Add an AI key in Connections to extract skills from this resume.`,
        );
        onRefreshProfile?.();
        return;
      }

      const { documentId, extraction } = await parseResume({ file, title: file.name });
      await applyAndSaveExtraction(documentId, extraction, `Uploaded and synced ${file.name}`);
    } catch (err: any) {
      if (err instanceof ResumeExtractionError) setRetryDoc(err);
      setErrorMsg(err?.message || 'Failed to process resume.');
    }
  };

  const handleExtractStoredDocument = async (documentId: string, displayName: string) => {
    setErrorMsg(null);
    setExtractingDocId(documentId);
    try {
      const extraction = await api.extractDocument(documentId, { syncAutofill: true });
      await applyAndSaveExtraction(documentId, extraction, `Extracted and synced ${displayName}`);
      setRetryDoc(null);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to extract resume.');
    } finally {
      setExtractingDocId(null);
    }
  };

  const handleSaveChanges = async () => {
    setErrorMsg(null);
    try {
      await saveCandidateSetup({
        name: userProfile?.name || 'Candidate',
        headline,
        bio,
        targetCompensation: userProfile?.targetCompensation || undefined,
        skills,
        targetTitles,
        targetWorkModes: (userProfile?.targetWorkModes as WorkMode[]) || ['remote'],
        targetSeniority: (userProfile?.targetSeniority as Seniority[]) || ['senior'],
      });
      setSavedSnapshot(serializeResumeDraft(skills, targetTitles, headline, bio));
      showToast('Resume criteria saved.');
      onRefreshProfile?.();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to save skills and target roles.');
    }
  };

  const handleSetPrimaryDocument = async (id: string) => {
    if (typeof api.setPrimaryDocument !== 'function') return;
    setErrorMsg(null);
    try {
      await api.setPrimaryDocument(id);
      showToast('Primary document updated.');
      onRefreshProfile?.();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to set primary document.');
    }
  };

  const handleDeleteDocument = async (id: string) => {
    if (typeof api.deleteDocument !== 'function') return;
    setErrorMsg(null);
    try {
      await api.deleteDocument(id);
      showToast('Document deleted.');
      onRefreshProfile?.();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to delete document.');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {toastMessage && (
        <div
          role="status"
          style={{
            padding: '10px 14px',
            borderRadius: 8,
            backgroundColor: 'rgba(16, 185, 129, 0.1)',
            border: '1px solid rgba(16, 185, 129, 0.25)',
            color: 'var(--status-green-text)',
            fontSize: '0.84rem',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <CheckCircle2 size={16} />
          <span>{toastMessage}</span>
        </div>
      )}

      {errorMsg && (
        <div
          role="alert"
          style={{
            padding: '10px 14px',
            borderRadius: 8,
            backgroundColor: 'rgba(239, 68, 68, 0.08)',
            border: '1px solid rgba(239, 68, 68, 0.25)',
            color: 'var(--status-red-text)',
            fontSize: '0.84rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertCircle size={16} />
            <span>{errorMsg}</span>
            {retryDoc && (
              <button
                type="button"
                disabled={Boolean(extractingDocId)}
                onClick={() => handleExtractStoredDocument(retryDoc.documentId, retryDoc.fileName)}
              >
                Retry extraction
              </button>
            )}
          </div>
          <button
            type="button"
            aria-label="Dismiss error"
            onClick={() => setErrorMsg(null)}
            style={{
              background: 'none',
              border: 'none',
              color: 'inherit',
              cursor: 'pointer',
              fontWeight: 700,
            }}
          >
            ×
          </button>
        </div>
      )}

      <Card style={{ padding: '18px 20px' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 14,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div
              style={{
                width: 40,
                height: 40,
                borderRadius: 8,
                backgroundColor: 'var(--bg-card-subtle)',
                border: '1px solid var(--border-subtle)',
                color: 'var(--accent-primary)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <FileText size={19} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <h2 style={{ fontSize: '1rem', fontWeight: 700, margin: 0 }}>{activeFileName}</h2>
                <Badge variant={skills.length > 0 ? 'green' : 'subtle'}>
                  {skills.length > 0 ? 'Active' : 'Awaiting upload'}
                </Badge>
              </div>
              <p style={{ fontSize: '0.8rem', color: 'var(--text-dim)', margin: '2px 0 0' }}>
                {skills.length} skills · {targetTitles.length} target roles
              </p>
            </div>
          </div>

          <label
            className="ui-btn ui-btn-secondary"
            style={{
              cursor: isWorking ? 'not-allowed' : 'pointer',
              padding: '7px 14px',
              fontSize: '0.84rem',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              borderRadius: 8,
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-card-subtle)',
              color: 'var(--text-main)',
              fontWeight: 600,
            }}
          >
            <Upload size={14} />
            <span>{isWorking ? statusMessage || 'Processing...' : 'Upload New Resume'}</span>
            <input
              type="file"
              accept=".pdf,.txt,.md"
              style={{ display: 'none' }}
              onChange={handleFileUpload}
              disabled={isWorking}
            />
          </label>
        </div>

        {docs.length > 0 && (
          <div
            style={{
              marginTop: 16,
              paddingTop: 14,
              borderTop: '1px solid var(--border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-dim)' }}>
              Uploaded Documents ({docs.length})
            </div>
            {docs.map((item) => {
              const displayName = item.fileName || item.title || 'Untitled';
              return (
                <div
                  key={item.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    padding: '8px 10px',
                    borderRadius: 8,
                    border: '1px solid var(--border-subtle)',
                    backgroundColor: 'var(--bg-card-subtle)',
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span style={{ fontSize: '0.84rem', fontWeight: 600 }}>{displayName}</span>
                    <Badge variant={item.isPrimary ? 'green' : 'subtle'}>
                      {item.isPrimary ? 'Primary' : item.type}
                    </Badge>
                    <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>
                      {item.storageProvider}
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    {item.type === 'cv' && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`Extract ${displayName} with AI`}
                        disabled={extractingDocId === item.id || isWorking}
                        onClick={() => handleExtractStoredDocument(item.id, displayName)}
                      >
                        <Sparkles size={13} />
                        {extractingDocId === item.id ? 'Extracting...' : 'Extract'}
                      </Button>
                    )}
                    {!item.isPrimary && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`Set ${displayName} as primary`}
                        onClick={() => handleSetPrimaryDocument(item.id)}
                      >
                        Set Primary
                      </Button>
                    )}
                    <ConfirmButton
                      variant="icon"
                      triggerLabel={`Delete document ${displayName}`}
                      onConfirm={() => handleDeleteDocument(item.id)}
                    >
                      <Trash2 size={14} />
                    </ConfirmButton>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Card>
        <CardHeader>
          <CardTitle as="h2">Roles & Skills</CardTitle>
          <CardDescription>Used to match and score openings across job sources.</CardDescription>
        </CardHeader>
        <CardContent style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
          <TargetRolesEditor titles={targetTitles} onChange={setTargetTitles} />
          <SkillsChipsEditor skills={skills} onChange={setSkills} />

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <Button type="button" onClick={handleSaveChanges} disabled={isWorking}>
              {isWorking ? 'Saving...' : 'Save Roles & Skills'}
            </Button>
          </div>
        </CardContent>
      </Card>

      <ProfileExperiencesCard
        experiences={userProfile?.experiences ?? []}
        onRefreshProfile={onRefreshProfile}
        onError={setErrorMsg}
        onToast={showToast}
      />
    </div>
  );
};
