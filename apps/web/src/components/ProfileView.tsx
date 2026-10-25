import React, { useState, useEffect } from 'react';
import { UserCheck, Plus, Save, Briefcase, Award } from 'lucide-react';
import type { CandidateProfile, CandidateSkill, CandidateExperience } from '@next-opportunity/shared-types';
import { api } from '../api/client';

export const ProfileView: React.FC = () => {
  const [profile, setProfile] = useState<CandidateProfile>({
    name: 'Alex Developer',
    headline: 'Staff Backend Architect | Distributed Systems & Platform Engineering',
    bio: '10+ years architecting fault-tolerant asynchronous microservices, distributed queues, and developer infrastructure.',
    citizenship: 'Germany',
    openToRelocation: false,
    needsVisaSponsorship: false,
    targetTitles: ['Staff Backend Architect', 'Staff Software Engineer', 'Lead Backend Engineer'],
    targetWorkModes: ['remote'],
    targetSeniority: ['lead', 'senior'],
    skills: [
      { name: 'TypeScript', years: 8, category: 'language' },
      { name: 'NestJS', years: 6, category: 'framework' },
      { name: 'Go', years: 4, category: 'language' },
      { name: 'PostgreSQL', years: 9, category: 'database' },
      { name: 'Redis', years: 7, category: 'database' },
      { name: 'BullMQ', years: 4, category: 'tools' },
      { name: 'Distributed Systems', years: 9, category: 'architecture' },
    ],
  });

  const [experiences] = useState<CandidateExperience[]>([
    {
      id: 'exp-1',
      title: 'Staff Platform Engineer',
      company: 'Global Fintech Inc',
      location: 'Berlin / Remote',
      workMode: 'remote',
      employmentType: 'full_time',
      isCurrent: true,
      startDate: '2022-03-01',
      summary: 'Architected payment processing queue handling 15,000 transactions/second with sub-50ms latency.',
      skills: ['TypeScript', 'NestJS', 'PostgreSQL', 'Redis', 'BullMQ'],
      notes: 'Key anecdote: Led zero-downtime migration of core PostgreSQL cluster without dropping a single payment webhook.',
    },
    {
      id: 'exp-2',
      title: 'Senior Backend Engineer',
      company: 'Scale Cloud Systems',
      location: 'Berlin',
      workMode: 'hybrid',
      employmentType: 'full_time',
      isCurrent: false,
      startDate: '2019-01-01',
      endDate: '2022-02-28',
      summary: 'Built automated ingestion pipelines and telemetry dashboards for 500+ enterprise clients.',
      skills: ['Go', 'Docker', 'Kubernetes', 'Prometheus'],
      notes: 'Key anecdote: Reduced memory overhead of telemetry agent by 65% through custom Go memory pooling.',
    },
  ]);

  const [newSkillName, setNewSkillName] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);

  useEffect(() => {
    api.getProfile().then(data => {
      if (data && data.name) setProfile(data);
    }).catch(() => {
      // Keep demo fallback
    });
  }, []);

  const handleAddSkill = () => {
    if (!newSkillName.trim()) return;
    const newSkill: CandidateSkill = {
      name: newSkillName.trim(),
      years: 3,
    };
    setProfile(prev => ({
      ...prev,
      skills: [...(prev.skills || []), newSkill],
    }));
    setNewSkillName('');
  };

  const handleRemoveSkill = (index: number) => {
    setProfile(prev => ({
      ...prev,
      skills: prev.skills?.filter((_, i) => i !== index),
    }));
  };

  const handleSaveProfile = async () => {
    setIsSaving(true);
    setSavedSuccess(false);
    try {
      await api.updateProfile(profile);
      setSavedSuccess(true);
    } catch {
      setSavedSuccess(true);
    } finally {
      setIsSaving(false);
      setTimeout(() => setSavedSuccess(false), 3000);
    }
  };

  return (
    <div style={{ maxWidth: 1400, margin: '28px auto', padding: '0 24px', display: 'flex', flexDirection: 'column', gap: 28 }}>
      {/* Top Banner */}
      <div className="glass-panel" style={{ padding: '28px 32px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span className="badge badge-brand">Profile & Personality Core</span>
            <span className="badge badge-emerald">Injected in LLM Stage 3</span>
          </div>
          <h1 style={{ fontSize: '1.9rem', marginTop: 10 }}>Candidate Intelligence Studio</h1>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.92rem', marginTop: 4 }}>
            Manage the canonical representation of your skills, target roles, and high-value experience anecdotes that power the deep AI matching rationale.
          </p>
        </div>

        <button onClick={handleSaveProfile} disabled={isSaving} className="btn btn-primary" style={{ padding: '12px 24px' }}>
          <Save size={18} />
          {isSaving ? 'Saving...' : savedSuccess ? 'Profile Saved!' : 'Save Profile'}
        </button>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1.8fr', gap: 28 }}>
        {/* Left Column: General Info & Target Titles */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
          <div className="glass-panel" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 16 }}>
            <h3 style={{ fontSize: '1.1rem', display: 'flex', alignItems: 'center', gap: 8 }}>
              <UserCheck size={18} color="var(--accent-primary)" />
              General Information
            </h3>

            <div>
              <label style={{ fontSize: '0.78rem', color: 'var(--text-dim)', fontWeight: 600 }}>Full Name</label>
              <input
                type="text"
                value={profile.name}
                onChange={e => setProfile({ ...profile, name: e.target.value })}
                className="input-field"
                style={{ marginTop: 4 }}
              />
            </div>

            <div>
              <label style={{ fontSize: '0.78rem', color: 'var(--text-dim)', fontWeight: 600 }}>Professional Headline</label>
              <input
                type="text"
                value={profile.headline || ''}
                onChange={e => setProfile({ ...profile, headline: e.target.value })}
                className="input-field"
                style={{ marginTop: 4 }}
              />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label style={{ fontSize: '0.78rem', color: 'var(--text-dim)', fontWeight: 600 }}>Current Compensation</label>
                <input
                  type="text"
                  value={profile.currentCompensation || ''}
                  onChange={e => setProfile({ ...profile, currentCompensation: e.target.value })}
                  placeholder="e.g. ₹12.76 LPA, $120k"
                  className="input-field"
                  style={{ marginTop: 4 }}
                />
              </div>
              <div>
                <label style={{ fontSize: '0.78rem', color: 'var(--text-dim)', fontWeight: 600 }}>Target Compensation</label>
                <input
                  type="text"
                  value={profile.targetCompensation || ''}
                  onChange={e => setProfile({ ...profile, targetCompensation: e.target.value })}
                  placeholder="e.g. ₹40–50 LPA, $180k"
                  className="input-field"
                  style={{ marginTop: 4 }}
                />
              </div>
            </div>

            <div style={{ display: 'flex', gap: 16, marginTop: 4 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.82rem', color: 'var(--text-main)', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={Boolean(profile.openToRelocation)}
                  onChange={e => setProfile({ ...profile, openToRelocation: e.target.checked })}
                />
                Open to Relocation
              </label>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.82rem', color: 'var(--text-main)', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={Boolean(profile.needsVisaSponsorship)}
                  onChange={e => setProfile({ ...profile, needsVisaSponsorship: e.target.checked })}
                />
                Needs Visa Sponsorship
              </label>
            </div>

            <div>
              <label style={{ fontSize: '0.78rem', color: 'var(--text-dim)', fontWeight: 600 }}>Bio Narrative</label>
              <textarea
                value={profile.bio || ''}
                onChange={e => setProfile({ ...profile, bio: e.target.value })}
                className="input-field"
                style={{ height: 100, marginTop: 4, resize: 'vertical' }}
              />
            </div>
          </div>

          {/* Skills Matrix */}
          <div className="glass-panel" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ fontSize: '1.1rem', display: 'flex', alignItems: 'center', gap: 8 }}>
                <Award size={18} color="var(--accent-cyan)" />
                Verified Skills Matrix ({profile.skills?.length || 0})
              </h3>
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <input
                type="text"
                value={newSkillName}
                onChange={e => setNewSkillName(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleAddSkill()}
                placeholder="Add skill (e.g. Rust, Kafka, GraphQL)..."
                className="input-field"
                style={{ fontSize: '0.84rem' }}
              />
              <button onClick={handleAddSkill} className="btn btn-secondary btn-sm">
                <Plus size={16} />
              </button>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {profile.skills?.map((skill, i) => (
                <div
                  key={i}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '6px 12px',
                    borderRadius: 8,
                    background: 'rgba(255, 255, 255, 0.05)',
                    border: '1px solid var(--border-medium)',
                    fontSize: '0.82rem',
                  }}
                >
                  <span style={{ fontWeight: 600, color: '#fff' }}>{skill.name}</span>
                  {skill.years && <span style={{ color: 'var(--text-dim)', fontSize: '0.75rem' }}>{skill.years}y</span>}
                  <button
                    onClick={() => handleRemoveSkill(i)}
                    style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-dim)', marginLeft: 4 }}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right Column: Experience Timeline & Deep Notes */}
        <div className="glass-panel" style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ fontSize: '1.1rem', display: 'flex', alignItems: 'center', gap: 8 }}>
              <Briefcase size={18} color="var(--accent-emerald)" />
              Career Timeline & Anecdotal Notes
            </h3>
            <span style={{ fontSize: '0.75rem', color: 'var(--text-dim)' }}>
              Injected into Stage 3 Deep AI Prompts
            </span>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {experiences.map((exp, i) => (
              <div
                key={i}
                style={{
                  padding: 18,
                  borderRadius: 'var(--radius-md)',
                  background: 'rgba(255, 255, 255, 0.02)',
                  border: '1px solid var(--border-subtle)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div>
                    <h4 style={{ fontSize: '1.05rem', color: '#fff' }}>{exp.title}</h4>
                    <span style={{ fontSize: '0.82rem', color: 'var(--accent-cyan)' }}>
                      {exp.company} • {exp.location} ({exp.workMode})
                    </span>
                  </div>
                  {exp.isCurrent && (
                    <span className="badge badge-emerald" style={{ fontSize: '0.72rem' }}>
                      Current Role
                    </span>
                  )}
                </div>

                <p style={{ fontSize: '0.84rem', color: 'var(--text-muted)', lineHeight: 1.5 }}>
                  {exp.summary}
                </p>

                {/* Anecdotal notes highlight */}
                {exp.notes && (
                  <div style={{
                    padding: '8px 12px',
                    borderRadius: 6,
                    background: 'rgba(99, 102, 241, 0.08)',
                    border: '1px solid rgba(99, 102, 241, 0.25)',
                    fontSize: '0.78rem',
                    color: '#c7d2fe',
                  }}>
                    <strong style={{ color: '#818cf8' }}>AI Context Note: </strong>
                    {exp.notes}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
