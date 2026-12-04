export interface GmailMessagePayload {
  id: string;
  threadId: string;
  subject: string;
  from: string;
  to: string;
  receivedAt: Date;
  snippet: string;
  textBody: string;
  links: string[];
  labelIds: string[];
}

export interface ParsedApplicationEmail {
  category: 'application_confirmation' | 'rejection' | 'other';
  company: string | null;
  roleTitle: string | null;
  externalJobId: string | null;
  jobUrl: string | null;
}

export interface ParsedLinkedInEvent {
  kind: 'acceptance' | 'reply' | 'other';
  fullName: string | null;
  company: string | null;
  headline: string | null;
  profileUrl: string | null;
}
