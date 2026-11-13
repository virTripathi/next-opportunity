import React, { useState, useEffect } from 'react';
import { CheckCircle2, Building, Heart, Trash2, ExternalLink, User, Briefcase, EyeOff } from 'lucide-react';
import type { CandidateProfile, RankedJobRecord } from '@next-opportunity/shared-types';
import { useLanguage } from '../i18n/LanguageContext';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from './ui/card';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { api } from '../api/client';
import { cleanTypography } from '../utils/typography';
import type { JobDetailItem } from './JobDetailModal';

interface PreferencesExplorerProps {
  savedJobIds: string[];
  onToggleSaveJob: (id: string) => void;
  onOpenJobDetail: (job: JobDetailItem) => void;
  userProfile?: CandidateProfile | null;
}

export const PreferencesExplorer: React.FC<PreferencesExplorerProps> = ({
  savedJobIds,
  onToggleSaveJob,
  onOpenJobDetail,
  userProfile,
}) => {
  const { t } = useLanguage();

  const [searchStatus, setSearchStatus] = useState<'active' | 'open' | 'passive'>('open');
  const [workStyle, setWorkStyle] = useState<'remote' | 'hybrid' | 'onsite'>(
    (userProfile?.targetWorkModes?.[0] as any) || 'remote'
  );
  const [targetSeniority, setTargetSeniority] = useState<'entry' | 'mid' | 'senior' | 'lead'>(
    (userProfile?.targetSeniority?.[0] as any) || 'senior'
  );
  const [targetCompensation, setTargetCompensation] = useState<string>(
    userProfile?.targetCompensation || '$140,000 - $180,000'
  );
  const [openToRelocation, setOpenToRelocation] = useState<boolean>(
    userProfile?.openToRelocation ?? false
  );
  const [needsVisaSponsorship, setNeedsVisaSponsorship] = useState<boolean>(
    userProfile?.needsVisaSponsorship ?? false
  );
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [rankedJobs, setRankedJobs] = useState<RankedJobRecord[]>([]);

  useEffect(() => {
    api.getRankedJobs()
      .then((data) => {
        if (Array.isArray(data)) setRankedJobs(data);
      })
      .catch((err) => console.warn('Could not load ranked jobs for bookmarks', err));
  }, []);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const handleSave = async () => {
    try {
      await api.updateProfile({
        name: userProfile?.name || 'Candidate',
        targetWorkModes: [workStyle],
        targetSeniority: [targetSeniority],
        targetCompensation: targetCompensation.trim() || undefined,
        openToRelocation,
        needsVisaSponsorship,
      });
      showToast('Preferences saved! Radar matching recalibrated.');
    } catch (err: any) {
      showToast(err.message || 'Failed to save preferences.');
    }
  };

  const savedJobs: JobDetailItem[] = rankedJobs
    .filter((rj) => savedJobIds.includes(rj.jobId))
    .map((rj) => {
      const j = rj.job;
      return {
        id: rj.jobId,
        title: cleanTypography(j?.title || 'Engineering Role'),
        company: cleanTypography(j?.company || 'Technology Company'),
        location: cleanTypography(j?.location || 'Remote'),
        workMode: j?.workMode || 'remote',
        workModeLabel: j?.workMode ? j.workMode.toUpperCase() : 'REMOTE',
        seniority: j?.seniority || 'Senior',
        matchScore: Math.round(rj.score * 100),
        matchExplanation: cleanTypography(rj.explanation || ''),
        matchedSkills: rj.matchedSkills || [],
        missingSkills: rj.missingSkills || [],
        description: cleanTypography(j?.description || ''),
        applyUrl: j?.canonicalUrl,
        salaryRange: '$130,000 - $185,000',
      };
    });

  return (
    <div style={{ maxWidth: 1380, margin: '0 auto', padding: '24px 24px 60px 24px' }}>
      {/* Toast Notification */}
      {toastMessage && (
        <div style={{
          position: 'fixed',
          bottom: 30,
          right: 30,
          zIndex: 2000,
          backgroundColor: '#10b981',
          color: '#ffffff',
          padding: '12px 20px',
          borderRadius: 'var(--vira-radius-sm, 10px)',
          boxShadow: 'var(--vira-shadow-lg)',
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          fontWeight: 600,
          fontSize: '0.88rem',
          animation: 'fadeIn 0.2s ease',
        }}>
          <CheckCircle2 size={18} />
          {toastMessage}
        </div>
      )}

      {/* Header */}
      <div style={{ marginBottom: 28, textAlign: 'center' }}>
        <h1 style={{ fontSize: '2.1rem', fontWeight: 800, marginBottom: 6, letterSpacing: '-0.02em' }}>
          {t.prefTitle}
        </h1>
        <p style={{ fontSize: '0.95rem', color: 'var(--text-dim)', maxWidth: 640, margin: '0 auto' }}>
          {t.prefSubtitle}
        </p>
      </div>

      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(440px, 1fr))',
        gap: 20,
      }}>
        {/* Card 1: Search Status */}
        <Card>
          <CardHeader>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ padding: 6, borderRadius: 8, backgroundColor: 'rgba(124, 58, 237, 0.1)', color: 'var(--vira-accent)' }}>
                <User size={18} />
              </div>
              <div>
                <CardTitle>{t.statusTitle}</CardTitle>
                <CardDescription>Controls discovery frequency and visibility.</CardDescription>
              </div>
            </div>
          </CardHeader>

          <CardContent style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {[
              { id: 'active', title: t.statusActive, desc: t.statusActiveDesc, badge: 'High Priority', variant: 'green' as const },
              { id: 'open', title: t.statusOpen, desc: t.statusOpenDesc, badge: 'Selective', variant: 'blue' as const },
              { id: 'passive', title: t.statusPassive, desc: t.statusPassiveDesc, badge: 'Stealth', variant: 'purple' as const },
            ].map((st) => {
              const isSelected = searchStatus === st.id;
              return (
                <div
                  key={st.id}
                  onClick={() => setSearchStatus(st.id as any)}
                  style={{
                    padding: '12px 14px',
                    borderRadius: 'var(--vira-radius-sm, 10px)',
                    border: '1.5px solid',
                    borderColor: isSelected ? 'var(--vira-accent)' : 'var(--border-subtle)',
                    backgroundColor: isSelected ? 'rgba(124, 58, 237, 0.08)' : 'var(--bg-card-subtle)',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                  }}
                >
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ fontWeight: 700, fontSize: '0.88rem', color: isSelected ? 'var(--vira-accent)' : 'var(--text-main)' }}>
                        {st.title}
                      </span>
                      <Badge variant={st.variant} style={{ fontSize: '0.68rem' }}>
                        {st.badge}
                      </Badge>
                    </div>
                    <p style={{ fontSize: '0.78rem', color: 'var(--text-dim)', marginTop: 2 }}>
                      {st.desc}
                    </p>
                  </div>

                  <div style={{
                    width: 18,
                    height: 18,
                    borderRadius: '50%',
                    border: '2px solid',
                    borderColor: isSelected ? 'var(--vira-accent)' : 'var(--border-subtle)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: isSelected ? 'var(--vira-accent)' : 'transparent',
                  }}>
                    {isSelected && <div style={{ width: 6, height: 6, borderRadius: '50%', backgroundColor: '#ffffff' }} />}
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>

        {/* Card 2: Workplace Flexibility */}
        <Card>
          <CardHeader>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ padding: 6, borderRadius: 8, backgroundColor: 'rgba(124, 58, 237, 0.1)', color: 'var(--vira-accent)' }}>
                <Briefcase size={18} />
              </div>
              <div>
                <CardTitle>{t.workStyleTitle}</CardTitle>
                <CardDescription>Filtered strictly during local search.</CardDescription>
              </div>
            </div>
          </CardHeader>

          <CardContent>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
              {[
                { id: 'remote', label: '100% Remote', sub: 'Global / EU / US' },
                { id: 'hybrid', label: 'Hybrid', sub: '1-2 days / wk' },
                { id: 'onsite', label: 'On-site', sub: 'Hub location' },
              ].map((ws) => {
                const isSelected = workStyle === ws.id;
                return (
                  <div
                    key={ws.id}
                    onClick={() => setWorkStyle(ws.id as any)}
                    style={{
                      padding: '14px 10px',
                      borderRadius: 'var(--vira-radius-sm, 10px)',
                      border: '1.5px solid',
                      borderColor: isSelected ? 'var(--vira-accent)' : 'var(--border-subtle)',
                      backgroundColor: isSelected ? 'rgba(124, 58, 237, 0.08)' : 'var(--bg-card-subtle)',
                      cursor: 'pointer',
                      textAlign: 'center',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: '0.86rem', color: isSelected ? 'var(--vira-accent)' : 'var(--text-main)' }}>
                      {ws.label}
                    </div>
                    <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)', marginTop: 2 }}>
                      {ws.sub}
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>

        {/* Card 3: Target Seniority */}
        <Card>
          <CardHeader>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ padding: 6, borderRadius: 8, backgroundColor: 'rgba(16, 185, 129, 0.1)', color: '#10b981' }}>
                <Building size={18} />
              </div>
              <div>
                <CardTitle>Target Seniority Level</CardTitle>
                <CardDescription>Filters roles matching your career progression.</CardDescription>
              </div>
            </div>
          </CardHeader>

          <CardContent>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8 }}>
              {[
                { id: 'entry', label: 'Entry' },
                { id: 'mid', label: 'Mid-Level' },
                { id: 'senior', label: 'Senior' },
                { id: 'lead', label: 'Lead / Staff' },
              ].map((s) => {
                const isSelected = targetSeniority === s.id;
                return (
                  <div
                    key={s.id}
                    onClick={() => setTargetSeniority(s.id as any)}
                    style={{
                      padding: '12px 6px',
                      borderRadius: 'var(--vira-radius-sm, 10px)',
                      border: '1.5px solid',
                      borderColor: isSelected ? '#10b981' : 'var(--border-subtle)',
                      backgroundColor: isSelected ? 'rgba(16, 185, 129, 0.08)' : 'var(--bg-card-subtle)',
                      cursor: 'pointer',
                      textAlign: 'center',
                      transition: 'all 0.15s ease',
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: '0.84rem', color: isSelected ? '#10b981' : 'var(--text-main)' }}>
                      {s.label}
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>

        {/* Card 4: Target Compensation & Mobility */}
        <Card>
          <CardHeader>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div style={{ padding: 6, borderRadius: 8, backgroundColor: 'rgba(245, 158, 11, 0.1)', color: '#f59e0b' }}>
                <EyeOff size={18} />
              </div>
              <div>
                <CardTitle>Compensation & Mobility Constraints</CardTitle>
                <CardDescription>Calibrates Stage 3 LLM evaluation score.</CardDescription>
              </div>
            </div>
          </CardHeader>

          <CardContent style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <label style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-dim)', marginBottom: 4, display: 'block' }}>
                Target Compensation / Range
              </label>
              <input
                type="text"
                value={targetCompensation}
                onChange={(e) => setTargetCompensation(e.target.value)}
                placeholder="e.g. $140,000 - $180,000 or €100k base"
                style={{
                  width: '100%',
                  padding: '8px 12px',
                  borderRadius: 6,
                  border: '1px solid var(--border-subtle)',
                  background: 'var(--bg-card-subtle)',
                  color: 'var(--text-main)',
                  fontSize: '0.88rem',
                }}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 4 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: '0.82rem' }}>
                <input
                  type="checkbox"
                  checked={openToRelocation}
                  onChange={(e) => setOpenToRelocation(e.target.checked)}
                  style={{ accentColor: 'var(--vira-accent)' }}
                />
                <span style={{ color: 'var(--text-main)', fontWeight: 500 }}>
                  Open to relocation for the right opportunity
                </span>
              </label>

              <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: '0.82rem' }}>
                <input
                  type="checkbox"
                  checked={needsVisaSponsorship}
                  onChange={(e) => setNeedsVisaSponsorship(e.target.checked)}
                  style={{ accentColor: 'var(--vira-accent)' }}
                />
                <span style={{ color: 'var(--text-main)', fontWeight: 500 }}>
                  Requires visa sponsorship in target hiring jurisdiction
                </span>
              </label>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Save Button */}
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 20 }}>
        <Button size="lg" onClick={handleSave}>
          <CheckCircle2 size={16} />
          {t.btnSavePreferences}
        </Button>
      </div>

      {/* Bookmarked Jobs Section */}
      <div style={{ marginTop: 40 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
          <Heart size={18} fill="#ef4444" color="#ef4444" />
          <h2 style={{ fontSize: '1.25rem', fontWeight: 800 }}>
            {t.savedJobsTab} ({savedJobs.length})
          </h2>
        </div>

        {savedJobs.length === 0 ? (
          <Card style={{ padding: '32px', textAlign: 'center', color: 'var(--text-dim)' }}>
            <p style={{ fontSize: '0.9rem' }}>{t.noSavedJobs}</p>
          </Card>
        ) : (
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))',
            gap: 16,
          }}>
            {savedJobs.map((job) => (
              <Card
                key={job.id}
                style={{ padding: '16px 18px', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}
              >
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                    <Badge variant="green" style={{ fontSize: '0.7rem' }}>
                      {job.matchScore}% Match
                    </Badge>
                    <Button
                      variant="ghost"
                      size="icon"
                      style={{ width: '1.75rem', height: '1.75rem', color: '#ef4444' }}
                      onClick={() => onToggleSaveJob(job.id)}
                      title="Remove Bookmark"
                    >
                      <Trash2 size={14} />
                    </Button>
                  </div>

                  <h4 style={{ fontSize: '0.95rem', fontWeight: 700, marginBottom: 4 }}>
                    {job.title}
                  </h4>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-dim)', marginBottom: 8 }}>
                    {job.company} • {job.location}
                  </div>
                  <div style={{ fontSize: '0.84rem', fontWeight: 700, color: '#10b981' }}>
                    {job.salaryRange}
                  </div>
                </div>

                <div style={{ marginTop: 12, paddingTop: 10, borderTop: '1px solid var(--border-subtle)', display: 'flex', justifyContent: 'flex-end' }}>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => onOpenJobDetail(job)}
                  >
                    <ExternalLink size={13} /> View & Apply
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
