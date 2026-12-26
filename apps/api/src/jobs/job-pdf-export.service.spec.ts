import { execFileSync } from 'node:child_process';
import { JobPdfExportService, buildSafePdfFilename } from './job-pdf-export.service';

function parsePdfRoundTrip(buffer: Buffer): {
  text: string;
  links: Array<{ url?: string; text?: string }>;
} {
  // Run pdf-parse in a native Node process because pdfjs-dist requires dynamic import outside Jest's CJS VM.
  const script = `
    const { PDFParse } = require('pdf-parse');
    const chunks = [];
    process.stdin.on('data', (c) => chunks.push(c));
    process.stdin.on('end', async () => {
      const parser = new PDFParse({ data: Buffer.concat(chunks) });
      try {
        const textResult = await parser.getText();
        const info = await parser.getInfo({ parsePageInfo: true });
        const links = (info?.pages ?? []).flatMap((p) => p.links ?? []);
        process.stdout.write(JSON.stringify({ text: textResult?.text ?? '', links }));
      } finally {
        if (typeof parser.destroy === 'function') await parser.destroy().catch(() => undefined);
      }
    });
  `;
  const raw = execFileSync(process.execPath, ['-e', script], {
    input: buffer,
    encoding: 'utf8',
    cwd: process.cwd(),
  });
  return JSON.parse(raw);
}

describe('JobPdfExportService', () => {
  const service = new JobPdfExportService();

  it('renders a valid cover letter PDF without duplicated subject title/name/company', async () => {
    const buffer = await service.renderCoverLetterPdf(
      {
        jobId: 'job-1',
        language: 'en',
        subjectLine: 'Application for Full Stack Engineer (AI-Native) - Virat Tripathi',
        contentMarkdown:
          'Virat Tripathi\nvirat@example.com | New Delhi, IN\n\nDear Spark Eighteen Hiring Team,\n\nI bring production Node.js/NestJS and AI-native engineering workflow experience.\n\nSincerely,\nVirat Tripathi',
        groundedHighlights: ['NestJS', 'AI workflows'],
        provider: 'gemini',
        model: 'gemini-2.5-flash',
        cached: false,
      },
      {
        name: 'Virat Tripathi',
        contactLine: 'virat@example.com | New Delhi, IN | https://github.com/virTripathi',
      },
      { title: 'Full Stack Engineer (AI-Native)', company: 'Spark Eighteen' },
    );

    expect(Buffer.isBuffer(buffer)).toBe(true);
    expect(buffer.length).toBeGreaterThan(500);
    expect(buffer.subarray(0, 5).toString('ascii')).toBe('%PDF-');

    const { text, links } = parsePdfRoundTrip(buffer);
    expect(text).toContain('Re: Application for Full Stack Engineer (AI-Native) (Spark Eighteen)');
    expect(text).not.toContain('Virat Tripathi - Full Stack Engineer');
    expect(links.some((l) => l.url === 'https://github.com/virTripathi')).toBe(true);
    expect(links.some((l) => l.url === 'mailto:virat@example.com')).toBe(true);
  });

  it('renders a valid ATS-parseable tailored resume PDF preserving currencies, projects, open source, languages, and links', async () => {
    const buffer = await service.renderTailoredResumePdf({
      jobId: 'job-1',
      language: 'en',
      candidateName: 'Ada Lovelace',
      contactLine: 'ada@example.com | Munich, DE | https://github.com/ada',
      targetTitle: 'Test Systems Engineer',
      professionalSummary: 'Experienced engineer — driver & test tooling specialist.',
      highlightedSkills: ['C++', 'Python', 'GIT'],
      tailoredExperiences: [
        {
          title: 'Senior Test Engineer',
          company: 'AeroTest',
          period: 'Jan 2022 - Present',
          location: 'Munich',
          bullets: [
            'Supported monthly credit limits up to €100,000 across 5,000+ accounts.',
            'Saved ₹25 LPA in operational tooling costs across 4 teams.',
          ],
        },
      ],
      openSource: [
        {
          name: 'TabularisDB',
          techStack: 'TypeScript, SQL',
          url: 'https://github.com/ada/tabularisdb',
          bullets: ['Added SQL-cell execution status indicators (PR #1520).'],
        },
      ],
      projects: [
        {
          name: 'OpenSourced',
          techStack: 'NestJS, React, MCP',
          url: 'https://github.com/ada/opensourced',
          bullets: ['Built an agentic codebase onboarding pipeline.'],
        },
      ],
      education: ['M.Sc. Computer Science | TU Munich'],
      certifications: ['ISTQB Certified Tester'],
      languages: ['English (Fluent)', 'German (Intermediate)'],
      gapsNotClaimed: ['NI LabVIEW'],
      contentMarkdown: '# Ada Lovelace',
      provider: 'ollama',
      model: 'llama3.2',
      cached: false,
    });

    expect(Buffer.isBuffer(buffer)).toBe(true);
    expect(buffer.length).toBeGreaterThan(500);
    expect(buffer.subarray(0, 5).toString('ascii')).toBe('%PDF-');

    const { text, links } = parsePdfRoundTrip(buffer);
    expect(text).toContain('EUR 100,000');
    expect(text).toContain('INR 25 LPA');
    expect(text).toContain('OPEN-SOURCE CONTRIBUTIONS');
    expect(text).toContain('TabularisDB');
    expect(text).toContain('PROJECTS');
    expect(text).toContain('OpenSourced');
    expect(text).toContain('LANGUAGES');
    expect(text).toContain('English (Fluent)');
    expect(links.some((l) => l.url === 'https://github.com/ada')).toBe(true);
    expect(links.some((l) => l.url === 'https://github.com/ada/opensourced')).toBe(true);
  });

  it('builds sanitized PDF filenames', () => {
    expect(buildSafePdfFilename('cover-letter', 'jember GmbH', 'Software Engineer (m/w/d)')).toBe(
      'cover-letter-jember-gmbh-software-engineer-m-w-d.pdf',
    );
  });
});
