import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  Search,
  MapPin,
  ExternalLink,
  Bookmark,
  RefreshCw,
  CheckCircle2,
  X,
  Compass,
  AlertCircle,
  SlidersHorizontal,
} from 'lucide-react';
import { api } from '../api/client';
import {
  isSafeHttpUrl,
  type PostedWithinWindow,
  type RankedJobRecord,
  type RankedJobsFacets,
  type RankedJobsFilters,
  type RankedSeniorityLevel,
  type RankedWorkMode,
  type JobRecord,
  type SearchRunSummary,
  type CandidateProfile,
} from '@runglane/shared-types';
import { Badge } from './ui/badge';
import { Button } from './ui/button';
import { FeasibilityBadge } from './job-detail/FeasibilityBadge';
import {
  getVisibleFilterOptions,
  MIN_SCORE_LABELS,
  POSTED_WITHIN_LABELS,
  RankedJobsFilterDrawer,
  SENIORITY_LABELS,
  WORK_MODE_LABELS,
  type MinScoreKey,
} from './RankedJobsFilterDrawer';
import { cleanTypography } from '../utils/typography';
import { formatScoreLabel, getScoreTier } from '../utils/score';
import { byokVaultStore } from '../crypto/byok-vault.store';
import { BYOK_SKIPPED_STORAGE_KEY } from './UserSetupJourney';

interface GoogleJobRadarViewProps {
  savedJobs: JobRecord[];
  onRefreshSaved?: () => Promise<void>;
  viewedJobIds?: string[];
  onToggleSaveJob: (job: JobRecord) => void;
  appliedJobIds?: string[];
  onApplyJob?: (job: any) => void;
  onOpenJobDetail?: (jobId: string) => void;
  userProfile?: CandidateProfile | null;
  autoTriggerSearch?: boolean;
  onAutoTriggerConsumed?: () => void;
}

const PAGE_SIZE = 20;

