import React from 'react';
import { X } from 'lucide-react';

export interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: React.ReactNode;
}

export const Dialog: React.FC<DialogProps> = ({ open, onOpenChange, children }) => {
  if (!open) return null;

  return (
    <div
      className="ui-dialog-overlay"
      onClick={() => onOpenChange(false)}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.65)',
        backdropFilter: 'blur(8px)',
        WebkitBackdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1000,
        padding: '1rem',
        animation: 'fadeIn 0.2s ease-out',
      }}
    >
      <div
        className="ui-dialog-content"
        onClick={(e) => e.stopPropagation()}
        style={{
          backgroundColor: 'var(--bg-card, rgba(255, 255, 255, 0.95))',
          borderRadius: 'var(--vira-radius, 1rem)',
          border: '1px solid var(--border-subtle, rgba(124, 58, 237, 0.2))',
          boxShadow: 'var(--vira-shadow-lg, 0 8px 40px rgba(124, 58, 237, 0.2))',
          backdropFilter: 'blur(20px)',
          WebkitBackdropFilter: 'blur(20px)',
          width: '100%',
          maxWidth: '720px',
          maxHeight: '90vh',
          overflowY: 'auto',
          position: 'relative',
          animation: 'slideUp 0.25s cubic-bezier(0.4, 0, 0.2, 1) both',
        }}
      >
        {children}
      </div>
    </div>
  );
};

export const DialogHeader: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className = '',
  style,
  children,
  ...props
}) => (
  <div
    className={`ui-dialog-header ${className}`}
    style={{
      padding: '1.25rem 1.5rem',
      borderBottom: '1px solid var(--border-subtle, rgba(124, 58, 237, 0.12))',
      display: 'flex',
      alignItems: 'flex-start',
      justifyContent: 'space-between',
      gap: '1rem',
      ...style,
    }}
    {...props}
  >
    {children}
  </div>
);

export const DialogTitle: React.FC<React.HTMLAttributes<HTMLHeadingElement>> = ({
  className = '',
  style,
  children,
  ...props
}) => (
  <h2
    className={`ui-dialog-title ${className}`}
    style={{
      fontSize: '1.25rem',
      fontWeight: 700,
      color: 'var(--text-main, #000000)',
      margin: 0,
      ...style,
    }}
    {...props}
  >
    {children}
  </h2>
);

export const DialogDescription: React.FC<React.HTMLAttributes<HTMLParagraphElement>> = ({
  className = '',
  style,
  children,
  ...props
}) => (
  <p
    className={`ui-dialog-description ${className}`}
    style={{
      fontSize: '0.85rem',
      color: 'var(--text-dim, #6b7280)',
      marginTop: '0.25rem',
      margin: 0,
      ...style,
    }}
    {...props}
  >
    {children}
  </p>
);

export const DialogContent: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className = '',
  style,
  children,
  ...props
}) => (
  <div
    className={`ui-dialog-body ${className}`}
    style={{
      padding: '1.5rem',
      display: 'flex',
      flexDirection: 'column',
      gap: '1.25rem',
      ...style,
    }}
    {...props}
  >
    {children}
  </div>
);

export const DialogFooter: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className = '',
  style,
  children,
  ...props
}) => (
  <div
    className={`ui-dialog-footer ${className}`}
    style={{
      padding: '1rem 1.5rem',
      borderTop: '1px solid var(--border-subtle, rgba(124, 58, 237, 0.12))',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'flex-end',
      gap: '0.75rem',
      ...style,
    }}
    {...props}
  >
    {children}
  </div>
);

export const DialogClose: React.FC<{ onClose: () => void }> = ({ onClose }) => (
  <button
    onClick={onClose}
    className="ui-btn-ghost"
    style={{
      padding: '0.35rem',
      borderRadius: '50%',
      color: 'var(--text-dim, #6b7280)',
      cursor: 'pointer',
      border: 'none',
      background: 'transparent',
    }}
    title="Close"
  >
    <X size={18} />
  </button>
);
