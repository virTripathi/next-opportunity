import { JobPdfExportService, buildSafePdfFilename } from './job-pdf-export.service';

describe('JobPdfExportService', () => {
  const service = new JobPdfExportService();

  it('renders a valid PDF buffer for a cover letter', async () => {
    const buffer = await service.renderCoverLetterPdf(
      {
        jobId: 'job-1',
        language: 'en',
        subjectLine: 'Application for Test Systems Engineer',
        contentMarkdown:
          'Ada Lovelace\nada@example.com\n\nDear jember GmbH Hiring Team,\n\nI bring 5 years of driver and test framework development.\n\nSincerely,\nAda Lovelace',
        groundedHighlights: ['Drivers', 'GIT'],
        provider: 'gemini',
        model: 'gemini-2.0-flash',
        cached: false,
      },
      { name: 'Ada Lovelace', contactLine: 'ada@example.com | Munich, DE' },
      { title: 'Test Systems Engineer', company: 'jember GmbH' },
    );

    expect(Buffer.isBuffer(buffer)).toBe(true);
    expect(buffer.length).toBeGreaterThan(500);
    expect(buffer.subarray(0, 5).toString('ascii')).toBe('%PDF-');
  });

  it('renders a valid PDF buffer for a tailored resume', async () => {
    const buffer = await service.renderTailoredResumePdf({
      jobId: 'job-1',
      language: 'en',
      candidateName: 'Ada Lovelace',
      contactLine: 'ada@example.com | github.com/ada',
      targetTitle: 'Test Systems Engineer',
      professionalSummary: 'Experienced engineer — driver & test tooling specialist.',
      highlightedSkills: ['C++', 'Python', 'GIT'],
      tailoredExperiences: [
        {
          title: 'Senior Test Engineer',
          company: 'AeroTest',
          period: 'Jan 2022 - Present',
          location: 'Munich',
          bullets: ['Designed automated test runners.', 'Led code reviews across 4 teams.'],
        },
      ],
      education: ['M.Sc. Computer Science | TU Munich'],
      certifications: ['ISTQB Certified Tester'],
      gapsNotClaimed: ['NI LabVIEW'],
      contentMarkdown: '# Ada Lovelace',
      provider: 'ollama',
      model: 'llama3.2',
      cached: false,
    });

    expect(Buffer.isBuffer(buffer)).toBe(true);
    expect(buffer.length).toBeGreaterThan(500);
    expect(buffer.subarray(0, 5).toString('ascii')).toBe('%PDF-');
  });

  it('builds sanitized PDF filenames', () => {
    expect(buildSafePdfFilename('cover-letter', 'jember GmbH', 'Software Engineer (m/w/d)')).toBe(
      'cover-letter-jember-gmbh-software-engineer-m-w-d.pdf',
    );
  });
});
