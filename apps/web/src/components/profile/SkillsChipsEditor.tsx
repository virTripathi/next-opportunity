import React, { useState } from 'react';
import { Plus, X } from 'lucide-react';
import type { CandidateSkill } from '@next-opportunity/shared-types';
import { Button } from '../ui/button';
import { Input } from '../ui/input';

export const COMMON_SKILL_SUGGESTIONS = [
  'TypeScript',
  'Node.js',
  'React',
  'Python',
  'Go',
  'PostgreSQL',
  'Docker',
  'AWS',
];

interface SkillsChipsEditorProps {
  skills: CandidateSkill[];
  onChange: (skills: CandidateSkill[]) => void;
  quickSuggestions?: string[];
  label?: string;
}

/**
 * Reusable skills editor supporting comma-separated input, case-insensitive deduplication, and quick-add suggestions.
 */
export const SkillsChipsEditor: React.FC<SkillsChipsEditorProps> = ({
  skills,
  onChange,
  quickSuggestions = COMMON_SKILL_SUGGESTIONS,
  label = 'Core Skills',
}) => {
  const [draft, setDraft] = useState('');

  const addSkills = (rawInput?: string) => {
    const raw = (rawInput ?? draft).trim();
    if (!raw) return;

    const entries = raw
      .split(/[,;\n]+/)
      .map((item) => item.trim())
      .filter(Boolean);

    const existing = new Set(skills.map((s) => s.name.toLowerCase()));
    const additions: CandidateSkill[] = [];
    for (const name of entries) {
      if (!existing.has(name.toLowerCase())) {
        existing.add(name.toLowerCase());
        additions.push({ name });
      }
    }

    if (additions.length > 0) {
      onChange([...skills, ...additions]);
    }
    if (rawInput === undefined) {
      setDraft('');
    }
  };

  const removeSkill = (index: number) => {
    onChange(skills.filter((_, idx) => idx !== index));
  };

  const remainingSuggestions = quickSuggestions.filter(
    (suggestion) => !skills.some((s) => s.name.toLowerCase() === suggestion.toLowerCase()),
  );

  return (
    <div>
      <label
        htmlFor="skills-chips-input"
        style={{
          fontSize: '0.82rem',
          fontWeight: 600,
          color: 'var(--text-dim)',
          display: 'block',
        }}
      >
        {label} ({skills.length})
      </label>

      <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
        <Input
          id="skills-chips-input"
          aria-label={label}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addSkills();
            }
          }}
          placeholder="e.g., TypeScript, Go, PostgreSQL"
        />
        <Button type="button" variant="secondary" onClick={() => addSkills()}>
          <Plus size={15} />
          Add skill
        </Button>
      </div>

      {remainingSuggestions.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
          {remainingSuggestions.slice(0, 8).map((suggestion) => (
            <button
              key={suggestion}
              type="button"
              onClick={() => addSkills(suggestion)}
              style={{
                background: 'transparent',
                border: '1px solid var(--border-subtle)',
                borderRadius: 9999,
                padding: '2px 10px',
                fontSize: '0.76rem',
                color: 'var(--text-dim)',
                cursor: 'pointer',
              }}
            >
              +{suggestion}
            </button>
          ))}
        </div>
      )}

      {skills.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
          {skills.map((skill, idx) => (
            <span
              key={`${skill.name}-${idx}`}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                backgroundColor: 'var(--bg-card-subtle)',
                border: '1px solid var(--border-subtle)',
                padding: '4px 10px',
                borderRadius: 9999,
                fontSize: '0.82rem',
                fontWeight: 500,
                color: 'var(--text-main)',
              }}
            >
              <span>
                {skill.name}
                {skill.years ? ` · ${skill.years}y` : ''}
              </span>
              <button
                type="button"
                aria-label={`Remove ${skill.name}`}
                onClick={() => removeSkill(idx)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  padding: 0,
                  cursor: 'pointer',
                  color: 'var(--text-dim)',
                  display: 'inline-flex',
                  alignItems: 'center',
                }}
              >
                <X size={13} />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
};
