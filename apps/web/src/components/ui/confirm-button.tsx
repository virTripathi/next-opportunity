import React, { useEffect, useRef, useState } from 'react';
import { Button } from './button';

export interface ConfirmButtonProps {
  onConfirm: () => void | Promise<void>;
  triggerLabel: string;
  confirmLabel?: string;
  cancelLabel?: string;
  title?: string;
  disabled?: boolean;
  children?: React.ReactNode;
  variant?: 'icon' | 'button';
}

/**
 * Accessible two-step inline confirmation button avoiding blocking browser confirm dialogs.
 */
export const ConfirmButton: React.FC<ConfirmButtonProps> = ({
  onConfirm,
  triggerLabel,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  title,
  disabled = false,
  children,
  variant = 'icon',
}) => {
  const [confirming, setConfirming] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (confirming) {
      confirmRef.current?.focus();
    }
  }, [confirming]);

  const handleCancel = () => {
    setConfirming(false);
    requestAnimationFrame(() => triggerRef.current?.focus());
  };

  const handleConfirm = async () => {
    setConfirming(false);
    await onConfirm();
  };

  if (confirming) {
    return (
      <span
        role="group"
        aria-label={triggerLabel}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            handleCancel();
          }
        }}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 4,
          flexShrink: 0,
        }}
      >
        <button
          ref={confirmRef}
          type="button"
          aria-label={`Confirm ${triggerLabel}`}
          disabled={disabled}
          onClick={() => void handleConfirm()}
          style={{
            minHeight: 28,
            padding: '0 8px',
            borderRadius: 6,
            border: 'none',
            backgroundColor: '#b91c1c',
            color: '#ffffff',
            fontSize: '0.72rem',
            fontWeight: 600,
            cursor: disabled ? 'not-allowed' : 'pointer',
          }}
        >
          {confirmLabel}
        </button>
        <button
          type="button"
          aria-label={`Cancel ${triggerLabel}`}
          disabled={disabled}
          onClick={handleCancel}
          style={{
            minHeight: 28,
            padding: '0 8px',
            borderRadius: 6,
            border: '1px solid var(--border-subtle)',
            backgroundColor: 'var(--bg-card)',
            color: 'var(--text-main)',
            fontSize: '0.72rem',
            fontWeight: 600,
            cursor: disabled ? 'not-allowed' : 'pointer',
          }}
        >
          {cancelLabel}
        </button>
      </span>
    );
  }

  if (variant === 'button') {
    return (
      <Button
        ref={triggerRef}
        type="button"
        variant="outline"
        size="sm"
        aria-label={triggerLabel}
        title={title || triggerLabel}
        disabled={disabled}
        onClick={() => setConfirming(true)}
      >
        {children ?? triggerLabel}
      </Button>
    );
  }

  return (
    <button
      ref={triggerRef}
      type="button"
      aria-label={triggerLabel}
      title={title || triggerLabel}
      disabled={disabled}
      onClick={() => setConfirming(true)}
      style={{
        background: 'none',
        border: 'none',
        color: 'var(--status-red-text, #b91c1c)',
        cursor: disabled ? 'not-allowed' : 'pointer',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        minWidth: 32,
        minHeight: 32,
        padding: 4,
        borderRadius: 6,
      }}
    >
      {children}
    </button>
  );
};
