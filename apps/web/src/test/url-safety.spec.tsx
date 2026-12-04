import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { LanguageProvider } from '../i18n/LanguageContext';
import { JobDetailModal } from '../components/JobDetailModal';
import { ApplicationTrackerView } from '../components/ApplicationTrackerView';
import { api } from '../api/client';

vi.mock('../api/client', () => ({
  api: {
    getApplications: vi.fn(),
    updateApplication: vi.fn(),
    deleteApplication: vi.fn(),
  },
}));

describe('Web URL sanitization (javascript:/file: prevention)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('does not render javascript: or file: links in JobDetailModal', () => {
    render(
      <LanguageProvider>
        <JobDetailModal
          isOpen
          onClose={vi.fn()}
          isSaved={false}
          onToggleSave={vi.fn()}
          onApply={vi.fn()}
          hasApplied={false}
          job={{
            id: 'job-xss',
            title: 'Staff Engineer',
            company: 'Acme',
            location: 'Remote',
            reportMarkdown: '# Strategy',
            reportWebViewUrl: 'javascript:alert(document.cookie)',
            applyUrl: 'javascript:alert(1)',
          }}
        />
      </LanguageProvider>,
    );

    const links = Array.from(document.querySelectorAll('a'));
    for (const a of links) {
      expect(a.getAttribute('href') || '').not.toMatch(/^javascript:/i);
      expect(a.getAttribute('href') || '').not.toMatch(/^file:/i);
    }
    expect(screen.queryByRole('link', { name: /workspace/i })).not.toBeInTheDocument();
  });

  it('does not render javascript: or file: external links in ApplicationTrackerView', async () => {
    vi.mocked(api.getApplications).mockResolvedValue([
      {
        id: 'app-xss',
        userId: 'u1',
        jobId: 'job-xss',
        status: 'SAVED',
        notes: 'Test',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        job: {
          id: 'job-xss',
          title: 'Malicious Job',
          company: 'EvilCo',
          location: 'Remote',
          workMode: 'remote',
          seniority: 'senior',
          canonicalUrl: 'file:///etc/passwd',
          applyUrl: 'javascript:alert(1)',
        },
      },
    ] as any);

    render(<ApplicationTrackerView />);
    expect(await screen.findByText('Malicious Job')).toBeInTheDocument();

    const links = Array.from(document.querySelectorAll('a'));
    for (const a of links) {
      expect(a.getAttribute('href') || '').not.toMatch(/^javascript:/i);
      expect(a.getAttribute('href') || '').not.toMatch(/^file:/i);
    }
    expect(screen.queryByTitle(/open original job posting/i)).not.toBeInTheDocument();
  });
});
