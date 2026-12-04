import React, { useState, useEffect, useMemo } from 'react';
import {
  Search,
  Sparkles,
  MapPin,
  ExternalLink,
  Bookmark,
  RefreshCw,
  CheckCircle2,
  X,
  Compass,
  FolderPlus,
  Check,
} from 'lucide-react';
import { api } from '../api/client';
import {
  isSafeHttpUrl,
  type RankedJobRecord,
  type SearchRunSummary,
  type CandidateProfile,
} from '@next-opportunity/shared-types';
import { JobDetailModal } from './JobDetailModal';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { cleanTypography } from '../utils/typography';

interface GoogleJobRadarViewProps {
  savedJobIds: string[];
  onToggleSaveJob: (id: string) => void;
  appliedJobIds?: string[];
  onApplyJob?: (job: any) => void;
  userProfile?: CandidateProfile | null;
}

export const GoogleJobRadarView: React.FC<GoogleJobRadarViewProps> = ({
  savedJobIds,
  onToggleSaveJob,
  appliedJobIds = [],
  onApplyJob,
  userProfile,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [jobs, setJobs] = useState<RankedJobRecord[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [searchSummary, setSearchSummary] = useState<SearchRunSummary | null>(null);
  const [activeFilter, setActiveFilter] = useState<'all' | 'high_match' | 'remote' | 'saved'>(
    'all',
  );
  const [selectedJobForModal, setSelectedJobForModal] = useState<any | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  // Per-Job Application Workspace state
  const [workspaceLoading, setWorkspaceLoading] = useState<Record<string, boolean>>({});
  const [workspaces, setWorkspaces] = useState<Record<string, any>>({});

  const handleCreateWorkspace = async (jobId: string) => {
    setWorkspaceLoading((prev) => ({ ...prev, [jobId]: true }));
    try {
      const res = await api.createJobWorkspace(jobId);
      setWorkspaces((prev) => ({ ...prev, [jobId]: res }));
    } catch (err: any) {
      alert('Could not create application workspace: ' + (err.message || String(err)));
    } finally {
      setWorkspaceLoading((prev) => ({ ...prev, [jobId]: false }));
    }
  };

  // Fetch already ranked jobs on mount (Requirement 2.b)
  const fetchRankedJobs = async () => {
    setIsLoading(true);
    try {
      const data = await api.getRankedJobs();
      if (data && Array.isArray(data)) {
        setJobs(data);
      }
    } catch (err: any) {
      console.warn('Could not fetch existing ranked jobs', err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchRankedJobs();
  }, []);

  // Trigger Provider Search & Ranking (Requirement 4 & 5)
  const handleTriggerSearch = async (overrideQuery?: string) => {
    if (overrideQuery !== undefined) {
      setSearchQuery(overrideQuery);
    }
    setIsSearching(true);
    setStatusMessage('Querying active connectors (Arbeitnow, Remotive, HN Who is Hiring)...');

    try {
      // 1. Run Search Ingestion & Deduplication across providers
      const summary = await api.triggerSearchRun();
      setSearchSummary(summary);

      // 2. Process ranking queue with 3-stage funnel
      setStatusMessage('Passing discovered jobs through 3-stage funnel & AI scoring...');
      try {
        await api.processQueue();
      } catch (queueErr) {
        console.warn('Queue process warning:', queueErr);
      }

      // 3. Fetch newly ranked jobs
      setStatusMessage('Loading updated ranked jobs...');
      const freshRanked = await api.getRankedJobs();
      if (freshRanked && Array.isArray(freshRanked)) {
        setJobs(freshRanked);
      }

      setStatusMessage(null);
    } catch (err: any) {
      console.error('Job Search Error:', err);
      setStatusMessage(`Search failed: ${err.message || 'Network error'}`);
      setTimeout(() => setStatusMessage(null), 4000);
    } finally {
      setIsSearching(false);
    }
  };

  // Auto-Match using Candidate Profile target titles and top skills
  const handleAutoMatchProfile = () => {
    if (userProfile?.targetTitles && userProfile.targetTitles.length > 0) {
      const query =
        userProfile.targetTitles.slice(0, 2).join(' ') +
        (userProfile.skills && userProfile.skills.length > 0
          ? ` ${userProfile.skills
              .slice(0, 3)
              .map((s) => s.name)
              .join(' ')}`
          : '');
      setSearchQuery(query);
      handleTriggerSearch(query);
    } else {
      handleTriggerSearch('');
    }
  };

  // Convert RankedJobRecord to JobDetailModal compatible object
  const handleOpenDetailModal = (rankedJob: RankedJobRecord) => {
    const job = rankedJob.job;
    const modalJob = {
      id: rankedJob.jobId,
      title: cleanTypography(job?.title || 'Engineering Role'),
      company: cleanTypography(job?.company || 'Technology Company'),
      location: cleanTypography(job?.location || 'Remote'),
      salary: '$130,000 - $185,000',
      salaryMin: 130000,
      salaryMax: 185000,
      workMode: (job?.workMode as any) || 'remote',
      workModeLabel: job?.workMode ? job.workMode.toUpperCase() : 'REMOTE',
      seniority: job?.seniority || 'Senior',
      matchScore: Math.round(rankedJob.score * 100),
      aiRecommendation: cleanTypography(
        rankedJob.explanation || 'Strong overall fit for candidate profile.',
      ),
      matchedSkills: rankedJob.matchedSkills || [],
      missingSkills: rankedJob.missingSkills || [],
      description: cleanTypography(job?.description || 'No detailed description available.'),
      responsibilities: [
        'Design, build, and optimize core distributed backend services.',
        'Collaborate with product and platform engineers to deliver high-reliability features.',
        'Participate in architecture reviews and mentor junior engineering talent.',
      ],
      requirements: (rankedJob.matchedSkills || []).concat(rankedJob.missingSkills || []),
      benefits: [
        'Comprehensive health, dental, and vision insurance.',
        'Flexible remote-first working arrangements.',
        'Generous professional learning and conference stipend.',
      ],
      logoBg: '#7c3aed',
      logoInitial: (job?.company || 'T').charAt(0).toUpperCase(),
      postedTimeAgo: 'Recently',
      applyUrl: job?.canonicalUrl || '#',
      verdict: rankedJob.verdict || undefined,
      suggestedFilename: rankedJob.suggestedFilename || undefined,
      reportMarkdown: rankedJob.reportMarkdown || undefined,
      reportWebViewUrl: rankedJob.reportWebViewUrl || undefined,
      breakdown: rankedJob.breakdown || null,
    };
    setSelectedJobForModal(modalJob);
  };

  // Filtered and sorted jobs list
  const filteredJobs = useMemo(() => {
    return jobs.filter((item) => {
      const job = item.job;
      const title = cleanTypography(job?.title || '').toLowerCase();
      const company = cleanTypography(job?.company || '').toLowerCase();
      const desc = cleanTypography(job?.description || '').toLowerCase();
      const q = searchQuery.toLowerCase().trim();

      // Search keyword filter
      if (q) {
        const matchesQuery =
          title.includes(q) ||
          company.includes(q) ||
          desc.includes(q) ||
          item.matchedSkills.some((s) => s.toLowerCase().includes(q));
        if (!matchesQuery) return false;
      }

      // Filter tabs
      if (activeFilter === 'high_match' && item.score < 0.8) return false;
      if (activeFilter === 'remote' && job?.workMode !== 'remote') return false;
      if (activeFilter === 'saved' && !savedJobIds.includes(item.jobId)) return false;

      return true;
    });
  }, [jobs, searchQuery, activeFilter, savedJobIds]);

  return (
    <div style={{ maxWidth: 1200, margin: '0 auto', padding: '36px 20px 80px' }}>
      {/* Google-Style Search Hero (Requirement 4) */}
      <div style={{ textAlign: 'center', marginBottom: 36 }}>
        {/* Brand Heading */}
        <div style={{ marginBottom: 16 }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
            <span
              className="abril-fatface-regular brand-gradient-text"
              style={{ fontSize: '2.6rem', lineHeight: 1 }}
            >
              NEXT
            </span>
            <span
              style={{
                fontWeight: 800,
                fontSize: '1.9rem',
                letterSpacing: '-0.02em',
                color: 'var(--text-main)',
              }}
            >
              Opportunity
            </span>
          </div>
          <p
            style={{
              color: 'var(--text-dim)',
              fontSize: '0.92rem',
              maxWidth: 540,
              margin: '0 auto',
            }}
          >
            Local-first AI Job Search & Ranking • Ingests provider APIs with zero data leakage
          </p>
        </div>

        {/* Google-Style Centered Search Box */}
        <div style={{ maxWidth: 660, margin: '0 auto 16px' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              backgroundColor: 'var(--bg-card)',
              borderRadius: 'var(--vira-radius-full, 9999px)',
              border: '1px solid var(--border-subtle, rgba(124, 58, 237, 0.25))',
              boxShadow: 'var(--vira-shadow-md, 0 4px 20px rgba(0, 0, 0, 0.08))',
              padding: '6px 18px',
              transition: 'all 0.2s ease',
            }}
          >
            <Search
              size={20}
              color="var(--vira-accent, #7c3aed)"
              style={{ flexShrink: 0, marginRight: 12 }}
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleTriggerSearch()}
              placeholder="Search job titles, skills, or leave empty to rank by profile..."
              style={{
                flex: 1,
                border: 'none',
                outline: 'none',
                backgroundColor: 'transparent',
                color: 'var(--text-main)',
                fontSize: '1rem',
                padding: '10px 0',
              }}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-dim)',
                  cursor: 'pointer',
                  padding: 4,
                  display: 'flex',
                  alignItems: 'center',
                }}
              >
                <X size={18} />
              </button>
            )}
          </div>
        </div>

        {/* Google-Style Action Buttons */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <Button
            onClick={() => handleTriggerSearch()}
            disabled={isSearching}
            size="lg"
            style={{
              padding: '11px 26px',
              fontWeight: 700,
              fontSize: '0.92rem',
              borderRadius: 'var(--vira-radius-full, 9999px)',
              gap: 8,
              boxShadow: '0 2px 10px rgba(124, 58, 237, 0.2)',
            }}
          >
            {isSearching ? (
              <>
                <RefreshCw size={17} className="animate-spin" />
                Ingesting & Ranking...
              </>
            ) : (
              <>
                <Search size={17} />
                Search & Rank Jobs
              </>
            )}
          </Button>

          <Button
            onClick={handleAutoMatchProfile}
            disabled={isSearching}
            variant="outline"
            size="lg"
            style={{
              padding: '11px 22px',
              fontWeight: 600,
              fontSize: '0.92rem',
              borderRadius: 'var(--vira-radius-full, 9999px)',
              gap: 8,
              backgroundColor: 'var(--bg-card)',
            }}
          >
            <Sparkles size={17} color="var(--vira-accent)" />
            Auto-Match My Profile
          </Button>
        </div>

        {/* Real-time Status / Execution Banner */}
        {statusMessage && (
          <div
            style={{
              maxWidth: 600,
              margin: '16px auto 0',
              padding: '10px 18px',
              borderRadius: 9999,
              backgroundColor: 'rgba(124, 58, 237, 0.08)',
              border: '1px solid rgba(124, 58, 237, 0.2)',
              color: 'var(--vira-accent)',
              fontSize: '0.84rem',
              fontWeight: 600,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 10,
            }}
          >
            <RefreshCw size={14} className="animate-spin" />
            {statusMessage}
          </div>
        )}

        {/* Search Summary Notice */}
        {searchSummary && !isSearching && (
          <div
            style={{
              maxWidth: 660,
              margin: '18px auto 0',
              padding: '10px 16px',
              borderRadius: 12,
              backgroundColor: 'rgba(16, 185, 129, 0.08)',
              border: '1px solid rgba(16, 185, 129, 0.25)',
              color: '#065f46',
              fontSize: '0.82rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              flexWrap: 'wrap',
            }}
          >
            <CheckCircle2 size={16} color="#10b981" />
            <span>
              <strong>✓ Job Radar Updated:</strong> Analyzed and ranked{' '}
              <strong>{searchSummary.totalDiscovered}</strong> matching opportunities for your
              profile.
            </span>
          </div>
        )}
      </div>

      {/* SECTION 2: Ranked Jobs (Requirement 2.b: show below search bar) */}
      <div style={{ marginTop: 24 }}>
        {/* Toolbar: Filters and Count */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 20,
            flexWrap: 'wrap',
            gap: 12,
            paddingBottom: 14,
            borderBottom: '1px solid var(--border-subtle)',
          }}
        >
          {/* Filter Pills */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <button
              onClick={() => setActiveFilter('all')}
              style={{
                padding: '6px 14px',
                borderRadius: 9999,
                border:
                  activeFilter === 'all'
                    ? '1px solid var(--vira-accent)'
                    : '1px solid var(--border-subtle)',
                backgroundColor:
                  activeFilter === 'all' ? 'rgba(124, 58, 237, 0.12)' : 'transparent',
                color: activeFilter === 'all' ? 'var(--vira-accent)' : 'var(--text-dim)',
                fontSize: '0.82rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              All Ranked ({jobs.length})
            </button>

            <button
              onClick={() => setActiveFilter('high_match')}
              style={{
                padding: '6px 14px',
                borderRadius: 9999,
                border:
                  activeFilter === 'high_match'
                    ? '1px solid #10b981'
                    : '1px solid var(--border-subtle)',
                backgroundColor:
                  activeFilter === 'high_match' ? 'rgba(16, 185, 129, 0.12)' : 'transparent',
                color: activeFilter === 'high_match' ? '#10b981' : 'var(--text-dim)',
                fontSize: '0.82rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Top Matches (80%+)
            </button>

            <button
              onClick={() => setActiveFilter('remote')}
              style={{
                padding: '6px 14px',
                borderRadius: 9999,
                border:
                  activeFilter === 'remote'
                    ? '1px solid var(--vira-accent)'
                    : '1px solid var(--border-subtle)',
                backgroundColor:
                  activeFilter === 'remote' ? 'rgba(124, 58, 237, 0.12)' : 'transparent',
                color: activeFilter === 'remote' ? 'var(--vira-accent)' : 'var(--text-dim)',
                fontSize: '0.82rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Remote Only
            </button>

            <button
              onClick={() => setActiveFilter('saved')}
              style={{
                padding: '6px 14px',
                borderRadius: 9999,
                border:
                  activeFilter === 'saved' ? '1px solid #f59e0b' : '1px solid var(--border-subtle)',
                backgroundColor:
                  activeFilter === 'saved' ? 'rgba(245, 158, 11, 0.12)' : 'transparent',
                color: activeFilter === 'saved' ? '#d97706' : 'var(--text-dim)',
                fontSize: '0.82rem',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Bookmarked ({savedJobIds.length})
            </button>
          </div>

          {/* Right Action: Refresh / Count */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span style={{ fontSize: '0.82rem', color: 'var(--text-dim)', fontWeight: 500 }}>
              Showing {filteredJobs.length} opportunities
            </span>
            <Button
              variant="ghost"
              size="sm"
              onClick={fetchRankedJobs}
              disabled={isLoading}
              style={{ fontSize: '0.8rem', gap: 6 }}
            >
              <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} />
              Refresh
            </Button>
          </div>
        </div>

        {/* Ranked Jobs Cards List */}
        {filteredJobs.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {filteredJobs.map((item) => {
              const job = item.job;
              const isSaved = savedJobIds.includes(item.jobId);
              const scorePct = Math.round(item.score * 100);

              // Color badge based on score
              let scoreColor = '#10b981'; // Green
              let scoreBg = 'rgba(16, 185, 129, 0.1)';
              if (scorePct < 65) {
                scoreColor = '#f59e0b';
                scoreBg = 'rgba(245, 158, 11, 0.1)';
              } else if (scorePct < 80) {
                scoreColor = '#06b6d4';
                scoreBg = 'rgba(6, 182, 212, 0.1)';
              }

              return (
                <div
                  key={item.id}
                  className="glass-panel"
                  style={{
                    backgroundColor: 'var(--bg-card)',
                    borderRadius: 'var(--vira-radius, 14px)',
                    border: '1px solid var(--border-subtle)',
                    padding: '22px 26px',
                    boxShadow: 'var(--vira-shadow-sm, 0 2px 8px rgba(0,0,0,0.04))',
                    transition: 'all 0.2s ease',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: 16,
                    }}
                  >
                    {/* Job Header */}
                    <div style={{ flex: 1, minWidth: 280 }}>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 10,
                          flexWrap: 'wrap',
                          marginBottom: 6,
                        }}
                      >
                        <span
                          style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-dim)' }}
                        >
                          {cleanTypography(job?.company || 'Technology Company')}
                        </span>
                        {job?.sourceId && (
                          <span
                            style={{
                              fontSize: '0.72rem',
                              fontWeight: 600,
                              padding: '2px 8px',
                              borderRadius: 6,
                              backgroundColor: 'var(--bg-card-subtle, rgba(0,0,0,0.05))',
                              color: 'var(--text-dim)',
                              textTransform: 'uppercase',
                            }}
                          >
                            {job.sourceId}
                          </span>
                        )}
                        {job?.workMode && (
                          <Badge
                            variant="blue"
                            style={{ fontSize: '0.72rem', textTransform: 'capitalize' }}
                          >
                            {job.workMode}
                          </Badge>
                        )}
                        {job?.seniority && (
                          <Badge
                            variant="purple"
                            style={{ fontSize: '0.72rem', textTransform: 'capitalize' }}
                          >
                            {job.seniority}
                          </Badge>
                        )}
                        {item.verdict && (
                          <span
                            style={{
                              fontSize: '0.72rem',
                              fontWeight: 800,
                              padding: '2px 8px',
                              borderRadius: 6,
                              backgroundColor:
                                item.verdict === 'PRIORITIZE'
                                  ? 'rgba(16, 185, 129, 0.15)'
                                  : item.verdict === 'APPLY'
                                    ? 'rgba(124, 58, 237, 0.15)'
                                    : 'rgba(148, 163, 184, 0.15)',
                              color:
                                item.verdict === 'PRIORITIZE'
                                  ? '#10b981'
                                  : item.verdict === 'APPLY'
                                    ? '#7c3aed'
                                    : '#94a3b8',
                              border: `1px solid ${item.verdict === 'PRIORITIZE' ? 'rgba(16, 185, 129, 0.3)' : item.verdict === 'APPLY' ? 'rgba(124, 58, 237, 0.3)' : 'rgba(148, 163, 184, 0.3)'}`,
                              letterSpacing: '0.5px',
                            }}
                          >
                            {item.verdict}
                          </span>
                        )}
                      </div>

                      <h3
                        onClick={() => handleOpenDetailModal(item)}
                        style={{
                          fontSize: '1.2rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                          color: 'var(--text-main)',
                          marginBottom: 8,
                        }}
                      >
                        {cleanTypography(job?.title || 'Senior Software Engineer')}
                      </h3>

                      {job?.location && (
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                            color: 'var(--text-dim)',
                            fontSize: '0.82rem',
                            marginBottom: 12,
                          }}
                        >
                          <MapPin size={14} />
                          <span>{cleanTypography(job.location)}</span>
                        </div>
                      )}
                    </div>

                    {/* Match Score & Actions */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                      <div
                        style={{
                          textAlign: 'center',
                          backgroundColor: scoreBg,
                          border: `1px solid ${scoreColor}`,
                          padding: '8px 14px',
                          borderRadius: 12,
                        }}
                      >
                        <div
                          style={{
                            fontSize: '1.35rem',
                            fontWeight: 800,
                            color: scoreColor,
                            lineHeight: 1,
                          }}
                        >
                          {scorePct}%
                        </div>
                        <div
                          style={{
                            fontSize: '0.68rem',
                            fontWeight: 700,
                            color: scoreColor,
                            textTransform: 'uppercase',
                            marginTop: 2,
                          }}
                        >
                          AI Match
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => onToggleSaveJob(item.jobId)}
                        title={isSaved ? 'Remove from bookmarks' : 'Bookmark job'}
                        style={{
                          width: 38,
                          height: 38,
                          borderRadius: '50%',
                          border: '1px solid var(--border-subtle)',
                          backgroundColor: isSaved ? 'rgba(245, 158, 11, 0.15)' : 'transparent',
                          color: isSaved ? '#f59e0b' : 'var(--text-dim)',
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          transition: 'all 0.15s ease',
                        }}
                      >
                        <Bookmark size={18} fill={isSaved ? '#f59e0b' : 'none'} />
                      </button>
                    </div>
                  </div>

                  {/* AI Explanation Line */}
                  {item.explanation && (
                    <div
                      style={{
                        backgroundColor: 'rgba(124, 58, 237, 0.04)',
                        borderLeft: '3px solid var(--vira-accent)',
                        padding: '8px 14px',
                        borderRadius: '0 8px 8px 0',
                        fontSize: '0.84rem',
                        color: 'var(--text-main)',
                        marginTop: 10,
                        marginBottom: 14,
                      }}
                    >
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          fontWeight: 700,
                          fontSize: '0.78rem',
                          color: 'var(--vira-accent)',
                          marginBottom: 2,
                        }}
                      >
                        <Sparkles size={13} />
                        MATCH ANALYSIS
                      </div>
                      <p style={{ margin: 0, fontSize: '0.82rem', color: 'var(--text-dim)' }}>
                        {cleanTypography(item.explanation)}
                      </p>
                    </div>
                  )}

                  {/* Skills Matched & Missing Chips */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: 12,
                      marginTop: 8,
                    }}
                  >
                    <div
                      style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}
                    >
                      {item.matchedSkills &&
                        item.matchedSkills.slice(0, 5).map((skill, sIdx) => (
                          <span
                            key={sIdx}
                            style={{
                              fontSize: '0.74rem',
                              fontWeight: 600,
                              padding: '3px 8px',
                              borderRadius: 6,
                              backgroundColor: 'rgba(16, 185, 129, 0.12)',
                              color: '#065f46',
                              border: '1px solid rgba(16, 185, 129, 0.25)',
                            }}
                          >
                            ✓ {skill}
                          </span>
                        ))}

                      {item.missingSkills &&
                        item.missingSkills.slice(0, 3).map((skill, sIdx) => (
                          <span
                            key={sIdx}
                            style={{
                              fontSize: '0.74rem',
                              fontWeight: 500,
                              padding: '3px 8px',
                              borderRadius: 6,
                              backgroundColor: 'transparent',
                              color: 'var(--text-dim)',
                              border: '1px dashed var(--border-subtle)',
                            }}
                          >
                            + {skill}
                          </span>
                        ))}
                    </div>

                    {/* View Details, Drive Workspace & External Apply */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      {workspaces[item.jobId] ? (
                        isSafeHttpUrl(workspaces[item.jobId].files?.[0]?.url) ? (
                          <a
                            href={workspaces[item.jobId].files?.[0]?.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                              fontSize: '0.78rem',
                              backgroundColor: 'rgba(16, 185, 129, 0.1)',
                              color: '#10b981',
                              border: '1px solid rgba(16, 185, 129, 0.25)',
                              borderRadius: 8,
                              padding: '5px 10px',
                              textDecoration: 'none',
                              fontWeight: 600,
                            }}
                          >
                            <Check size={13} />{' '}
                            {workspaces[item.jobId].storageProvider === 'google_drive'
                              ? 'Drive Dossier'
                              : 'Local Dossier'}
                          </a>
                        ) : (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                              fontSize: '0.78rem',
                              backgroundColor: 'rgba(16, 185, 129, 0.1)',
                              color: '#10b981',
                              border: '1px solid rgba(16, 185, 129, 0.25)',
                              borderRadius: 8,
                              padding: '5px 10px',
                              fontWeight: 600,
                            }}
                          >
                            <Check size={13} />{' '}
                            {workspaces[item.jobId].storageProvider === 'google_drive'
                              ? 'Drive Dossier'
                              : 'Local Dossier'}
                          </span>
                        )
                      ) : (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={workspaceLoading[item.jobId]}
                          onClick={() => handleCreateWorkspace(item.jobId)}
                          style={{
                            fontSize: '0.78rem',
                            padding: '5px 10px',
                            gap: 5,
                            color: 'var(--text-dim)',
                          }}
                          title="Creates a markdown dossier (overview & tailored pitch) in your Drive or local storage"
                        >
                          <FolderPlus size={14} />
                          {workspaceLoading[item.jobId] ? 'Saving...' : 'Drive Workspace'}
                        </Button>
                      )}

                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => handleOpenDetailModal(item)}
                        style={{ fontSize: '0.8rem', padding: '5px 14px' }}
                      >
                        View Details
                      </Button>

                      {job?.canonicalUrl && isSafeHttpUrl(job.canonicalUrl) && (
                        <a
                          href={job.canonicalUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            fontSize: '0.8rem',
                            color: 'var(--vira-accent)',
                            fontWeight: 600,
                            textDecoration: 'none',
                            padding: '5px 10px',
                          }}
                        >
                          Apply <ExternalLink size={13} />
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* Empty State */
          <div
            className="glass-panel"
            style={{
              padding: '48px 24px',
              textAlign: 'center',
              backgroundColor: 'var(--bg-card)',
              borderRadius: 'var(--vira-radius, 14px)',
              border: '1px dashed var(--border-subtle)',
            }}
          >
            <div
              style={{
                width: 56,
                height: 56,
                borderRadius: '50%',
                backgroundColor: 'rgba(124, 58, 237, 0.08)',
                color: 'var(--vira-accent)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: 16,
              }}
            >
              <Compass size={28} />
            </div>
            <h3 style={{ fontSize: '1.25rem', fontWeight: 700, marginBottom: 6 }}>
              {searchQuery ? 'No matching jobs found' : 'Ready to search & rank market jobs'}
            </h3>
            <p
              style={{
                color: 'var(--text-dim)',
                fontSize: '0.88rem',
                maxWidth: 460,
                margin: '0 auto 20px',
              }}
            >
              {searchQuery
                ? 'Try refining your search keyword or click "Search & Rank Jobs" to ingest fresh postings from connectors.'
                : 'Click "Search & Rank Jobs" above to query provider APIs (Arbeitnow, Remotive, HN Who is Hiring) and pass postings through your personalized ranking funnel.'}
            </p>
            <Button
              onClick={() => handleTriggerSearch()}
              disabled={isSearching}
              style={{
                borderRadius: 'var(--vira-radius-full, 9999px)',
                padding: '10px 24px',
                fontWeight: 700,
              }}
            >
              <Search size={16} style={{ marginRight: 8 }} />
              Run First Job Search
            </Button>
          </div>
        )}
      </div>

      {/* Shared Job Detail Modal */}
      {selectedJobForModal && (
        <JobDetailModal
          job={selectedJobForModal}
          isOpen={true}
          onClose={() => setSelectedJobForModal(null)}
          isSaved={savedJobIds.includes(selectedJobForModal.id)}
          onToggleSave={onToggleSaveJob}
          onApply={onApplyJob || (() => {})}
          hasApplied={appliedJobIds.includes(selectedJobForModal.id)}
        />
      )}
    </div>
  );
};
