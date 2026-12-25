import React, { useEffect, useRef, useState } from 'react';
import {
  FileText,
  UploadCloud,
  ArrowRight,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  KeyRound,
  Link2,
  ExternalLink,
} from 'lucide-react';
import {
  BYOK_PROVIDER_CATALOG,
  type ByokCredentials,
  type CandidateProfile,
  type CandidateSkill,
  type DocumentExtractionResult,
  type ExtractedExperience,
  type LocationOption,
  type OnboardingReadiness,
  type WorkMode,
  type Seniority,
} from '@runglane/shared-types';
import { api } from '../api/client';
import { byokVaultStore } from '../crypto/byok-vault.store';
import {
  connectExtensionWithCode,
  pingExtension,
  syncExtensionByok,
} from '../utils/extension-bridge';
import { BrandMark } from './BrandMark';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { useResumeIngestion } from '../hooks/useResumeIngestion';
import { SkillsChipsEditor } from './profile/SkillsChipsEditor';
import { TargetRolesEditor } from './profile/TargetRolesEditor';
import { WorkCriteriaFields } from './profile/WorkCriteriaFields';
import { MinimumCompensationField } from './profile/MinimumCompensationField';
import { AuthorizedCountrySelect } from './profile/AuthorizedCountrySelect';
import { LocationSearchPicker } from './profile/LocationSearchPicker';
import { ByokCredentialsForm } from './profile/ByokCredentialsForm';

export const BYOK_SKIPPED_STORAGE_KEY = 'no_byok_skipped_onboarding';

interface UserSetupJourneyProps {
  user: { id: string; email: string; name?: string; role?: string };
  initialProfile?: CandidateProfile | null;
  allowOllama?: boolean;
  onComplete: () => void;
  onSkip?: () => void;
  onLogout?: () => void;
}

/**
 * Minimal, distraction-free onboarding flow:
 * 1) Upload/paste resume (using included 1st-CV server scan if no BYOK key yet) or enter criteria manually.
 * 2) Confirm extracted roles, skills, work mode, and seniority.
 * 3) Optionally connect a personal AI provider key and Chrome extension before entering Radar.
 */
