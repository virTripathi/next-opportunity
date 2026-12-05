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

describe('AuthPage edition copy & scope discipline', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('omits single-user local-machine claims when running in pro edition', async () => {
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
});
