import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { Navbar } from '../components/Navbar';
import { ByokUnlockModal } from '../components/ByokUnlockModal';
import { ByokSettingsCard } from '../components/profile/ByokSettingsCard';
import { ThemeProvider } from '../theme/ThemeContext';
import { byokVaultStore } from '../crypto/byok-vault.store';

describe('Navbar ARIA menu, ByokUnlockModal focus trap, and BYOK remove confirmation', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('exposes ARIA menu semantics on Navbar user dropdown and closes on Escape returning focus to trigger', () => {
    render(
      <ThemeProvider>
        <Navbar
          activeTab="radar"
          setActiveTab={vi.fn()}
          savedCount={2}
          user={{ id: 'u1', name: 'Virat', email: 'virat@example.com' }}
          onOpenAuth={vi.fn()}
          onLogout={vi.fn()}
        />
      </ThemeProvider>,
    );

    const trigger = screen.getByRole('button', { name: /Virat/i });
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const menu = screen.getByRole('menu');
    expect(menu).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /^Profile$/i })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /Dark Mode|Light Mode/i })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: /Log Out/i })).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(document.activeElement).toBe(trigger);
  });

  it('keeps key setup hidden when the saved vault cannot be read', async () => {
    vi.spyOn(byokVaultStore, 'getVaultMeta').mockRejectedValue(new Error('Vault unavailable'));
    render(<ByokUnlockModal open onUnlocked={vi.fn()} onCancel={vi.fn()} />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Vault unavailable');
    expect(screen.queryByText('Verify & Continue')).not.toBeInTheDocument();
  });

  it('traps Tab focus inside ByokUnlockModal, closes on Escape, and restores focus to prior element', async () => {
    vi.spyOn(byokVaultStore, 'getVaultMeta').mockResolvedValue({
      mode: 'passphrase',
      providerHint: 'gemini',
      modelHint: 'gemini-2.0-flash',
      updatedAt: '2026-12-01T00:00:00.000Z',
    });
    const onCancel = vi.fn();

    const opener = document.createElement('button');
    opener.textContent = 'Trigger Modal';
    document.body.appendChild(opener);
    opener.focus();

    const { rerender } = render(
      <ByokUnlockModal open={true} onUnlocked={vi.fn()} onCancel={onCancel} />,
    );

    const passphraseInput = await screen.findByLabelText(/Vault passphrase/i);
    await waitFor(() => {
      expect(document.activeElement).toBe(passphraseInput);
    });

    const closeBtn = screen.getByRole('button', { name: /^Close$/i });
    const unlockBtn = screen.getByRole('button', { name: /Unlock & Continue/i });
    unlockBtn.focus();
    fireEvent.keyDown(document.activeElement!, { key: 'Tab' });
    expect(document.activeElement).toBe(closeBtn);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);

    rerender(<ByokUnlockModal open={false} onUnlocked={vi.fn()} onCancel={onCancel} />);
    await waitFor(() => {
      expect(document.activeElement).toBe(opener);
    });
    opener.remove();
  });

  it('requires inline confirmation before removing a saved BYOK vault key', async () => {
    vi.spyOn(byokVaultStore, 'isUnlocked').mockReturnValue(true);
    vi.spyOn(byokVaultStore, 'getVaultMeta').mockResolvedValue({
      version: 1,
      providerHint: 'gemini',
      modelHint: 'gemini-2.0-flash',
      updatedAt: '2026-12-01T00:00:00.000Z',
    } as any);
    vi.spyOn(byokVaultStore, 'getUnlockedCredentials').mockReturnValue({
      provider: 'gemini',
      apiKey: 'AIzaTestKey',
      model: 'gemini-2.0-flash',
    });
    const removeSpy = vi.spyOn(byokVaultStore, 'removeVault').mockResolvedValue(undefined);

    render(<ByokSettingsCard />);

    const removeBtn = await screen.findByRole('button', { name: /Remove saved API key/i });
    fireEvent.click(removeBtn);
    expect(removeSpy).not.toHaveBeenCalled();

    const confirmBtn = screen.getByRole('button', { name: /Confirm Remove saved API key/i });
    fireEvent.click(confirmBtn);
    await waitFor(() => {
      expect(removeSpy).toHaveBeenCalledTimes(1);
    });
  });
});
