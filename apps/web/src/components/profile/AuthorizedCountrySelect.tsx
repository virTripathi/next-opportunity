import React, { useCallback, useEffect, useId, useMemo, useState } from 'react';
import { Globe, X } from 'lucide-react';
import type { CountryOption } from '@runglane/shared-types';
import { api } from '../../api/client';
import { useListboxNavigation } from '../../hooks/useListboxNavigation';
import { Input } from '../ui/input';
import { Badge } from '../ui/badge';

interface AuthorizedCountrySelectProps {
  authorizedCountries: string[];
  onChange: (isoCodes: string[]) => void;
  label?: string;
  helperText?: string;
}

/**
 * Searchable selector for countries where the candidate already holds work authorization.
 */
export const AuthorizedCountrySelect: React.FC<AuthorizedCountrySelectProps> = ({
  authorizedCountries,
  onChange,
  label = 'Work-Authorized / Home Country',
  helperText = 'Foreign jobs outside these countries are checked against visa sponsor registers.',
}) => {
  const inputId = useId();
  const [countries, setCountries] = useState<CountryOption[]>([]);
  const [query, setQuery] = useState('');
  const [isOpen, setIsOpen] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    if (typeof api.getCountries !== 'function') {
      return;
    }
    let cancelled = false;
    api
      .getCountries()
      .then((list) => {
        if (!cancelled && Array.isArray(list)) {
          setCountries(list);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'Failed to load countries.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const countryNameByIso = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of countries) {
      map.set(c.iso2.toUpperCase(), c.name);
    }
    return map;
  }, [countries]);

  const filteredCountries = useMemo(() => {
    const q = query.trim().toLowerCase();
    const unselected = countries.filter((c) => !authorizedCountries.includes(c.iso2));
    if (!q) return unselected.slice(0, 12);
    return unselected
      .filter((c) => c.name.toLowerCase().includes(q) || c.iso2.toLowerCase() === q)
      .slice(0, 12);
  }, [countries, query, authorizedCountries]);

  const handleAddCountry = useCallback(
    (country: CountryOption) => {
      if (!authorizedCountries.includes(country.iso2)) {
        onChange([...authorizedCountries, country.iso2]);
      }
      setQuery('');
      setIsOpen(false);
    },
    [authorizedCountries, onChange],
  );

  const handleSelectIndex = useCallback(
    (index: number) => {
      const selected = filteredCountries[index];
      if (selected) {
        handleAddCountry(selected);
      }
    },
    [filteredCountries, handleAddCountry],
  );

  const { activeIndex, setActiveIndex, listboxId, getOptionId, activeDescendantId, handleKeyDown } =
    useListboxNavigation({
      isOpen,
      itemCount: filteredCountries.length,
      onOpen: () => setIsOpen(true),
      onClose: () => setIsOpen(false),
      onSelectIndex: handleSelectIndex,
    });

  const handleRemoveCountry = (iso2: string) => {
    onChange(authorizedCountries.filter((c) => c !== iso2));
  };

  return (
    <div style={{ position: 'relative' }}>
      <label
        htmlFor={inputId}
        style={{
          fontSize: '0.82rem',
          fontWeight: 600,
          color: 'var(--text-dim)',
          display: 'block',
        }}
      >
        {label}
      </label>
      <p style={{ fontSize: '0.76rem', color: 'var(--text-dim)', margin: '2px 0 6px' }}>
        {helperText}
      </p>

      <div style={{ position: 'relative' }}>
        <Input
          id={inputId}
          role="combobox"
          aria-autocomplete="list"
          aria-expanded={isOpen}
          aria-controls={isOpen ? listboxId : undefined}
          aria-activedescendant={activeDescendantId}
          aria-label={label}
          value={query}
          onFocus={() => setIsOpen(true)}
          onBlur={() => {
            setTimeout(() => setIsOpen(false), 150);
          }}
          onKeyDown={handleKeyDown}
          onChange={(e) => {
            setQuery(e.target.value);
            setIsOpen(true);
          }}
          placeholder="Search country (e.g., India, United Kingdom)..."
        />

        {isOpen && (
          <div
            id={listboxId}
            role="listbox"
            aria-label={`${label} options`}
            style={{
              position: 'absolute',
              zIndex: 30,
              left: 0,
              right: 0,
              top: '100%',
              marginTop: 4,
              maxHeight: 220,
              overflowY: 'auto',
              backgroundColor: 'var(--bg-card)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 8,
              boxShadow: 'var(--shadow-card)',
            }}
          >
            {filteredCountries.length === 0 ? (
              <div style={{ padding: '10px 12px', fontSize: '0.82rem', color: 'var(--text-dim)' }}>
                No matching countries.
              </div>
            ) : (
              filteredCountries.map((country, idx) => {
                const isActive = idx === activeIndex;
                return (
                  <button
                    key={country.iso2}
                    id={getOptionId(idx)}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleAddCountry(country);
                    }}
                    style={{
                      width: '100%',
                      textAlign: 'left',
                      padding: '8px 12px',
                      border: 'none',
                      background: isActive ? 'var(--bg-card-subtle)' : 'transparent',
                      color: 'var(--text-main)',
                      fontSize: '0.84rem',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <Globe size={13} color="var(--text-dim)" />
                      {country.name}
                    </span>
                    <span style={{ fontSize: '0.74rem', color: 'var(--text-dim)' }}>
                      {country.iso2}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        )}
      </div>

      {loadError && (
        <div
          role="alert"
          style={{ fontSize: '0.76rem', color: 'var(--status-red-text)', marginTop: 4 }}
        >
          {loadError}
        </div>
      )}

      {authorizedCountries.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
          {authorizedCountries.map((iso2) => {
            const display = countryNameByIso.get(iso2.toUpperCase())
              ? `${countryNameByIso.get(iso2.toUpperCase())} (${iso2})`
              : iso2;
            return (
              <Badge
                key={iso2}
                variant="outline"
                style={{ padding: '4px 10px', fontSize: '0.82rem', gap: 6 }}
              >
                <span>{display}</span>
                <button
                  type="button"
                  aria-label={`Remove ${display}`}
                  onClick={() => handleRemoveCountry(iso2)}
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
            );
          })}
        </div>
      )}
    </div>
  );
};
