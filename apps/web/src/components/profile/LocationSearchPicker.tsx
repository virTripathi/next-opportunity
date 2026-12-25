import React, { useCallback, useEffect, useId, useState } from 'react';
import { MapPin, X } from 'lucide-react';
import type { LocationOption } from '@runglane/shared-types';
import { api } from '../../api/client';
import { useListboxNavigation } from '../../hooks/useListboxNavigation';
import { Input } from '../ui/input';
import { Badge } from '../ui/badge';

interface LocationSearchPickerProps {
  selectedLocations: LocationOption[];
  onChange: (locations: LocationOption[]) => void;
  label?: string;
  helperText?: string;
}

/**
 * Debounced DB-backed searchable multi-select for normalized countries, states, and cities.
 */
export const LocationSearchPicker: React.FC<LocationSearchPickerProps> = ({
  selectedLocations,
  onChange,
  label = 'Preferred Locations',
  helperText = 'Select cities, states, or countries (e.g., Bengaluru, Netherlands, United Kingdom).',
}) => {
  const inputId = useId();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<LocationOption[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed || typeof api.searchLocations !== 'function') {
      setResults([]);
      setIsSearching(false);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(() => {
      setIsSearching(true);
      setSearchError(null);
      api
        .searchLocations(trimmed, 15)
        .then((items) => {
          if (!cancelled && Array.isArray(items)) {
            setResults(items);
          }
        })
        .catch((err: unknown) => {
          if (!cancelled) {
            setSearchError(err instanceof Error ? err.message : 'Location search failed.');
            setResults([]);
          }
        })
        .finally(() => {
          if (!cancelled) {
            setIsSearching(false);
          }
        });
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  const unselectedResults = results.filter(
    (item) => !selectedLocations.some((sel) => sel.id === item.id),
  );

  const handleSelect = useCallback(
    (option: LocationOption) => {
      if (!selectedLocations.some((sel) => sel.id === option.id)) {
        onChange([...selectedLocations, option]);
      }
      setQuery('');
      setResults([]);
      setIsOpen(false);
    },
    [onChange, selectedLocations],
  );

  const isDropdownVisible = isOpen && query.trim().length > 0;

  const handleSelectIndex = useCallback(
    (index: number) => {
      const selected = unselectedResults[index];
      if (selected) {
        handleSelect(selected);
      }
    },
    [handleSelect, unselectedResults],
  );

  const { activeIndex, setActiveIndex, listboxId, getOptionId, activeDescendantId, handleKeyDown } =
    useListboxNavigation({
      isOpen: isDropdownVisible,
      itemCount: isSearching ? 0 : unselectedResults.length,
      onOpen: () => setIsOpen(true),
      onClose: () => setIsOpen(false),
      onSelectIndex: handleSelectIndex,
    });

  const handleRemove = (id: string) => {
    onChange(selectedLocations.filter((sel) => sel.id !== id));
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
          aria-expanded={isDropdownVisible}
          aria-controls={isDropdownVisible ? listboxId : undefined}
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
          placeholder="Search city, state, or country..."
        />

        {isDropdownVisible && (
          <div
            id={listboxId}
            role="listbox"
            aria-label={`${label} results`}
            style={{
              position: 'absolute',
              zIndex: 30,
              left: 0,
              right: 0,
              top: '100%',
              marginTop: 4,
              maxHeight: 240,
              overflowY: 'auto',
              backgroundColor: 'var(--bg-card)',
              border: '1px solid var(--border-subtle)',
              borderRadius: 8,
              boxShadow: 'var(--shadow-card)',
            }}
          >
            {isSearching && (
              <div style={{ padding: '10px 12px', fontSize: '0.82rem', color: 'var(--text-dim)' }}>
                Searching locations...
              </div>
            )}
            {!isSearching && unselectedResults.length === 0 && (
              <div style={{ padding: '10px 12px', fontSize: '0.82rem', color: 'var(--text-dim)' }}>
                No matching locations found.
              </div>
            )}
            {!isSearching &&
              unselectedResults.map((item, idx) => {
                const isActive = idx === activeIndex;
                return (
                  <button
                    key={item.id}
                    id={getOptionId(idx)}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSelect(item);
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
                      gap: 8,
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <MapPin size={13} color="var(--text-dim)" />
                      {item.label}
                    </span>
                    <span
                      style={{
                        fontSize: '0.72rem',
                        color: 'var(--text-dim)',
                        textTransform: 'capitalize',
                      }}
                    >
                      {item.type}
                    </span>
                  </button>
                );
              })}
          </div>
        )}
      </div>

      {searchError && (
        <div
          role="alert"
          style={{ fontSize: '0.76rem', color: 'var(--status-red-text)', marginTop: 4 }}
        >
          {searchError}
        </div>
      )}

      {selectedLocations.length > 0 && (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
          {selectedLocations.map((loc) => (
            <Badge
              key={loc.id}
              variant="outline"
              style={{ padding: '4px 10px', fontSize: '0.82rem', gap: 6 }}
            >
              <span>{loc.label}</span>
              <button
                type="button"
                aria-label={`Remove ${loc.label}`}
                onClick={() => handleRemove(loc.id)}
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
