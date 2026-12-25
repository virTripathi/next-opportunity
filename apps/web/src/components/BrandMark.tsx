import React from 'react';

interface BrandMarkProps {
  size?: number;
  showWordmark?: boolean;
  wordmarkSize?: string;
  wordmarkColor?: string;
  centered?: boolean;
}

/**
 * Shared runglane brand mark (Concept C: climbing bars) and wordmark lockup.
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
        aria-label={showWordmark ? undefined : 'runglane'}
        role={showWordmark ? undefined : 'img'}
      >
        <rect
          x="4"
          y="21.5"
          width="15"
          height="5"
          rx="2.5"
          fill="var(--accent-primary, #6366f1)"
          opacity="0.65"
        />
        <rect
          x="8.5"
          y="13.5"
          width="15"
          height="5"
          rx="2.5"
          fill="var(--accent-primary, #6366f1)"
        />
        <rect
          x="13"
          y="5.5"
          width="15"
          height="5"
          rx="2.5"
          fill="var(--accent-secondary, #0d9488)"
        />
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
          runglane
        </span>
      )}
    </span>
  );
};
