import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { SkillsChipsEditor } from '../components/profile/SkillsChipsEditor';
import { TargetRolesEditor } from '../components/profile/TargetRolesEditor';
import { WorkCriteriaFields } from '../components/profile/WorkCriteriaFields';
import {
  MinimumCompensationField,
  parseCompensationInput,
  formatCompensationValue,
} from '../components/profile/MinimumCompensationField';

describe('Shared Profile Editors', () => {
  it('adds deduplicated skills via input and quick-add buttons', () => {
    const onChange = vi.fn();
    render(
      <SkillsChipsEditor
        skills={[{ name: 'TypeScript', years: 4 }]}
        onChange={onChange}
        quickSuggestions={['TypeScript', 'PostgreSQL']}
      />,
    );

    // Quick add ignores duplicates already present (TypeScript)
    expect(screen.queryByRole('button', { name: '+TypeScript' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '+PostgreSQL' }));

    expect(onChange).toHaveBeenCalledWith([
      { name: 'TypeScript', years: 4 },
      { name: 'PostgreSQL' },
    ]);
  });

  it('splits comma-separated target roles and deduplicates', () => {
    const onChange = vi.fn();
    render(<TargetRolesEditor titles={['Backend Engineer']} onChange={onChange} />);

    const input = screen.getByLabelText(/Target roles/i);
    fireEvent.change(input, {
      target: { value: 'Backend Engineer, Staff Engineer, Platform Engineer' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Add role/i }));

    expect(onChange).toHaveBeenCalledWith([
      'Backend Engineer',
      'Staff Engineer',
      'Platform Engineer',
    ]);
  });

  it('toggles work mode and seniority options', () => {
    const onWorkModesChange = vi.fn();
    const onSeniorityChange = vi.fn();
    render(
      <WorkCriteriaFields
        workModes={['remote']}
        seniority={['senior']}
        onWorkModesChange={onWorkModesChange}
        onSeniorityChange={onSeniorityChange}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'hybrid' }));
    expect(onWorkModesChange).toHaveBeenCalledWith(['remote', 'hybrid']);

    fireEvent.click(screen.getByRole('button', { name: 'lead' }));
    expect(onSeniorityChange).toHaveBeenCalledWith(['senior', 'lead']);
  });

  it('parses and formats minimum compensation with currency cleanly', () => {
    expect(parseCompensationInput('2800000 INR')).toEqual({ amount: '2800000', currency: 'INR' });
    expect(parseCompensationInput('₹28 LPA')).toEqual({ amount: '28 LPA', currency: 'INR' });
    expect(formatCompensationValue('150,000', 'USD')).toBe('150,000 USD');
    expect(formatCompensationValue('', 'EUR')).toBe('');

    const onChange = vi.fn();
    render(
      <MinimumCompensationField value="2800000 INR" onChange={onChange} inputId="min-comp-test" />,
    );

    const currencySelect = screen.getByLabelText(/Compensation currency/i) as HTMLSelectElement;
    const amountInput = screen.getByLabelText(/Minimum Expected Compensation/i) as HTMLInputElement;
    expect(currencySelect.value).toBe('INR');
    expect(amountInput.value).toBe('2800000');

    fireEvent.change(currencySelect, { target: { value: 'USD' } });
    expect(onChange).toHaveBeenCalledWith('2800000 USD');
  });
});
