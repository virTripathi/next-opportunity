import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { api } from '../api/client';
import { UserSetupJourney } from '../components/UserSetupJourney';
import { FeasibilityBadge } from '../components/job-detail/FeasibilityBadge';
import { AuthorizedCountrySelect } from '../components/profile/AuthorizedCountrySelect';
import { LocationSearchPicker } from '../components/profile/LocationSearchPicker';

vi.mock('../api/client', () => ({
  api: {
    getOnboardingReadiness: vi.fn().mockResolvedValue({
      hasProfileCriteria: false,
      hasCvDocument: false,
      skillsCount: 0,
      targetTitlesCount: 0,
      freeCvExtractionAvailable: true,
      serverLlmConfigured: true,
      serverFallbackRanking: false,
    }),
    getStorageAccounts: vi.fn().mockResolvedValue([]),
    getCountries: vi.fn().mockResolvedValue([
      { iso2: 'IN', name: 'India', hasPublicSponsorRegister: false },
      { iso2: 'NL', name: 'Netherlands', hasPublicSponsorRegister: true },
      { iso2: 'GB', name: 'United Kingdom', hasPublicSponsorRegister: true },
    ]),
    searchLocations: vi.fn().mockImplementation(async (q: string) => {
      if (q.toLowerCase().includes('bangalore')) {
        return [
          {
            id: 'city:1277333',
            type: 'city',
            label: 'Bengaluru, Karnataka, India',
            countryIso2: 'IN',
            countryName: 'India',
            stateName: 'Karnataka',
            cityName: 'Bengaluru',
          },
        ];
      }
      return [];
    }),
    uploadDocument: vi.fn(),
    extractDocument: vi.fn(),
    parsePreview: vi.fn(),
    updateProfile: vi.fn().mockResolvedValue({ id: 'u1' }),
    updatePreferences: vi.fn().mockResolvedValue({ id: 'p1' }),
  },
}));