export const UserSetupJourney: React.FC<UserSetupJourneyProps> = ({
  user,
  initialProfile,
  allowOllama = true,
  onComplete,
  onSkip,
  onLogout,
}) => {
  const { isWorking, statusMessage, parseResume, saveCandidateSetup } = useResumeIngestion();

  const [step, setStep] = useState<'ingest' | 'verify' | 'connect-ai'>('ingest');
  const [entryMode, setEntryMode] = useState<'upload' | 'manual'>('upload');

  const [file, setFile] = useState<File | null>(null);
  const [textCV, setTextCV] = useState('');
  const [uploadedDocumentId, setUploadedDocumentId] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [readiness, setReadiness] = useState<OnboardingReadiness | null>(null);
  const [isByokUnlocked, setIsByokUnlocked] = useState<boolean>(byokVaultStore.isUnlocked());
  const [unlockedCreds, setUnlockedCreds] = useState<ByokCredentials | null>(
    byokVaultStore.getUnlockedCredentials(),
  );
  const [showInlineByokInIngest, setShowInlineByokInIngest] = useState(false);

  const [extensionVersion, setExtensionVersion] = useState<string | null>(null);
  const [connectingExtension, setConnectingExtension] = useState(false);
  const [extensionConnectedEmail, setExtensionConnectedEmail] = useState<string | null>(null);
  const [extensionError, setExtensionError] = useState<string | null>(null);

  const [name, setName] = useState(initialProfile?.name || user.name || '');
  const [headline, setHeadline] = useState(initialProfile?.headline || '');
  const [bio, setBio] = useState(initialProfile?.bio || '');
  const [skills, setSkills] = useState<CandidateSkill[]>(initialProfile?.skills || []);
  const [targetTitles, setTargetTitles] = useState<string[]>(initialProfile?.targetTitles || []);
  const [targetWorkModes, setTargetWorkModes] = useState<WorkMode[]>(
    (initialProfile?.targetWorkModes as WorkMode[]) || ['remote'],
  );
  const [targetSeniority, setTargetSeniority] = useState<Seniority[]>(
    (initialProfile?.targetSeniority as Seniority[]) || ['senior'],
  );
  const [minimumCompensation, setMinimumCompensation] = useState(
    initialProfile?.targetCompensation || '',
  );
  const [authorizedCountries, setAuthorizedCountries] = useState<string[]>(
    initialProfile?.authorizedCountries || [],
  );
  const [preferredLocations, setPreferredLocations] = useState<LocationOption[]>(
    initialProfile?.preferredLocations || [],
  );
  const [extractedExperiences, setExtractedExperiences] = useState<ExtractedExperience[]>([]);

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setIsByokUnlocked(byokVaultStore.isUnlocked());
    setUnlockedCreds(byokVaultStore.getUnlockedCredentials());
    const unsub = byokVaultStore.subscribe(() => {
      setIsByokUnlocked(byokVaultStore.isUnlocked());
      setUnlockedCreds(byokVaultStore.getUnlockedCredentials());
    });

    void api
      .getOnboardingReadiness()
      .then(setReadiness)
      .catch((err: unknown) => setErrorMessage(err instanceof Error ? err.message : String(err)));

    return unsub;
  }, []);

  useEffect(() => {
    if (step !== 'connect-ai') return;
    let cancelled = false;
    void pingExtension()
      .then((res) => {
        if (!cancelled) {
          setExtensionVersion(res.installed ? res.version || 'installed' : null);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [step]);

  const applyExtractionPreview = (extraction: DocumentExtractionResult) => {
    if (extraction.headline) setHeadline(extraction.headline);
    if (extraction.bioSummary) setBio(extraction.bioSummary);
    if (extraction.skills && extraction.skills.length > 0) {
      setSkills(
        extraction.skills.map((s) => ({
          name: s.name,
          ...(s.years !== undefined ? { years: s.years } : {}),
          category: s.category as CandidateSkill['category'],
        })),
      );
    }
    if (extraction.targetTitles && extraction.targetTitles.length > 0) {
      setTargetTitles(extraction.targetTitles);
    }
    if (extraction.inferredSeniority && extraction.inferredSeniority.length > 0) {
      setTargetSeniority(extraction.inferredSeniority as Seniority[]);
    }
    if (extraction.inferredWorkModes && extraction.inferredWorkModes.length > 0) {
      setTargetWorkModes(extraction.inferredWorkModes as WorkMode[]);
    }
    if (extraction.experiences && extraction.experiences.length > 0) {
      setExtractedExperiences(extraction.experiences);
    }
    const countryCode = extraction.autofillContact?.countryCode?.trim().toUpperCase();
    if (countryCode && countryCode.length === 2 && authorizedCountries.length === 0) {
      setAuthorizedCountries([countryCode]);
    }
    const city = extraction.autofillContact?.city?.trim();
    if (city && preferredLocations.length === 0 && typeof api.searchLocations === 'function') {
      void api
        .searchLocations(city, 5)
        .then((matches) => {
          const picked =
            (countryCode ? matches.find((m) => m.countryIso2 === countryCode) : undefined) ??
            matches[0];
          if (picked) {
            setPreferredLocations((prev) =>
              prev.some((p) => p.id === picked.id) ? prev : [...prev, picked],
            );
          }
        })
        .catch(() => {});
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files?.[0];
    if (!selected) return;
    setFile(selected);
    setErrorMessage(null);
  };

  const handleParseContinue = async () => {
    setErrorMessage(null);
    try {
      const result = await parseResume({
        file,
        text: textCV,
        title: file?.name || 'Resume.txt',
      });
      setUploadedDocumentId(result.documentId);
      applyExtractionPreview(result.extraction);
      setStep('verify');
    } catch (err: any) {
      setErrorMessage(err?.message || 'Could not parse resume. Try pasting text or manual entry.');
    }
  };

  const persistCandidateSetup = async () => {
    await saveCandidateSetup({
      name: name.trim() || user.name || 'Candidate',
      headline,
      bio,
      targetCompensation: minimumCompensation,
      skills,
      targetTitles,
      targetWorkModes,
      targetSeniority,
      authorizedCountries,
      preferredLocations,
      experiences: extractedExperiences,
      documentId: uploadedDocumentId,
    });
    localStorage.setItem(`no_onboarding_completed_${user.id}`, 'true');
  };

  const handleSaveCriteriaAndNext = async () => {
    setErrorMessage(null);
    try {
      await persistCandidateSetup();
      setStep('connect-ai');
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to save profile.');
    }
  };

  const handleSaveManualAndNext = async () => {
    setErrorMessage(null);
    try {
      await persistCandidateSetup();
      setStep('connect-ai');
    } catch (err: any) {
      setErrorMessage(err?.message || 'Failed to save profile.');
    }
  };

  const handleFinishSetup = (skippedAi: boolean) => {
    try {
      if (skippedAi && !byokVaultStore.isUnlocked()) {
        sessionStorage.setItem(BYOK_SKIPPED_STORAGE_KEY, 'true');
      } else {
        sessionStorage.removeItem(BYOK_SKIPPED_STORAGE_KEY);
      }
    } catch {
      // Ignore sessionStorage restrictions
    }
    onComplete();
  };

  const handleConnectExtension = async () => {
    setConnectingExtension(true);
    setExtensionError(null);
    try {
      const { code } = await api.createExtensionHandoffCode();
      const connectedUser = await connectExtensionWithCode(code);
      const syncPayload = await byokVaultStore.exportForExtension(user.id).catch(() => null);
      if (syncPayload) {
        await syncExtensionByok(syncPayload).catch(() => undefined);
      }
      setExtensionConnectedEmail(connectedUser.email);
    } catch (err) {
      setExtensionError(
        err instanceof Error ? err.message : 'Unable to connect the installed Chrome extension.',
      );
    } finally {
      setConnectingExtension(false);
    }
  };

  const freeExtractionExhausted =
    readiness !== null && !readiness.freeCvExtractionAvailable && !isByokUnlocked;

  return (
    <main style={{ maxWidth: 680, margin: '0 auto', padding: '32px 20px 80px' }}>
      {/* Minimal Top Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 32,
        }}
      >
        <BrandMark size={22} wordmarkSize="1rem" />

        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          {onSkip && (
            <button
              type="button"
              onClick={onSkip}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--text-dim)',
                cursor: 'pointer',
                fontSize: '0.84rem',
                fontWeight: 500,
              }}
            >
              Skip for now
            </button>
          )}
          {onLogout && (
            <button
              type="button"
              onClick={onLogout}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--text-dim)',
                cursor: 'pointer',
                fontSize: '0.84rem',
              }}
            >
              Log out
            </button>
          )}
        </div>
      </div>

      {errorMessage && (
        <div
          role="alert"
          style={{
            backgroundColor: 'rgba(239, 68, 68, 0.08)',
            border: '1px solid rgba(239, 68, 68, 0.25)',
            color: 'var(--status-red-text)',
            padding: '10px 14px',
            borderRadius: 8,
            marginBottom: 20,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontSize: '0.86rem',
          }}
        >
          <AlertCircle size={16} />
          <span>{errorMessage}</span>
        </div>
      )}

      {step === 'ingest' && (
        <div
          style={{
            backgroundColor: 'var(--bg-card)',
            borderRadius: 'var(--vira-radius, 12px)',
            border: '1px solid var(--border-subtle)',
            boxShadow: 'var(--shadow-card)',
            padding: '32px',
          }}
        >
          <div style={{ marginBottom: 24 }}>
            <h1
              style={{
                fontSize: '1.5rem',
                fontWeight: 700,
                letterSpacing: '-0.02em',
                color: 'var(--text-main)',
                marginBottom: 6,
              }}
            >
              {entryMode === 'upload' ? 'Add your resume' : 'Set your role and skills'}
            </h1>
            <p style={{ color: 'var(--text-dim)', fontSize: '0.9rem' }}>
              {entryMode === 'upload'
                ? 'We extract your roles and skills to match relevant openings.'
                : 'Enter a target role and skills to start matching jobs.'}
            </p>
          </div>

          {entryMode === 'upload' ? (
            <div>
              {freeExtractionExhausted && (
                <div
                  style={{
                    marginBottom: 16,
                    padding: '12px 14px',
                    borderRadius: 8,
                    border: '1px solid var(--border-subtle)',
                    backgroundColor: 'var(--bg-card-subtle)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                    fontSize: '0.84rem',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 10,
                      flexWrap: 'wrap',
                    }}
                  >
                    <span style={{ color: 'var(--text-main)' }}>
                      Your included first resume scan was already used. Add an AI key to extract
                      skills from another resume, or enter criteria manually.
                    </span>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => setShowInlineByokInIngest((prev) => !prev)}
                    >
                      <KeyRound size={14} />
                      <span>{showInlineByokInIngest ? 'Hide AI Key' : 'Add AI Key'}</span>
                    </Button>
                  </div>
                  {showInlineByokInIngest && (
                    <ByokCredentialsForm
                      allowOllama={allowOllama}
                      submitLabel="Verify & Save Key"
                      onSaved={() => {
                        setShowInlineByokInIngest(false);
                        setErrorMessage(null);
                      }}
                      onCancel={() => setShowInlineByokInIngest(false)}
                    />
                  )}
                </div>
              )}

              <div
                role="button"
                tabIndex={0}
                aria-label="Upload resume file"
                onClick={() => fileInputRef.current?.click()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                style={{
                  border: '1.5px dashed var(--border-medium)',
                  borderRadius: 10,
                  padding: '36px 20px',
                  textAlign: 'center',
                  cursor: 'pointer',
                  backgroundColor: 'var(--bg-card-subtle)',
                  marginBottom: 16,
                }}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  aria-label="Upload resume file input"
                  accept=".pdf,.txt,.md"
                  style={{ display: 'none' }}
                  onChange={handleFileChange}
                />
                <div
                  style={{
                    color: 'var(--accent-primary)',
                    display: 'inline-flex',
                    marginBottom: 10,
                  }}
                >
                  {file ? <FileText size={24} /> : <UploadCloud size={24} />}
                </div>
                {file ? (
                  <div>
                    <div
                      style={{ fontWeight: 600, fontSize: '0.95rem', color: 'var(--text-main)' }}
                    >
                      {file.name}
                    </div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-dim)', marginTop: 4 }}>
                      {(file.size / 1024).toFixed(1)} KB · Click to replace
                    </div>
                  </div>
                ) : (
                  <div>
                    <div
                      style={{ fontWeight: 600, fontSize: '0.95rem', color: 'var(--text-main)' }}
                    >
                      Drop your resume here or browse
                    </div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-dim)', marginTop: 4 }}>
                      PDF, Markdown, or plain text
                    </div>
                  </div>
                )}
              </div>

              <details style={{ marginBottom: 24, fontSize: '0.84rem', color: 'var(--text-dim)' }}>
                <summary style={{ cursor: 'pointer', fontWeight: 500 }}>
                  Or paste resume text
                </summary>
                <textarea
                  aria-label="Paste resume text"
                  rows={5}
                  value={textCV}
                  onChange={(e) => setTextCV(e.target.value)}
                  placeholder="Paste resume text..."
                  style={{
                    width: '100%',
                    marginTop: 10,
                    padding: 10,
                    borderRadius: 8,
                    border: '1px solid var(--border-subtle)',
                    backgroundColor: 'var(--bg-page)',
                    color: 'var(--text-main)',
                    fontSize: '0.84rem',
                  }}
                />
              </details>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 12,
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    setEntryMode('manual');
                    setErrorMessage(null);
                  }}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text-dim)',
                    cursor: 'pointer',
                    fontSize: '0.84rem',
                    fontWeight: 500,
                    textDecoration: 'underline',
                  }}
                >
                  Enter role & skills manually
                </button>

                <Button
                  type="button"
                  onClick={handleParseContinue}
                  disabled={isWorking || (!file && !textCV.trim())}
                >
                  {isWorking ? (
                    <>
                      <RefreshCw size={15} className="animate-spin" />
                      {statusMessage || 'Reading resume...'}
                    </>
                  ) : (
                    <>
                      Continue
                      <ArrowRight size={15} />
                    </>
                  )}
                </Button>
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
              <TargetRolesEditor titles={targetTitles} onChange={setTargetTitles} />
              <SkillsChipsEditor skills={skills} onChange={setSkills} />
              <WorkCriteriaFields
                workModes={targetWorkModes}
                seniority={targetSeniority}
                onWorkModesChange={setTargetWorkModes}
                onSeniorityChange={setTargetSeniority}
              />
              <AuthorizedCountrySelect
                authorizedCountries={authorizedCountries}
                onChange={setAuthorizedCountries}
              />
              <LocationSearchPicker
                selectedLocations={preferredLocations}
                onChange={setPreferredLocations}
              />

              <details
                style={{
                  borderTop: '1px solid var(--border-subtle)',
                  paddingTop: 14,
                }}
              >
                <summary
                  style={{
                    cursor: 'pointer',
                    fontSize: '0.84rem',
                    fontWeight: 600,
                    color: 'var(--text-dim)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <ChevronDown size={14} />
                  Optional details
                </summary>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                    gap: 12,
                    marginTop: 14,
                  }}
                >
                  <div>
                    <label
                      htmlFor="setup-manual-name"
                      style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-dim)' }}
                    >
                      Name
                    </label>
                    <Input
                      id="setup-manual-name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      style={{ marginTop: 4 }}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="setup-manual-headline"
                      style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-dim)' }}
                    >
                      Headline
                    </label>
                    <Input
                      id="setup-manual-headline"
                      value={headline}
                      onChange={(e) => setHeadline(e.target.value)}
                      placeholder="e.g., Backend Engineer"
                      style={{ marginTop: 4 }}
                    />
                  </div>
                  <div>
                    <MinimumCompensationField
                      inputId="setup-manual-min-comp"
                      value={minimumCompensation}
                      onChange={setMinimumCompensation}
                    />
                  </div>
                </div>
              </details>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 12,
                  paddingTop: 8,
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    setEntryMode('upload');
                    setErrorMessage(null);
                  }}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--text-dim)',
                    cursor: 'pointer',
                    fontSize: '0.84rem',
                    fontWeight: 500,
                    textDecoration: 'underline',
                  }}
                >
                  Upload resume instead
                </button>

                <Button
                  type="button"
                  onClick={handleSaveManualAndNext}
                  disabled={isWorking || (skills.length === 0 && targetTitles.length === 0)}
                >
                  {isWorking ? (
                    <>
                      <RefreshCw size={15} className="animate-spin" />
                      {statusMessage || 'Saving...'}
                    </>
                  ) : (
                    <>
                      Save & Continue
                      <ArrowRight size={15} />
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {step === 'verify' && (
        <div
          style={{
            backgroundColor: 'var(--bg-card)',
            borderRadius: 'var(--vira-radius, 12px)',
            border: '1px solid var(--border-subtle)',
            boxShadow: 'var(--shadow-card)',
            padding: '32px',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'space-between',
              gap: 16,
              marginBottom: 24,
              flexWrap: 'wrap',
            }}
          >
            <div>
              <h1 style={{ fontSize: '1.45rem', fontWeight: 700, color: 'var(--text-main)' }}>
                Confirm your matching criteria
              </h1>
              <p style={{ fontSize: '0.88rem', color: 'var(--text-dim)', marginTop: 4 }}>
                Adjust roles, skills, or work mode before searching openings.
              </p>
            </div>
            <Button variant="outline" size="sm" onClick={() => setStep('ingest')}>
              Back
            </Button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
            <TargetRolesEditor titles={targetTitles} onChange={setTargetTitles} />
            <SkillsChipsEditor skills={skills} onChange={setSkills} />
            <WorkCriteriaFields
              workModes={targetWorkModes}
              seniority={targetSeniority}
              onWorkModesChange={setTargetWorkModes}
              onSeniorityChange={setTargetSeniority}
            />
            <AuthorizedCountrySelect
              authorizedCountries={authorizedCountries}
              onChange={setAuthorizedCountries}
            />
            <LocationSearchPicker
              selectedLocations={preferredLocations}
              onChange={setPreferredLocations}
            />

            <details
              style={{
                borderTop: '1px solid var(--border-subtle)',
                paddingTop: 14,
              }}
            >
              <summary
                style={{
                  cursor: 'pointer',
                  fontSize: '0.84rem',
                  fontWeight: 600,
                  color: 'var(--text-dim)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <ChevronDown size={14} />
                Optional details
              </summary>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 14 }}>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                    gap: 12,
                  }}
                >
                  <div>
                    <label
                      htmlFor="setup-verify-name"
                      style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-dim)' }}
                    >
                      Name
                    </label>
                    <Input
                      id="setup-verify-name"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      style={{ marginTop: 4 }}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="setup-verify-headline"
                      style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-dim)' }}
                    >
                      Headline
                    </label>
                    <Input
                      id="setup-verify-headline"
                      value={headline}
                      onChange={(e) => setHeadline(e.target.value)}
                      style={{ marginTop: 4 }}
                    />
                  </div>
                  <div style={{ gridColumn: '1 / -1' }}>
                    <MinimumCompensationField
                      inputId="setup-verify-min-comp"
                      value={minimumCompensation}
                      onChange={setMinimumCompensation}
                    />
                  </div>
                </div>

                {extractedExperiences.length > 0 && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-dim)' }}>
                      Extracted Experience ({extractedExperiences.length})
                    </span>
                    {extractedExperiences.map((exp, idx) => (
                      <div
                        key={idx}
                        style={{
                          padding: '8px 12px',
                          borderRadius: 8,
                          backgroundColor: 'var(--bg-card-subtle)',
                          border: '1px solid var(--border-subtle)',
                          fontSize: '0.82rem',
                        }}
                      >
                        <strong>{exp.title}</strong>
                        {exp.company ? ` · ${exp.company}` : ''}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </details>

            <div
              style={{
                display: 'flex',
                justifyContent: 'flex-end',
                paddingTop: 12,
                borderTop: '1px solid var(--border-subtle)',
              }}
            >
              <Button
                type="button"
                onClick={handleSaveCriteriaAndNext}
                disabled={isWorking || (skills.length === 0 && targetTitles.length === 0)}
              >
                {isWorking ? (
                  <>
                    <RefreshCw size={15} className="animate-spin" />
                    {statusMessage || 'Saving...'}
                  </>
                ) : (
                  <>
                    <CheckCircle2 size={15} />
                    Save & Continue
                    <ArrowRight size={15} />
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      )}

      {step === 'connect-ai' && (
        <div
          style={{
            backgroundColor: 'var(--bg-card)',
            borderRadius: 'var(--vira-radius, 12px)',
            border: '1px solid var(--border-subtle)',
            boxShadow: 'var(--shadow-card)',
            padding: '32px',
            display: 'flex',
            flexDirection: 'column',
            gap: 22,
          }}
        >
          <div>
            <h1 style={{ fontSize: '1.45rem', fontWeight: 700, color: 'var(--text-main)' }}>
              Connect your AI key (optional)
            </h1>
            <p style={{ fontSize: '0.88rem', color: 'var(--text-dim)', marginTop: 4 }}>
              Add an API key for live job fit ranking, tailored cover letters, and extension AI
              analysis. Your key stays encrypted in your browser.
            </p>
          </div>

          {isByokUnlocked && unlockedCreds ? (
            <div
              role="status"
              style={{
                padding: '12px 14px',
                borderRadius: 8,
                backgroundColor: 'rgba(16, 185, 129, 0.1)',
                border: '1px solid rgba(16, 185, 129, 0.25)',
                color: 'var(--status-green-text)',
                fontSize: '0.86rem',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <CheckCircle2 size={16} />
              <span>
                Connected {BYOK_PROVIDER_CATALOG[unlockedCreds.provider].label}
                {unlockedCreds.model ? ` (${unlockedCreds.model})` : ''}.
              </span>
            </div>
          ) : (
            <ByokCredentialsForm
              allowOllama={allowOllama}
              submitLabel="Verify & Save Key"
              onSaved={() => {}}
            />
          )}

          <div
            style={{
              padding: '14px 16px',
              borderRadius: 10,
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-card-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                flexWrap: 'wrap',
              }}
            >
              <div>
                <div style={{ fontWeight: 600, fontSize: '0.88rem', color: 'var(--text-main)' }}>
                  Chrome Extension
                </div>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-dim)', marginTop: 2 }}>
                  {extensionConnectedEmail
                    ? `Connected as ${extensionConnectedEmail}.`
                    : extensionVersion
                      ? `Extension detected (v${extensionVersion}). Sync your session in one click.`
                      : 'Analyze job pages and autofill applications directly from your browser.'}
                </div>
              </div>

              {extensionConnectedEmail ? (
                <span
                  style={{
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    color: 'var(--status-green-text)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                  }}
                >
                  <CheckCircle2 size={14} /> Connected
                </span>
              ) : extensionVersion ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={handleConnectExtension}
                  disabled={connectingExtension}
                >
                  <Link2 size={14} />
                  <span>{connectingExtension ? 'Connecting...' : 'Connect Extension'}</span>
                </Button>
              ) : (
                <a
                  href="/extension"
                  target="_blank"
                  rel="noreferrer"
                  style={{
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    color: 'var(--accent-primary)',
                    textDecoration: 'none',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  <span>Install Extension</span>
                  <ExternalLink size={13} />
                </a>
              )}
            </div>

            {extensionError && (
              <div style={{ fontSize: '0.8rem', color: 'var(--status-red-text)' }}>
                {extensionError}
              </div>
            )}
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 12,
              paddingTop: 12,
              borderTop: '1px solid var(--border-subtle)',
            }}
          >
            {!isByokUnlocked ? (
              <button
                type="button"
                onClick={() => handleFinishSetup(true)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-dim)',
                  cursor: 'pointer',
                  fontSize: '0.84rem',
                  fontWeight: 500,
                  textDecoration: 'underline',
                }}
              >
                Skip for now &amp; find matching jobs
              </button>
            ) : (
              <span />
            )}

            <Button type="button" onClick={() => handleFinishSetup(!isByokUnlocked)}>
              <span>Find Matching Jobs</span>
              <ArrowRight size={15} />
            </Button>
          </div>
        </div>
      )}
    </main>
  );
};
