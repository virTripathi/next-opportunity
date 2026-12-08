import { isSafeHttpUrl } from '@next-opportunity/shared-types';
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
});