describe('Location Pickers, Onboarding Locations, and Sponsorship Badges', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('allows searching and selecting authorized countries and normalized locations', async () => {
    const onCountryChange = vi.fn();
    render(<AuthorizedCountrySelect authorizedCountries={[]} onChange={onCountryChange} />);

    const countryInput = screen.getByLabelText(/Work-Authorized \/ Home Country/i);
    fireEvent.focus(countryInput);
    fireEvent.change(countryInput, { target: { value: 'India' } });

    const indiaOption = await screen.findByRole('option', { name: /India/i });
    fireEvent.mouseDown(indiaOption);
    expect(onCountryChange).toHaveBeenCalledWith(['IN']);

    const onLocChange = vi.fn();
    render(<LocationSearchPicker selectedLocations={[]} onChange={onLocChange} />);

    const locInput = screen.getByLabelText(/Preferred Locations/i);
    fireEvent.focus(locInput);
    fireEvent.change(locInput, { target: { value: 'Bangalore' } });

    const blrOption = await screen.findByRole('option', {
      name: /Bengaluru, Karnataka, India/i,
    });
    fireEvent.mouseDown(blrOption);
    expect(onLocChange).toHaveBeenCalledWith([
      expect.objectContaining({ id: 'city:1277333', countryIso2: 'IN' }),
    ]);
  });

  it('persists authorizedCountries and preferredLocations during manual onboarding', async () => {
    const onComplete = vi.fn();
    render(
      <UserSetupJourney
        user={{ id: 'u1', email: 'a@b.com', name: 'Ada' }}
        onComplete={onComplete}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /Enter role & skills manually/i }));
    fireEvent.click(screen.getByRole('button', { name: '+TypeScript' }));

    const countryInput = screen.getByLabelText(/Work-Authorized \/ Home Country/i);
    fireEvent.focus(countryInput);
    fireEvent.change(countryInput, { target: { value: 'India' } });
    fireEvent.mouseDown(await screen.findByRole('option', { name: /India/i }));

    const locInput = screen.getByLabelText(/Preferred Locations/i);
    fireEvent.focus(locInput);
    fireEvent.change(locInput, { target: { value: 'Bangalore' } });
    fireEvent.mouseDown(
      await screen.findByRole('option', { name: /Bengaluru, Karnataka, India/i }),
    );

    fireEvent.click(screen.getByRole('button', { name: /Save & Continue/i }));

    expect(await screen.findByText(/Connect your AI key \(optional\)/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^Find Matching Jobs$/i }));

    await waitFor(() => {
      expect(api.updateProfile).toHaveBeenCalledWith(
        expect.objectContaining({
          authorizedCountries: ['IN'],
          targetLocations: ['Bengaluru, Karnataka, India'],
          preferredLocations: [expect.objectContaining({ id: 'city:1277333' })],
        }),
      );
      expect(api.updatePreferences).toHaveBeenCalledWith(
        expect.objectContaining({
          authorizedCountries: ['IN'],
          locations: ['Bengaluru, Karnataka, India'],
          preferredLocations: [expect.objectContaining({ id: 'city:1277333' })],
        }),
      );
      expect(onComplete).toHaveBeenCalledTimes(1);
    });
  });

  it('renders sponsorship badges only when sponsorship eligibility is confirmed', () => {
    const { rerender, container } = render(
      <FeasibilityBadge
        sponsorship={{
          status: 'verified_active',
          badgeLabel: 'Verified Sponsor · UK Home Office',
          detail: 'Matched in UK Home Office.',
          jobCountryIso2: 'GB',
          registerCoverage: 'active_register',
          requiresSponsorshipForUser: true,
        }}
      />,
    );
    expect(screen.getByText('Verified Sponsor · UK Home Office').closest('.ui-badge')).toHaveClass(
      'ui-badge-green',
    );

    rerender(
      <FeasibilityBadge
        sponsorship={{
          status: 'verified_historical',
          badgeLabel: 'Historical Sponsor · USCIS H-1B',
          detail: 'Matched historical sponsor record.',
          jobCountryIso2: 'US',
          registerCoverage: 'historical_dataset',
          requiresSponsorshipForUser: true,
        }}
      />,
    );
    expect(screen.getByText('Historical Sponsor · USCIS H-1B').closest('.ui-badge')).toHaveClass(
      'ui-badge-green',
    );

    rerender(
      <FeasibilityBadge
        sponsorship={{
          status: 'jd_confirmed',
          badgeLabel: 'Sponsorship Mentioned in JD',
          detail: 'JD confirms sponsorship.',
          jobCountryIso2: 'DE',
          registerCoverage: 'no_public_register',
          requiresSponsorshipForUser: true,
        }}
      />,
    );
    expect(screen.getByText('Sponsorship Mentioned in JD').closest('.ui-badge')).toHaveClass(
      'ui-badge-green',
    );

    for (const status of [
      'unconfirmed',
      'no_public_register',
      'not_required',
      'explicit_no_sponsorship',
      'sanctioned',
    ] as const) {
      rerender(
        <FeasibilityBadge
          sponsorship={{
            status,
            badgeLabel: `Hidden label for ${status}`,
            detail: 'Non-eligible status.',
            jobCountryIso2: 'GB',
            registerCoverage: 'unknown',
            requiresSponsorshipForUser: true,
          }}
        />,
      );
      expect(container).toBeEmptyDOMElement();
    }
  });

  it('supports keyboard ArrowDown, ArrowUp, Enter, Escape, and ARIA combobox attributes in both pickers', async () => {
    const onCountryChange = vi.fn();
    render(<AuthorizedCountrySelect authorizedCountries={[]} onChange={onCountryChange} />);

    const countryInput = screen.getByRole('combobox', {
      name: /Work-Authorized \/ Home Country/i,
    });
    expect(countryInput).toHaveAttribute('aria-expanded', 'false');

    fireEvent.focus(countryInput);
    expect(countryInput).toHaveAttribute('aria-expanded', 'true');
    const listboxId = countryInput.getAttribute('aria-controls');
    expect(listboxId).toBeTruthy();
    await screen.findByRole('option', { name: /India/i });

    fireEvent.keyDown(countryInput, { key: 'ArrowDown' });
    const firstActiveId = countryInput.getAttribute('aria-activedescendant');
    expect(firstActiveId).toBeTruthy();
    expect(document.getElementById(firstActiveId!)).toHaveTextContent(/India/i);

    fireEvent.keyDown(countryInput, { key: 'ArrowDown' });
    const secondActiveId = countryInput.getAttribute('aria-activedescendant');
    expect(secondActiveId).not.toBe(firstActiveId);
    expect(document.getElementById(secondActiveId!)).toHaveTextContent(/Netherlands/i);

    fireEvent.keyDown(countryInput, { key: 'Enter' });
    expect(onCountryChange).toHaveBeenCalledWith(['NL']);
    expect(countryInput).toHaveAttribute('aria-expanded', 'false');

    fireEvent.focus(countryInput);
    expect(countryInput).toHaveAttribute('aria-expanded', 'true');
    fireEvent.keyDown(countryInput, { key: 'Escape' });
    expect(countryInput).toHaveAttribute('aria-expanded', 'false');

    const onLocChange = vi.fn();
    render(<LocationSearchPicker selectedLocations={[]} onChange={onLocChange} />);

    const locInput = screen.getByRole('combobox', { name: /Preferred Locations/i });
    fireEvent.focus(locInput);
    fireEvent.change(locInput, { target: { value: 'Bangalore' } });

    await screen.findByRole('option', { name: /Bengaluru, Karnataka, India/i });
    fireEvent.keyDown(locInput, { key: 'ArrowDown' });
    expect(locInput.getAttribute('aria-activedescendant')).toBeTruthy();

    fireEvent.keyDown(locInput, { key: 'Enter' });
    expect(onLocChange).toHaveBeenCalledWith([
      expect.objectContaining({ id: 'city:1277333', countryIso2: 'IN' }),
    ]);
  });
});
