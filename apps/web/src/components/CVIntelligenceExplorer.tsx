import React, { useState, useEffect } from 'react';
import {
  FileText,
  Upload,
  Sparkles,
  Award,
  CheckCircle2,
  Copy,
  Plus,
  Trash2,
  AlertCircle,
  Briefcase,
  Target,
} from 'lucide-react';
import type {
  CandidateProfile,
  CandidateSkill,
  RankedJobRecord,
} from '@next-opportunity/shared-types';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from './ui/card';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { api } from '../api/client';
import { cleanTypography } from '../utils/typography';

interface CVIntelligenceExplorerProps {
  userProfile?: CandidateProfile | null;
  user?: any;
  onRefreshProfile?: () => void;
}

export const CVIntelligenceExplorer: React.FC<CVIntelligenceExplorerProps> = ({
  userProfile,
  onRefreshProfile,
}) => {
  const [activeFileName, setActiveFileName] = useState<string>(() => {
    return (userProfile as any)?.documents?.[0]?.originalName || 'No resume file uploaded';
  });
  const [rankedJobs, setRankedJobs] = useState<RankedJobRecord[]>([]);
  const [selectedTargetJobId, setSelectedTargetJobId] = useState<string>('');
  const [isUploading, setIsUploading] = useState(false);
  const [isGeneratingPitch, setIsGeneratingPitch] = useState(false);
  const [tailoredPitchData, setTailoredPitchData] = useState<{
    pitchMarkdown: string;
    keyStrengths: string[];
  } | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Skill editing state
  const [newSkillName, setNewSkillName] = useState('');
  const [newSkillYears, setNewSkillYears] = useState(3);
  const [isAddingSkill, setIsAddingSkill] = useState(false);

  // Title editing state
  const [newTitleName, setNewTitleName] = useState('');
  const [isAddingTitle, setIsAddingTitle] = useState(false);

  useEffect(() => {
    const doc = (userProfile as any)?.documents?.[0];
    const profileFileName = doc?.fileName || doc?.title || (userProfile as any)?.resumeFileName;
    if (profileFileName) {
      setActiveFileName(profileFileName);
    }
  }, [userProfile]);

  useEffect(() => {
    api
      .getRankedJobs()
      .then((data) => {
        if (Array.isArray(data) && data.length > 0) {
          setRankedJobs(data);
          setSelectedTargetJobId(data[0].jobId);
        }
      })
      .catch((err) => {
        console.warn('Could not fetch jobs for tailoring', err);
      });
  }, []);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      setActiveFileName(file.name);
      setIsUploading(true);
      setErrorMsg(null);
      try {
        const accounts =
          typeof api.getStorageAccounts === 'function' ? await api.getStorageAccounts() : [];
        const targetProvider = accounts.some((a) => a.provider === 'google_drive')
          ? 'google_drive'
          : 'local';
        await api.uploadDocument(file, file.name, targetProvider);
        showToast(`Uploaded, parsed & synced autofill profile from ${file.name}`);
        if (onRefreshProfile) onRefreshProfile();
      } catch (err: any) {
        setErrorMsg(err.message || 'Error processing document');
      } finally {
        setIsUploading(false);
      }
    }
  };

  const handleAddSkill = async () => {
    if (!newSkillName.trim()) return;
    const currentSkills = userProfile?.skills || [];
    const skillExists = currentSkills.some(
      (s) => s.name.toLowerCase() === newSkillName.trim().toLowerCase(),
    );
    if (skillExists) {
      setErrorMsg(`Skill "${newSkillName}" already exists.`);
      return;
    }

    const updatedSkills: CandidateSkill[] = [
      ...currentSkills,
      { name: newSkillName.trim(), years: newSkillYears },
    ];

    try {
      await api.updateProfile({ skills: updatedSkills });
      setNewSkillName('');
      setIsAddingSkill(false);
      showToast('Skill added to profile');
      if (onRefreshProfile) onRefreshProfile();
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to add skill.');
    }
  };

  const handleRemoveSkill = async (skillIndex: number) => {
    const currentSkills = userProfile?.skills || [];
    const updatedSkills = currentSkills.filter((_, idx) => idx !== skillIndex);

    try {
      await api.updateProfile({ skills: updatedSkills });
      showToast('Skill removed');
      if (onRefreshProfile) onRefreshProfile();
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to remove skill.');
    }
  };

  const handleAddTitle = async () => {
    if (!newTitleName.trim()) return;
    const currentTitles = userProfile?.targetTitles || [];
    if (currentTitles.includes(newTitleName.trim())) {
      setErrorMsg(`Target title "${newTitleName}" already exists.`);
      return;
    }

    const updatedTitles = [...currentTitles, newTitleName.trim()];

    try {
      await api.updateProfile({ targetTitles: updatedTitles });
      setNewTitleName('');
      setIsAddingTitle(false);
      showToast('Target title added');
      if (onRefreshProfile) onRefreshProfile();
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to add target title.');
    }
  };

  const handleRemoveTitle = async (titleIndex: number) => {
    const currentTitles = userProfile?.targetTitles || [];
    const updatedTitles = currentTitles.filter((_, idx) => idx !== titleIndex);

    try {
      await api.updateProfile({ targetTitles: updatedTitles });
      showToast('Target title removed');
      if (onRefreshProfile) onRefreshProfile();
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to remove target title.');
    }
  };

  const handleGenerateTailored = async () => {
    if (!selectedTargetJobId) return;
    setIsGeneratingPitch(true);
    setErrorMsg(null);
    try {
      const data = await api.tailorPitch(selectedTargetJobId);
      setTailoredPitchData(data);
      showToast('Generated tailored application pitch.');
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to generate tailored pitch.');
    } finally {
      setIsGeneratingPitch(false);
    }
  };

  const handleCopyPitch = async () => {
    if (!tailoredPitchData?.pitchMarkdown) return;
    try {
      await navigator.clipboard.writeText(tailoredPitchData.pitchMarkdown);
      showToast('Copied pitch to clipboard.');
    } catch {
      setErrorMsg('Failed to copy to clipboard.');
    }
  };

  const skills = userProfile?.skills || [];
  const targetTitles = userProfile?.targetTitles || [];
  const selectedRankedJob =
    rankedJobs.find((j) => j.jobId === selectedTargetJobId) || rankedJobs[0];

  return (
    <div style={{ maxWidth: 1440, margin: '0 auto', padding: '24px 24px 60px 24px' }}>
      {/* Toast Notification */}
      {toastMessage && (
        <div
          style={{
            position: 'fixed',
            bottom: 30,
            right: 30,
            zIndex: 2000,
            backgroundColor: '#10b981',
            color: '#ffffff',
            padding: '12px 20px',
            borderRadius: 8,
            boxShadow: 'var(--vira-shadow-lg)',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            fontWeight: 600,
            fontSize: '0.88rem',
          }}
        >
          <CheckCircle2 size={18} />
          {toastMessage}
        </div>
      )}

      {/* Header */}
      <div style={{ marginBottom: 24 }}>
        <h1 style={{ fontSize: '1.85rem', fontWeight: 800, letterSpacing: '-0.02em', margin: 0 }}>
          CV Intelligence & Skill Alignment
        </h1>
        <p style={{ fontSize: '0.88rem', color: 'var(--text-dim)', marginTop: 4, marginBottom: 0 }}>
          Inspect verified candidate profile competencies and analyze skill alignment against target
          roles.
        </p>
      </div>

      {errorMsg && (
        <div
          style={{
            backgroundColor: 'rgba(239, 68, 68, 0.08)',
            border: '1px solid rgba(239, 68, 68, 0.25)',
            color: '#ef4444',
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
              color: '#ef4444',
              cursor: 'pointer',
              fontWeight: 700,
            }}
          >
            ×
          </button>
        </div>
      )}

      {/* Primary Document Summary Card */}
      <Card style={{ marginBottom: 20, padding: '16px 20px' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 16,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div
              style={{
                width: 44,
                height: 44,
                borderRadius: 8,
                backgroundColor: 'rgba(124, 58, 237, 0.08)',
                color: 'var(--vira-accent)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                border: '1px solid var(--border-subtle)',
                flexShrink: 0,
              }}
            >
              <FileText size={22} />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <h2 style={{ fontSize: '1rem', fontWeight: 700, margin: 0 }}>{activeFileName}</h2>
                <Badge variant={skills.length > 0 ? 'green' : 'subtle'}>
                  {skills.length > 0 ? 'Parsed & Verified' : 'Awaiting Document Upload'}
                </Badge>
              </div>
              <p
                style={{
                  fontSize: '0.8rem',
                  color: 'var(--text-dim)',
                  marginTop: 2,
                  marginBottom: 0,
                }}
              >
                {skills.length} verified technical skills extracted from profile
              </p>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <label
              className="ui-btn ui-btn-secondary"
              style={{
                cursor: isUploading ? 'not-allowed' : 'pointer',
                padding: '6px 14px',
                fontSize: '0.84rem',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                borderRadius: 6,
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-card-subtle)',
                color: 'var(--text-main)',
              }}
            >
              <Upload size={14} />
              <span>{isUploading ? 'Parsing document...' : 'Upload New Resume'}</span>
              <input
                type="file"
                accept=".pdf,.docx,.txt"
                style={{ display: 'none' }}
                onChange={handleFileUpload}
                disabled={isUploading}
              />
            </label>
          </div>
        </div>
      </Card>

      {/* Grid: Skills Matrix + Target Roles */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(420px, 1fr))',
          gap: 20,
          marginBottom: 24,
        }}
      >
        {/* Verified Skills Matrix */}
        <Card>
          <CardHeader style={{ paddingBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Award size={18} style={{ color: 'var(--vira-accent)' }} />
                <CardTitle style={{ fontSize: '1rem' }}>Extracted Skills Matrix</CardTitle>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setIsAddingSkill(!isAddingSkill)}
                style={{ height: 28, fontSize: '0.78rem' }}
              >
                <Plus size={13} style={{ marginRight: 4 }} />
                {isAddingSkill ? 'Cancel' : 'Add Skill'}
              </Button>
            </div>
            <CardDescription>
              Technical competencies used to score opportunities and evaluate role match.
            </CardDescription>
          </CardHeader>

          <CardContent>
            {isAddingSkill && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: 10,
                  marginBottom: 12,
                  borderRadius: 6,
                  backgroundColor: 'var(--bg-card-subtle)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <input
                  type="text"
                  aria-label="New skill name"
                  placeholder="Skill name (e.g. Go, Kubernetes)"
                  value={newSkillName}
                  onChange={(e) => setNewSkillName(e.target.value)}
                  style={{
                    flex: 1,
                    padding: '6px 10px',
                    fontSize: '0.82rem',
                    borderRadius: 6,
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-page)',
                    color: 'var(--text-main)',
                    outline: 'none',
                  }}
                />
                <input
                  type="number"
                  aria-label="Years of experience"
                  min="1"
                  max="40"
                  value={newSkillYears}
                  onChange={(e) => setNewSkillYears(parseInt(e.target.value, 10) || 1)}
                  style={{
                    width: 70,
                    padding: '6px 8px',
                    fontSize: '0.82rem',
                    borderRadius: 6,
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-page)',
                    color: 'var(--text-main)',
                    outline: 'none',
                  }}
                  title="Years of experience"
                />
                <Button
                  size="sm"
                  onClick={handleAddSkill}
                  style={{ height: 32, fontSize: '0.78rem' }}
                >
                  Save
                </Button>
              </div>
            )}

            {skills.length === 0 ? (
              <p
                style={{
                  fontSize: '0.84rem',
                  color: 'var(--text-dim)',
                  textAlign: 'center',
                  padding: '24px 0',
                }}
              >
                No skills detected yet. Upload your resume or add skills manually.
              </p>
            ) : (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fill, minmax(180px, 1fr))',
                  gap: 8,
                  maxHeight: 320,
                  overflowY: 'auto',
                }}
              >
                {skills.map((sk, index) => (
                  <div
                    key={sk.name}
                    style={{
                      padding: '8px 10px',
                      borderRadius: 6,
                      backgroundColor: 'var(--bg-card-subtle)',
                      border: '1px solid var(--border-subtle)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 6,
                    }}
                  >
                    <div>
                      <div
                        style={{ fontWeight: 600, fontSize: '0.84rem', color: 'var(--text-main)' }}
                      >
                        {sk.name}
                      </div>
                      <div style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>
                        {sk.years ? `${sk.years} yrs exp` : 'Verified'}
                      </div>
                    </div>
                    <button
                      onClick={() => handleRemoveSkill(index)}
                      style={{
                        background: 'none',
                        border: 'none',
                        cursor: 'pointer',
                        color: 'var(--text-dim)',
                        padding: 2,
                      }}
                      title="Remove skill"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Target Job Titles */}
        <Card>
          <CardHeader style={{ paddingBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Target size={18} style={{ color: '#10b981' }} />
                <CardTitle style={{ fontSize: '1rem' }}>Target Role Titles</CardTitle>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setIsAddingTitle(!isAddingTitle)}
                style={{ height: 28, fontSize: '0.78rem' }}
              >
                <Plus size={13} style={{ marginRight: 4 }} />
                {isAddingTitle ? 'Cancel' : 'Add Title'}
              </Button>
            </div>
            <CardDescription>
              Roles matched against provider listings during radar evaluation.
            </CardDescription>
          </CardHeader>

          <CardContent>
            {isAddingTitle && (
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: 10,
                  marginBottom: 12,
                  borderRadius: 6,
                  backgroundColor: 'var(--bg-card-subtle)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <input
                  type="text"
                  aria-label="New target title"
                  placeholder="Target title (e.g. Staff Backend Engineer)"
                  value={newTitleName}
                  onChange={(e) => setNewTitleName(e.target.value)}
                  style={{
                    flex: 1,
                    padding: '6px 10px',
                    fontSize: '0.82rem',
                    borderRadius: 6,
                    border: '1px solid var(--border-subtle)',
                    background: 'var(--bg-page)',
                    color: 'var(--text-main)',
                    outline: 'none',
                  }}
                />
                <Button
                  size="sm"
                  onClick={handleAddTitle}
                  style={{ height: 32, fontSize: '0.78rem' }}
                >
                  Save
                </Button>
              </div>
            )}

            {targetTitles.length === 0 ? (
              <p
                style={{
                  fontSize: '0.84rem',
                  color: 'var(--text-dim)',
                  textAlign: 'center',
                  padding: '24px 0',
                }}
              >
                No target titles set yet. Add titles to target relevant roles.
              </p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {targetTitles.map((title, i) => (
                  <div
                    key={i}
                    style={{
                      padding: '10px 12px',
                      borderRadius: 6,
                      backgroundColor: 'var(--bg-card-subtle)',
                      border: '1px solid var(--border-subtle)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Briefcase size={14} style={{ color: 'var(--text-dim)' }} />
                      <span style={{ fontWeight: 600, fontSize: '0.86rem' }}>
                        {cleanTypography(title)}
                      </span>
                    </div>
                    <button
                      onClick={() => handleRemoveTitle(i)}
                      style={{
                        background: 'none',
                        border: 'none',
                        cursor: 'pointer',
                        color: 'var(--text-dim)',
                        padding: 2,
                      }}
                      title="Remove title"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Live Match Alignment & Tailored Pitch Section */}
      <Card style={{ padding: '20px' }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
            marginBottom: 16,
          }}
        >
          <div>
            <h2 style={{ fontSize: '1.05rem', fontWeight: 800, margin: 0 }}>
              Live Opportunity Alignment & Pitch Generator
            </h2>
            <p
              style={{
                fontSize: '0.82rem',
                color: 'var(--text-dim)',
                marginTop: 4,
                marginBottom: 0,
              }}
            >
              Inspect match score, verified skill overlap, and missing competencies for any
              opportunity discovered in Radar.
            </p>
          </div>

          {rankedJobs.length > 0 && (
            <div style={{ minWidth: 280 }}>
              <select
                aria-label="Select ranked opportunity"
                value={selectedTargetJobId}
                onChange={(e) => {
                  setSelectedTargetJobId(e.target.value);
                  setTailoredPitchData(null);
                }}
                style={{
                  width: '100%',
                  padding: '8px 12px',
                  borderRadius: 6,
                  border: '1px solid var(--border-subtle)',
                  backgroundColor: 'var(--bg-card-subtle)',
                  color: 'var(--text-main)',
                  fontSize: '0.84rem',
                  outline: 'none',
                }}
              >
                {rankedJobs.map((rj) => (
                  <option key={rj.jobId} value={rj.jobId}>
                    {cleanTypography(rj.job?.title || 'Job')} •{' '}
                    {cleanTypography(rj.job?.company || 'Company')} ({Math.round(rj.score * 100)}%)
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {selectedRankedJob ? (
          <div>
            {/* Opportunity Breakdown */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                gap: 16,
                padding: '16px',
                borderRadius: 8,
                backgroundColor: 'var(--bg-card-subtle)',
                border: '1px solid var(--border-subtle)',
                marginBottom: 16,
              }}
            >
              <div>
                <span
                  style={{
                    fontSize: '0.74rem',
                    color: 'var(--text-dim)',
                    fontWeight: 700,
                    textTransform: 'uppercase',
                  }}
                >
                  Target Opportunity
                </span>
                <div style={{ fontWeight: 700, fontSize: '0.96rem', marginTop: 2 }}>
                  {cleanTypography(selectedRankedJob.job?.title || 'Role')}
                </div>
                <div style={{ fontSize: '0.82rem', color: 'var(--text-dim)' }}>
                  {cleanTypography(selectedRankedJob.job?.company || 'Company')}
                  {selectedRankedJob.job?.location && ` • ${selectedRankedJob.job.location}`}
                </div>
              </div>

              <div>
                <span
                  style={{
                    fontSize: '0.74rem',
                    color: 'var(--text-dim)',
                    fontWeight: 700,
                    textTransform: 'uppercase',
                  }}
                >
                  Calculated Match Score
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 2 }}>
                  <span
                    style={{ fontSize: '1.4rem', fontWeight: 800, color: 'var(--vira-accent)' }}
                  >
                    {Math.round(selectedRankedJob.score * 100)}%
                  </span>
                  <Badge
                    variant={
                      selectedRankedJob.verdict === 'SKIP' || selectedRankedJob.score < 0.5
                        ? 'red'
                        : selectedRankedJob.score >= 0.75
                          ? 'green'
                          : 'subtle'
                    }
                  >
                    {selectedRankedJob.verdict === 'SKIP' || selectedRankedJob.score < 0.5
                      ? 'Low Match (Skip)'
                      : selectedRankedJob.score >= 0.75
                        ? 'Strong Match'
                        : 'Moderate Match'}
                  </Badge>
                </div>
              </div>

              <div>
                <span
                  style={{
                    fontSize: '0.74rem',
                    color: 'var(--text-dim)',
                    fontWeight: 700,
                    textTransform: 'uppercase',
                  }}
                >
                  Matched Skills
                </span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
                  {selectedRankedJob.matchedSkills && selectedRankedJob.matchedSkills.length > 0 ? (
                    selectedRankedJob.matchedSkills.map((s, i) => (
                      <Badge key={i} variant="green" style={{ fontSize: '0.72rem' }}>
                        {s}
                      </Badge>
                    ))
                  ) : (
                    <span style={{ fontSize: '0.78rem', color: 'var(--text-dim)' }}>
                      None identified
                    </span>
                  )}
                </div>
              </div>

              <div>
                <span
                  style={{
                    fontSize: '0.74rem',
                    color: 'var(--text-dim)',
                    fontWeight: 700,
                    textTransform: 'uppercase',
                  }}
                >
                  Missing / Gap Competencies
                </span>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
                  {selectedRankedJob.missingSkills && selectedRankedJob.missingSkills.length > 0 ? (
                    selectedRankedJob.missingSkills.map((s, i) => (
                      <Badge key={i} variant="subtle" style={{ fontSize: '0.72rem' }}>
                        {s}
                      </Badge>
                    ))
                  ) : (
                    <span style={{ fontSize: '0.78rem', color: '#10b981' }}>
                      Full technical alignment
                    </span>
                  )}
                </div>
              </div>
            </div>

            {selectedRankedJob.explanation && (
              <p
                style={{
                  fontSize: '0.84rem',
                  color: 'var(--text-dim)',
                  backgroundColor: 'var(--bg-card-subtle)',
                  padding: '10px 14px',
                  borderRadius: 6,
                  border: '1px solid var(--border-subtle)',
                  marginBottom: 16,
                  lineHeight: 1.5,
                }}
              >
                <strong>Evaluation Rationale:</strong>{' '}
                {cleanTypography(selectedRankedJob.explanation)}
              </p>
            )}

            {/* Pitch Generation Trigger */}
            <div style={{ display: 'flex', justifyContent: 'flex-start', marginBottom: 16 }}>
              <Button
                onClick={handleGenerateTailored}
                disabled={isGeneratingPitch}
                style={{ display: 'flex', alignItems: 'center', gap: 6 }}
              >
                <Sparkles size={14} />
                <span>
                  {isGeneratingPitch
                    ? 'Generating tailored application pitch...'
                    : `Generate Pitch for ${cleanTypography(selectedRankedJob.job?.company || 'Role')}`}
                </span>
              </Button>
            </div>

            {/* Rendered Tailored Pitch */}
            {tailoredPitchData && (
              <div
                style={{
                  marginTop: 16,
                  padding: 16,
                  borderRadius: 8,
                  backgroundColor: 'var(--bg-card-subtle)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 10,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span style={{ fontWeight: 700, fontSize: '0.9rem' }}>Tailored Pitch</span>
                    {tailoredPitchData.keyStrengths?.map((str, idx) => (
                      <Badge key={idx} variant="purple" style={{ fontSize: '0.7rem' }}>
                        {str}
                      </Badge>
                    ))}
                  </div>

                  <Button variant="secondary" size="sm" onClick={handleCopyPitch}>
                    <Copy size={13} style={{ marginRight: 4 }} /> Copy
                  </Button>
                </div>

                <div
                  style={{
                    fontSize: '0.86rem',
                    lineHeight: 1.6,
                    whiteSpace: 'pre-line',
                    padding: '12px',
                    borderRadius: 6,
                    backgroundColor: 'var(--bg-card)',
                    border: '1px solid var(--border-subtle)',
                    color: 'var(--text-main)',
                  }}
                >
                  {tailoredPitchData.pitchMarkdown}
                </div>
              </div>
            )}
          </div>
        ) : (
          <p
            style={{
              fontSize: '0.84rem',
              color: 'var(--text-dim)',
              textAlign: 'center',
              padding: '20px 0',
            }}
          >
            No ranked opportunities available yet. Run a search in Explore Opportunities to evaluate
            role alignment.
          </p>
        )}
      </Card>
    </div>
  );
};
