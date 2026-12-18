import React from 'react';

interface BrandMarkProps {
  size?: number;
  showWordmark?: boolean;
  wordmarkSize?: string;
  wordmarkColor?: string;
  centered?: boolean;
}

/**
 * Shared nextop brand mark (Option D: stepped "N" + beacon) and wordmark lockup.
 */
export const BrandMark: React.FC<BrandMarkProps> = ({
  size = 24,
  showWordmark = true,
  wordmarkSize = '1.1rem',
  wordmarkColor = 'var(--text-main)',
  centered = false,
}) => {
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: centered ? 'center' : 'flex-start',
        gap: Math.max(6, Math.round(size * 0.3)),
      }}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden={showWordmark ? 'true' : undefined}
        aria-label={showWordmark ? undefined : 'nextop'}
        role={showWordmark ? undefined : 'img'}
      >
        <path
          d="M 6.5 26 V 9.5 L 25.5 26 V 14"
          stroke="var(--accent-primary, #6366f1)"
          strokeWidth="5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="25.5" cy="6" r="3.3" fill="var(--accent-secondary, #0d9488)" />
      </svg>
      {showWordmark && (
        <span
          style={{
            fontFamily: "'Outfit', sans-serif",
            fontWeight: 700,
            fontSize: wordmarkSize,
            letterSpacing: '-0.03em',
            lineHeight: 1,
            color: wordmarkColor,
          }}
        >
          nextop
        </span>
      )}
    </span>
  );
};
