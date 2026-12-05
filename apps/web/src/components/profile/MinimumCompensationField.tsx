import React, { useState, useEffect } from 'react';
import { Input } from '../ui/input';

export const COMPENSATION_CURRENCIES = ['USD', 'INR', 'EUR', 'GBP', 'CAD', 'AUD', 'SGD'] as const;

const CURRENCY_PLACEHOLDERS: Record<string, string> = {
  USD: 'e.g., 150,000',
  INR: 'e.g., 28,00,000 or 28 LPA',
  EUR: 'e.g., 95,000',
  GBP: 'e.g., 90,000',
  CAD: 'e.g., 160,000',
  AUD: 'e.g., 170,000',
  SGD: 'e.g., 140,000',
};

/**
 * Splits a stored compensation string (e.g., "2800000 INR" or "₹28 LPA") into amount and ISO currency.
 */
export function parseCompensationInput(raw?: string | null): {
  amount: string;
  currency: string;
} {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return { amount: '', currency: 'USD' };
  }

  let currency = 'USD';
  if (/₹|\binr\b|\blpa\b/i.test(trimmed)) currency = 'INR';
  else if (/€|\beur\b/i.test(trimmed)) currency = 'EUR';
  else if (/£|\bgbp\b/i.test(trimmed)) currency = 'GBP';
  else if (/\bsgd\b|s\$/i.test(trimmed)) currency = 'SGD';
  else if (/\bcad\b|c\$/i.test(trimmed)) currency = 'CAD';
  else if (/\baud\b|a\$/i.test(trimmed)) currency = 'AUD';
  else if (/\$|\busd\b/i.test(trimmed)) currency = 'USD';
  else {
    const codeMatch = /\b([A-Z]{3})\b/.exec(trimmed);
    if (codeMatch) currency = codeMatch[1];
  }

  const amount = trimmed
    .replace(/^[₹€£$]\s*/g, '')
    .replace(/^(?:S\$|C\$|A\$)\s*/i, '')
    .replace(/\b(?:USD|INR|EUR|GBP|CAD|AUD|SGD)\b/gi, '')
    .replace(/\b([A-Z]{3})\b/g, (match) => (match === currency ? '' : match))
    .replace(/\s+/g, ' ')
    .trim();

  return { amount, currency };
}

/**
 * Formats an amount and ISO currency code into a canonical compensation string compatible with backend parsers.
 */
export function formatCompensationValue(amount: string, currency: string): string {
  const cleanAmount = amount.trim();
  if (!cleanAmount) return '';
  return `${cleanAmount} ${currency}`;
}

interface MinimumCompensationFieldProps {
  value: string;
  onChange: (nextValue: string) => void;
  inputId?: string;
  label?: string;
}

/**
 * Shared Minimum Expected Compensation control with explicit ISO currency selector.
 */
export const MinimumCompensationField: React.FC<MinimumCompensationFieldProps> = ({
  value,
  onChange,
  inputId = 'minimum-compensation-input',
  label = 'Minimum Expected Compensation',
}) => {
  const parsed = parseCompensationInput(value);
  const [selectedCurrency, setSelectedCurrency] = useState(parsed.currency);

  useEffect(() => {
    if (value.trim()) {
      setSelectedCurrency(parseCompensationInput(value).currency);
    }
  }, [value]);

  const currencyOptions = COMPENSATION_CURRENCIES.includes(selectedCurrency as any)
    ? [...COMPENSATION_CURRENCIES]
    : [selectedCurrency, ...COMPENSATION_CURRENCIES];

  const handleCurrencyChange = (nextCurrency: string) => {
    setSelectedCurrency(nextCurrency);
    onChange(formatCompensationValue(parsed.amount, nextCurrency));
  };

  const handleAmountChange = (nextAmount: string) => {
    onChange(formatCompensationValue(nextAmount, selectedCurrency));
  };

  return (
    <div>
      <label
        htmlFor={inputId}
        style={{
          fontSize: '0.8rem',
          fontWeight: 600,
          color: 'var(--text-dim)',
          marginBottom: 4,
          display: 'block',
        }}
      >
        {label}
      </label>

      <div style={{ display: 'flex', gap: 8 }}>
        <select
          aria-label="Compensation currency"
          value={selectedCurrency}
          onChange={(e) => handleCurrencyChange(e.target.value)}
          style={{
            padding: '0.55rem 0.7rem',
            borderRadius: 'var(--vira-radius-sm, 0.5rem)',
            border: '1px solid var(--border-subtle, #e2e8f0)',
            backgroundColor: 'var(--bg-card, #ffffff)',
            color: 'var(--text-main, #0f172a)',
            fontSize: '0.86rem',
            fontWeight: 600,
            fontFamily: 'inherit',
            outline: 'none',
            flexShrink: 0,
          }}
        >
          {currencyOptions.map((code) => (
            <option key={code} value={code}>
              {code}
            </option>
          ))}
        </select>

        <Input
          id={inputId}
          value={parsed.amount}
          onChange={(e) => handleAmountChange(e.target.value)}
          placeholder={CURRENCY_PLACEHOLDERS[selectedCurrency] || 'e.g., 150,000'}
        />
      </div>
    </div>
  );
};
