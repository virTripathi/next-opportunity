import React, { useEffect, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Download,
  Globe,
  GraduationCap,
  Plus,
  RefreshCw,
  Shield,
  Trash2,
  UserCheck,
} from 'lucide-react';
import type {
  ApplicationAnswerItem,
  AutofillProfileBundle,
  CandidateAutofillProfileData,
} from '@next-opportunity/shared-types';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card';
import { Button } from './ui/button';
import { api } from '../api/client';
import { navigateTo } from '../router/router';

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

export const AutofillProfileSection: React.FC = () => {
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
  const [savedAnswers, setSavedAnswers] = useState<ApplicationAnswerItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [syncingCv, setSyncingCv] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Education quick add
  const [eduInstitution, setEduInstitution] = useState('');
  const [eduDegree, setEduDegree] = useState('');
  const [eduField, setEduField] = useState('');

  // Certification quick add
  const [certName, setCertName] = useState('');
  const [certAuthority, setCertAuthority] = useState('');

  // Language quick add
  const [langName, setLangName] = useState('');
  const [langLevel, setLangLevel] = useState<
    'native' | 'fluent' | 'professional' | 'intermediate' | 'basic'
  >('fluent');

  const hydrateFromBundle = (data: AutofillProfileBundle) => {
    setBundle(data);
    const ap = data.autofillProfile;
    const countryKey = (ap.countryCode || '').toUpperCase();
    const rule = countryKey ? ap.workAuthByCountry?.[countryKey] : undefined;
    if (rule) {
      setWorkAuthAuthorized(rule.authorized);
    }
    setProfile({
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
    });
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

  const handleAddEducation = async () => {
    if (!eduInstitution.trim() || typeof api.createEducation !== 'function') return;
    setErrorMsg(null);
    try {
      const created = await api.createEducation({
        institution: eduInstitution.trim(),
        degree: eduDegree.trim() || null,
        fieldOfStudy: eduField.trim() || null,
      });
      setBundle((prev) => (prev ? { ...prev, educations: [...prev.educations, created] } : prev));
      setEduInstitution('');
      setEduDegree('');
      setEduField('');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to add education.');
    }
  };

  const handleDeleteEducation = async (id: string) => {
    if (typeof api.deleteEducation !== 'function') return;
    setErrorMsg(null);
    try {
      await api.deleteEducation(id);
      setBundle((prev) =>
        prev ? { ...prev, educations: prev.educations.filter((e) => e.id !== id) } : prev,
      );
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete education.');
    }
  };

  const handleAddCertification = async () => {
    if (!certName.trim() || typeof api.createCertification !== 'function') return;
    setErrorMsg(null);
    try {
      const created = await api.createCertification({
        name: certName.trim(),
        authority: certAuthority.trim() || null,
      });
      setBundle((prev) =>
        prev ? { ...prev, certifications: [...prev.certifications, created] } : prev,
      );
      setCertName('');
      setCertAuthority('');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to add certification.');
    }
  };

  const handleDeleteCertification = async (id: string) => {
    if (typeof api.deleteCertification !== 'function') return;
    setErrorMsg(null);
    try {
      await api.deleteCertification(id);
      setBundle((prev) =>
        prev ? { ...prev, certifications: prev.certifications.filter((c) => c.id !== id) } : prev,
      );
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete certification.');
    }
  };

  const handleAddLanguage = async () => {
    if (!langName.trim() || typeof api.createLanguage !== 'function') return;
    setErrorMsg(null);
    try {
      const created = await api.createLanguage({
        language: langName.trim(),
        proficiency: langLevel,
      });
      setBundle((prev) => (prev ? { ...prev, languages: [...prev.languages, created] } : prev));
      setLangName('');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to add language.');
    }
  };

  const handleDeleteLanguage = async (id: string) => {
    if (typeof api.deleteLanguage !== 'function') return;
    setErrorMsg(null);
    try {
      await api.deleteLanguage(id);
      setBundle((prev) =>
        prev ? { ...prev, languages: prev.languages.filter((l) => l.id !== id) } : prev,
      );
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to delete language.');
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
            <UserCheck size={18} style={{ color: 'var(--vira-accent)' }} />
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
                style={{
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  color: '#10b981',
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
            style={{
              padding: '10px 12px',
              borderRadius: 6,
              background: 'rgba(239, 68, 68, 0.1)',
              color: '#ef4444',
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
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))',
                gap: 16,
                paddingTop: 12,
                borderTop: '1px solid var(--border-subtle)',
              }}
            >
              <div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    fontWeight: 700,
                    fontSize: '0.84rem',
                    marginBottom: 8,
                  }}
                >
                  <GraduationCap size={15} /> Education ({bundle?.educations.length || 0})
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 8 }}>
                  {bundle?.educations.map((edu) => (
                    <div
                      key={edu.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '6px 10px',
                        borderRadius: 6,
                        border: '1px solid var(--border-subtle)',
                        fontSize: '0.8rem',
                      }}
                    >
                      <span>
                        <strong>{edu.institution}</strong>
                        {edu.degree ? ` — ${edu.degree}` : ''}
                      </span>
                      {edu.id && (
                        <button
                          type="button"
                          aria-label={`Remove education ${edu.institution}`}
                          onClick={() => handleDeleteEducation(edu.id!)}
                          style={{
                            background: 'none',
                            border: 'none',
                            color: '#ef4444',
                            cursor: 'pointer',
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    aria-label="Education institution"
                    style={inputStyle}
                    placeholder="Institution"
                    value={eduInstitution}
                    onChange={(e) => setEduInstitution(e.target.value)}
                  />
                  <input
                    aria-label="Education degree"
                    style={inputStyle}
                    placeholder="Degree"
                    value={eduDegree}
                    onChange={(e) => setEduDegree(e.target.value)}
                  />
                  <input
                    aria-label="Education major"
                    style={inputStyle}
                    placeholder="Major"
                    value={eduField}
                    onChange={(e) => setEduField(e.target.value)}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label="Add education"
                    onClick={handleAddEducation}
                  >
                    <Plus size={14} />
                  </Button>
                </div>
              </div>

              <div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    fontWeight: 700,
                    fontSize: '0.84rem',
                    marginBottom: 8,
                  }}
                >
                  <Award size={15} /> Certifications ({bundle?.certifications.length || 0})
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 8 }}>
                  {bundle?.certifications.map((c) => (
                    <div
                      key={c.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '6px 10px',
                        borderRadius: 6,
                        border: '1px solid var(--border-subtle)',
                        fontSize: '0.8rem',
                      }}
                    >
                      <span>
                        <strong>{c.name}</strong>
                        {c.authority ? ` (${c.authority})` : ''}
                      </span>
                      {c.id && (
                        <button
                          type="button"
                          aria-label={`Remove certification ${c.name}`}
                          onClick={() => handleDeleteCertification(c.id!)}
                          style={{
                            background: 'none',
                            border: 'none',
                            color: '#ef4444',
                            cursor: 'pointer',
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    aria-label="Certification name"
                    style={inputStyle}
                    placeholder="Certification name"
                    value={certName}
                    onChange={(e) => setCertName(e.target.value)}
                  />
                  <input
                    aria-label="Certification issuer"
                    style={inputStyle}
                    placeholder="Issuer"
                    value={certAuthority}
                    onChange={(e) => setCertAuthority(e.target.value)}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label="Add certification"
                    onClick={handleAddCertification}
                  >
                    <Plus size={14} />
                  </Button>
                </div>
              </div>

              <div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    fontWeight: 700,
                    fontSize: '0.84rem',
                    marginBottom: 8,
                  }}
                >
                  <Globe size={15} /> Languages ({bundle?.languages.length || 0})
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 8 }}>
                  {bundle?.languages.map((lang) => (
                    <div
                      key={lang.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '6px 10px',
                        borderRadius: 6,
                        border: '1px solid var(--border-subtle)',
                        fontSize: '0.8rem',
                      }}
                    >
                      <span>
                        <strong>{lang.language}</strong> — {lang.proficiency}
                      </span>
                      {lang.id && (
                        <button
                          type="button"
                          aria-label={`Remove language ${lang.language}`}
                          onClick={() => handleDeleteLanguage(lang.id!)}
                          style={{
                            background: 'none',
                            border: 'none',
                            color: '#ef4444',
                            cursor: 'pointer',
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <input
                    aria-label="Language name"
                    style={inputStyle}
                    placeholder="Language"
                    value={langName}
                    onChange={(e) => setLangName(e.target.value)}
                  />
                  <select
                    aria-label="Language proficiency"
                    style={inputStyle}
                    value={langLevel}
                    onChange={(e) => setLangLevel(e.target.value as any)}
                  >
                    <option value="native">Native</option>
                    <option value="fluent">Fluent</option>
                    <option value="professional">Professional</option>
                    <option value="intermediate">Intermediate</option>
                    <option value="basic">Basic</option>
                  </select>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label="Add language"
                    onClick={handleAddLanguage}
                  >
                    <Plus size={14} />
                  </Button>
                </div>
              </div>
            </div>

            <div>
              <div
                style={{
                  fontWeight: 700,
                  fontSize: '0.84rem',
                  marginBottom: 8,
                }}
              >
                Saved Application Answers ({savedAnswers.length})
              </div>
              {savedAnswers.length === 0 ? (
                <p style={{ fontSize: '0.8rem', color: 'var(--text-dim)', margin: 0 }}>
                  No saved application answers yet.
                </p>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {savedAnswers.map((ans) => (
                    <div
                      key={ans.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'flex-start',
                        gap: 10,
                        padding: '8px 10px',
                        borderRadius: 6,
                        border: '1px solid var(--border-subtle)',
                        fontSize: '0.8rem',
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 700, color: 'var(--text-main)' }}>
                          {ans.questionText}
                        </div>
                        <div style={{ color: 'var(--text-dim)', marginTop: 2 }}>
                          {ans.answerText}
                        </div>
                        <div
                          style={{ color: 'var(--text-dim)', fontSize: '0.72rem', marginTop: 2 }}
                        >
                          {ans.company ? `${ans.company} · ` : ''}Used {ans.usageCount}x
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label={`Remove saved answer ${ans.questionText}`}
                        onClick={async () => {
                          if (typeof api.deleteApplicationAnswer !== 'function') return;
                          setErrorMsg(null);
                          try {
                            await api.deleteApplicationAnswer(ans.id);
                            setSavedAnswers((prev) => prev.filter((item) => item.id !== ans.id));
                          } catch (err: unknown) {
                            setErrorMsg(
                              err instanceof Error ? err.message : 'Failed to remove saved answer.',
                            );
                          }
                        }}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: '#ef4444',
                          cursor: 'pointer',
                          padding: 6,
                        }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
};
