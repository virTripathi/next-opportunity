import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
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

    expect(await screen.findByRole('heading', { level: 1, name: /Sign in/i })).toBeInTheDocument();
    expect(screen.getByRole('main')).toBeInTheDocument();
    const toggleBtn = screen.getByRole('button', { name: /Show password/i });
    expect(parseInt(toggleBtn.style.width || '0', 10)).toBeGreaterThanOrEqual(32);
    expect(parseInt(toggleBtn.style.height || '0', 10)).toBeGreaterThanOrEqual(32);
    expect(
      screen.queryByText(/Local-first zero-leakage job discovery platform/i),
    ).not.toBeInTheDocument();
    expect(container.querySelector('.lucide-sparkles')).toBeNull();
  });

  it('switches heading and CTA from admin setup to Sign in when toggling to Log In and marks errors as role="alert"', async () => {
    vi.mocked(api.getAuthStatus).mockResolvedValue({
      edition: 'community',
      registrationAllowed: true,
      hasAdmin: false,
      userCount: 0,
    });
    vi.mocked(api.login).mockRejectedValueOnce(new Error('Invalid credentials'));

    render(
      <AuthPage
        initialMode="signup"
        registrationAllowed={true}
        hasAdmin={false}
        deferStatusFetch={true}
        onSuccess={vi.fn()}
      />,
    );

    expect(
      screen.getByRole('heading', { level: 1, name: /Administrator setup/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Complete Admin Setup/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^Log In$/i }));

    expect(screen.getByRole('heading', { level: 1, name: /^Sign in$/i })).toBeInTheDocument();
    const loginButtons = screen.getAllByRole('button', { name: /^Log In$/i });
    expect(loginButtons.some((btn) => btn.getAttribute('type') === 'submit')).toBe(true);
    expect(screen.queryByRole('button', { name: /Complete Admin Setup/i })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Email address/i), {
      target: { value: 'a@b.com' },
    });
    fireEvent.change(screen.getByLabelText(/^Password$/i), {
      target: { value: 'wrong-pass' },
    });
    const submitBtn = loginButtons.find((btn) => btn.getAttribute('type') === 'submit')!;
    fireEvent.submit(submitBtn.closest('form')!);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/Invalid email or password/i);
  });
});
