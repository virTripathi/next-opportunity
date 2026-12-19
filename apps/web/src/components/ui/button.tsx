import React from 'react';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'default' | 'secondary' | 'outline' | 'ghost' | 'destructive' | 'success';
  size?: 'default' | 'sm' | 'lg' | 'icon';
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className = '', variant = 'default', size = 'default', style, children, ...props }, ref) => {
    const baseStyle: React.CSSProperties = {
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      gap: '0.5rem',
      borderRadius: '0.625rem', // Vira's 10px radius-sm
      fontWeight: 600,
      fontFamily: 'inherit',
      cursor: props.disabled ? 'not-allowed' : 'pointer',
      opacity: props.disabled ? 0.5 : 1,
      transition: 'all 0.2s cubic-bezier(0.4, 0, 0.2, 1)',
      borderWidth: '1px',
      borderStyle: 'solid',
      borderColor: 'transparent',
      textDecoration: 'none',
      userSelect: 'none',
      ...style,
    };

    const variantStyles: Record<string, React.CSSProperties> = {
      default: {
        backgroundColor: 'var(--accent-button-bg, #4f46e5)',
        color: '#ffffff',
        boxShadow: 'var(--shadow-card, 0 1px 2px rgba(15, 23, 42, 0.08))',
      },
      secondary: {
        backgroundColor: 'var(--bg-card-subtle, #f1f5f9)',
        color: 'var(--text-main, #0f172a)',
        borderColor: 'var(--border-subtle, #e2e8f0)',
      },
      outline: {
        backgroundColor: 'transparent',
        color: 'var(--text-main, #0f172a)',
        borderColor: 'var(--border-subtle, #e2e8f0)',
      },
      ghost: {
        backgroundColor: 'transparent',
        color: 'var(--text-dim, #475569)',
      },
      destructive: {
        backgroundColor: 'rgba(239, 68, 68, 0.1)',
        color: 'var(--status-red-text, #b91c1c)',
        borderColor: 'rgba(239, 68, 68, 0.25)',
      },
      success: {
        backgroundColor: '#047857',
        color: '#ffffff',
        boxShadow: 'var(--shadow-card, 0 1px 2px rgba(15, 23, 42, 0.08))',
      },
    };

    const sizeStyles: Record<string, React.CSSProperties> = {
      default: { padding: '0.5rem 1rem', fontSize: '0.875rem' },
      sm: { padding: '0.35rem 0.75rem', fontSize: '0.8rem' },
      lg: { padding: '0.75rem 1.5rem', fontSize: '1rem' },
      icon: { width: '2.25rem', height: '2.25rem', padding: 0 },
    };

    return (
      <button
        ref={ref}
        className={`ui-btn ui-btn-${variant} ${className}`}
        style={{ ...baseStyle, ...variantStyles[variant], ...sizeStyles[size] }}
        {...props}
      >
        {children}
      </button>
    );
  },
);

Button.displayName = 'Button';
