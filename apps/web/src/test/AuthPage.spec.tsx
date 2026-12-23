import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { AuthPage } from '../components/AuthPage';
import { LandingPage } from '../components/LandingPage';
import { api } from '../api/client';

vi.mock('../api/client', () => ({
  api: { login: vi.fn(), register: vi.fn(), verifyEmail: vi.fn() },
}));
const status = {
  edition: 'pro' as const,
  registrationAllowed: true,
  hostedBeta: true,
  hasAdmin: true,
  userCount: 1,
};
const success = vi.fn();
beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
});

describe('Public pages', () => {
  it('links the hero to registration only when open', () => {
    const { rerender } = render(<LandingPage status={status} error="" />);
    expect(screen.getAllByRole('link', { name: 'Join Our Beta' })[0]).toHaveAttribute(
      'href',
      '/register',
    );
    rerender(<LandingPage status={{ ...status, registrationAllowed: false }} error="" />);
    expect(screen.queryByText('Join Our Beta')).toBeNull();
  });
  it('keeps login separate and reports authentication failures', async () => {
    vi.mocked(api.login).mockRejectedValueOnce(new Error('Invalid email or password'));
    render(<AuthPage status={status} mode="login" onSuccess={success} />);
    expect(screen.queryByLabelText('Confirm password')).toBeNull();
    expect(screen.getByRole('link', { name: 'Join Our Beta' })).toHaveAttribute(
      'href',
      '/register',
    );
    fireEvent.submit(screen.getByLabelText('Password').closest('form')!);
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password');
  });
  it('checks matching passwords and waits for email confirmation', async () => {
    vi.mocked(api.register).mockResolvedValueOnce({
      verificationRequired: true,
      binding: 'secret',
    });
    render(<AuthPage status={status} mode="signup" onSuccess={success} />);
    const enter = (label: string, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    enter('Full name', 'Beta Tester');
    enter('Email address', 'beta@example.com');
    enter('Password', 'unique long phrase');
    enter('Confirm password', 'different phrase');
    fireEvent.click(screen.getByText('Verify email'));
    expect(await screen.findByRole('alert')).toHaveTextContent('Passwords do not match');
    expect(api.register).not.toHaveBeenCalled();
    enter('Confirm password', 'unique long phrase');
    fireEvent.click(screen.getByText('Verify email'));
    expect(await screen.findByText('Check your inbox')).toBeVisible();
    expect(success).not.toHaveBeenCalled();
    expect(screen.getByText(/Resend verification/)).toBeDisabled();
  });
  it('does not consume an email link on navigation', () => {
    window.history.replaceState(null, '', '/verify-email#' + 'a'.repeat(64));
    render(<AuthPage status={status} mode="verify" onSuccess={success} />);
    expect(screen.getByLabelText('Registration password')).toBeVisible();
    expect(api.verifyEmail).not.toHaveBeenCalled();
  });
  it('preserves first-run administrator setup', () => {
    render(
      <AuthPage
        mode="signup"
        status={{ edition: 'community', registrationAllowed: true, userCount: 0, hasAdmin: false }}
        onSuccess={success}
      />,
    );
    expect(screen.getByText('Complete Admin Setup')).toBeVisible();
  });
});
