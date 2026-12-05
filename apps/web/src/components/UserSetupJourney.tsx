import React, { useState, useRef, useEffect } from 'react';
import {
  FileText,
  UploadCloud,
  CheckCircle2,
  Sparkles,
  ArrowRight,
  Sliders,
  Plus,
  X,
  RefreshCw,
  AlertCircle,
  Check,
  Cloud,
} from 'lucide-react';
import { api } from '../api/client';
import type {
  CandidateProfile,
  CandidateSkill,
  DocumentExtractionResult,
  WorkMode,
  Seniority,
} from '@next-opportunity/shared-types';
import { Button } from './ui/button';
import { Badge } from './ui/badge';
import { Input } from './ui/input';

interface UserSetupJourneyProps {
  user: { id: string; email: string; name?: string; role?: string };
  initialProfile?: CandidateProfile | null;
  onComplete: () => void;
}

const COMMON_SKILLS = [
  'TypeScript',
  'Node.js',
  'React',
  'Next.js',
  'Python',
  'Go',
  'PostgreSQL',
  'Redis',
  'Docker',
  'Kubernetes',
  'AWS',
  'GraphQL',
  'TailwindCSS',
  'NestJS',
  'Distributed Systems',
  'Microservices',
];

export const UserSetupJourney: React.FC<UserSetupJourneyProps> = ({
  user,
  initialProfile,
  onComplete,
}) => {
  // Stepper state: 1 = Ingestion (Upload or Manual), 2 = Review & Edit (Waiting for User Apply)
  const [currentStep, setCurrentStep] = useState<1 | 2>(1);
  const [ingestionMode, setIngestionMode] = useState<'upload' | 'manual'>('upload');

  // Ingestion File & Text state
  const [file, setFile] = useState<File | null>(null);
  const [textCV, setTextCV] = useState<string>('');
  const [documentTitle, setDocumentTitle] = useState<string>('');
  const [uploadedDocumentId, setUploadedDocumentId] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Editable Profile fields (populated either from CV extraction or manual entry)
  const [name, setName] = useState<string>(initialProfile?.name || user.name || '');
  const [headline, setHeadline] = useState<string>(initialProfile?.headline || '');
  const [bio, setBio] = useState<string>(initialProfile?.bio || '');
  const [skills, setSkills] = useState<CandidateSkill[]>(initialProfile?.skills || []);
  const [targetTitles, setTargetTitles] = useState<string[]>(initialProfile?.targetTitles || []);
  const [targetWorkModes, setTargetWorkModes] = useState<WorkMode[]>(
    (initialProfile?.targetWorkModes as WorkMode[]) || ['remote'],
  );
  const [targetSeniority, setTargetSeniority] = useState<Seniority[]>(
    (initialProfile?.targetSeniority as Seniority[]) || ['senior'],
  );
  const [currentCompensation, setCurrentCompensation] = useState<string>(
    initialProfile?.currentCompensation || '',
  );
  const [targetCompensation, setTargetCompensation] = useState<string>(
    initialProfile?.targetCompensation || '',
  );
  const [extractedExperiences, setExtractedExperiences] = useState<any[]>([]);

  // Input states for adding new chips
  const [newSkillName, setNewSkillName] = useState<string>('');
  const [newTitle, setNewTitle] = useState<string>('');

  // Storage Accounts & Google Drive
  const [storageAccounts, setStorageAccounts] = useState<any[]>([]);
  const [isConnectingDrive, setIsConnectingDrive] = useState<boolean>(false);

  useEffect(() => {
    // 1. Fetch connected storage accounts
    api
      .getStorageAccounts()
      .then(setStorageAccounts)
      .catch(() => {});

    // 2. Check for Google OAuth callback in URL
    const urlParams = new URLSearchParams(window.location.search);
    const driveConnected = urlParams.get('drive_connected');
    const code = urlParams.get('code');

    if (driveConnected === 'true') {
      window.history.replaceState({}, document.title, window.location.pathname);
      setStatusMessage('Google Drive connected successfully! Workspace initialized.');
      api
        .getStorageAccounts()
        .then(setStorageAccounts)
        .catch(() => {});
      setTimeout(() => setStatusMessage(''), 3000);
    } else if (code) {
      setIsProcessing(true);
      setStatusMessage('Connecting Google Drive cloud workspace...');
      api
        .handleGoogleCallback(code)
        .then(() => {
          window.history.replaceState({}, document.title, window.location.pathname);
          return api.getStorageAccounts();
        })
        .then((accounts) => {
          setStorageAccounts(accounts);
          setStatusMessage('Google Drive connected successfully!');
          setTimeout(() => setStatusMessage(''), 2500);
        })
        .catch((err: any) => {
          setErrorMessage('Google Drive connection failed: ' + (err.message || String(err)));
        })
        .finally(() => {
          setIsProcessing(false);
        });
    }
  }, []);

  const handleConnectGoogleDrive = async () => {
    setIsConnectingDrive(true);
    setErrorMessage(null);
    try {
      const res = await api.getGoogleAuthUrl(window.location.href);
      if (res?.url) {
        window.location.href = res.url;
      } else {
        throw new Error('Did not receive consent URL from server');
      }
    } catch (err: any) {
      setErrorMessage(
        'Could not connect Google Drive: ' +
          (err.message || 'Check GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET in .env'),
      );
      setIsConnectingDrive(false);
    }
  };

  const fileInputRef = useRef<HTMLInputElement>(null);

  // Handle file drop / selection
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const selected = e.target.files[0];
      setFile(selected);
      setDocumentTitle(selected.name);
      setErrorMessage(null);
    }
  };

  // Step 2: Upload and Parse CV
  const handleParseCV = async () => {
    if (!file && !textCV.trim()) {
      setErrorMessage('Please select a CV file or paste your resume text to continue.');
      return;
    }

    setIsProcessing(true);
    setErrorMessage(null);
    setStatusMessage('Uploading document securely to local-first storage...');

    try {
      let extraction: DocumentExtractionResult;

      if (file) {
        // Upload file (to Google Drive if connected, otherwise local)
        const hasDrive = storageAccounts.some((a) => a.provider === 'google_drive');
        const targetProvider = hasDrive ? 'google_drive' : 'local';
        setStatusMessage(
          hasDrive
            ? 'Uploading document directly to your Google Drive...'
            : 'Ingesting file and extracting raw document text...',
        );
        const doc = await api.uploadDocument(file, documentTitle || file.name, targetProvider);
        setUploadedDocumentId(doc.id);

        setStatusMessage('AI engine extracting skill taxonomies, roles & seniority...');
        extraction = await api.extractDocument(doc.id);
      } else {
        // Ad-hoc text extraction
        setStatusMessage('Analyzing resume text and extracting entities...');
        extraction = await api.parsePreview(textCV, documentTitle || 'Parsed_Resume.txt');
      }

      // Populate extracted fields for user review and editing
      if (extraction.headline) setHeadline(extraction.headline);
      if (extraction.bioSummary) setBio(extraction.bioSummary);

      // Map extracted skills without fabricating experience years
      if (extraction.skills && extraction.skills.length > 0) {
        const mappedSkills: CandidateSkill[] = extraction.skills.map((s) => ({
          name: s.name,
          ...(s.years !== undefined ? { years: s.years } : {}),
          category: s.category as any,
        }));
        setSkills(mappedSkills);
      }

      // Map target titles
      if (extraction.targetTitles && extraction.targetTitles.length > 0) {
        setTargetTitles(extraction.targetTitles);
      }

      // Map inferred seniority
      if (extraction.inferredSeniority && extraction.inferredSeniority.length > 0) {
        setTargetSeniority(extraction.inferredSeniority as Seniority[]);
      }

      // Map inferred work modes
      if (extraction.inferredWorkModes && extraction.inferredWorkModes.length > 0) {
        setTargetWorkModes(extraction.inferredWorkModes as WorkMode[]);
      }

      // Map experiences
      if (extraction.experiences && extraction.experiences.length > 0) {
        setExtractedExperiences(extraction.experiences);
      }

      // Advance to Step 2: Waiting for user's edit / apply
      setCurrentStep(2);
    } catch (err: any) {
      console.error('CV Parsing Error:', err);
      setErrorMessage(
        err.message || 'Failed to parse resume document. You can also proceed with manual entry.',
      );
    } finally {
      setIsProcessing(false);
      setStatusMessage('');
    }
  };

  // Add / Remove Skill Helpers
  const handleAddSkill = (skillNameToAdd?: string) => {
    const sName = (skillNameToAdd || newSkillName).trim();
    if (!sName) return;
    if (skills.some((s) => s.name.toLowerCase() === sName.toLowerCase())) {
      setNewSkillName('');
      return;
    }
    setSkills((prev) => [...prev, { name: sName }]);
    setNewSkillName('');
  };

  const handleRemoveSkill = (index: number) => {
    setSkills((prev) => prev.filter((_, i) => i !== index));
  };

  const POPULAR_ROLES = [
    'Software Engineer',
    'Senior Software Engineer',
    'Backend Engineer',
    'Senior Backend Engineer',
    'Full-Stack Engineer',
    'Frontend Engineer',
    'DevOps / Cloud Engineer',
    'Distributed Systems Engineer',
    'Platform Engineer',
    'Technical Lead',
  ];

  // Add / Remove Target Title Helpers (Supports comma-separated inputs)
  const handleAddTitle = (titleToAdd?: string) => {
    const raw = (titleToAdd || newTitle).trim();
    if (!raw) return;
    const parsed = raw
      .split(/[,;\n]+/)
      .map((t) => t.trim())
      .filter((t) => t.length > 0);

    setTargetTitles((prev) => {
      const existingLower = new Set(prev.map((t) => t.toLowerCase()));
      const toAdd = parsed.filter((t) => !existingLower.has(t.toLowerCase()));
      return [...prev, ...toAdd];
    });
    setNewTitle('');
  };

  const handleRemoveTitle = (index: number) => {
    setTargetTitles((prev) => prev.filter((_, i) => i !== index));
  };

  const toggleWorkMode = (mode: WorkMode) => {
    setTargetWorkModes((prev) =>
      prev.includes(mode) ? prev.filter((m) => m !== mode) : [...prev, mode],
    );
  };

  const toggleSeniority = (sen: Seniority) => {
    setTargetSeniority((prev) =>
      prev.includes(sen) ? prev.filter((s) => s !== sen) : [...prev, sen],
    );
  };

  // Step 3 / 4: Save & Apply User Profile & Preferences
  const handleApplyProfile = async () => {
    if (skills.length === 0 && targetTitles.length === 0) {
      setErrorMessage('Please include at least one skill or target title before proceeding.');
      return;
    }

    setIsProcessing(true);
    setErrorMessage(null);
    setStatusMessage('Saving your career profile & search funnel criteria...');

    try {
      // 1. Update candidate profile & search preferences together
      await api.updateProfile({
        name: name.trim() || user.name || 'Candidate',
        headline: headline.trim() || targetTitles[0] || 'Software Engineer',
        bio: bio.trim(),
        currentCompensation: currentCompensation.trim() || undefined,
        targetCompensation: targetCompensation.trim() || undefined,
        skills: skills,
        targetTitles: targetTitles,
        targetWorkModes: targetWorkModes,
        targetSeniority: targetSeniority,
        targetWorkTypes: ['full_time', 'b2b'],
      });

      await api.updatePreferences({
        skills: skills.map((s) => s.name).filter(Boolean),
        targetTitles,
        workModes: targetWorkModes,
        seniority: targetSeniority,
      });

      // 2. If an uploaded document was parsed, apply extraction
      if (uploadedDocumentId) {
        try {
          await api.applyExtraction(uploadedDocumentId, {
            selectedSkills: skills.map((s) => ({
              name: s.name,
              ...(s.years !== undefined ? { years: s.years } : {}),
            })),
            selectedTitles: targetTitles,
            selectedSeniority: targetSeniority,
            selectedWorkModes: targetWorkModes,
            headline: headline.trim(),
            bioSummary: bio.trim(),
            syncSearchPreferences: true,
          });
        } catch (applyErr) {
          console.warn('Note: applyExtraction synced through updateProfile', applyErr);
        }
      }

      // Mark onboarding as complete in localStorage
      localStorage.setItem(`no_onboarding_completed_${user.id}`, 'true');

      // Hand off to parent to reveal the Search Dashboard!
      onComplete();
    } catch (err: any) {
      console.error('Save Profile Error:', err);
      setErrorMessage(err.message || 'Failed to save candidate profile. Please try again.');
    } finally {
      setIsProcessing(false);
      setStatusMessage('');
    }
  };

  return (
    <div style={{ maxWidth: 960, margin: '32px auto', padding: '0 20px 80px' }}>
      {/* Visual Stepper Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 16,
          marginBottom: 36,
          flexWrap: 'wrap',
        }}
      >
        {/* Step 1: Register */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div
            style={{
              width: 28,
              height: 28,
              borderRadius: '50%',
              backgroundColor: '#10b981',
              color: '#fff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '0.8rem',
              fontWeight: 700,
            }}
          >
            <Check size={16} />
          </div>
          <span style={{ fontSize: '0.86rem', fontWeight: 600, color: '#10b981' }}>
            1. Register
          </span>
        </div>

        <div style={{ width: 32, height: 2, backgroundColor: 'var(--vira-accent, #7c3aed)' }} />

        {/* Step 2: Upload / Ingestion */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div
            style={{
              width: 28,
              height: 28,
              borderRadius: '50%',
              backgroundColor:
                currentStep >= 1 ? 'var(--vira-accent, #7c3aed)' : 'var(--border-subtle)',
              color: '#fff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '0.8rem',
              fontWeight: 700,
            }}
          >
            {currentStep > 1 ? <Check size={16} /> : '2'}
          </div>
          <span
            style={{
              fontSize: '0.86rem',
              fontWeight: 600,
              color: currentStep >= 1 ? 'var(--text-main)' : 'var(--text-dim)',
            }}
          >
            2. CV / Preferences
          </span>
        </div>

        <div
          style={{
            width: 32,
            height: 2,
            backgroundColor:
              currentStep >= 2 ? 'var(--vira-accent, #7c3aed)' : 'var(--border-subtle)',
          }}
        />

        {/* Step 3: Review & Edit */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div
            style={{
              width: 28,
              height: 28,
              borderRadius: '50%',
              backgroundColor:
                currentStep === 2
                  ? 'var(--vira-accent, #7c3aed)'
                  : 'var(--bg-card-subtle, #f3f4f6)',
              color: currentStep === 2 ? '#fff' : 'var(--text-dim)',
              border: '1px solid var(--border-subtle)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '0.8rem',
              fontWeight: 700,
            }}
          >
            3
          </div>
          <span
            style={{
              fontSize: '0.86rem',
              fontWeight: 600,
              color: currentStep === 2 ? 'var(--text-main)' : 'var(--text-dim)',
            }}
          >
            3. Review & Apply
          </span>
        </div>

        <div style={{ width: 32, height: 2, backgroundColor: 'var(--border-subtle)' }} />

        {/* Step 4: Search Jobs */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div
            style={{
              width: 28,
              height: 28,
              borderRadius: '50%',
              backgroundColor: 'var(--bg-card-subtle, #f3f4f6)',
              color: 'var(--text-dim)',
              border: '1px solid var(--border-subtle)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '0.8rem',
              fontWeight: 700,
            }}
          >
            4
          </div>
          <span style={{ fontSize: '0.86rem', fontWeight: 600, color: 'var(--text-dim)' }}>
            4. Job Radar
          </span>
        </div>
      </div>

      {/* Error Notice */}
      {errorMessage && (
        <div
          style={{
            backgroundColor: 'rgba(239, 68, 68, 0.1)',
            border: '1px solid rgba(239, 68, 68, 0.3)',
            color: '#ef4444',
            padding: '12px 16px',
            borderRadius: 10,
            marginBottom: 24,
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            fontSize: '0.88rem',
          }}
        >
          <AlertCircle size={18} />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* STEP 1: Ingestion Choice (Upload CV or Manual Entry) */}
      {currentStep === 1 && (
        <div
          className="glass-panel-elevated"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderRadius: 'var(--vira-radius, 16px)',
            border: '1px solid var(--border-subtle)',
            padding: '36px 32px',
            boxShadow: 'var(--vira-shadow-lg)',
          }}
        >
          <div style={{ textAlign: 'center', marginBottom: 28 }}>
            <h1
              style={{
                fontSize: '1.85rem',
                fontWeight: 800,
                letterSpacing: '-0.02em',
                marginBottom: 8,
              }}
            >
              Welcome to Next-Opportunity, {user.name || user.email}!
            </h1>
            <p
              style={{
                color: 'var(--text-dim)',
                fontSize: '0.95rem',
                maxWidth: 620,
                margin: '0 auto',
              }}
            >
              To rank jobs with high precision, the local-first engine needs your skills and career
              preferences. Upload a CV to extract them automatically, or enter them manually.
            </p>
          </div>

          {/* Mode Switcher Tabs */}
          <div
            style={{
              display: 'flex',
              backgroundColor: 'var(--bg-card-subtle, rgba(0,0,0,0.04))',
              borderRadius: 'var(--vira-radius-full, 9999px)',
              padding: 4,
              maxWidth: 440,
              margin: '0 auto 28px',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <button
              type="button"
              onClick={() => setIngestionMode('upload')}
              style={{
                flex: 1,
                padding: '9px 16px',
                borderRadius: 'var(--vira-radius-full, 9999px)',
                border: 'none',
                backgroundColor: ingestionMode === 'upload' ? 'var(--bg-card)' : 'transparent',
                color: ingestionMode === 'upload' ? 'var(--vira-accent)' : 'var(--text-dim)',
                fontWeight: 700,
                fontSize: '0.88rem',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                boxShadow: ingestionMode === 'upload' ? '0 2px 6px rgba(0,0,0,0.08)' : 'none',
                transition: 'all 0.15s ease',
              }}
            >
              <UploadCloud size={16} />
              Upload CV / Resume
            </button>

            <button
              type="button"
              onClick={() => setIngestionMode('manual')}
              style={{
                flex: 1,
                padding: '9px 16px',
                borderRadius: 'var(--vira-radius-full, 9999px)',
                border: 'none',
                backgroundColor: ingestionMode === 'manual' ? 'var(--bg-card)' : 'transparent',
                color: ingestionMode === 'manual' ? 'var(--vira-accent)' : 'var(--text-dim)',
                fontWeight: 700,
                fontSize: '0.88rem',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                boxShadow: ingestionMode === 'manual' ? '0 2px 6px rgba(0,0,0,0.08)' : 'none',
                transition: 'all 0.15s ease',
              }}
            >
              <Sliders size={16} />
              Manual Preferences
            </button>
          </div>

          {/* Mode A: CV Upload */}
          {ingestionMode === 'upload' && (
            <div>
              {/* Google Drive Workspace Status / Card */}
              {storageAccounts.some((a) => a.provider === 'google_drive') ? (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '12px 18px',
                    borderRadius: 12,
                    backgroundColor: 'rgba(16, 185, 129, 0.08)',
                    border: '1px solid rgba(16, 185, 129, 0.3)',
                    marginBottom: 18,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <div
                      style={{
                        width: 36,
                        height: 36,
                        borderRadius: '50%',
                        backgroundColor: 'rgba(16, 185, 129, 0.15)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: '#10b981',
                      }}
                    >
                      <Cloud size={20} />
                    </div>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span style={{ fontSize: '0.88rem', fontWeight: 700, color: '#10b981' }}>
                          Google Drive Connected
                        </span>
                        <Badge variant="green" style={{ fontSize: '0.7rem', padding: '1px 6px' }}>
                          Primary Storage
                        </Badge>
                      </div>
                      <p style={{ fontSize: '0.78rem', color: 'var(--text-dim)', marginTop: 2 }}>
                        {storageAccounts.find((a) => a.provider === 'google_drive')
                          ?.accountIdentifier || 'Connected Account'}{' '}
                        • Uploads & job application dossiers are saved to your Google Drive
                      </p>
                    </div>
                  </div>
                  <CheckCircle2 size={20} color="#10b981" />
                </div>
              ) : (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '12px 18px',
                    borderRadius: 12,
                    backgroundColor: 'var(--bg-card)',
                    border: '1px solid var(--border-subtle)',
                    marginBottom: 18,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                    <div
                      style={{
                        width: 36,
                        height: 36,
                        borderRadius: '50%',
                        backgroundColor: 'rgba(124, 58, 237, 0.1)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: 'var(--vira-accent)',
                      }}
                    >
                      <Cloud size={20} />
                    </div>
                    <div>
                      <h4
                        style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--text-main)' }}
                      >
                        Integrate Google Drive (Recommended)
                      </h4>
                      <p style={{ fontSize: '0.78rem', color: 'var(--text-dim)', marginTop: 2 }}>
                        Save your CVs, cover letters, and tailored job dossiers directly into your
                        personal Google Drive.
                      </p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={isConnectingDrive}
                    onClick={handleConnectGoogleDrive}
                    style={{ fontWeight: 600, gap: 6 }}
                  >
                    <Cloud size={15} />
                    {isConnectingDrive ? 'Connecting...' : 'Connect Drive'}
                  </Button>
                </div>
              )}

              {/* Drag & Drop Area */}
              <div
                onClick={() => fileInputRef.current?.click()}
                style={{
                  border: '2px dashed var(--border-subtle, rgba(124, 58, 237, 0.3))',
                  borderRadius: 14,
                  padding: '40px 24px',
                  textAlign: 'center',
                  cursor: 'pointer',
                  backgroundColor: file
                    ? 'rgba(124, 58, 237, 0.05)'
                    : 'var(--bg-card-subtle, transparent)',
                  transition: 'all 0.2s ease',
                  marginBottom: 20,
                }}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.docx,.txt,.md"
                  style={{ display: 'none' }}
                  onChange={handleFileChange}
                />
                <div
                  style={{
                    width: 52,
                    height: 52,
                    borderRadius: '50%',
                    backgroundColor: 'rgba(124, 58, 237, 0.12)',
                    color: 'var(--vira-accent)',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    marginBottom: 14,
                  }}
                >
                  {file ? <FileText size={26} /> : <UploadCloud size={26} />}
                </div>

                {file ? (
                  <div>
                    <h3 style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-main)' }}>
                      {file.name}
                    </h3>
                    <p style={{ fontSize: '0.82rem', color: 'var(--text-dim)', marginTop: 4 }}>
                      {(file.size / 1024).toFixed(1)} KB • Ready to extract
                    </p>
                    <span
                      style={{
                        display: 'inline-block',
                        marginTop: 8,
                        fontSize: '0.78rem',
                        color: 'var(--vira-accent)',
                        textDecoration: 'underline',
                      }}
                    >
                      Click to choose a different file
                    </span>
                  </div>
                ) : (
                  <div>
                    <h3 style={{ fontSize: '1.05rem', fontWeight: 700, marginBottom: 4 }}>
                      Choose your CV file or drag it here
                    </h3>
                    <p style={{ fontSize: '0.82rem', color: 'var(--text-dim)' }}>
                      Supports PDF, DOCX, Markdown, or plain text
                    </p>
                  </div>
                )}
              </div>

              {/* Paste Text Option */}
              <div style={{ marginBottom: 24 }}>
                <details style={{ fontSize: '0.86rem', color: 'var(--text-dim)' }}>
                  <summary
                    style={{ cursor: 'pointer', fontWeight: 600, color: 'var(--vira-accent)' }}
                  >
                    Or paste resume text directly...
                  </summary>
                  <textarea
                    rows={5}
                    value={textCV}
                    onChange={(e) => setTextCV(e.target.value)}
                    placeholder="Paste markdown or raw resume text here (e.g., Staff Backend Engineer with skills in TypeScript, NestJS, Go...)"
                    style={{
                      width: '100%',
                      marginTop: 10,
                      padding: 12,
                      borderRadius: 10,
                      border: '1px solid var(--border-subtle)',
                      backgroundColor: 'var(--bg-card)',
                      color: 'var(--text-main)',
                      fontSize: '0.85rem',
                      fontFamily: 'monospace',
                    }}
                  />
                </details>
              </div>

              {/* Action Button */}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12 }}>
                <Button
                  onClick={handleParseCV}
                  disabled={isProcessing || (!file && !textCV.trim())}
                  size="lg"
                  style={{
                    padding: '12px 28px',
                    fontWeight: 700,
                    gap: 8,
                    borderRadius: 'var(--vira-radius-full, 9999px)',
                  }}
                >
                  {isProcessing ? (
                    <>
                      <RefreshCw size={18} className="animate-spin" />
                      {statusMessage || 'Parsing Resume...'}
                    </>
                  ) : (
                    <>
                      <Sparkles size={18} />
                      Parse Resume & Fill Fields
                      <ArrowRight size={18} />
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}

          {/* Mode B: Manual Setup */}
          {ingestionMode === 'manual' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
              {/* Full Name & Headline */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                <div>
                  <label style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-dim)' }}>
                    Your Name
                  </label>
                  <Input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g., Jane Doe"
                    style={{ marginTop: 6 }}
                  />
                </div>
                <div>
                  <label style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-dim)' }}>
                    Professional Headline
                  </label>
                  <Input
                    value={headline}
                    onChange={(e) => setHeadline(e.target.value)}
                    placeholder="e.g., Senior Backend Engineer"
                    style={{ marginTop: 6 }}
                  />
                </div>
              </div>

              {/* Target Job Titles */}
              <div>
                <label style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-dim)' }}>
                  Target Job Titles
                </label>
                <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                  <Input
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleAddTitle())}
                    placeholder="e.g., Staff Backend Engineer"
                  />
                  <Button type="button" onClick={() => handleAddTitle()} variant="secondary">
                    <Plus size={16} /> Add
                  </Button>
                </div>
                {/* Titles Pills */}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
                  {targetTitles.map((t, idx) => (
                    <Badge
                      key={idx}
                      variant="purple"
                      style={{ padding: '6px 12px', fontSize: '0.84rem' }}
                    >
                      {t}
                      <X
                        size={14}
                        style={{ marginLeft: 6, cursor: 'pointer' }}
                        onClick={() => handleRemoveTitle(idx)}
                      />
                    </Badge>
                  ))}
                  {targetTitles.length === 0 && (
                    <span style={{ fontSize: '0.8rem', color: 'var(--text-dim)' }}>
                      No target titles added yet. Type a title and click Add.
                    </span>
                  )}
                </div>
              </div>

              {/* Skills Input */}
              <div>
                <label style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-dim)' }}>
                  Core Skills & Technologies
                </label>
                <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                  <Input
                    value={newSkillName}
                    onChange={(e) => setNewSkillName(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleAddSkill())}
                    placeholder="e.g., TypeScript, Go, PostgreSQL"
                  />
                  <Button type="button" onClick={() => handleAddSkill()} variant="secondary">
                    <Plus size={16} /> Add
                  </Button>
                </div>

                {/* Common Skill Quick-Add */}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
                  <span
                    style={{ fontSize: '0.78rem', color: 'var(--text-dim)', alignSelf: 'center' }}
                  >
                    Quick add:
                  </span>
                  {COMMON_SKILLS.slice(0, 8).map((cs) => (
                    <button
                      key={cs}
                      type="button"
                      onClick={() => handleAddSkill(cs)}
                      style={{
                        background: 'transparent',
                        border: '1px solid var(--border-subtle)',
                        borderRadius: 9999,
                        padding: '2px 8px',
                        fontSize: '0.76rem',
                        color: 'var(--text-dim)',
                        cursor: 'pointer',
                      }}
                    >
                      +{cs}
                    </button>
                  ))}
                </div>

                {/* Selected Skills Chips */}
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
                  {skills.map((s, idx) => (
                    <Badge
                      key={idx}
                      variant="blue"
                      style={{ padding: '6px 12px', fontSize: '0.84rem' }}
                    >
                      {s.name}
                      <X
                        size={14}
                        style={{ marginLeft: 6, cursor: 'pointer' }}
                        onClick={() => handleRemoveSkill(idx)}
                      />
                    </Badge>
                  ))}
                </div>
              </div>

              {/* Work Modes & Seniority */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                <div>
                  <label style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-dim)' }}>
                    Preferred Work Modes
                  </label>
                  <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                    {(['remote', 'hybrid', 'onsite'] as WorkMode[]).map((wm) => {
                      const active = targetWorkModes.includes(wm);
                      return (
                        <button
                          key={wm}
                          type="button"
                          onClick={() => toggleWorkMode(wm)}
                          style={{
                            padding: '6px 14px',
                            borderRadius: 9999,
                            border: active
                              ? '1px solid var(--vira-accent)'
                              : '1px solid var(--border-subtle)',
                            backgroundColor: active ? 'rgba(124, 58, 237, 0.12)' : 'transparent',
                            color: active ? 'var(--vira-accent)' : 'var(--text-dim)',
                            fontWeight: 600,
                            fontSize: '0.82rem',
                            cursor: 'pointer',
                            textTransform: 'capitalize',
                          }}
                        >
                          {wm}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-dim)' }}>
                    Target Seniority
                  </label>
                  <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                    {(['entry', 'mid', 'senior', 'lead'] as Seniority[]).map((sen) => {
                      const active = targetSeniority.includes(sen);
                      return (
                        <button
                          key={sen}
                          type="button"
                          onClick={() => toggleSeniority(sen)}
                          style={{
                            padding: '6px 14px',
                            borderRadius: 9999,
                            border: active
                              ? '1px solid var(--vira-accent)'
                              : '1px solid var(--border-subtle)',
                            backgroundColor: active ? 'rgba(124, 58, 237, 0.12)' : 'transparent',
                            color: active ? 'var(--vira-accent)' : 'var(--text-dim)',
                            fontWeight: 600,
                            fontSize: '0.82rem',
                            cursor: 'pointer',
                            textTransform: 'capitalize',
                          }}
                        >
                          {sen}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Action Button */}
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
                <Button
                  onClick={() => setCurrentStep(2)}
                  disabled={skills.length === 0 && targetTitles.length === 0}
                  size="lg"
                  style={{
                    padding: '12px 28px',
                    fontWeight: 700,
                    borderRadius: 'var(--vira-radius-full, 9999px)',
                  }}
                >
                  Review & Continue
                  <ArrowRight size={18} />
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* STEP 2: Review & Edit Parsed Fields (Waiting for User's Edit/Apply) */}
      {currentStep === 2 && (
        <div
          className="glass-panel-elevated"
          style={{
            backgroundColor: 'var(--bg-card)',
            borderRadius: 'var(--vira-radius, 16px)',
            border: '1px solid var(--border-subtle)',
            padding: '36px 32px',
            boxShadow: 'var(--vira-shadow-lg)',
          }}
        >
          {/* Header Banner */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginBottom: 24,
              paddingBottom: 20,
              borderBottom: '1px solid var(--border-subtle)',
              flexWrap: 'wrap',
              gap: 16,
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="badge-vira badge-purple">AI Intelligence Parsed</span>
                <span style={{ fontSize: '0.82rem', color: '#10b981', fontWeight: 600 }}>
                  <CheckCircle2 size={14} style={{ display: 'inline', marginRight: 4 }} />
                  Fields extracted & ready for tuning
                </span>
              </div>
              <h2 style={{ fontSize: '1.6rem', fontWeight: 800, marginTop: 6 }}>
                Review & Edit Extracted Profile
              </h2>
              <p style={{ color: 'var(--text-dim)', fontSize: '0.88rem' }}>
                Tune your skills, target roles, and work mode filters. The ranking engine uses these
                to score real job postings.
              </p>
            </div>

            <Button
              variant="outline"
              size="sm"
              onClick={() => setCurrentStep(1)}
              style={{ fontSize: '0.82rem' }}
            >
              Back to Upload
            </Button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
            {/* Candidate Identity */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
              <div>
                <label style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-dim)' }}>
                  Candidate Name
                </label>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  style={{ marginTop: 6 }}
                />
              </div>
              <div>
                <label style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-dim)' }}>
                  Professional Headline
                </label>
                <Input
                  value={headline}
                  onChange={(e) => setHeadline(e.target.value)}
                  placeholder="e.g. Senior Backend Architect"
                  style={{ marginTop: 6 }}
                />
              </div>
            </div>

            {/* Compensation Targets (Optional) */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
              <div>
                <label style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-dim)' }}>
                  Current Compensation (Optional)
                </label>
                <Input
                  value={currentCompensation}
                  onChange={(e) => setCurrentCompensation(e.target.value)}
                  placeholder="e.g. ₹12.76 LPA, $120,000 USD"
                  style={{ marginTop: 6 }}
                />
              </div>
              <div>
                <label style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-dim)' }}>
                  Target Compensation (Optional)
                </label>
                <Input
                  value={targetCompensation}
                  onChange={(e) => setTargetCompensation(e.target.value)}
                  placeholder="e.g. ₹40–50 LPA, $180,000 USD"
                  style={{ marginTop: 6 }}
                />
              </div>
            </div>

            {/* Target Job Titles */}
            <div>
              <div
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
              >
                <label style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-dim)' }}>
                  Target Titles (Extracted & User Roles)
                </label>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>
                  Separate multiple titles with commas or click suggestions below
                </span>
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                <Input
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleAddTitle())}
                  placeholder="e.g., Software Engineer, Backend Engineer, Full-Stack..."
                  list="popular-roles-list"
                />
                <datalist id="popular-roles-list">
                  {POPULAR_ROLES.map((r) => (
                    <option key={r} value={r} />
                  ))}
                </datalist>
                <Button type="button" onClick={() => handleAddTitle()} variant="secondary">
                  <Plus size={16} /> Add
                </Button>
              </div>

              {/* Popular quick-pick role chips */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                {POPULAR_ROLES.filter(
                  (r) => !targetTitles.some((t) => t.toLowerCase() === r.toLowerCase()),
                )
                  .slice(0, 6)
                  .map((role) => (
                    <button
                      key={role}
                      type="button"
                      onClick={() => handleAddTitle(role)}
                      style={{
                        background: 'transparent',
                        border: '1px dashed var(--border-subtle)',
                        borderRadius: 9999,
                        padding: '3px 10px',
                        fontSize: '0.75rem',
                        color: 'var(--text-dim)',
                        cursor: 'pointer',
                      }}
                    >
                      +{role}
                    </button>
                  ))}
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
                {targetTitles.map((title, idx) => (
                  <Badge
                    key={idx}
                    variant="purple"
                    style={{ padding: '6px 12px', fontSize: '0.84rem' }}
                  >
                    {title}
                    <X
                      size={14}
                      style={{ marginLeft: 6, cursor: 'pointer' }}
                      onClick={() => handleRemoveTitle(idx)}
                    />
                  </Badge>
                ))}
              </div>
            </div>

            {/* Extracted Skills */}
            <div>
              <div
                style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
              >
                <label style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-dim)' }}>
                  Extracted Skills & Competencies ({skills.length})
                </label>
                <span style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>
                  Click X to remove, or type below to add
                </span>
              </div>

              {/* Add Skill Input */}
              <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                <Input
                  value={newSkillName}
                  onChange={(e) => setNewSkillName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), handleAddSkill())}
                  placeholder="Type skill name and press Enter (e.g., Docker, GraphQL)..."
                />
                <Button type="button" onClick={() => handleAddSkill()} variant="secondary">
                  <Plus size={16} /> Add
                </Button>
              </div>

              {/* Skills Tags Cloud without proficiency levels */}
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
                {skills.map((s, idx) => (
                  <div
                    key={idx}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      backgroundColor: 'rgba(124, 58, 237, 0.08)',
                      border: '1px solid rgba(124, 58, 237, 0.25)',
                      padding: '5px 12px',
                      borderRadius: 9999,
                      fontSize: '0.82rem',
                      fontWeight: 600,
                      color: 'var(--text-main)',
                    }}
                  >
                    <span>{s.name}</span>
                    <X
                      size={14}
                      style={{ cursor: 'pointer', opacity: 0.6 }}
                      onClick={() => handleRemoveSkill(idx)}
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Work Modes & Seniority */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
              <div>
                <label style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-dim)' }}>
                  Work Mode Preference
                </label>
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                  {(['remote', 'hybrid', 'onsite'] as WorkMode[]).map((wm) => {
                    const active = targetWorkModes.includes(wm);
                    return (
                      <button
                        key={wm}
                        type="button"
                        onClick={() => toggleWorkMode(wm)}
                        style={{
                          padding: '6px 14px',
                          borderRadius: 9999,
                          border: active
                            ? '1px solid var(--vira-accent)'
                            : '1px solid var(--border-subtle)',
                          backgroundColor: active ? 'rgba(124, 58, 237, 0.12)' : 'transparent',
                          color: active ? 'var(--vira-accent)' : 'var(--text-dim)',
                          fontWeight: 600,
                          fontSize: '0.82rem',
                          cursor: 'pointer',
                          textTransform: 'capitalize',
                        }}
                      >
                        {wm}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-dim)' }}>
                  Seniority Level
                </label>
                <div style={{ display: 'flex', gap: 8, marginTop: 8 }}>
                  {(['entry', 'mid', 'senior', 'lead'] as Seniority[]).map((sen) => {
                    const active = targetSeniority.includes(sen);
                    return (
                      <button
                        key={sen}
                        type="button"
                        onClick={() => toggleSeniority(sen)}
                        style={{
                          padding: '6px 14px',
                          borderRadius: 9999,
                          border: active
                            ? '1px solid var(--vira-accent)'
                            : '1px solid var(--border-subtle)',
                          backgroundColor: active ? 'rgba(124, 58, 237, 0.12)' : 'transparent',
                          color: active ? 'var(--vira-accent)' : 'var(--text-dim)',
                          fontWeight: 600,
                          fontSize: '0.82rem',
                          cursor: 'pointer',
                          textTransform: 'capitalize',
                        }}
                      >
                        {sen}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Extracted Experiences Preview */}
            {extractedExperiences.length > 0 && (
              <div>
                <label
                  style={{
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    color: 'var(--text-dim)',
                    display: 'block',
                    marginBottom: 8,
                  }}
                >
                  Extracted Experience History ({extractedExperiences.length})
                </label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {extractedExperiences.map((exp, idx) => (
                    <div
                      key={idx}
                      style={{
                        padding: '12px 16px',
                        borderRadius: 10,
                        backgroundColor: 'var(--bg-card-subtle, rgba(0,0,0,0.02))',
                        border: '1px solid var(--border-subtle)',
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                        }}
                      >
                        <span style={{ fontWeight: 700, fontSize: '0.9rem' }}>{exp.title}</span>
                        <span style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>
                          {exp.company}
                        </span>
                      </div>
                      {exp.summary && (
                        <p style={{ fontSize: '0.8rem', color: 'var(--text-dim)', marginTop: 4 }}>
                          {exp.summary}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Apply & Finish Action */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginTop: 16,
                paddingTop: 20,
                borderTop: '1px solid var(--border-subtle)',
                flexWrap: 'wrap',
                gap: 16,
              }}
            >
              <span style={{ fontSize: '0.84rem', color: 'var(--text-dim)' }}>
                Step 3 of 4: Changes will update your candidate profile & calibrate your local
                search funnel.
              </span>

              <Button
                onClick={handleApplyProfile}
                disabled={isProcessing}
                size="lg"
                style={{
                  padding: '12px 32px',
                  fontWeight: 700,
                  fontSize: '0.96rem',
                  gap: 10,
                  borderRadius: 'var(--vira-radius-full, 9999px)',
                  boxShadow: 'var(--vira-shadow-md)',
                }}
              >
                {isProcessing ? (
                  <>
                    <RefreshCw size={18} className="animate-spin" />
                    {statusMessage || 'Applying Profile...'}
                  </>
                ) : (
                  <>
                    <CheckCircle2 size={18} />
                    Apply Profile & Go to Job Search
                    <ArrowRight size={18} />
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
