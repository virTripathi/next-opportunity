import React, { useState } from 'react';
import { Award, Globe, GraduationCap, Plus, Trash2 } from 'lucide-react';
import type { ApplicationAnswerItem, AutofillProfileBundle } from '@next-opportunity/shared-types';
import { Button } from '../ui/button';
import { api } from '../../api/client';

interface AutofillCredentialsListsProps {
  bundle: AutofillProfileBundle | null;
  setBundle: React.Dispatch<React.SetStateAction<AutofillProfileBundle | null>>;
  savedAnswers: ApplicationAnswerItem[];
  setSavedAnswers: React.Dispatch<React.SetStateAction<ApplicationAnswerItem[]>>;
  inputStyle: React.CSSProperties;
  onError: (msg: string | null) => void;
}

/**
 * Education, Certifications, Languages, and Saved Application Answers CRUD lists.
 */
export const AutofillCredentialsLists: React.FC<AutofillCredentialsListsProps> = ({
  bundle,
  setBundle,
  savedAnswers,
  setSavedAnswers,
  inputStyle,
  onError,
}) => {
  const [eduInstitution, setEduInstitution] = useState('');
  const [eduDegree, setEduDegree] = useState('');
  const [eduField, setEduField] = useState('');
  const [certName, setCertName] = useState('');
  const [certAuthority, setCertAuthority] = useState('');
  const [langName, setLangName] = useState('');
  const [langLevel, setLangLevel] = useState<
    'native' | 'fluent' | 'professional' | 'intermediate' | 'basic'
  >('fluent');

  const handleAddEducation = async () => {
    if (!eduInstitution.trim() || typeof api.createEducation !== 'function') return;
    onError(null);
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
      onError(err instanceof Error ? err.message : 'Failed to add education.');
    }
  };

  const handleDeleteEducation = async (id: string) => {
    if (typeof api.deleteEducation !== 'function') return;
    onError(null);
    try {
      await api.deleteEducation(id);
      setBundle((prev) =>
        prev ? { ...prev, educations: prev.educations.filter((e) => e.id !== id) } : prev,
      );
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Failed to delete education.');
    }
  };

  const handleAddCertification = async () => {
    if (!certName.trim() || typeof api.createCertification !== 'function') return;
    onError(null);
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
      onError(err instanceof Error ? err.message : 'Failed to add certification.');
    }
  };

  const handleDeleteCertification = async (id: string) => {
    if (typeof api.deleteCertification !== 'function') return;
    onError(null);
    try {
      await api.deleteCertification(id);
      setBundle((prev) =>
        prev ? { ...prev, certifications: prev.certifications.filter((c) => c.id !== id) } : prev,
      );
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Failed to delete certification.');
    }
  };

  const handleAddLanguage = async () => {
    if (!langName.trim() || typeof api.createLanguage !== 'function') return;
    onError(null);
    try {
      const created = await api.createLanguage({
        language: langName.trim(),
        proficiency: langLevel,
      });
      setBundle((prev) => (prev ? { ...prev, languages: [...prev.languages, created] } : prev));
      setLangName('');
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Failed to add language.');
    }
  };

  const handleDeleteLanguage = async (id: string) => {
    if (typeof api.deleteLanguage !== 'function') return;
    onError(null);
    try {
      await api.deleteLanguage(id);
      setBundle((prev) =>
        prev ? { ...prev, languages: prev.languages.filter((l) => l.id !== id) } : prev,
      );
    } catch (err: unknown) {
      onError(err instanceof Error ? err.message : 'Failed to delete language.');
    }
  };

  return (
    <>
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
                  <div style={{ color: 'var(--text-dim)', marginTop: 2 }}>{ans.answerText}</div>
                  <div style={{ color: 'var(--text-dim)', fontSize: '0.72rem', marginTop: 2 }}>
                    {ans.company ? `${ans.company} · ` : ''}Used {ans.usageCount}x
                  </div>
                </div>
                <button
                  type="button"
                  aria-label={`Remove saved answer ${ans.questionText}`}
                  onClick={async () => {
                    if (typeof api.deleteApplicationAnswer !== 'function') return;
                    onError(null);
                    try {
                      await api.deleteApplicationAnswer(ans.id);
                      setSavedAnswers((prev) => prev.filter((item) => item.id !== ans.id));
                    } catch (err: unknown) {
                      onError(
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
  );
};
