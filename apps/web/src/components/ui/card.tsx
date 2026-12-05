import React from 'react';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  interactive?: boolean;
}

export const Card = React.forwardRef<HTMLDivElement, CardProps>(
  ({ className = '', interactive = false, style, children, ...props }, ref) => {
    return (
      <div
        ref={ref}
        className={`ui-card ${interactive ? 'ui-card-interactive' : ''} ${className}`}
        style={{
          borderRadius: 'var(--vira-radius, 1rem)', // Vira's 16px radius
          backgroundColor: 'var(--bg-card, rgba(255, 255, 255, 0.85))',
          border: '1px solid var(--border-subtle, rgba(124, 58, 237, 0.15))',
          boxShadow: 'var(--shadow-card, 0 4px 24px rgba(124, 58, 237, 0.08))',
          backdropFilter: 'blur(16px)',
          WebkitBackdropFilter: 'blur(16px)',
          overflow: 'hidden',
          transition:
            'transform 0.2s cubic-bezier(0.4, 0, 0.2, 1), box-shadow 0.2s ease, border-color 0.2s ease',
          ...style,
        }}
        {...props}
      >
        {children}
      </div>
    );
  },
);
Card.displayName = 'Card';

export const CardHeader = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className = '', style, children, ...props }, ref) => (
    <div
      ref={ref}
      className={`ui-card-header ${className}`}
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '0.35rem',
        padding: '1.25rem 1.5rem',
        ...style,
      }}
      {...props}
    >
      {children}
    </div>
  ),
);
CardHeader.displayName = 'CardHeader';

export interface CardTitleProps extends React.HTMLAttributes<HTMLHeadingElement> {
  as?: 'h2' | 'h3' | 'h4';
}

export const CardTitle = React.forwardRef<HTMLHeadingElement, CardTitleProps>(
  ({ as: Heading = 'h2', className = '', style, children, ...props }, ref) => (
    <Heading
      ref={ref}
      className={`ui-card-title ${className}`}
      style={{
        fontSize: '1.125rem',
        fontWeight: 700,
        color: 'var(--text-main, #000000)',
        letterSpacing: '-0.01em',
        margin: 0,
        ...style,
      }}
      {...props}
    >
      {children}
    </Heading>
  ),
);
CardTitle.displayName = 'CardTitle';

export const CardDescription = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(({ className = '', style, children, ...props }, ref) => (
  <p
    ref={ref}
    className={`ui-card-description ${className}`}
    style={{
      fontSize: '0.85rem',
      color: 'var(--text-dim, #6b7280)',
      margin: 0,
      lineHeight: 1.4,
      ...style,
    }}
    {...props}
  >
    {children}
  </p>
));
CardDescription.displayName = 'CardDescription';

export const CardContent = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className = '', style, children, ...props }, ref) => (
    <div
      ref={ref}
      className={`ui-card-content ${className}`}
      style={{ padding: '0 1.5rem 1.25rem 1.5rem', ...style }}
      {...props}
    >
      {children}
    </div>
  ),
);
CardContent.displayName = 'CardContent';

export const CardFooter = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className = '', style, children, ...props }, ref) => (
    <div
      ref={ref}
      className={`ui-card-footer ${className}`}
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '1rem 1.5rem',
        borderTop: '1px solid var(--border-subtle, rgba(124, 58, 237, 0.12))',
        ...style,
      }}
      {...props}
    >
      {children}
    </div>
  ),
);
CardFooter.displayName = 'CardFooter';
