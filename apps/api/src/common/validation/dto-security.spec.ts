import {
  ByokCredentialsSchema,
  formatDimensionScore,
  formatScoreLabel,
  formatScoreOutOfTen,
  getDimensionScoreTier,
  getScoreTier,
  isSafeHttpUrl,
} from '@runglane/shared-types';
import { ExtensionIngestSchema } from '../../jobs/dto/extension-ingest.dto';
import { JobFeedbackSchema, MissedJobSchema } from '../../jobs/dto/job-feedback.dto';
import {
  BindOutreachTargetSchema,
  ResolveProfileQuerySchema,
} from '../../outreach/dto/outreach.dto';
import {
  LinkDriveDocumentSchema,
  ParsePreviewBodySchema,
  CreateDocumentSchema,
} from '../../documents/dto/documents.dto';
import { CreateExperienceSchema } from '../../profile/dto/profile.dto';
import { SyncFromCvSchema } from '../../autofill/dto/autofill-profile.dto';

describe('Shared URL & DTO Security Validation', () => {
  it('exports isSafeHttpUrl helper that permits only http/https URLs', () => {
    expect(typeof isSafeHttpUrl).toBe('function');
    expect(isSafeHttpUrl('https://example.com/jobs/1')).toBe(true);
    expect(isSafeHttpUrl('http://localhost:3000/docs')).toBe(true);
    expect(isSafeHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeHttpUrl('data:text/html,<script>alert(1)</script>')).toBe(false);
    expect(isSafeHttpUrl('file:///etc/passwd')).toBe(false);
    expect(isSafeHttpUrl('/relative/path')).toBe(false);
    expect(isSafeHttpUrl(null)).toBe(false);
  });

  it('rejects javascript:/data:/file: URLs in ExtensionIngestSchema', () => {
    expect(() =>
      ExtensionIngestSchema.parse({
        canonicalUrl: 'javascript:alert(1)',
        title: 'Engineer',
        company: 'Acme',
      }),
    ).toThrow();

    expect(() =>
      ExtensionIngestSchema.parse({
        canonicalUrl: 'https://acme.com/jobs/1',
        applyUrl: 'data:text/html,<script>alert(1)</script>',
        title: 'Engineer',
        company: 'Acme',
      }),
    ).toThrow();
  });

  it('rejects non-HTTP URLs and oversized domSnapshot/metadata in MissedJobSchema and JobFeedbackSchema', () => {
    expect(() =>
      MissedJobSchema.parse({
        url: 'javascript:alert(1)',
      }),
    ).toThrow();

    expect(() =>
      MissedJobSchema.parse({
        url: 'https://careers.acme.com/1',
        domSnapshot: 'x'.repeat(250_001),
      }),
    ).toThrow();

    expect(() =>
      MissedJobSchema.parse({
        url: 'https://careers.acme.com/1',
        metadata: { blob: 'x'.repeat(20_000) },
      }),
    ).toThrow();

    expect(() =>
      JobFeedbackSchema.parse({
        jobId: 'job-1',
        feedback: 'too low',
        pageMarkdown: '# job',
        domSnapshot: 'x'.repeat(250_001),
      }),
    ).toThrow();
  });

  it('rejects non-HTTP profileUrl in outreach DTO schemas', () => {
    expect(() =>
      ResolveProfileQuerySchema.parse({
        profileUrl: 'javascript:alert(1)',
      }),
    ).toThrow();

    expect(() =>
      BindOutreachTargetSchema.parse({
        profileUrl: 'file:///Users/test',
        platform: 'linkedin',
        fullName: 'Jane Doe',
      }),
    ).toThrow();
  });

  it('rejects invalid driveFileId traversal and unsafe webViewLink in LinkDriveDocumentSchema', () => {
    expect(() =>
      LinkDriveDocumentSchema.parse({
        title: 'CV',
        driveFileId: '../../etc/passwd',
        driveFileName: 'cv.pdf',
      }),
    ).toThrow();

    expect(() =>
      LinkDriveDocumentSchema.parse({
        title: 'CV',
        driveFileId: '1A2b3C4d_valid-ID',
        driveFileName: 'cv.pdf',
        webViewLink: 'javascript:alert(1)',
      }),
    ).toThrow();
  });

  it('enforces UUID format on SyncFromCvSchema and max length on ParsePreviewBodySchema', () => {
    expect(() => SyncFromCvSchema.parse({})).not.toThrow();
    expect(() =>
      SyncFromCvSchema.parse({ documentId: '550e8400-e29b-41d4-a716-446655440000' }),
    ).not.toThrow();
    expect(() => SyncFromCvSchema.parse({ documentId: 'not-a-uuid' })).toThrow();
    expect(() => SyncFromCvSchema.parse({ documentId: 123 })).toThrow();

    expect(() => ParsePreviewBodySchema.parse({ text: 'Resume content' })).not.toThrow();
    expect(() => ParsePreviewBodySchema.parse({ text: 'x'.repeat(200_001) })).toThrow();
  });

  it('rejects javascript:/file: projectUrl in CreateExperienceSchema and CRLF mimeType injection in CreateDocumentSchema', () => {
    expect(() =>
      CreateExperienceSchema.parse({
        title: 'Project',
        projectUrl: 'javascript:alert(1)',
      }),
    ).toThrow();

    expect(() =>
      CreateExperienceSchema.parse({
        title: 'Project',
        projectUrl: 'https://github.com/acme/repo',
      }),
    ).not.toThrow();

    expect(() =>
      CreateDocumentSchema.parse({
        title: 'Resume',
        content: '# Hello',
        mimeType: 'text/markdown\r\nX-Injected: bad',
      }),
    ).toThrow();

    expect(() =>
      ExtensionIngestSchema.parse({
        canonicalUrl: 'https://acme.com/jobs/1',
        title: 'Engineer',
        company: 'Acme',
        postedAt: 'not-a-valid-date',
      }),
    ).toThrow();

    expect(() =>
      ExtensionIngestSchema.parse({
        canonicalUrl: 'https://acme.com/jobs/1',
        title: 'Engineer',
        company: 'Acme',
        postedAt: '2026-10-25T12:00:00Z',
      }),
    ).not.toThrow();
  });

  it('rejects custom baseUrl for hosted cloud BYOK providers while permitting it for ollama', () => {
    expect(() =>
      ByokCredentialsSchema.parse({
        provider: 'gemini',
        apiKey: 'AIzaTestKey123456',
        baseUrl: 'https://evil.example.com',
      }),
    ).toThrow(/ollama/i);

    expect(() =>
      ByokCredentialsSchema.parse({
        provider: 'openai',
        apiKey: 'sk-test-123456',
        baseUrl: 'http://127.0.0.1:8080',
      }),
    ).toThrow(/ollama/i);

    expect(() =>
      ByokCredentialsSchema.parse({
        provider: 'ollama',
        apiKey: '',
        baseUrl: 'http://127.0.0.1:11434',
      }),
    ).not.toThrow();
  });

  it('formats unified /10 match and dimension scores with consistent tier cutoffs', () => {
    expect(formatScoreOutOfTen(0.88)).toBe('8.8');
    expect(formatScoreOutOfTen(1.5)).toBe('10.0');
    expect(formatScoreOutOfTen(-0.2)).toBe('0.0');
    expect(formatScoreLabel(0.72)).toBe('7.2 / 10');
    expect(formatDimensionScore(7.5)).toBe('7.5/10');
    expect(getScoreTier(0.8)).toBe('high');
    expect(getScoreTier(0.6)).toBe('medium');
    expect(getScoreTier(0.59)).toBe('low');
    expect(getDimensionScoreTier(8.0)).toBe('high');
    expect(getDimensionScoreTier(6.0)).toBe('medium');
    expect(getDimensionScoreTier(5.9)).toBe('low');
  });
});
