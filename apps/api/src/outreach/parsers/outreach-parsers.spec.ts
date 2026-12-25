import { ConfigService } from '@nestjs/config';
import { ApplicationEmailParser } from './application-email.parser';
import { LinkedInEmailParser } from './linkedin-email.parser';
import { GmailMessagePayload } from '../contracts/gmail-parser.interface';

function makeMsg(overrides: Partial<GmailMessagePayload>): GmailMessagePayload {
  return {
    id: 'msg-1',
    threadId: 'thr-1',
    subject: '',
    from: '',
    to: 'candidate@gmail.com',
    receivedAt: new Date('2026-11-29T10:00:00Z'),
    snippet: '',
    textBody: '',
    links: [],
    labelIds: ['INBOX'],
    ...overrides,
  };
}

describe('Outreach Gmail Parsers', () => {
  const mockConfig = {
    get: jest.fn((key: string) => (key === 'RANKING_PROVIDER' ? 'baseline' : undefined)),
  } as unknown as ConfigService<any, true>;

  describe('ApplicationEmailParser (deterministic baseline)', () => {
    const parser = new ApplicationEmailParser(mockConfig);

    it('extracts company, role, and job ID from confirmation email', async () => {
      const result = await parser.parse(
        makeMsg({
          from: 'Stripe Recruiting <no-reply@stripe.com>',
          subject: 'Thank you for applying to Backend Engineer at Stripe',
          textBody:
            'We received your application for Backend Engineer at Stripe. Requisition ID: REQ-4821.',
          links: ['https://boards.greenhouse.io/stripe/jobs/4821'],
        }),
      );

      expect(result.category).toBe('application_confirmation');
      expect(result.company).toBe('Stripe');
      expect(result.roleTitle).toBe('Backend Engineer');
      expect(result.externalJobId).toBe('REQ-4821');
      expect(result.jobUrl).toBe('https://boards.greenhouse.io/stripe/jobs/4821');
    });

    it('classifies rejection emails accurately', async () => {
      const result = await parser.parse(
        makeMsg({
          from: 'Acme Talent <talent@acme.io>',
          subject: 'Update on your application for Staff Engineer at Acme',
          textBody:
            'Unfortunately, we have decided to move forward with other candidates at this time.',
        }),
      );

      expect(result.category).toBe('rejection');
      expect(result.company).toBe('Acme');
      expect(result.roleTitle).toBe('Staff Engineer');
    });

    it('ignores unrelated emails', async () => {
      const result = await parser.parse(
        makeMsg({
          from: 'newsletter@techweekly.dev',
          subject: 'Top TypeScript releases this week',
          textBody: 'Here are the highlights from this week.',
        }),
      );

      expect(result.category).toBe('other');
    });
  });

  describe('LinkedInEmailParser', () => {
    const parser = new LinkedInEmailParser(mockConfig);

    it('extracts fullName, company, headline, and profileUrl from acceptance email', async () => {
      const result = await parser.parse(
        makeMsg({
          from: 'LinkedIn <invitations@linkedin.com>',
          subject: 'Manish Sharma accepted your invitation',
          textBody: [
            'Manish Sharma accepted your invitation',
            'Manish Sharma',
            'Software Engineer at Stripe',
            'View profile',
          ].join('\n'),
          links: ['https://www.linkedin.com/comm/in/manish-sharma-dev?trk=eml'],
        }),
      );

      expect(result.kind).toBe('acceptance');
      expect(result.fullName).toBe('Manish Sharma');
      expect(result.company).toBe('Stripe');
      expect(result.headline).toBe('Software Engineer at Stripe');
    });

    it('detects direct LinkedIn profile URLs inside tracking redirect params', async () => {
      const result = await parser.parse(
        makeMsg({
          from: 'invitations@linkedin.com',
          subject: 'Jane Doe accepted your invitation',
          textBody: 'Jane Doe\nEngineering Manager at Vercel',
          links: [
            'https://www.linkedin.com/comm/redirect?url=https%3A%2F%2Fwww.linkedin.com%2Fin%2Fjane-doe-123',
          ],
        }),
      );

      expect(result.kind).toBe('acceptance');
      expect(result.profileUrl).toBe('https://www.linkedin.com/in/jane-doe-123');
      expect(result.company).toBe('Vercel');
    });

    it('detects LinkedIn message reply notifications', async () => {
      const result = await parser.parse(
        makeMsg({
          from: 'messaging-digest-noreply@linkedin.com',
          subject: 'Manish Sharma sent you a message',
          textBody: 'Hi! Happy to refer you.',
          links: ['https://www.linkedin.com/in/manish-sharma-dev'],
        }),
      );

      expect(result.kind).toBe('reply');
      expect(result.fullName).toBe('Manish Sharma');
      expect(result.profileUrl).toBe('https://www.linkedin.com/in/manish-sharma-dev');
    });
  });

  it('does not misclassify application confirmations mentioning "Unfortunately" for scheduling/delay as rejections', async () => {
    const parser = new ApplicationEmailParser(mockConfig);
    const result = await parser.parse(
      makeMsg({
        from: 'Stripe Recruiting <no-reply@stripe.com>',
        subject: 'Thank you for applying to Backend Engineer at Stripe',
        textBody:
          'We received your application for Backend Engineer at Stripe. Unfortunately, due to holiday volume responses may take slightly longer than usual.',
      }),
    );

    expect(result.category).toBe('application_confirmation');
    expect(result.company).toBe('Stripe');
  });

  it('skips LLM calls for clearly matched confirmations and unrelated newsletters, invoking LLM only for ambiguous job emails', async () => {
    const geminiConfig = {
      get: jest.fn((key: string) => (key === 'RANKING_PROVIDER' ? 'gemini' : undefined)),
    } as unknown as ConfigService<any, true>;
    const mockHarness = {
      providerName: 'gemini',
      modelName: 'gemini-3.5-flash-lite',
      generateStructured: jest.fn().mockResolvedValue({
        category: 'application_confirmation',
        company: 'Linear',
        roleTitle: 'Frontend Engineer',
        externalJobId: null,
        jobUrl: null,
      }),
    } as any;
    const parser = new ApplicationEmailParser(geminiConfig, mockHarness);

    // Newsletter -> 0 LLM calls
    const newsletter = await parser.parse(
      makeMsg({
        from: 'newsletter@techweekly.dev',
        subject: 'Top TypeScript releases this week',
        textBody: 'Weekly digest.',
      }),
    );
    expect(newsletter.category).toBe('other');

    // Clear confirmation -> 0 LLM calls
    const clear = await parser.parse(
      makeMsg({
        from: 'Stripe Recruiting <no-reply@stripe.com>',
        subject: 'Thank you for applying to Backend Engineer at Stripe',
        textBody: 'We received your application for Backend Engineer at Stripe.',
      }),
    );
    expect(clear.category).toBe('application_confirmation');
    expect(mockHarness.generateStructured).not.toHaveBeenCalled();

    // Ambiguous job-related email -> invokes LLM
    const ambiguous = await parser.parse(
      makeMsg({
        from: 'no-reply@ashbyhq.com',
        subject: 'Thanks from Linear',
        textBody: 'Your submission has been logged by our hiring team.',
      }),
    );
    expect(ambiguous.company).toBe('Linear');
    expect(mockHarness.generateStructured).toHaveBeenCalledTimes(1);
  });
});
