import React, { useState, useEffect } from 'react';
import { CheckCircle2, AlertCircle, RotateCcw, ChevronDown } from 'lucide-react';
import {
  DEFAULT_RANKING_WEIGHTS,
  type CandidateProfile,
  type LocationOption,
  type RankingWeights,
  type Seniority,
  type WorkMode,
} from '@runglane/shared-types';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../ui/card';
import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { api } from '../../api/client';
import { WorkCriteriaFields } from './WorkCriteriaFields';
import { MinimumCompensationField } from './MinimumCompensationField';
import { AuthorizedCountrySelect } from './AuthorizedCountrySelect';
import { LocationSearchPicker } from './LocationSearchPicker';

interface ProfilePreferencesTabProps {
  userProfile?: CandidateProfile | null;
  onRefreshProfile?: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}

/**
 * Centralized identity, work criteria, compensation, and collapsed advanced scoring weights.
 */
export const ProfilePreferencesTab: React.FC<ProfilePreferencesTabProps> = ({
  userProfile,
  onRefreshProfile,
  onDirtyChange,
}) => {
  const [candidateName, setCandidateName] = useState(userProfile?.name || '');
  const [candidateHeadline, setCandidateHeadline] = useState(userProfile?.headline || '');
  const [candidateBio, setCandidateBio] = useState(userProfile?.bio || '');
  const [workModes, setWorkModes] = useState<WorkMode[]>(
    (userProfile?.targetWorkModes as WorkMode[]) || ['remote'],
  );
  const [seniority, setSeniority] = useState<Seniority[]>(
    (userProfile?.targetSeniority as Seniority[]) || ['senior'],
  );
  const [targetCompensation, setTargetCompensation] = useState<string>(
    userProfile?.targetCompensation || '',
  );
  const [openToRelocation, setOpenToRelocation] = useState<boolean>(
    userProfile?.openToRelocation ?? false,
  );
  const [needsVisaSponsorship, setNeedsVisaSponsorship] = useState<boolean>(
    userProfile?.needsVisaSponsorship ?? false,
  );
  const [authorizedCountries, setAuthorizedCountries] = useState<string[]>(
    userProfile?.authorizedCountries || [],
  );
  const [preferredLocations, setPreferredLocations] = useState<LocationOption[]>(
    userProfile?.preferredLocations || [],
  );
  const [weights, setWeights] = useState<RankingWeights>(DEFAULT_RANKING_WEIGHTS);
  const [baseline, setBaseline] = useState(() => ({
    candidateName: userProfile?.name || '',
    candidateHeadline: userProfile?.headline || '',
    candidateBio: userProfile?.bio || '',
    workModes: ((userProfile?.targetWorkModes as WorkMode[]) || ['remote']) as WorkMode[],
    seniority: ((userProfile?.targetSeniority as Seniority[]) || ['senior']) as Seniority[],
    targetCompensation: userProfile?.targetCompensation || '',
    openToRelocation: userProfile?.openToRelocation ?? false,
    needsVisaSponsorship: userProfile?.needsVisaSponsorship ?? false,
    authorizedCountries: userProfile?.authorizedCountries || ([] as string[]),
    preferredLocations: userProfile?.preferredLocations || ([] as LocationOption[]),
    weights: DEFAULT_RANKING_WEIGHTS,
  }));
  const [isSaving, setIsSaving] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const current = {
      candidateName,
      candidateHeadline,
      candidateBio,
      workModes,
      seniority,
      targetCompensation,
      openToRelocation,
      needsVisaSponsorship,
      authorizedCountries,
      preferredLocations,
      weights,
    };
    onDirtyChange?.(JSON.stringify(current) !== JSON.stringify(baseline));
  }, [
    candidateName,
    candidateHeadline,
    candidateBio,
    workModes,
    seniority,
    targetCompensation,
    openToRelocation,
    needsVisaSponsorship,
    authorizedCountries,
    preferredLocations,
    weights,
    baseline,
    onDirtyChange,
  ]);

  useEffect(() => {
    if (!userProfile) return;
    if (userProfile.name) setCandidateName(userProfile.name);
    if (userProfile.headline !== undefined) setCandidateHeadline(userProfile.headline || '');
    if (userProfile.bio !== undefined) setCandidateBio(userProfile.bio || '');
    if (userProfile.targetWorkModes?.length) {
      setWorkModes(userProfile.targetWorkModes as WorkMode[]);
    }
    if (userProfile.targetSeniority?.length) {
      setSeniority(userProfile.targetSeniority as Seniority[]);
    }
    if (userProfile.targetCompensation !== undefined) {
      setTargetCompensation(userProfile.targetCompensation || '');
    }
    if (userProfile.openToRelocation !== undefined) {
      setOpenToRelocation(userProfile.openToRelocation);
    }
    if (userProfile.needsVisaSponsorship !== undefined) {
      setNeedsVisaSponsorship(userProfile.needsVisaSponsorship);
    }
    if (userProfile.authorizedCountries !== undefined) {
      setAuthorizedCountries(userProfile.authorizedCountries);
    }
    if (userProfile.preferredLocations !== undefined) {
      setPreferredLocations(userProfile.preferredLocations);
    }
    setBaseline((prev) => ({
      ...prev,
      candidateName: userProfile.name || prev.candidateName,
      candidateHeadline:
        userProfile.headline !== undefined ? userProfile.headline || '' : prev.candidateHeadline,
      candidateBio: userProfile.bio !== undefined ? userProfile.bio || '' : prev.candidateBio,
      workModes: userProfile.targetWorkModes?.length
        ? (userProfile.targetWorkModes as WorkMode[])
        : prev.workModes,
      seniority: userProfile.targetSeniority?.length
        ? (userProfile.targetSeniority as Seniority[])
        : prev.seniority,
      targetCompensation:
        userProfile.targetCompensation !== undefined
          ? userProfile.targetCompensation || ''
          : prev.targetCompensation,
      openToRelocation:
        userProfile.openToRelocation !== undefined
          ? userProfile.openToRelocation
          : prev.openToRelocation,
      needsVisaSponsorship:
        userProfile.needsVisaSponsorship !== undefined
          ? userProfile.needsVisaSponsorship
          : prev.needsVisaSponsorship,
      authorizedCountries:
        userProfile.authorizedCountries !== undefined
          ? userProfile.authorizedCountries
          : prev.authorizedCountries,
      preferredLocations:
        userProfile.preferredLocations !== undefined
          ? userProfile.preferredLocations
          : prev.preferredLocations,
    }));
  }, [userProfile]);

  useEffect(() => {
    api
      .getPreferences()
      .then((prefs) => {
        if (prefs?.rankingWeights) {
          setWeights(prefs.rankingWeights);
        }
        if (prefs?.authorizedCountries?.length) {
          setAuthorizedCountries((prev) => (prev.length === 0 ? prefs.authorizedCountries! : prev));
        }
        if (prefs?.preferredLocations?.length) {
          setPreferredLocations((prev) => (prev.length === 0 ? prefs.preferredLocations! : prev));
        }
        setBaseline((prev) => ({
          ...prev,
          weights: prefs?.rankingWeights ?? prev.weights,
          authorizedCountries:
            prev.authorizedCountries.length === 0 && prefs?.authorizedCountries?.length
              ? prefs.authorizedCountries
              : prev.authorizedCountries,
          preferredLocations:
            prev.preferredLocations.length === 0 && prefs?.preferredLocations?.length
              ? prefs.preferredLocations
              : prev.preferredLocations,
        }));
      })
      .catch((err: any) => setErrorMsg(err?.message || 'Could not load ranking preferences.'));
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
    setWeights((prev) => ({ ...prev, [dimension]: decimal }));
  };

  const handleNormalizeWeights = () => {
    const sum =
      weights.experience + weights.skills + weights.title + weights.workMode + weights.compensation;
    const safeSum = sum > 0 ? sum : 1.0;
    setWeights({
      experience: Number((weights.experience / safeSum).toFixed(2)),
      skills: Number((weights.skills / safeSum).toFixed(2)),
      title: Number((weights.title / safeSum).toFixed(2)),
      workMode: Number((weights.workMode / safeSum).toFixed(2)),
      compensation: Number((weights.compensation / safeSum).toFixed(2)),
    });
  };

  const handleSave = async () => {
    setIsSaving(true);
    setErrorMsg(null);
    try {
      await Promise.all([
        api.updateProfile({
          name: candidateName.trim() || userProfile?.name || 'Candidate',
          headline: candidateHeadline.trim() || undefined,
          bio: candidateBio.trim() || undefined,
          targetWorkModes: workModes,
          targetSeniority: seniority,
          targetCompensation: targetCompensation.trim() || undefined,
          openToRelocation,
          needsVisaSponsorship,
          authorizedCountries,
          preferredLocations,
          targetLocations: preferredLocations.map((l) => l.label),
        }),
        api.updatePreferences({
          rankingWeights: weights,
          workModes,
          seniority,
          authorizedCountries,
          preferredLocations,
          locations: preferredLocations.map((l) => l.label),
        }),
      ]);
      setBaseline({
        candidateName,
        candidateHeadline,
        candidateBio,
        workModes,
        seniority,
        targetCompensation,
        openToRelocation,
        needsVisaSponsorship,
        authorizedCountries,
        preferredLocations,
        weights,
      });
      setToastMessage('Preferences saved.');
      setTimeout(() => setToastMessage(null), 3000);
      onRefreshProfile?.();
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to save preferences.');
    } finally {
      setIsSaving(false);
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

      <Card>
        <CardHeader>
          <CardTitle as="h2">Professional Identity</CardTitle>
          <CardDescription>
            Background summary used across matching and tailored drafts.
          </CardDescription>
        </CardHeader>
        <CardContent style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
              gap: 14,
            }}
          >
            <div>
              <label
                htmlFor="pref-full-name"
                style={{
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  color: 'var(--text-dim)',
                  marginBottom: 4,
                  display: 'block',
                }}
              >
                Full Name
              </label>
              <Input
                id="pref-full-name"
                value={candidateName}
                onChange={(e) => setCandidateName(e.target.value)}
                placeholder="Your full name"
              />
            </div>

            <div>
              <label
                htmlFor="pref-headline"
                style={{
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  color: 'var(--text-dim)',
                  marginBottom: 4,
                  display: 'block',
                }}
              >
                Professional Headline
              </label>
              <Input
                id="pref-headline"
                value={candidateHeadline}
                onChange={(e) => setCandidateHeadline(e.target.value)}
                placeholder="e.g., Senior Backend Engineer"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="pref-bio"
              style={{
                fontSize: '0.8rem',
                fontWeight: 600,
                color: 'var(--text-dim)',
                marginBottom: 4,
                display: 'block',
              }}
            >
              Summary
            </label>
            <textarea
              id="pref-bio"
              value={candidateBio}
              onChange={(e) => setCandidateBio(e.target.value)}
              placeholder="Brief overview of your experience and focus areas..."
              rows={3}
              style={{
                width: '100%',
                padding: '8px 12px',
                borderRadius: 8,
                border: '1px solid var(--border-subtle)',
                background: 'var(--bg-card)',
                color: 'var(--text-main)',
                fontSize: '0.86rem',
                outline: 'none',
                resize: 'vertical',
                fontFamily: 'inherit',
              }}
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle as="h2">Search Criteria</CardTitle>
          <CardDescription>
            Workplace, seniority, and compensation constraints applied during ranking.
          </CardDescription>
        </CardHeader>
        <CardContent style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <WorkCriteriaFields
            workModes={workModes}
            seniority={seniority}
            onWorkModesChange={setWorkModes}
            onSeniorityChange={setSeniority}
          />

          <AuthorizedCountrySelect
            authorizedCountries={authorizedCountries}
            onChange={setAuthorizedCountries}
          />

          <LocationSearchPicker
            selectedLocations={preferredLocations}
            onChange={setPreferredLocations}
          />

          <div style={{ maxWidth: 420 }}>
            <MinimumCompensationField
              inputId="pref-min-compensation"
              value={targetCompensation}
              onChange={setTargetCompensation}
            />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                cursor: 'pointer',
                fontSize: '0.84rem',
              }}
            >
              <input
                type="checkbox"
                checked={openToRelocation}
                onChange={(e) => setOpenToRelocation(e.target.checked)}
                style={{ accentColor: 'var(--accent-primary)' }}
              />
              <span>Open to relocation</span>
            </label>

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                cursor: 'pointer',
                fontSize: '0.84rem',
              }}
            >
              <input
                type="checkbox"
                checked={needsVisaSponsorship}
                onChange={(e) => setNeedsVisaSponsorship(e.target.checked)}
                style={{ accentColor: 'var(--accent-primary)' }}
              />
              <span>Requires visa sponsorship</span>
            </label>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent style={{ paddingTop: '1.25rem' }}>
          <details>
            <summary
              style={{
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                fontSize: '0.92rem',
                fontWeight: 600,
                color: 'var(--text-main)',
                listStyle: 'none',
              }}
            >
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <ChevronDown size={15} />
                Advanced ranking weights
              </span>
              <Badge variant={totalWeightPercent === 100 ? 'green' : 'red'}>
                Total: {totalWeightPercent}%
              </Badge>
            </summary>

            <div style={{ marginTop: 18 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  marginBottom: 16,
                  flexWrap: 'wrap',
                }}
              >
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setWeights(DEFAULT_RANKING_WEIGHTS)}
                >
                  Balanced (40% Exp / 30% Skills)
                </Button>
                <Button
                  type="button"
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
                  type="button"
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
                {totalWeightPercent !== 100 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleNormalizeWeights}
                  >
                    <RotateCcw size={12} /> Auto-Normalize
                  </Button>
                )}
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                  gap: 14,
                }}
              >
                {[
                  {
                    id: 'experience' as const,
                    label: 'Experience & Seniority',
                    value: Math.round(weights.experience * 100),
                  },
                  {
                    id: 'skills' as const,
                    label: 'Technical Skills & Stack',
                    value: Math.round(weights.skills * 100),
                  },
                  {
                    id: 'title' as const,
                    label: 'Role & Title Alignment',
                    value: Math.round(weights.title * 100),
                  },
                  {
                    id: 'workMode' as const,
                    label: 'Workplace Flexibility',
                    value: Math.round(weights.workMode * 100),
                  },
                  {
                    id: 'compensation' as const,
                    label: 'Compensation Alignment',
                    value: Math.round(weights.compensation * 100),
                  },
                ].map((item) => (
                  <div
                    key={item.id}
                    style={{
                      padding: 12,
                      borderRadius: 8,
                      border: '1px solid var(--border-subtle)',
                      backgroundColor: 'var(--bg-card-subtle)',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        marginBottom: 8,
                        fontSize: '0.84rem',
                      }}
                    >
                      <label htmlFor={`weight-slider-${item.id}`} style={{ fontWeight: 600 }}>
                        {item.label}
                      </label>
                      <span style={{ fontWeight: 700 }}>{item.value}%</span>
                    </div>
                    <input
                      id={`weight-slider-${item.id}`}
                      aria-label={item.label}
                      type="range"
                      min="0"
                      max="100"
                      step="5"
                      value={item.value}
                      onChange={(e) => handleWeightChange(item.id, parseInt(e.target.value, 10))}
                      style={{
                        width: '100%',
                        cursor: 'pointer',
                        accentColor: 'var(--accent-primary)',
                      }}
                    />
                  </div>
                ))}
              </div>
            </div>
          </details>
        </CardContent>
      </Card>

      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <Button type="button" onClick={handleSave} disabled={isSaving}>
          <CheckCircle2 size={15} />
          {isSaving ? 'Saving...' : 'Save Preferences'}
        </Button>
      </div>
    </div>
  );
};
