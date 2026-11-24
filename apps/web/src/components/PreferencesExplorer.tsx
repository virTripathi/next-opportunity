import React, { useState, useEffect } from 'react';
import {
  CheckCircle2,
  Building,
  Heart,
  Trash2,
  ExternalLink,
  User,
  Briefcase,
  EyeOff,
  Sliders,
  RotateCcw,
} from 'lucide-react';
import {
  type CandidateProfile,
  type RankedJobRecord,
  type RankingWeights,
} from '@next-opportunity/shared-types';

export const DEFAULT_RANKING_WEIGHTS: RankingWeights = {
  experience: 0.4,
  skills: 0.3,
  title: 0.15,
  workMode: 0.1,
  compensation: 0.05,
};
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
  const [weights, setWeights] = useState<RankingWeights>(DEFAULT_RANKING_WEIGHTS);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [rankedJobs, setRankedJobs] = useState<RankedJobRecord[]>([]);

  useEffect(() => {
    api.getRankedJobs()
      .then((data) => {
        if (Array.isArray(data)) setRankedJobs(data);
      })
      .catch((err) => console.warn('Could not load ranked jobs for bookmarks', err));

    api.getPreferences()
      .then((prefs) => {
        if (prefs?.rankingWeights) {
          setWeights(prefs.rankingWeights);
        }
      })
      .catch((err) => console.warn('Could not load user ranking preferences', err));
  }, []);

  const totalWeightPercent = Math.round(
    (weights.experience +
      weights.skills +
      weights.title +
      weights.workMode +
      weights.compensation) *
      100,
  );

  const handleWeightChange = (dimension: keyof RankingWeights, valuePercent: number) => {
    const decimal = Math.min(100, Math.max(0, valuePercent)) / 100;
    setWeights((prev) => ({
      ...prev,
      [dimension]: decimal,
    }));
  };

  const handleNormalizeWeights = () => {
    const sum =
      weights.experience +
      weights.skills +
      weights.title +
      weights.workMode +
      weights.compensation;
    const safeSum = sum > 0 ? sum : 1.0;
    setWeights({
      experience: Number((weights.experience / safeSum).toFixed(2)),
      skills: Number((weights.skills / safeSum).toFixed(2)),
      title: Number((weights.title / safeSum).toFixed(2)),
      workMode: Number((weights.workMode / safeSum).toFixed(2)),
      compensation: Number((weights.compensation / safeSum).toFixed(2)),
    });
  };

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3000);
  };

  const handleSave = async () => {
    try {
      await Promise.all([
        api.updateProfile({
          name: userProfile?.name || 'Candidate',
          targetWorkModes: [workStyle],
          targetSeniority: [targetSeniority],
          targetCompensation: targetCompensation.trim() || undefined,
          openToRelocation,
          needsVisaSponsorship,
        }),
        api.updatePreferences({
          rankingWeights: weights,
          workModes: [workStyle],
          seniority: [targetSeniority],
        }),
      ]);
      showToast('Preferences and ranking weights saved! Recalibration active.');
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

        {/* Card 5: Configurable Ranking Weights */}
        <Card style={{ gridColumn: '1 / -1' }}>
          <CardHeader>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <div style={{ padding: 6, borderRadius: 8, backgroundColor: 'rgba(99, 102, 241, 0.1)', color: '#6366f1' }}>
                  <Sliders size={18} />
                </div>
                <div>
                  <CardTitle>Configurable Ranking Weights</CardTitle>
                  <CardDescription>
                    Calibrate the mathematical weights used to score and rank opportunities against your profile.
                  </CardDescription>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Badge
                  variant={totalWeightPercent === 100 ? 'green' : 'red'}
                  style={{ fontSize: '0.82rem', padding: '4px 10px' }}
                >
                  Total: {totalWeightPercent}%
                </Badge>
                {totalWeightPercent !== 100 && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleNormalizeWeights}
                    style={{ fontSize: '0.75rem', height: '1.75rem' }}
                  >
                    <RotateCcw size={12} style={{ marginRight: 4 }} /> Auto-Normalize
                  </Button>
                )}
              </div>
            </div>
          </CardHeader>

          <CardContent>
            {/* Presets */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 20, flexWrap: 'wrap' }}>
              <span style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--text-dim)' }}>Quick Presets:</span>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setWeights(DEFAULT_RANKING_WEIGHTS)}
              >
                Balanced (40% Exp / 30% Skills)
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  setWeights({
                    experience: 0.5,
                    skills: 0.25,
                    title: 0.15,
                    workMode: 0.1,
                    compensation: 0,
                  })
                }
              >
                Experience-First (50% Exp)
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() =>
                  setWeights({
                    experience: 0.2,
                    skills: 0.5,
                    title: 0.15,
                    workMode: 0.1,
                    compensation: 0.05,
                  })
                }
              >
                Skills-First (50% Skills)
              </Button>
            </div>

            {/* Weights Sliders Grid */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 16 }}>
              {[
                {
                  id: 'experience' as const,
                  label: 'Experience & Seniority',
                  value: Math.round(weights.experience * 100),
                  desc: 'Pro-rata score for verified years vs. job requirement',
                  color: '#6366f1',
                },
                {
                  id: 'skills' as const,
                  label: 'Technical Skills & Stack',
                  value: Math.round(weights.skills * 100),
                  desc: 'Overlap between your skills and technologies in the role',
                  color: '#10b981',
                },
                {
                  id: 'title' as const,
                  label: 'Role & Title Alignment',
                  value: Math.round(weights.title * 100),
                  desc: 'Exact and semantic match with your target titles',
                  color: '#f59e0b',
                },
                {
                  id: 'workMode' as const,
                  label: 'Workplace Flexibility',
                  value: Math.round(weights.workMode * 100),
                  desc: 'Adherence to remote, hybrid, or onsite preferences',
                  color: '#ec4899',
                },
                {
                  id: 'compensation' as const,
                  label: 'Compensation Alignment',
                  value: Math.round(weights.compensation * 100),
                  desc: 'Advertised compensation matching your target expectation',
                  color: '#8b5cf6',
                },
              ].map((item) => (
                <div
                  key={item.id}
                  style={{
                    padding: '14px',
                    borderRadius: 'var(--vira-radius-sm, 10px)',
                    border: '1px solid var(--border-subtle)',
                    backgroundColor: 'var(--bg-card-subtle)',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--text-main)' }}>
                      {item.label}
                    </span>
                    <span
                      style={{
                        fontWeight: 800,
                        fontSize: '0.88rem',
                        color: item.color,
                        padding: '2px 8px',
                        borderRadius: 6,
                        backgroundColor: `${item.color}18`,
                      }}
                    >
                      {item.value}%
                    </span>
                  </div>

                  <p style={{ fontSize: '0.74rem', color: 'var(--text-dim)', margin: 0 }}>
                    {item.desc}
                  </p>

                  <input
                    type="range"
                    min="0"
                    max="100"
                    step="5"
                    value={item.value}
                    onChange={(e) => handleWeightChange(item.id, parseInt(e.target.value, 10))}
                    style={{
                      width: '100%',
                      cursor: 'pointer',
                      accentColor: item.color,
                      marginTop: 4,
                    }}
                  />
                </div>
              ))}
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
