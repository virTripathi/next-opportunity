import React from 'react';
import { ShieldAlert, ShieldCheck, ShieldQuestion } from 'lucide-react';
import type { SponsorshipAssessment } from '@runglane/shared-types';
import { Badge, type BadgeProps } from '../ui/badge';

interface FeasibilityBadgeProps {
  sponsorship: SponsorshipAssessment;
  style?: React.CSSProperties;
}

/**
 * Renders neutral or verified visa sponsorship provenance badge for a job analysis.
 */
export const FeasibilityBadge: React.FC<FeasibilityBadgeProps> = ({ sponsorship, style }) => {
  let variant: BadgeProps['variant'] = 'subtle';
  let Icon = ShieldQuestion;

  if (
    sponsorship.status === 'verified_active' ||
    sponsorship.status === 'verified_historical' ||
    sponsorship.status === 'jd_confirmed'
  ) {
    variant = 'green';
    Icon = ShieldCheck;
  } else if (
    sponsorship.status === 'explicit_no_sponsorship' ||
    sponsorship.status === 'sanctioned'
  ) {
    variant = 'red';
    Icon = ShieldAlert;
  }

  return (
    <Badge variant={variant} title={sponsorship.detail} style={{ fontSize: '0.72rem', ...style }}>
      <Icon size={12} />
      <span>{sponsorship.badgeLabel}</span>
    </Badge>
  );
};
