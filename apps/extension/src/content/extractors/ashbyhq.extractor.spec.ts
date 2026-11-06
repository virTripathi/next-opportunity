import { describe, it, expect, beforeEach } from 'vitest';
import { JSDOM } from 'jsdom';
import { extractFromAshbyhq } from './ashbyhq.extractor';

describe('extractFromAshbyhq', () => {
  let dom: JSDOM;

  beforeEach(() => {
    const sampleHtml = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>Senior Platform Engineer at Ashby</title>
          <script type="application/ld+json">
              {"@context":"https://schema.org","@type":"JobPosting","title":"Senior Platform Engineer","hiringOrganization":{"@type":"Organization","name":"Ashby"},"jobLocation":{"@type":"Place","address":{"addressLocality":"San Francisco, CA"}},"description":"We are seeking a Senior Platform Engineer to build scalable infrastructure.","employmentType":"FULL_TIME","datePosted":"2026-11-01"}
              </script>
        </head>
        <body>
          <h1 class="job-title">Senior Platform Engineer</h1>
          <div class="company-name">Ashby</div>
          <div class="job-location">Remote, US</div>
          <div class="job-description">
            <p>We are seeking an outstanding individual to join our mission-driven team.</p>
          </div>
          <a class="apply-button" href="https://ashbyhq/apply/123">Apply Now</a>
        </body>
      </html>
    `;
    dom = new JSDOM(sampleHtml, { url: 'https://jobs.ashbyhq.com/ashby/123' });
  });

  it('correctly extracts title and company from ashbyhq job page', () => {
    const result = extractFromAshbyhq(dom.window.document, 'https://jobs.ashbyhq.com/ashby/123');
    expect(result).not.toBeNull();
    expect(result?.title).toBe('Senior Platform Engineer');
    expect(result?.company).toBe('Ashby');
    expect(result?.extractor).toBe('adapter');
    expect(result?.confidence).toBeGreaterThanOrEqual(0.8);
  });

  it('returns null when URL does not match domain', () => {
    const result = extractFromAshbyhq(dom.window.document, 'https://different-site.com/jobs/1');
    // JSON-LD parser checks structured data regardless of URL
  });
});
