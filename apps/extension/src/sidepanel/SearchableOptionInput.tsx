import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Loader2, Search, X } from 'lucide-react';
import type { ScannedFieldOption } from '@runglane/shared-types';

export interface SearchableOptionInputProps {
  id?: string;
  ariaLabel?: string;
  value: string;
  options: ScannedFieldOption[];
  preferLabelAsValue?: boolean;
  loadingOptions?: boolean;
  canLoadOptions?: boolean;
  optionsLoaded?: boolean;
  placeholder?: string;
  onChange: (nextValue: string) => void;
  onRequestOptions?: () => void;
}

export function resolveSelectedOption(
  options: ScannedFieldOption[],
  value: string,
): ScannedFieldOption | undefined {
  const norm = value.trim().toLowerCase();
  if (!norm) return undefined;
  return options.find(
    (opt) => opt.value.trim().toLowerCase() === norm || opt.label.trim().toLowerCase() === norm,
  );
}

export function filterSelectableOptions(
  options: ScannedFieldOption[],
  query: string,
): ScannedFieldOption[] {
  const q = query.trim().toLowerCase();
  if (!q) return options;
  return options.filter(
    (opt) => opt.label.toLowerCase().includes(q) || opt.value.toLowerCase().includes(q),
  );
}

export const SearchableOptionInput: React.FC<SearchableOptionInputProps> = ({
  id,
  ariaLabel,
  value,
  options,
  preferLabelAsValue = false,
  loadingOptions = false,
  canLoadOptions = false,
  optionsLoaded = false,
  placeholder = 'Select or search options...',
  onChange,
  onRequestOptions,
}) => {
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);

  const getOptionId = (index: number) => `${listboxId}-option-${index}`;

  const selectedOption = useMemo(() => resolveSelectedOption(options, value), [options, value]);
  const displayValue = selectedOption ? selectedOption.label : value;

  const filteredOptions = useMemo(
    () => filterSelectableOptions(options, searchQuery),
    [options, searchQuery],
  );
  const safeHighlightIdx =
    filteredOptions.length > 0 ? Math.min(highlightIdx, filteredOptions.length - 1) : 0;

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
        setSearchQuery('');
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [isOpen]);

  const openDropdown = () => {
    if (!isOpen) {
      setIsOpen(true);
      setSearchQuery('');
      setHighlightIdx(0);
    }
    if (canLoadOptions && options.length === 0 && !loadingOptions && !optionsLoaded) {
      onRequestOptions?.();
    }
  };

  const commitOption = (opt: ScannedFieldOption) => {
    onChange(preferLabelAsValue ? opt.label : opt.value);
    setIsOpen(false);
    setSearchQuery('');
  };

  const commitCustomValue = (raw: string) => {
    onChange(raw.trim());
    setIsOpen(false);
    setSearchQuery('');
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen && (e.key === 'ArrowDown' || e.key === 'Enter')) {
      e.preventDefault();
      openDropdown();
      return;
    }

    if (!isOpen) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (filteredOptions.length > 0) {
        setHighlightIdx((prev) => (prev + 1) % filteredOptions.length);
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (filteredOptions.length > 0) {
        setHighlightIdx((prev) => (prev - 1 + filteredOptions.length) % filteredOptions.length);
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = filteredOptions[safeHighlightIdx];
      if (target) {
        commitOption(target);
      } else if (searchQuery.trim()) {
        commitCustomValue(searchQuery);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setIsOpen(false);
      setSearchQuery('');
    }
  };

  return (
    <div className="af-searchable-select" ref={containerRef}>
      <div className="af-select-input-wrap">
        <Search size={12} className="af-select-search-icon" />
        <input
          id={id}
          ref={inputRef}
          className="text-input af-select-input"
          type="text"
          value={isOpen ? searchQuery : displayValue}
          placeholder={
            isOpen
              ? displayValue
                ? `Current: ${displayValue} — type to search...`
                : 'Type to search options...'
              : options.length > 0
                ? `${placeholder} (${options.length})`
                : placeholder
          }
          aria-label={ariaLabel || (id ? undefined : placeholder)}
          aria-expanded={isOpen}
          aria-haspopup="listbox"
          aria-controls={isOpen ? listboxId : undefined}
          aria-activedescendant={
            isOpen && !loadingOptions && filteredOptions[safeHighlightIdx]
              ? getOptionId(safeHighlightIdx)
              : undefined
          }
          role="combobox"
          onFocus={openDropdown}
          onClick={openDropdown}
          onChange={(e) => {
            if (!isOpen) setIsOpen(true);
            setSearchQuery(e.target.value);
            setHighlightIdx(0);
          }}
          onKeyDown={handleKeyDown}
        />
        {value && (
          <button
            type="button"
            className="af-select-action-btn"
            title="Clear value"
            aria-label="Clear value"
            onMouseDown={(e) => {
              e.preventDefault();
              onChange('');
              setSearchQuery('');
              inputRef.current?.focus();
            }}
          >
            <X size={12} />
          </button>
        )}
        <button
          type="button"
          className="af-select-action-btn"
          title={isOpen ? 'Close options' : 'Show options'}
          aria-label={isOpen ? 'Close options' : 'Show options'}
          onMouseDown={(e) => {
            e.preventDefault();
            if (isOpen) {
              setIsOpen(false);
              setSearchQuery('');
            } else {
              openDropdown();
              inputRef.current?.focus();
            }
          }}
        >
          {loadingOptions ? (
            <Loader2 size={12} className="spinning" />
          ) : (
            <ChevronDown size={12} className={`af-chevron ${isOpen ? 'af-chevron-open' : ''}`} />
          )}
        </button>
      </div>

      {isOpen && (
        <div id={listboxId} className="af-options-dropdown" role="listbox">
          {loadingOptions ? (
            <div className="af-option-status">Loading choices from page...</div>
          ) : filteredOptions.length > 0 ? (
            filteredOptions.map((opt, index) => {
              const isSelected =
                selectedOption?.value === opt.value && selectedOption?.label === opt.label;
              const isHighlighted = index === safeHighlightIdx;
              const showValueTag =
                opt.value.trim().toLowerCase() !== opt.label.trim().toLowerCase() &&
                opt.value.trim().length <= 16;

              return (
                <button
                  key={`${opt.value}::${opt.label}`}
                  id={getOptionId(index)}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  className={`af-option-item ${isSelected ? 'selected' : ''} ${
                    isHighlighted ? 'highlighted' : ''
                  }`}
                  onMouseEnter={() => setHighlightIdx(index)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    commitOption(opt);
                  }}
                >
                  <span className="af-option-label">{opt.label}</span>
                  <span className="af-option-right">
                    {showValueTag && <span className="af-option-code">{opt.value}</span>}
                    {isSelected && <Check size={12} />}
                  </span>
                </button>
              );
            })
          ) : (
            <div className="af-option-status">
              {searchQuery.trim() ? (
                <button
                  type="button"
                  className="af-option-custom-btn"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    commitCustomValue(searchQuery);
                  }}
                >
                  Use "{searchQuery.trim()}"
                </button>
              ) : canLoadOptions ? (
                <div className="af-option-empty-row">
                  <span>No dropdown options found on page yet.</span>
                  <button
                    type="button"
                    className="af-option-reload-btn"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      onRequestOptions?.();
                    }}
                  >
                    Retry
                  </button>
                </div>
              ) : (
                'No matching options'
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
