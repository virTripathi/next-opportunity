import type { JobRecord } from './jobs';

export type OutreachPlatform = 'linkedin' | 'x' | 'gmail';

export type OutreachTargetStatus =
  'APPLIED' | 'CONNECT_SENT' | 'CONNECTED' | 'REFERRAL_SENT' | 'REPLIED' | 'SKIPPED';

export type OutreachMatchConfidence = 'exact' | 'company_fallback' | 'needs_review';

export type OutreachPersona = 'engineer' | 'em' | 'recruiter';

export type ConnectionDegree = '1st' | '2nd' | '3rd' | 'pending' | 'unknown';

export interface SearchUrlsByPlatform {
  linkedin: Record<OutreachPersona, string>;
  x: Record<OutreachPersona, string>;
}

export interface NetworkConnectionRecord<TDate = Date | string> {
  id: string;
  userId: string;
  platform: OutreachPlatform;
  profileUrl: string;
  externalHandle: string | null;
  fullName: string;
  headline: string | null;
  company: string | null;
  lastSeenAt: TDate;
  createdAt: TDate;
  updatedAt: TDate;
}

export interface OutreachCampaignRecord<TDate = Date | string> {
  id: string;
  userId: string;
  jobApplicationId: string;
  externalJobId: string | null;
  searchUrls: SearchUrlsByPlatform;
  genericConnectDraft: string | null;
  genericXDraft: string | null;
  batchDate: string | null;
  notifiedAt: TDate | null;
  createdAt: TDate;
  updatedAt: TDate;
  job?: JobRecord<TDate>;
  targetCount?: number;
  knownConnections?: NetworkConnectionRecord<TDate>[];
}

export interface OutreachTargetRecord<TDate = Date | string> {
  id: string;
  userId: string;
  campaignId: string | null;
  jobApplicationId: string | null;
  platform: OutreachPlatform;
  profileUrl: string;
  externalHandle: string | null;
  fullName: string;
  normalizedName: string;
  headline: string | null;
  company: string | null;
  roleTitle: string | null;
  persona: OutreachPersona | null;
  email: string | null;
  status: OutreachTargetStatus;
  matchConfidence: OutreachMatchConfidence;
  connectNoteDraft: string | null;
  xOutreachDraft: string | null;
  referralDraft: string | null;
  gmailThreadId: string | null;
  lastError: string | null;
  connectSentAt: TDate | null;
  connectedAt: TDate | null;
  referralNotifiedAt: TDate | null;
  referralSentAt: TDate | null;
  repliedAt: TDate | null;
  createdAt: TDate;
  updatedAt: TDate;
  jobApplication?: {
    id: string;
    status: string;
    appliedAt: TDate | null;
    job: JobRecord<TDate>;
  } | null;
}

export interface GmailSyncStateRecord<TDate = Date | string> {
  lastMorningRunAt: TDate | null;
  lastEveningRunAt: TDate | null;
  lastMorningStatus: string | null;
  lastEveningStatus: string | null;
  lastMorningError: string | null;
  lastEveningError: string | null;
  lastSyncedEmailAt: TDate | null;
  updatedAt: TDate | null;
}

export interface OutreachQueueResponse<TDate = Date | string> {
  outreachOpenAiAllowed?: boolean;
  gmailConnected: boolean;
  gmailEmail: string | null;
  syncState: GmailSyncStateRecord<TDate> | null;
  morningCampaigns: OutreachCampaignRecord<TDate>[];
  readyForReferral: OutreachTargetRecord<TDate>[];
  needsReview: OutreachTargetRecord<TDate>[];
  targets: OutreachTargetRecord<TDate>[];
  connections: NetworkConnectionRecord<TDate>[];
}

export interface OutreachJobRunResult {
  job: 'morning' | 'evening';
  processedEmails: number;
  createdOrUpdated: number;
  notifiedCount: number;
  errors: string[];
  ranAt: string;
}

export interface ExtractedProfileData {
  platform: 'linkedin' | 'x';
  profileUrl: string;
  externalHandle?: string | null;
  fullName: string;
  headline?: string | null;
  company?: string | null;
  connectionDegree?: ConnectionDegree;
  hasConnectButton?: boolean;
  hasMessageButton?: boolean;
}

export interface ExtensionProfileDetectionResult {
  isProfilePage: boolean;
  profile: ExtractedProfileData | null;
}

export interface MatchedApplicationOption {
  jobApplicationId: string;
  jobId: string;
  company: string;
  title: string;
  canonicalUrl: string;
  externalJobId: string | null;
  appliedAt: string | null;
  campaignId: string | null;
  genericConnectDraft: string | null;
  genericXDraft: string | null;
}

export interface ResolveProfileResponse {
  target: OutreachTargetRecord | null;
  autoPromotedFromFirstDegree: boolean;
  savedAsConnection?: boolean;
  matchedApplications: MatchedApplicationOption[];
  recentApplications: MatchedApplicationOption[];
  needsDisambiguation: boolean;
  suggestedAction: 'connect_note' | 'referral_message' | 'x_dm' | 'bind_application';
  suggestedDraft: string | null;
}

export interface BindOutreachTargetRequest {
  profileUrl: string;
  platform: 'linkedin' | 'x';
  fullName: string;
  headline?: string | null;
  company?: string | null;
  externalHandle?: string | null;
  jobApplicationId?: string | null;
  persona?: OutreachPersona | null;
  status?: OutreachTargetStatus;
  connectionDegree?: ConnectionDegree;
  generateDraft?: boolean;
}

export interface UpdateOutreachTargetRequest {
  status?: OutreachTargetStatus;
  jobApplicationId?: string | null;
  connectNoteDraft?: string;
  xOutreachDraft?: string;
  referralDraft?: string;
  matchConfidence?: OutreachMatchConfidence;
}
