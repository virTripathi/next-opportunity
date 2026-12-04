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
      border: '1px solid transparent',
      textDecoration: 'none',
      userSelect: 'none',
      ...style,
    };

    const variantStyles: Record<string, React.CSSProperties> = {
      default: {
        background:
          'linear-gradient(135deg, var(--vira-accent, #7c3aed) 0%, var(--vira-accent-light, #a855f7) 100%)',
        color: '#ffffff',
        boxShadow: '0 2px 12px var(--vira-accent-glow, rgba(124, 58, 237, 0.25))',
      },
      secondary: {
        backgroundColor: 'var(--bg-card-subtle, rgba(243, 244, 246, 0.8))',
        color: 'var(--text-main, #000000)',
        borderColor: 'var(--border-subtle, rgba(124, 58, 237, 0.15))',
      },
      outline: {
        backgroundColor: 'transparent',
        color: 'var(--text-main, #000000)',
        borderColor: 'var(--border-subtle, rgba(124, 58, 237, 0.2))',
      },
      ghost: {
        backgroundColor: 'transparent',
        color: 'var(--text-dim, #6b7280)',
      },
      destructive: {
        backgroundColor: 'rgba(239, 68, 68, 0.1)',
        color: '#ef4444',
        borderColor: 'rgba(239, 68, 68, 0.25)',
      },
      success: {
        backgroundColor: '#10b981',
        color: '#ffffff',
        boxShadow: '0 2px 10px rgba(16, 185, 129, 0.25)',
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
