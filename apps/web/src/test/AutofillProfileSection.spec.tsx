import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { AutofillProfileSection } from '../components/AutofillProfileSection';
import { api } from '../api/client';

vi.mock('../api/client', () => ({
  api: {
    getAutofillProfileBundle: vi.fn(),
    updateAutofillProfile: vi.fn(),
    createEducation: vi.fn(),
    deleteEducation: vi.fn(),
    createCertification: vi.fn(),
    deleteCertification: vi.fn(),
    createLanguage: vi.fn(),
    deleteLanguage: vi.fn(),
    listApplicationAnswers: vi.fn(),
    deleteApplicationAnswer: vi.fn(),
  },
}));

describe('AutofillProfileSection', () => {
  const sampleBundle = {
    email: 'virat@example.com',
    fullName: 'Virat Tripathi',
    openToRelocation: false,
    needsVisaSponsorship: false,
    autofillProfile: {
      firstName: 'Virat',
      lastName: 'Tripathi',
      mobilePhone: '+91 9876543210',
      city: 'Bengaluru',
      countryCode: 'IN',
      workAuthByCountry: { IN: { authorized: true, requiresSponsorship: false } },
      eeoPreferences: { gender: 'Male', veteranStatus: null, disabilityStatus: null },
      preferredDocFormat: 'pdf',
    },
    educations: [{ id: 'edu-1', institution: 'NIT', degree: 'B.Tech' }],
    certifications: [],
    languages: [{ id: 'lang-1', language: 'English', proficiency: 'fluent' }],
    experiences: [],
    primaryResume: null,
  };

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.getAutofillProfileBundle).mockResolvedValue(sampleBundle as any);
    vi.mocked(api.updateAutofillProfile).mockResolvedValue(sampleBundle as any);
    vi.mocked(api.listApplicationAnswers).mockResolvedValue([]);
  });

  it('loads autofill bundle and updates profile with optional EEO choices', async () => {
    render(<AutofillProfileSection />);

    await waitFor(() => {
      expect(screen.getByDisplayValue('Virat')).toBeInTheDocument();
    });
    expect(screen.getByDisplayValue('+91 9876543210')).toBeInTheDocument();
    expect(screen.getByText('NIT')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /update autofill details/i }));

    await waitFor(() => {
      expect(api.updateAutofillProfile).toHaveBeenCalledWith(
        expect.objectContaining({
          firstName: 'Virat',
          lastName: 'Tripathi',
          countryCode: 'IN',
        }),
      );
    });
  });

  it('surfaces real API errors cleanly without silent fallback', async () => {
    vi.mocked(api.getAutofillProfileBundle).mockRejectedValue(
      new Error('Bearer JWT authentication is required'),
    );

    render(<AutofillProfileSection />);

    await waitFor(() => {
      expect(screen.getByText('Bearer JWT authentication is required')).toBeInTheDocument();
    });
  });

  it('exposes accessible labels on inputs, selects, and icon buttons', async () => {
    render(<AutofillProfileSection />);

    await waitFor(() => {
      expect(screen.getByLabelText(/First Name/i)).toHaveValue('Virat');
    });
    expect(screen.getByLabelText(/Gender \(Optional\)/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Language proficiency/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Add education/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Remove education/i })).toBeInTheDocument();
  });

  it('lists saved autofill answers and allows deleting an answer', async () => {
    vi.mocked(api.listApplicationAnswers).mockResolvedValue([
      {
        id: 'ans-1',
        userId: 'user-1',
        normalizedQuestion: 'why us',
        questionText: 'Why do you want to join Stripe?',
        answerText: 'Strong distributed systems fit.',
        company: 'Stripe',
        usageCount: 2,
      },
    ]);
    vi.mocked(api.deleteApplicationAnswer).mockResolvedValue(undefined);

    render(<AutofillProfileSection />);

    expect(await screen.findByText('Why do you want to join Stripe?')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: /Remove saved answer Why do you want to join Stripe\?/i }),
    );
    expect(api.deleteApplicationAnswer).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole('button', {
        name: /Confirm Remove saved answer Why do you want to join Stripe\?/i,
      }),
    );

    await waitFor(() => {
      expect(api.deleteApplicationAnswer).toHaveBeenCalledWith('ans-1');
    });
    expect(screen.queryByText('Why do you want to join Stripe?')).not.toBeInTheDocument();
  });
});
