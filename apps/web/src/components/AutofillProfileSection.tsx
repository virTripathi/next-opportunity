import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, RefreshCw, Shield, UserCheck } from 'lucide-react';
import type {
  ApplicationAnswerItem,
  AutofillProfileBundle,
  CandidateAutofillProfileData,
} from '@runglane/shared-types';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { Button } from './ui/button';
import { api } from '../api/client';
import { navigateTo } from '../router/router';
import { AutofillCredentialsLists } from './profile/AutofillCredentialsLists';

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '8px 12px',
  borderRadius: 6,
  border: '1px solid var(--border-subtle)',
  background: 'var(--bg-card-subtle)',
  color: 'var(--text-main)',
  fontSize: '0.86rem',
  outline: 'none',
};

const labelStyle: React.CSSProperties = {
  fontSize: '0.78rem',
  fontWeight: 700,
  color: 'var(--text-dim)',
  marginBottom: 4,
  display: 'block',
};

interface AutofillProfileSectionProps {
  onDirtyChange?: (dirty: boolean) => void;
}

function serializeAutofillDraft(
  profile: CandidateAutofillProfileData,
  workAuthAuthorized: boolean,
): string {
  return JSON.stringify({ profile, workAuthAuthorized });
}

export const AutofillProfileSection: React.FC<AutofillProfileSectionProps> = ({
  onDirtyChange,
}) => {
  const [bundle, setBundle] = useState<AutofillProfileBundle | null>(null);
  const [profile, setProfile] = useState<CandidateAutofillProfileData>({
    firstName: '',
    middleName: '',
    lastName: '',
    preferredName: '',
    mobilePhone: '',
    homePhone: '',
    addressLine1: '',
    addressLine2: '',
    city: '',
    stateProvince: '',
    postalCode: '',
    countryCode: '',
    linkedinUrl: '',
    githubUrl: '',
    portfolioUrl: '',
    noticePeriodDays: null,
    salaryExpectationMin: null,
    salaryExpectationMax: null,
    salaryCurrency: '',
    salaryPeriod: 'annual',
    workAuthByCountry: {},
    eeoPreferences: { gender: '', veteranStatus: '', disabilityStatus: '' },
    preferredDocFormat: 'pdf',
  });

  const [workAuthAuthorized, setWorkAuthAuthorized] = useState(true);
  const [savedSnapshot, setSavedSnapshot] = useState<string>(() =>
    serializeAutofillDraft(profile, workAuthAuthorized),
  );
  const [savedAnswers, setSavedAnswers] = useState<ApplicationAnswerItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [syncingCv, setSyncingCv] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    const dirty = serializeAutofillDraft(profile, workAuthAuthorized) !== savedSnapshot;
    onDirtyChange?.(dirty);
  }, [profile, workAuthAuthorized, savedSnapshot, onDirtyChange]);

  const hydrateFromBundle = (data: AutofillProfileBundle) => {
    setBundle(data);
    const ap = data.autofillProfile;
    const countryKey = (ap.countryCode || '').toUpperCase();
    const rule = countryKey ? ap.workAuthByCountry?.[countryKey] : undefined;
    const nextAuthorized = rule ? rule.authorized : workAuthAuthorized;
    if (rule) {
      setWorkAuthAuthorized(nextAuthorized);
    }
    const nextProfile: CandidateAutofillProfileData = {
      firstName: ap.firstName || '',
      middleName: ap.middleName || '',
      lastName: ap.lastName || '',
      preferredName: ap.preferredName || '',
      mobilePhone: ap.mobilePhone || '',
      homePhone: ap.homePhone || '',
      addressLine1: ap.addressLine1 || '',
      addressLine2: ap.addressLine2 || '',
      city: ap.city || '',
      stateProvince: ap.stateProvince || '',
      postalCode: ap.postalCode || '',
      countryCode: ap.countryCode || '',
      linkedinUrl: ap.linkedinUrl || '',
      githubUrl: ap.githubUrl || '',
      portfolioUrl: ap.portfolioUrl || '',
      noticePeriodDays: ap.noticePeriodDays ?? null,
      salaryExpectationMin: ap.salaryExpectationMin ?? null,
      salaryExpectationMax: ap.salaryExpectationMax ?? null,
      salaryCurrency: ap.salaryCurrency || '',
      salaryPeriod: ap.salaryPeriod || 'annual',
      workAuthByCountry: ap.workAuthByCountry || {},
      eeoPreferences: {
        gender: ap.eeoPreferences?.gender || '',
        veteranStatus: ap.eeoPreferences?.veteranStatus || '',
        disabilityStatus: ap.eeoPreferences?.disabilityStatus || '',
      },
      preferredDocFormat: ap.preferredDocFormat || 'pdf',
    };
    setProfile(nextProfile);
    setSavedSnapshot(serializeAutofillDraft(nextProfile, nextAuthorized));
  };

  useEffect(() => {
    if (typeof api.getAutofillProfileBundle !== 'function') return;
    setLoading(true);
    const answersPromise =
      typeof api.listApplicationAnswers === 'function'
        ? api.listApplicationAnswers()
        : Promise.resolve<ApplicationAnswerItem[]>([]);
    Promise.all([api.getAutofillProfileBundle(), answersPromise])
      .then(([res, answers]) => {
        hydrateFromBundle(res);
        setSavedAnswers(answers);
      })
      .catch((err: unknown) => {
        setErrorMsg(err instanceof Error ? err.message : 'Failed to load autofill profile.');
      })
      .finally(() => setLoading(false));
  }, []);

  const showStatus = (msg: string) => {
    setStatusMsg(msg);
    setTimeout(() => setStatusMsg(null), 3000);
  };

  const handleSyncFromCv = async () => {
    if (typeof api.syncAutofillFromCv !== 'function') return;
    setSyncingCv(true);
    setErrorMsg(null);
    try {
      const res = await api.syncAutofillFromCv();
      if (res?.bundle) {
        hydrateFromBundle(res.bundle);
      }
      showStatus('Autofill profile synced from CV');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to sync autofill profile from CV.');
    } finally {
      setSyncingCv(false);
    }
  };

  const handleUpdateAutofillProfile = async () => {
    if (!profile.firstName.trim() || !profile.lastName.trim()) {
      setErrorMsg('First name and last name are required for autofill.');
      return;
    }

    setSaving(true);
    setErrorMsg(null);

    try {
      const countryKey = (profile.countryCode || '').trim().toUpperCase();
      const nextWorkAuth = { ...(profile.workAuthByCountry || {}) };
      if (countryKey) {
        nextWorkAuth[countryKey] = {
          authorized: workAuthAuthorized,
          requiresSponsorship: bundle?.needsVisaSponsorship ?? false,
        };
      }

      const updated = await api.updateAutofillProfile({
        ...profile,
        firstName: profile.firstName.trim(),
        lastName: profile.lastName.trim(),
        countryCode: countryKey || null,
        workAuthByCountry: nextWorkAuth,
      });
      hydrateFromBundle(updated);
      showStatus('Autofill profile updated.');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update autofill profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card style={{ marginTop: 24, marginBottom: 24 }}>
      <CardHeader>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 10,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <UserCheck size={18} style={{ color: 'var(--accent-primary)' }} />
            <div>
              <CardTitle>Browser Autofill Profile</CardTitle>
              <CardDescription>
                Structured contact, address, credentials, and optional disclosure preferences used
                by the browser extension.
              </CardDescription>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            {statusMsg && (
              <span
                role="status"
                style={{
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  color: 'var(--status-green-text)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                <CheckCircle2 size={14} /> {statusMsg}
              </span>
            )}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => navigateTo('extension')}
            >
              <Download size={13} style={{ marginRight: 6 }} />
              Get Extension
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleSyncFromCv}
              disabled={syncingCv || loading}
            >
              <RefreshCw size={13} style={{ marginRight: 6 }} />
              {syncingCv ? 'Syncing...' : 'Sync from Primary CV'}
            </Button>
          </div>
        </div>
      </CardHeader>

      <CardContent style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        {errorMsg && (
          <div
            role="alert"
            style={{
              padding: '10px 12px',
              borderRadius: 6,
              background: 'rgba(239, 68, 68, 0.1)',
              color: 'var(--status-red-text)',
              fontSize: '0.84rem',
            }}
          >
            {errorMsg}
          </div>
        )}

        {loading ? (
          <p style={{ fontSize: '0.84rem', color: 'var(--text-dim)' }}>
            Loading autofill profile...
          </p>
        ) : (
          <>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                gap: 12,
              }}
            >
              <div>
                <label htmlFor="autofill-first-name" style={labelStyle}>
                  First Name *
                </label>
                <input
                  id="autofill-first-name"
                  style={inputStyle}
                  value={profile.firstName}
                  onChange={(e) => setProfile((p) => ({ ...p, firstName: e.target.value }))}
                />
              </div>
              <div>
                <label htmlFor="autofill-middle-name" style={labelStyle}>
                  Middle Name
                </label>
                <input
                  id="autofill-middle-name"
                  style={inputStyle}
                  value={profile.middleName || ''}
                  onChange={(e) => setProfile((p) => ({ ...p, middleName: e.target.value }))}
                />
              </div>
              <div>
                <label htmlFor="autofill-last-name" style={labelStyle}>
                  Last Name *
                </label>
                <input
                  id="autofill-last-name"
                  style={inputStyle}
                  value={profile.lastName}
                  onChange={(e) => setProfile((p) => ({ ...p, lastName: e.target.value }))}
                />
              </div>
              <div>
                <label htmlFor="autofill-mobile-phone" style={labelStyle}>
                  Mobile Phone
                </label>
                <input
                  id="autofill-mobile-phone"
                  style={inputStyle}
                  placeholder="+91 9876543210"
                  value={profile.mobilePhone || ''}
                  onChange={(e) => setProfile((p) => ({ ...p, mobilePhone: e.target.value }))}
                />
              </div>
              <div>
                <label htmlFor="autofill-address-line1" style={labelStyle}>
                  Address Line 1
                </label>
                <input
                  id="autofill-address-line1"
                  style={inputStyle}
                  value={profile.addressLine1 || ''}
                  onChange={(e) => setProfile((p) => ({ ...p, addressLine1: e.target.value }))}
                />
              </div>
              <div>
                <label htmlFor="autofill-city" style={labelStyle}>
                  City
                </label>
                <input
                  id="autofill-city"
                  style={inputStyle}
                  value={profile.city || ''}
                  onChange={(e) => setProfile((p) => ({ ...p, city: e.target.value }))}
                />
              </div>
              <div>
                <label htmlFor="autofill-state" style={labelStyle}>
                  State / Province
                </label>
                <input
                  id="autofill-state"
                  style={inputStyle}
                  value={profile.stateProvince || ''}
                  onChange={(e) => setProfile((p) => ({ ...p, stateProvince: e.target.value }))}
                />
              </div>
              <div>
                <label htmlFor="autofill-postal-code" style={labelStyle}>
                  Postal Code
                </label>
                <input
                  id="autofill-postal-code"
                  style={inputStyle}
                  value={profile.postalCode || ''}
                  onChange={(e) => setProfile((p) => ({ ...p, postalCode: e.target.value }))}
                />
              </div>
              <div>
                <label htmlFor="autofill-country-code" style={labelStyle}>
                  Country Code (ISO-2)
                </label>
                <input
                  id="autofill-country-code"
                  style={inputStyle}
                  placeholder="IN, US, GB..."
                  maxLength={2}
                  value={profile.countryCode || ''}
                  onChange={(e) =>
                    setProfile((p) => ({ ...p, countryCode: e.target.value.toUpperCase() }))
                  }
                />
              </div>
              <div>
                <label htmlFor="autofill-notice-period" style={labelStyle}>
                  Notice Period (Days)
                </label>
                <input
                  id="autofill-notice-period"
                  style={inputStyle}
                  type="number"
                  min={0}
                  max={365}
                  value={profile.noticePeriodDays ?? ''}
                  onChange={(e) =>
                    setProfile((p) => ({
                      ...p,
                      noticePeriodDays: e.target.value === '' ? null : parseInt(e.target.value, 10),
                    }))
                  }
                />
              </div>
              <div>
                <label htmlFor="autofill-linkedin-url" style={labelStyle}>
                  LinkedIn URL
                </label>
                <input
                  id="autofill-linkedin-url"
                  style={inputStyle}
                  placeholder="https://www.linkedin.com/in/..."
                  value={profile.linkedinUrl || ''}
                  onChange={(e) => setProfile((p) => ({ ...p, linkedinUrl: e.target.value }))}
                />
              </div>
              <div>
                <label htmlFor="autofill-github-url" style={labelStyle}>
                  GitHub URL
                </label>
                <input
                  id="autofill-github-url"
                  style={inputStyle}
                  placeholder="https://github.com/..."
                  value={profile.githubUrl || ''}
                  onChange={(e) => setProfile((p) => ({ ...p, githubUrl: e.target.value }))}
                />
              </div>
            </div>

            {/* Optional Work Auth & EEO Preferences */}
            <div style={{ paddingTop: 10, borderTop: '1px solid var(--border-subtle)' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
                <Shield size={15} style={{ color: '#6366f1' }} />
                <span style={{ fontWeight: 700, fontSize: '0.86rem' }}>
                  Optional Voluntary Disclosures & Work Authorization
                </span>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                  gap: 12,
                }}
              >
                <div>
                  <label htmlFor="autofill-gender" style={labelStyle}>
                    Gender (Optional)
                  </label>
                  <select
                    id="autofill-gender"
                    style={inputStyle}
                    value={profile.eeoPreferences?.gender || ''}
                    onChange={(e) =>
                      setProfile((p) => ({
                        ...p,
                        eeoPreferences: {
                          ...(p.eeoPreferences || {}),
                          gender: e.target.value || null,
                        },
                      }))
                    }
                  >
                    <option value="">Leave blank (ask per form)</option>
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                    <option value="Non-binary">Non-binary</option>
                    <option value="Decline to self-identify">Decline to self-identify</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="autofill-veteran" style={labelStyle}>
                    Veteran Status (Optional)
                  </label>
                  <select
                    id="autofill-veteran"
                    style={inputStyle}
                    value={profile.eeoPreferences?.veteranStatus || ''}
                    onChange={(e) =>
                      setProfile((p) => ({
                        ...p,
                        eeoPreferences: {
                          ...(p.eeoPreferences || {}),
                          veteranStatus: e.target.value || null,
                        },
                      }))
                    }
                  >
                    <option value="">Leave blank (ask per form)</option>
                    <option value="Not a protected veteran">Not a protected veteran</option>
                    <option value="Protected veteran">Protected veteran</option>
                    <option value="Decline to self-identify">Decline to self-identify</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="autofill-disability" style={labelStyle}>
                    Disability Status (Optional)
                  </label>
                  <select
                    id="autofill-disability"
                    style={inputStyle}
                    value={profile.eeoPreferences?.disabilityStatus || ''}
                    onChange={(e) =>
                      setProfile((p) => ({
                        ...p,
                        eeoPreferences: {
                          ...(p.eeoPreferences || {}),
                          disabilityStatus: e.target.value || null,
                        },
                      }))
                    }
                  >
                    <option value="">Leave blank (ask per form)</option>
                    <option value="No, I do not have a disability">
                      No, I do not have a disability
                    </option>
                    <option value="Yes, I have a disability">Yes, I have a disability</option>
                    <option value="I do not wish to answer">I do not wish to answer</option>
                  </select>
                </div>

                <label
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    fontSize: '0.82rem',
                    paddingTop: 22,
                  }}
                >
                  <input
                    type="checkbox"
                    checked={workAuthAuthorized}
                    onChange={(e) => setWorkAuthAuthorized(e.target.checked)}
                  />
                  <span>Authorized to work in Country Code</span>
                </label>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <Button variant="secondary" onClick={handleUpdateAutofillProfile} disabled={saving}>
                {saving ? 'Updating...' : 'Update Autofill Details'}
              </Button>
            </div>

            {/* Education, Certifications & Languages */}
            <AutofillCredentialsLists
              bundle={bundle}
              setBundle={setBundle}
              savedAnswers={savedAnswers}
              setSavedAnswers={setSavedAnswers}
              inputStyle={inputStyle}
              onError={setErrorMsg}
            />
          </>
        )}
      </CardContent>
    </Card>
  );
};
