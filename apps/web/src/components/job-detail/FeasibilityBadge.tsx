import React from 'react';
import { ShieldCheck } from 'lucide-react';
import type { SponsorshipAssessment } from '@runglane/shared-types';
import { Badge } from '../ui/badge';

interface FeasibilityBadgeProps {
  sponsorship: SponsorshipAssessment;
  style?: React.CSSProperties;
}

const ELIGIBLE_SPONSORSHIP_STATUSES = new Set<SponsorshipAssessment['status']>([
  'verified_active',
  'verified_historical',
  'jd_confirmed',
]);

/**
 * Renders a visa sponsorship badge only when sponsorship eligibility is confirmed.
 */
export const FeasibilityBadge: React.FC<FeasibilityBadgeProps> = ({ sponsorship, style }) => {
  if (!ELIGIBLE_SPONSORSHIP_STATUSES.has(sponsorship.status)) {
    return null;
  }

  return (
    <Badge variant="green" title={sponsorship.detail} style={{ fontSize: '0.72rem', ...style }}>
      <ShieldCheck size={12} />
      <span>{sponsorship.badgeLabel}</span>
    </Badge>
  );
};
