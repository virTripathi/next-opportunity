import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { UserSetupJourney } from '../components/UserSetupJourney';
import { api } from '../api/client';

vi.mock('../api/client', () => ({
  api: {
    getStorageAccounts: vi.fn().mockResolvedValue([]),
    upsertProfile: vi.fn().mockResolvedValue({ id: 'user-1' }),
    updatePreferences: vi.fn().mockResolvedValue({ id: 'pref-1' }),
  },
}));

describe('UserSetupJourney Component', () => {
  const mockUser = {
    id: 'user-1',
    email: 'developer@example.com',
    name: 'Ada Lovelace',
    role: 'admin',
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders Step 1 Ingestion choice with Upload and Manual options', () => {
    render(<UserSetupJourney user={mockUser} onComplete={vi.fn()} />);

    expect(screen.getByText(/Upload CV \/ Resume/i)).toBeInTheDocument();
    expect(screen.getByText(/Manual Preferences/i)).toBeInTheDocument();
  });

  it('switches to manual entry mode and allows filling preferences', () => {
    render(<UserSetupJourney user={mockUser} onComplete={vi.fn()} />);

    const manualTabBtn = screen.getByText(/Manual Preferences/i);
    fireEvent.click(manualTabBtn);

    expect(screen.getByPlaceholderText(/Senior Backend Engineer/i)).toBeInTheDocument();
  });

  it('allows clicking quick skills to toggle skills into selection', () => {
    render(<UserSetupJourney user={mockUser} onComplete={vi.fn()} />);

    const manualTabBtn = screen.getByText(/Manual Preferences/i);
    fireEvent.click(manualTabBtn);

    const tsSkillBtn = screen.getByText('+TypeScript');
    fireEvent.click(tsSkillBtn);

    expect(screen.getByText('TypeScript')).toBeInTheDocument();
    expect(screen.queryByText(/Zero Cloud Leakage/i)).not.toBeInTheDocument();
  });

  it('syncs preferences when applying manual profile', async () => {
    (api as any).updateProfile = vi.fn().mockResolvedValue({ id: 'user-1' });
    render(<UserSetupJourney user={mockUser} onComplete={vi.fn()} />);

    fireEvent.click(screen.getByText(/Manual Preferences/i));
    fireEvent.click(screen.getByText('+TypeScript'));
    fireEvent.click(screen.getByRole('button', { name: /Review & Continue/i }));
    fireEvent.click(screen.getByRole('button', { name: /Apply Profile & Go to Job Search/i }));

    await waitFor(() => {
      expect(api.updatePreferences).toHaveBeenCalledWith(
        expect.objectContaining({
          skills: ['TypeScript'],
        }),
      );
    });
  });
});
