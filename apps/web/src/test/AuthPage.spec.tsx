import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { AuthPage } from '../components/AuthPage';
import { api } from '../api/client';

vi.mock('../api/client', () => ({
  api: {
    getAuthStatus: vi.fn(),
    login: vi.fn(),
    register: vi.fn(),
  },
}));

describe('AuthPage edition copy & minimalist layout', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('omits promotional slogans and renders clean sign-in controls in pro edition', async () => {
    vi.mocked(api.getAuthStatus).mockResolvedValue({
      edition: 'pro',
      registrationAllowed: true,
      hasAdmin: true,
      userCount: 5,
    });

    render(<AuthPage onSuccess={vi.fn()} />);

    const loginButtons = await screen.findAllByRole('button', { name: /log in/i });
    expect(loginButtons.length).toBeGreaterThan(0);
    expect(
      screen.queryByText(/Local-first zero-leakage job discovery platform/i),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/stored strictly on your local machine/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Email address/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Password$/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Show password/i })).toBeInTheDocument();
  });

  it('omits promotional slogans and decorative AI icons in community edition too', async () => {
    vi.mocked(api.getAuthStatus).mockResolvedValue({
      edition: 'community',
      registrationAllowed: false,
      hasAdmin: true,
      userCount: 1,
    });

    const { container } = render(<AuthPage onSuccess={vi.fn()} />);

    expect(await screen.findByRole('heading', { name: /Sign in/i })).toBeInTheDocument();
    expect(
      screen.queryByText(/Local-first zero-leakage job discovery platform/i),
    ).not.toBeInTheDocument();
    expect(container.querySelector('.lucide-sparkles')).toBeNull();
  });
});
