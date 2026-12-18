import React, { useId } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '../ui/card';

interface CollapsibleSectionCardProps {
  title: string;
  isOpen: boolean;
  onToggle: () => void;
  headerBadge?: React.ReactNode;
  headerActions?: React.ReactNode;
  children: React.ReactNode;
}

/**
 * Independently collapsible section card with sibling header actions
 * to avoid nested interactive controls and accidental toggles.
 */
export const CollapsibleSectionCard: React.FC<CollapsibleSectionCardProps> = ({
  title,
  isOpen,
  onToggle,
  headerBadge,
  headerActions,
  children,
}) => {
  const contentId = useId();

  return (
    <Card>
      <CardHeader
        style={{
          display: 'flex',
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          flexWrap: 'wrap',
          padding: isOpen ? '1.15rem 1.5rem 0.9rem' : '1rem 1.5rem',
        }}
      >
        <button
          type="button"
          aria-expanded={isOpen}
          aria-controls={contentId}
          onClick={onToggle}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            flexWrap: 'wrap',
            background: 'none',
            border: 'none',
            padding: 0,
            margin: 0,
            cursor: 'pointer',
            textAlign: 'left',
            color: 'var(--text-main)',
          }}
        >
          {isOpen ? (
            <ChevronDown size={17} style={{ color: 'var(--text-dim)', flexShrink: 0 }} />
          ) : (
            <ChevronRight size={17} style={{ color: 'var(--text-dim)', flexShrink: 0 }} />
          )}
          <CardTitle as="h2">{title}</CardTitle>
          {headerBadge}
        </button>

        {headerActions && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>{headerActions}</div>
        )}
      </CardHeader>

      {isOpen && <CardContent id={contentId}>{children}</CardContent>}
    </Card>
  );
};
