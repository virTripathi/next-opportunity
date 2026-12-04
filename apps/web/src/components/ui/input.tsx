import React from 'react';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  pill?: boolean;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className = '', pill = false, style, ...props }, ref) => {
    return (
      <input
        ref={ref}
        className={`ui-input ${pill ? 'ui-input-pill' : ''} ${className}`}
        style={{
          width: '100%',
          borderRadius: pill
            ? 'var(--vira-radius-full, 9999px)'
            : 'var(--vira-radius-sm, 0.625rem)',
          backgroundColor: 'var(--bg-card, rgba(255, 255, 255, 0.8))',
          border: '1px solid var(--border-subtle, rgba(124, 58, 237, 0.2))',
          padding: pill ? '0.6rem 1.1rem' : '0.55rem 0.85rem',
          fontSize: '0.875rem',
          color: 'var(--text-main, #000000)',
          outline: 'none',
          fontFamily: 'inherit',
          transition: 'border-color 0.2s ease, box-shadow 0.2s ease',
          ...style,
        }}
        {...props}
      />
    );
  },
);

Input.displayName = 'Input';