export const GoogleJobRadarView: React.FC<GoogleJobRadarViewProps> = ({
  savedJobs,
  onRefreshSaved,
  viewedJobIds = [],
  onToggleSaveJob,
  appliedJobIds = [],
  onApplyJob,
  onOpenJobDetail,
  userProfile: _userProfile,
  autoTriggerSearch = false,
  onAutoTriggerConsumed,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [jobs, setJobs] = useState<RankedJobRecord[]>([]);
  const [totalCount, setTotalCount] = useState<number | null>(null);
  const [facets, setFacets] = useState<RankedJobsFacets | null>(null);
  const [isFiltersOpen, setIsFiltersOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [searchSummary, setSearchSummary] = useState<SearchRunSummary | null>(null);
  const [activeTab, setActiveTab] = useState<'all' | 'saved'>('all');
  const [minScoreFilter, setMinScoreFilter] = useState<number | undefined>(undefined);
  const [workModeFilter, setWorkModeFilter] = useState<RankedWorkMode[]>([]);
  const [seniorityFilter, setSeniorityFilter] = useState<RankedSeniorityLevel[]>([]);
  const [postedWithinFilter, setPostedWithinFilter] = useState<'' | PostedWithinWindow>('');
  const [confirmedSponsorOnly, setConfirmedSponsorOnly] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [byokNotice, setByokNotice] = useState<string | null>(null);
  const didAutoTriggerRef = useRef(false);
  const rankedRequestIdRef = useRef(0);
  const facetsRequestIdRef = useRef(0);

  const activeQueryFilters = useMemo<RankedJobsFilters>(
    () => ({
      ...(minScoreFilter !== undefined ? { minScore: minScoreFilter } : {}),
      ...(workModeFilter.length > 0 ? { workModes: workModeFilter } : {}),
      ...(seniorityFilter.length > 0 ? { seniority: seniorityFilter } : {}),
      ...(postedWithinFilter ? { postedWithin: postedWithinFilter } : {}),
      ...(confirmedSponsorOnly ? { confirmedSponsorOnly: true } : {}),
    }),
    [minScoreFilter, workModeFilter, seniorityFilter, postedWithinFilter, confirmedSponsorOnly],
  );

  const activeFilterCount =
    (minScoreFilter !== undefined ? 1 : 0) +
    workModeFilter.length +
    seniorityFilter.length +
    (postedWithinFilter ? 1 : 0) +
    (confirmedSponsorOnly ? 1 : 0);

  const hasActiveFilters = activeFilterCount > 0;

  const visibleFilterOptions = useMemo(
    () =>
      getVisibleFilterOptions(facets, {
        minScore: minScoreFilter,
        workModes: workModeFilter,
        seniority: seniorityFilter,
        postedWithin: postedWithinFilter,
        confirmedSponsorOnly,
      }),
    [
      facets,
      minScoreFilter,
      workModeFilter,
      seniorityFilter,
      postedWithinFilter,
      confirmedSponsorOnly,
    ],
  );

  const activeFilterChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; onRemove: () => void }> = [];
    if (minScoreFilter !== undefined) {
      const scoreKey = String(minScoreFilter) as MinScoreKey;
      chips.push({
        key: `score-${scoreKey}`,
        label: `Score: ${MIN_SCORE_LABELS[scoreKey] ?? `${minScoreFilter * 10}+`}`,
        onRemove: () => setMinScoreFilter(undefined),
      });
    }
    for (const mode of workModeFilter) {
      chips.push({
        key: `wm-${mode}`,
        label: WORK_MODE_LABELS[mode],
        onRemove: () => setWorkModeFilter((prev) => prev.filter((item) => item !== mode)),
      });
    }
    for (const level of seniorityFilter) {
      chips.push({
        key: `sen-${level}`,
        label: SENIORITY_LABELS[level],
        onRemove: () => setSeniorityFilter((prev) => prev.filter((item) => item !== level)),
      });
    }
    if (postedWithinFilter) {
      chips.push({
        key: `posted-${postedWithinFilter}`,
        label: POSTED_WITHIN_LABELS[postedWithinFilter],
        onRemove: () => setPostedWithinFilter(''),
      });
    }
    if (confirmedSponsorOnly) {
      chips.push({
        key: 'sponsor-confirmed',
        label: 'Confirmed sponsor',
        onRemove: () => setConfirmedSponsorOnly(false),
      });
    }
    return chips;
  }, [minScoreFilter, workModeFilter, seniorityFilter, postedWithinFilter, confirmedSponsorOnly]);

  const toggleWorkMode = (mode: RankedWorkMode) => {
    setWorkModeFilter((prev) =>
      prev.includes(mode) ? prev.filter((item) => item !== mode) : [...prev, mode],
    );
  };

  const toggleSeniority = (level: RankedSeniorityLevel) => {
    setSeniorityFilter((prev) =>
      prev.includes(level) ? prev.filter((item) => item !== level) : [...prev, level],
    );
  };

  const handleClearFilters = () => {
    setMinScoreFilter(undefined);
    setWorkModeFilter([]);
    setSeniorityFilter([]);
    setPostedWithinFilter('');
    setConfirmedSponsorOnly(false);
  };

  const fetchRankedFacets = useCallback(async () => {
    const requestId = ++facetsRequestIdRef.current;
    try {
      const nextFacets = await api.getRankedJobFacets();
      if (requestId !== facetsRequestIdRef.current) return;
      setFacets(nextFacets);
    } catch (err: any) {
      if (requestId !== facetsRequestIdRef.current) return;
      setErrorMessage((prev) => prev || err?.message || 'Failed to load filter counts.');
    }
  }, []);

  // Fetch ranked jobs for the active server-side filter set
  const fetchRankedJobs = useCallback(async () => {
    const requestId = ++rankedRequestIdRef.current;
    setIsLoading(true);
    setErrorMessage(null);
    try {
      const page = await api.getRankedJobs({
        ...activeQueryFilters,
        limit: PAGE_SIZE,
        offset: 0,
      });
      if (requestId !== rankedRequestIdRef.current) return;
      setJobs(page.items);
      setTotalCount(page.total);
      setHasMore(page.hasMore);
    } catch (err: any) {
      if (requestId !== rankedRequestIdRef.current) return;
      setErrorMessage(err?.message || 'Failed to load ranked opportunities.');
    } finally {
      if (requestId === rankedRequestIdRef.current) {
        setIsLoading(false);
      }
    }
  }, [activeQueryFilters]);

  const handleLoadMore = useCallback(async () => {
    if (isLoadingMore) return;
    const requestId = rankedRequestIdRef.current;
    setIsLoadingMore(true);
    try {
      const nextPage = await api.getRankedJobs({
        ...activeQueryFilters,
        limit: PAGE_SIZE,
        offset: jobs.length,
      });
      if (requestId !== rankedRequestIdRef.current) return;
      setJobs((prev) => {
        const seenIds = new Set(prev.map((item) => item.id));
        const uniqueNext = nextPage.items.filter((item) => !seenIds.has(item.id));
        return [...prev, ...uniqueNext];
      });
      setTotalCount(nextPage.total);
      setHasMore(nextPage.hasMore);
    } catch (err: any) {
      if (requestId !== rankedRequestIdRef.current) return;
      setErrorMessage(err?.message || 'Failed to load more opportunities.');
    } finally {
      setIsLoadingMore(false);
    }
  }, [activeQueryFilters, isLoadingMore, jobs.length]);

  // Trigger Provider Search & User-Scoped Ranking
  const handleTriggerSearch = useCallback(
    async (clearFilter = false, options?: { skipQueueIfNoByok?: boolean }) => {
      if (clearFilter) {
        setSearchQuery('');
      }
      setIsSearching(true);
      setErrorMessage(null);
      setByokNotice(null);
      setStatusMessage('Fetching job listings...');

      try {
        const summary = await api.triggerSearchRun();
        setSearchSummary(summary);

        let shouldProcessQueue = true;
        if (options?.skipQueueIfNoByok && !byokVaultStore.isUnlocked()) {
          try {
            const readiness = await api.getOnboardingReadiness();
            shouldProcessQueue = readiness.serverFallbackRanking;
            if (!shouldProcessQueue) {
              setByokNotice(
                'Jobs fetched. Add an AI key in Profile → Connections to run AI match scoring on queued roles.',
              );
            }
          } catch (err) {
            shouldProcessQueue = false;
            setErrorMessage(err instanceof Error ? err.message : String(err));
          }
        }

        if (shouldProcessQueue) {
          setStatusMessage('Scoring listings against your profile...');
          try {
            await api.processUserQueue();
          } catch (queueErr: unknown) {
            setErrorMessage(
              queueErr instanceof Error
                ? queueErr.message
                : 'Queue scoring failed. Please retry or check your AI key.',
            );
          }
        }

        setStatusMessage('Loading ranked opportunities...');
        const requestId = ++rankedRequestIdRef.current;
        const [freshPage] = await Promise.all([
          api.getRankedJobs({
            ...activeQueryFilters,
            limit: PAGE_SIZE,
            offset: 0,
          }),
          fetchRankedFacets(),
        ]);
        if (requestId === rankedRequestIdRef.current) {
          setJobs(freshPage.items);
          setTotalCount(freshPage.total);
          setHasMore(freshPage.hasMore);
        }

        setStatusMessage(null);
      } catch (err: any) {
        console.error('Job Search Error:', err);
        setStatusMessage(null);
        setErrorMessage(err?.message || 'Job search failed. Please try again.');
      } finally {
        setIsSearching(false);
      }
    },
    [activeQueryFilters, fetchRankedFacets],
  );

  useEffect(() => {
    void fetchRankedFacets();
  }, [fetchRankedFacets]);

  useEffect(() => {
    fetchRankedJobs();
  }, [fetchRankedJobs]);

  useEffect(() => {
    if (autoTriggerSearch && !didAutoTriggerRef.current) {
      didAutoTriggerRef.current = true;
      onAutoTriggerConsumed?.();
      let skippedOnboardingByok = false;
      try {
        skippedOnboardingByok = sessionStorage.getItem(BYOK_SKIPPED_STORAGE_KEY) === 'true';
        if (skippedOnboardingByok) {
          sessionStorage.removeItem(BYOK_SKIPPED_STORAGE_KEY);
        }
      } catch {
        skippedOnboardingByok = false;
      }
      void handleTriggerSearch(false, { skipQueueIfNoByok: skippedOnboardingByok });
    }
  }, [autoTriggerSearch, onAutoTriggerConsumed, handleTriggerSearch]);

  // Auto-Match runs backend ranking strictly against stored profile & preferences
  const handleAutoMatchProfile = () => {
    handleTriggerSearch(true);
  };

  const handleOpenDetailPage = (jobId: string) => {
    onOpenJobDetail?.(jobId);
  };

  const savedJobIds = useMemo(() => new Set(savedJobs.map((job) => job.id)), [savedJobs]);
  const filteredJobs = useMemo(() => {
    const rankedById = new Map(jobs.map((item) => [item.jobId, item]));
    const candidates: (Pick<RankedJobRecord, 'job' | 'jobId'> & Partial<RankedJobRecord>)[] =
      activeTab === 'saved'
        ? savedJobs.map((job) => rankedById.get(job.id) ?? { job, jobId: job.id })
        : jobs;
    const q = searchQuery.toLowerCase().trim();
    if (!q) return candidates;
    return candidates.filter((item) => {
      const job = item.job;
      const title = cleanTypography(job?.title || '').toLowerCase();
      const company = cleanTypography(job?.company || '').toLowerCase();
      const desc = cleanTypography(job?.description || '').toLowerCase();
      return (
        title.includes(q) ||
        company.includes(q) ||
        desc.includes(q) ||
        item.matchedSkills?.some((s) => s.toLowerCase().includes(q))
      );
    });
  }, [jobs, searchQuery, activeTab, savedJobs]);

  return (
    <div style={{ maxWidth: 1120, margin: '0 auto', padding: '32px 20px 80px' }}>
      {/* Centered Search Hero */}
      <div style={{ textAlign: 'center', marginBottom: 32 }}>
        <div style={{ marginBottom: 18 }}>
          <h1
            style={{
              fontFamily: "'Outfit', sans-serif",
              fontSize: '1.85rem',
              fontWeight: 700,
              letterSpacing: '-0.02em',
              color: 'var(--text-main)',
              marginBottom: 4,
            }}
          >
            Find your next role
          </h1>
          <p
            style={{
              color: 'var(--text-dim)',
              fontSize: '0.9rem',
              maxWidth: 480,
              margin: '0 auto',
            }}
          >
            Opportunities ranked against your profile and preferences.
          </p>
        </div>

        {/* Search Box */}
        <div style={{ maxWidth: 620, margin: '0 auto 14px' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              backgroundColor: 'var(--bg-card)',
              borderRadius: 'var(--vira-radius-full, 9999px)',
              border: '1px solid var(--border-subtle)',
              boxShadow: 'var(--shadow-card)',
              padding: '4px 16px',
            }}
          >
            <Search size={18} color="var(--text-dim)" style={{ flexShrink: 0, marginRight: 10 }} />
            <input
              id="radar-job-search"
              name="jobSearch"
              type="text"
              aria-label="Search job titles, skills, or keywords"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && searchQuery) {
                  setSearchQuery('');
                }
              }}
              placeholder="Filter ranked jobs by title, company, or skill..."
              style={{
                flex: 1,
                border: 'none',
                outline: 'none',
                backgroundColor: 'transparent',
                color: 'var(--text-main)',
                fontSize: '0.95rem',
                padding: '9px 0',
              }}
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear search query"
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
                <X size={16} />
              </button>
            )}
          </div>
        </div>

        {/* Action Buttons */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10,
            flexWrap: 'wrap',
          }}
        >
          <Button
            onClick={() => handleTriggerSearch()}
            disabled={isSearching}
            style={{
              padding: '9px 22px',
              fontWeight: 600,
              fontSize: '0.88rem',
              borderRadius: 'var(--vira-radius-full, 9999px)',
              gap: 8,
            }}
          >
            {isSearching ? (
              <>
                <RefreshCw size={15} className="animate-spin" />
                Searching...
              </>
            ) : (
              <>
                <Search size={15} />
                Search Jobs
              </>
            )}
          </Button>

          <Button
            onClick={handleAutoMatchProfile}
            disabled={isSearching}
            variant="outline"
            style={{
              padding: '9px 18px',
              fontWeight: 600,
              fontSize: '0.88rem',
              borderRadius: 'var(--vira-radius-full, 9999px)',
              backgroundColor: 'var(--bg-card)',
            }}
          >
            Auto-match profile
          </Button>
        </div>

        {/* Error Notice */}
        {byokNotice && (
          <div
            role="status"
            style={{
              maxWidth: 620,
              margin: '16px auto 0',
              padding: '10px 14px',
              borderRadius: 8,
              backgroundColor: 'var(--bg-card)',
              border: '1px solid var(--border-subtle)',
              color: 'var(--text-main)',
              fontSize: '0.84rem',
              textAlign: 'left',
            }}
          >
            {byokNotice}
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            style={{
              maxWidth: 620,
              margin: '16px auto 0',
              padding: '10px 14px',
              borderRadius: 8,
              backgroundColor: 'rgba(239, 68, 68, 0.08)',
              border: '1px solid rgba(239, 68, 68, 0.25)',
              color: 'var(--status-red-text)',
              fontSize: '0.84rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              textAlign: 'left',
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <AlertCircle size={16} />
              <span>{errorMessage}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button
                type="button"
                onClick={activeTab === 'saved' ? onRefreshSaved : fetchRankedJobs}
                style={{
                  padding: '4px 10px',
                  borderRadius: 6,
                  border: '1px solid currentColor',
                  background: 'transparent',
                  color: 'inherit',
                  cursor: 'pointer',
                  fontWeight: 600,
                }}
              >
                Retry
              </button>
              <button
                type="button"
                onClick={() => setErrorMessage(null)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'inherit',
                  cursor: 'pointer',
                  fontWeight: 600,
                }}
              >
                Dismiss
              </button>
            </div>
          </div>
        )}

        {/* Real-time Status / Execution Banner */}
        {statusMessage && (
          <div
            style={{
              maxWidth: 600,
              margin: '16px auto 0',
              padding: '10px 18px',
              borderRadius: 9999,
              backgroundColor: 'rgba(99, 102, 241, 0.08)',
              border: '1px solid rgba(99, 102, 241, 0.2)',
              color: 'var(--accent-text)',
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
              color: 'var(--status-green-text)',
              fontSize: '0.82rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              flexWrap: 'wrap',
            }}
          >
            {!searchSummary.totalFailed && (
              <CheckCircle2 size={16} color="var(--status-green-text)" />
            )}
            <div>
              <strong>{searchSummary.totalFailed ? 'Search results' : 'Job Radar Updated:'}</strong>{' '}
              {searchSummary.totalDiscovered} discovered ({searchSummary.totalNew} new,{' '}
              {searchSummary.totalDuplicate} already indexed) · Showing{' '}
              <strong>{jobs.length}</strong> ranked opportunities.
              {searchSummary.sourceResults.map(
                (source) =>
                  source.errorMessage && (
                    <div
                      key={source.sourceId}
                      role="alert"
                      style={{ color: 'var(--status-red-text)' }}
                    >
                      {source.sourceId} — {source.errorMessage}
                    </div>
                  ),
              )}
            </div>
          </div>
        )}
      </div>

      {/* SECTION 2: Ranked Jobs (Requirement 2.b: show below search bar) */}
      <div style={{ marginTop: 24 }}>
        {/* Toolbar: Tabs, Inline Filters, and Count */}
        <div
          style={{
            marginBottom: 20,
            paddingBottom: 14,
            borderBottom: '1px solid var(--border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 12,
            }}
          >
            {/* Primary Tabs */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => setActiveTab('all')}
                style={{
                  padding: '6px 14px',
                  borderRadius: 9999,
                  border:
                    activeTab === 'all'
                      ? '1px solid var(--vira-accent)'
                      : '1px solid var(--border-subtle)',
                  backgroundColor: activeTab === 'all' ? 'rgba(124, 58, 237, 0.12)' : 'transparent',
                  color: activeTab === 'all' ? 'var(--accent-text)' : 'var(--text-dim)',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                All Ranked{totalCount !== null ? ` (${totalCount})` : ''}
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('saved')}
                style={{
                  padding: '6px 14px',
                  borderRadius: 9999,
                  border:
                    activeTab === 'saved'
                      ? '1px solid var(--status-amber-text)'
                      : '1px solid var(--border-subtle)',
                  backgroundColor:
                    activeTab === 'saved' ? 'rgba(245, 158, 11, 0.12)' : 'transparent',
                  color: activeTab === 'saved' ? 'var(--status-amber-text)' : 'var(--text-dim)',
                  fontSize: '0.82rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Bookmarked ({savedJobs.length})
              </button>
            </div>

            {/* Right Action: Filters Button, Refresh / Count */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <span style={{ fontSize: '0.82rem', color: 'var(--text-dim)', fontWeight: 500 }}>
                {activeTab === 'all' && totalCount !== null && !searchQuery.trim()
                  ? `Showing ${filteredJobs.length} of ${totalCount} opportunities`
                  : `Showing ${filteredJobs.length} opportunities`}
              </span>
              {activeTab === 'all' && (visibleFilterOptions.hasAny || hasActiveFilters) && (
                <button
                  type="button"
                  aria-haspopup="dialog"
                  aria-expanded={isFiltersOpen}
                  onClick={() => setIsFiltersOpen(true)}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '6px 12px',
                    borderRadius: 9999,
                    border: hasActiveFilters
                      ? '1px solid var(--accent-primary)'
                      : '1px solid var(--border-subtle)',
                    backgroundColor: hasActiveFilters
                      ? 'rgba(99, 102, 241, 0.12)'
                      : 'var(--bg-card)',
                    color: hasActiveFilters ? 'var(--accent-text)' : 'var(--text-main)',
                    fontSize: '0.8rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  <SlidersHorizontal size={14} />
                  <span>Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ''}</span>
                </button>
              )}
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  if (activeTab === 'saved') {
                    void onRefreshSaved?.();
                  } else {
                    void fetchRankedJobs();
                    void fetchRankedFacets();
                  }
                }}
                disabled={isLoading}
                style={{ fontSize: '0.8rem', gap: 6 }}
              >
                <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} />
                Refresh
              </Button>
            </div>
          </div>

          {activeTab === 'all' && activeFilterChips.length > 0 && (
            <div
              role="region"
              aria-label="Active filters"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                flexWrap: 'wrap',
              }}
            >
              {activeFilterChips.map((chip) => (
                <span
                  key={chip.key}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    padding: '4px 10px',
                    borderRadius: 9999,
                    border: '1px solid var(--accent-primary)',
                    backgroundColor: 'rgba(99, 102, 241, 0.1)',
                    color: 'var(--accent-text)',
                    fontSize: '0.76rem',
                    fontWeight: 600,
                  }}
                >
                  <span>{chip.label}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${chip.label} filter`}
                    onClick={chip.onRemove}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      background: 'transparent',
                      border: 'none',
                      padding: 0,
                      color: 'inherit',
                      cursor: 'pointer',
                    }}
                  >
                    <X size={12} />
                  </button>
                </span>
              ))}
              <button
                type="button"
                onClick={handleClearFilters}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: 'var(--text-dim)',
                  fontSize: '0.76rem',
                  fontWeight: 600,
                  cursor: 'pointer',
                  padding: '4px 6px',
                  textDecoration: 'underline',
                }}
              >
                Clear all
              </button>
            </div>
          )}
        </div>

        {/* Ranked Jobs Cards List */}
        {activeTab !== 'saved' && isLoading && jobs.length === 0 ? (
          <div
            role="status"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 10,
              padding: '32px 16px',
              borderRadius: 12,
              border: '1px solid var(--border-subtle)',
              backgroundColor: 'var(--bg-card)',
              color: 'var(--text-dim)',
              fontSize: '0.88rem',
              fontWeight: 500,
            }}
          >
            <RefreshCw size={16} className="animate-spin" />
            <span>Loading ranked jobs...</span>
          </div>
        ) : filteredJobs.length > 0 ? (
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 16,
              opacity: activeTab === 'all' && isLoading ? 0.65 : 1,
              transition: 'opacity 0.15s ease',
            }}
          >
            {filteredJobs.map((item) => {
              const job = item.job;
              const isSaved = savedJobIds.has(item.jobId);
              const isApplied = appliedJobIds.includes(item.jobId);
              const isViewed = viewedJobIds.includes(item.jobId);
              const scoreLabel = item.score === undefined ? null : formatScoreLabel(item.score);
              const scoreTier = item.score === undefined ? null : getScoreTier(item.score);

              let scoreColor = 'var(--status-green-text)';
              let scoreBg = 'rgba(16, 185, 129, 0.1)';
              if (scoreTier === 'low') {
                scoreColor = 'var(--status-amber-text)';
                scoreBg = 'rgba(245, 158, 11, 0.1)';
              } else if (scoreTier === 'medium') {
                scoreColor = 'var(--status-cyan-text)';
                scoreBg = 'rgba(6, 182, 212, 0.1)';
              }

              return (
                <div
                  key={item.jobId}
                  style={{
                    backgroundColor: 'var(--bg-card)',
                    borderRadius: 'var(--vira-radius, 12px)',
                    border: '1px solid var(--border-subtle)',
                    padding: '20px 24px',
                    boxShadow: 'var(--shadow-card)',
                    transition: 'border-color 0.15s ease',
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
                          {cleanTypography(job?.company || 'Company not specified')}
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
                        {item.feasibility?.sponsorship && (
                          <FeasibilityBadge sponsorship={item.feasibility.sponsorship} />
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
                                  ? 'var(--status-green-text)'
                                  : item.verdict === 'APPLY'
                                    ? 'var(--status-purple-text)'
                                    : 'var(--text-dim)',
                              border: `1px solid ${item.verdict === 'PRIORITIZE' ? 'rgba(16, 185, 129, 0.3)' : item.verdict === 'APPLY' ? 'rgba(124, 58, 237, 0.3)' : 'rgba(148, 163, 184, 0.3)'}`,
                              letterSpacing: '0.5px',
                            }}
                          >
                            {item.verdict}
                          </span>
                        )}
                        {isApplied && (
                          <Badge variant="green" style={{ fontSize: '0.72rem' }}>
                            Applied
                          </Badge>
                        )}
                        {!isApplied && isViewed && (
                          <Badge variant="subtle" style={{ fontSize: '0.72rem' }}>
                            Viewed
                          </Badge>
                        )}
                      </div>

                      <h2
                        style={{
                          fontSize: '1.2rem',
                          fontWeight: 700,
                          color: 'var(--text-main)',
                          marginBottom: 8,
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => handleOpenDetailPage(item.jobId)}
                          style={{
                            background: 'transparent',
                            border: 'none',
                            padding: 0,
                            font: 'inherit',
                            color: 'inherit',
                            cursor: 'pointer',
                            textAlign: 'left',
                          }}
                        >
                          {cleanTypography(job?.title || 'Untitled role')}
                        </button>
                      </h2>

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
                      {scoreLabel && (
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
                              fontSize: '1.15rem',
                              fontWeight: 800,
                              color: scoreColor,
                              lineHeight: 1.1,
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {scoreLabel}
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
                            Match
                          </div>
                        </div>
                      )}

                      <button
                        type="button"
                        disabled={isApplied}
                        onClick={() => onToggleSaveJob(job)}
                        title={
                          isApplied
                            ? 'Already in Tracker'
                            : isSaved
                              ? 'Remove from bookmarks'
                              : 'Bookmark job'
                        }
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

                  {/* Match Summary Line */}
                  {item.explanation && (
                    <div
                      style={{
                        backgroundColor: 'var(--bg-card-subtle)',
                        border: '1px solid var(--border-subtle)',
                        padding: '8px 14px',
                        borderRadius: 8,
                        fontSize: '0.84rem',
                        color: 'var(--text-main)',
                        marginTop: 10,
                        marginBottom: 14,
                      }}
                    >
                      <div
                        style={{
                          fontWeight: 700,
                          fontSize: '0.76rem',
                          color: 'var(--text-muted)',
                          marginBottom: 2,
                        }}
                      >
                        Why it fits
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
                              color: 'var(--status-green-text)',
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
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              fontSize: '0.74rem',
                              fontWeight: 500,
                              padding: '3px 8px',
                              borderRadius: 6,
                              backgroundColor: 'var(--bg-card-subtle)',
                              color: 'var(--text-dim)',
                              border: '1px solid var(--border-subtle)',
                            }}
                          >
                            <AlertCircle size={12} /> {skill}
                          </span>
                        ))}
                    </div>

                    {/* View Details & External Apply */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => handleOpenDetailPage(item.jobId)}
                        style={{ fontSize: '0.8rem', padding: '5px 14px' }}
                      >
                        View Details
                      </Button>

                      {(job?.applyUrl || job?.canonicalUrl) &&
                        isSafeHttpUrl(job?.applyUrl || job?.canonicalUrl) && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => onApplyJob?.(job)}
                            style={{
                              fontSize: '0.8rem',
                              color: 'var(--accent-text)',
                              fontWeight: 600,
                              padding: '5px 10px',
                              gap: 5,
                            }}
                          >
                            Apply <ExternalLink size={13} />
                          </Button>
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
            style={{
              padding: '48px 24px',
              textAlign: 'center',
              backgroundColor: 'var(--bg-card)',
              borderRadius: 'var(--vira-radius, 12px)',
              border: '1px dashed var(--border-subtle)',
            }}
          >
            <div
              style={{
                width: 48,
                height: 48,
                borderRadius: '50%',
                backgroundColor: 'var(--bg-card-subtle)',
                color: 'var(--accent-primary)',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: 14,
              }}
            >
              <Compass size={24} />
            </div>
            <h2 style={{ fontSize: '1.15rem', fontWeight: 700, marginBottom: 6 }}>
              {searchQuery
                ? 'No matching jobs found'
                : activeTab === 'saved'
                  ? 'No bookmarked jobs yet'
                  : hasActiveFilters
                    ? 'No jobs match your filters'
                    : 'No ranked jobs yet'}
            </h2>
            <p
              style={{
                color: 'var(--text-dim)',
                fontSize: '0.88rem',
                maxWidth: 440,
                margin: '0 auto 18px',
              }}
            >
              {searchQuery
                ? 'Adjust your search text or run a fresh search to pull new listings.'
                : activeTab === 'saved'
                  ? 'Bookmark a job to see it here.'
                  : hasActiveFilters
                    ? 'Relax or clear one of your active filters to see more ranked roles.'
                    : 'Run a search to fetch and rank openings against your profile.'}
            </p>
            {activeTab === 'all' && hasActiveFilters && !searchQuery ? (
              <Button
                type="button"
                variant="secondary"
                onClick={handleClearFilters}
                style={{
                  borderRadius: 'var(--vira-radius-full, 9999px)',
                  padding: '9px 22px',
                  fontWeight: 600,
                }}
              >
                Clear filters
              </Button>
            ) : (
              <Button
                onClick={() => handleTriggerSearch()}
                disabled={isSearching}
                style={{
                  borderRadius: 'var(--vira-radius-full, 9999px)',
                  padding: '9px 22px',
                  fontWeight: 600,
                }}
              >
                <Search size={15} />
                Search Jobs
              </Button>
            )}
          </div>
        )}

        {activeTab !== 'saved' && hasMore && filteredJobs.length > 0 && (
          <div style={{ display: 'flex', justifyContent: 'center', marginTop: 24 }}>
            <Button
              type="button"
              variant="secondary"
              onClick={handleLoadMore}
              disabled={isLoadingMore}
              style={{
                borderRadius: 'var(--vira-radius-full, 9999px)',
                padding: '8px 22px',
                fontWeight: 600,
              }}
            >
              {isLoadingMore ? 'Loading more...' : 'Load more'}
            </Button>
          </div>
        )}
      </div>

      <RankedJobsFilterDrawer
        isOpen={isFiltersOpen}
        onClose={() => setIsFiltersOpen(false)}
        facets={facets}
        totalCount={totalCount}
        minScore={minScoreFilter}
        workModes={workModeFilter}
        seniority={seniorityFilter}
        postedWithin={postedWithinFilter}
        confirmedSponsorOnly={confirmedSponsorOnly}
        hasActiveFilters={hasActiveFilters}
        onChangeMinScore={setMinScoreFilter}
        onToggleWorkMode={toggleWorkMode}
        onToggleSeniority={toggleSeniority}
        onChangePostedWithin={setPostedWithinFilter}
        onToggleConfirmedSponsor={() => setConfirmedSponsorOnly((prev) => !prev)}
        onClearAll={handleClearFilters}
      />
    </div>
  );
};
