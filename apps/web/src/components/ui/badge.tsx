import React from 'react';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: 'default' | 'purple' | 'green' | 'blue' | 'red' | 'outline' | 'subtle';
}

export const Badge = React.forwardRef<HTMLSpanElement, BadgeProps>(
  ({ className = '', variant = 'default', style, children, ...props }, ref) => {
    const baseStyle: React.CSSProperties = {
      display: 'inline-flex',
      alignItems: 'center',
      gap: '0.35rem',
      fontSize: '0.75rem',
      fontWeight: 600,
      padding: '0.2rem 0.65rem',
      borderRadius: 'var(--vira-radius-full, 9999px)',
      lineHeight: 1.25,
      whiteSpace: 'nowrap',
      borderWidth: '1px',
      borderStyle: 'solid',
      borderColor: 'transparent',
      ...style,
    };

    const variantStyles: Record<string, React.CSSProperties> = {
      default: {
        backgroundColor: 'rgba(124, 58, 237, 0.1)',
        color: 'var(--status-purple-text, #6d28d9)',
        borderColor: 'var(--border-subtle, rgba(124, 58, 237, 0.2))',
      },
      purple: {
        backgroundColor: 'rgba(124, 58, 237, 0.1)',
        color: 'var(--status-purple-text, #6d28d9)',
        borderColor: 'var(--border-subtle, rgba(124, 58, 237, 0.2))',
      },
      green: {
        backgroundColor: 'rgba(16, 185, 129, 0.1)',
        color: 'var(--status-green-text, #065f46)',
        borderColor: 'rgba(16, 185, 129, 0.25)',
      },
      blue: {
        backgroundColor: 'rgba(59, 130, 246, 0.1)',
        color: 'var(--status-blue-text, #1d4ed8)',
        borderColor: 'rgba(59, 130, 246, 0.25)',
      },
      red: {
        backgroundColor: 'rgba(239, 68, 68, 0.1)',
        color: 'var(--status-red-text, #b91c1c)',
        borderColor: 'rgba(239, 68, 68, 0.25)',
      },
      outline: {
        backgroundColor: 'transparent',
        color: 'var(--text-muted, #374151)',
        borderColor: 'var(--border-subtle, rgba(124, 58, 237, 0.2))',
      },
      subtle: {
        backgroundColor: 'var(--bg-card-subtle, rgba(243, 244, 246, 0.8))',
        color: 'var(--text-dim, #6b7280)',
        borderColor: 'var(--border-subtle, rgba(124, 58, 237, 0.12))',
      },
    };

    return (
      <span
        ref={ref}
        className={`ui-badge ui-badge-${variant} ${className}`}
        style={{ ...baseStyle, ...variantStyles[variant] }}
        {...props}
      >
        {children}
      </span>
    );
  },
);

Badge.displayName = 'Badge';
