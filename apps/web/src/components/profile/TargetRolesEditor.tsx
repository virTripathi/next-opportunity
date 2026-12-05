import React, { useState } from 'react';
import { Plus, X } from 'lucide-react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { Badge } from '../ui/badge';

export const POPULAR_ROLE_SUGGESTIONS = [
  'Software Engineer',
  'Senior Software Engineer',
  'Backend Engineer',
  'Full-Stack Engineer',
  'Frontend Engineer',
  'Platform Engineer',
];

interface TargetRolesEditorProps {
  titles: string[];
  onChange: (titles: string[]) => void;
  label?: string;
}

/**
 * Reusable target role titles editor with comma splitting, deduplication, and quick-pick suggestions.
 */
export const TargetRolesEditor: React.FC<TargetRolesEditorProps> = ({
  titles,
  onChange,
  label = 'Target Roles',
}) => {
  const [draft, setDraft] = useState('');

  const addRoles = (rawInput?: string) => {
    const raw = (rawInput ?? draft).trim();
    if (!raw) return;

    const entries = raw
      .split(/[,;\n]+/)
      .map((item) => item.trim())
      .filter(Boolean);

    const existing = new Set(titles.map((t) => t.toLowerCase()));
    const additions: string[] = [];
    for (const title of entries) {
      if (!existing.has(title.toLowerCase())) {
        existing.add(title.toLowerCase());
        additions.push(title);
      }
    }

    if (additions.length > 0) {
      onChange([...titles, ...additions]);
    }
    if (rawInput === undefined) {
      setDraft('');
    }
  };

  const removeRole = (index: number) => {
    onChange(titles.filter((_, idx) => idx !== index));
  };

  const remainingRoles = POPULAR_ROLE_SUGGESTIONS.filter(
    (role) => !titles.some((t) => t.toLowerCase() === role.toLowerCase()),
  );

  return (
    <div>
      <label
        htmlFor="target-roles-input"
        style={{
          fontSize: '0.82rem',
          fontWeight: 600,
          color: 'var(--text-dim)',
          display: 'block',
        }}
      >
        {label}
      </label>

      <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
        <Input
          id="target-roles-input"
          aria-label={label}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addRoles();
            }
          }}
          placeholder="e.g., Backend Engineer, Staff Engineer"
          list="target-role-suggestions"
        />
        <datalist id="target-role-suggestions">
          {POPULAR_ROLE_SUGGESTIONS.map((role) => (
            <option key={role} value={role} />
          ))}
        </datalist>
        <Button type="button" variant="secondary" onClick={() => addRoles()}>
          <Plus size={15} />
          Add role
        </Button>
      </div>

      {remainingRoles.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
          {remainingRoles.slice(0, 5).map((role) => (
            <button
              key={role}
              type="button"
              onClick={() => addRoles(role)}
              style={{
                background: 'transparent',
                border: '1px solid var(--border-subtle)',
                borderRadius: 9999,
                padding: '2px 10px',
                fontSize: '0.75rem',
                color: 'var(--text-dim)',
                cursor: 'pointer',
              }}
            >
              +{role}
            </button>
          ))}
        </div>
      )}

      {titles.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
          {titles.map((title, idx) => (
            <Badge
              key={`${title}-${idx}`}
              variant="outline"
              style={{ padding: '4px 10px', fontSize: '0.82rem', gap: 6 }}
            >
              <span>{title}</span>
              <button
                type="button"
                aria-label={`Remove ${title}`}
                onClick={() => removeRole(idx)}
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
            </Badge>
          ))}
        </div>
      )}
    </div>
  );
};
