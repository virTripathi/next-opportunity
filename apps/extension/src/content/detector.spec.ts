import { describe, it, expect } from 'vitest';
import { JSDOM } from 'jsdom';
import { detectJobPage } from './detector';

describe('detectJobPage & Extractors', () => {
  it('correctly detects and extracts job data from LinkedIn SDUI search split-view', () => {
    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>Fullstack Javascript Engineer (React + Node) - Remote Work | REF#283286 | BairesDev | LinkedIn</title>
          <title>Feed | LinkedIn</title>
        </head>
        <body>
          <div data-sdui-screen="com.linkedin.sdui.flagshipnav.jobs.SemanticJobDetails">
            <div>
              <a href="https://www.linkedin.com/company/bairesdev/life/">
                <div aria-label="Company, BairesDev.">
                  <p>BairesDev</p>
                </div>
              </a>
              <p>
                <a href="https://www.linkedin.com/jobs/view/4258059731/?trackingId=abc">
                  Fullstack Javascript Engineer (React + Node) - Remote Work | REF#283286
                </a>
              </p>
              <p>
                <span class="l4jgeo">New Delhi, Delhi, India</span> · 1 year ago · Over 100 people clicked apply
              </p>
              <a href="https://www.linkedin.com/safety/go/?url=https%3A%2F%2Fapplicants.bairesdev.com%2Fjob%2F289%2F283286%2Fapply%3Futm_source%3Dlinkedin&amp;urlhash=zlbK" aria-label="Apply on company website">
                Apply
              </a>
            </div>
            <div>
              <h2>About the job</h2>
              <p>We are looking for a Fullstack Javascript Engineer (React + Node) to join our client team. Requirements include 5+ years with React, Node.js, and TypeScript.</p>
            </div>
          </div>
        </body>
      </html>
    `;

    const dom = new JSDOM(html, { url: 'https://www.linkedin.com/jobs/search-results/?currentJobId=4258059731' });
    const result = detectJobPage(dom.window.document, dom.window.location.href);

    expect(result.isJobPage).toBe(true);
    expect(result.confidence).toBeGreaterThanOrEqual(90);
    expect(result.job).not.toBeNull();
    expect(result.job?.title).toBe('Fullstack Javascript Engineer (React + Node) - Remote Work | REF#283286');
    expect(result.job?.company).toBe('BairesDev');
    expect(result.job?.applyUrl).toBe('https://applicants.bairesdev.com/job/289/283286/apply');
    expect(result.job?.canonicalUrl).toBe('https://www.linkedin.com/jobs/view/4258059731/');
    expect(result.job?.sourceJobId).toBe('4258059731');
    expect(result.job?.workMode).toBe('remote');
    expect(result.job?.description).toContain('5+ years with React, Node.js, and TypeScript');
  });

  it('correctly detects Schema.org JSON-LD job postings', () => {
    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <script type="application/ld+json">
            {
              "@context": "https://schema.org",
              "@type": "JobPosting",
              "title": "Senior Backend Engineer",
              "hiringOrganization": {
                "@type": "Organization",
                "name": "Stripe"
              },
              "description": "Build high-reliability financial infrastructure.",
              "jobLocationType": "TELECOMMUTE"
            }
          </script>
        </head>
        <body>
          <h1>Senior Backend Engineer</h1>
          <a href="https://stripe.com/apply/123">Apply Now</a>
        </body>
      </html>
    `;

    const dom = new JSDOM(html, { url: 'https://stripe.com/jobs/123' });
    const result = detectJobPage(dom.window.document, dom.window.location.href);

    expect(result.isJobPage).toBe(true);
    expect(result.job?.title).toBe('Senior Backend Engineer');
    expect(result.job?.company).toBe('Stripe');
    expect(result.job?.workMode).toBe('remote');
    expect(result.job?.extractor).toBe('json-ld');
  });

  it('rejects general search listing pages without an active job view', () => {
    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>Search Jobs | WorkBoard</title>
        </head>
        <body>
          <input type="search" placeholder="Search for jobs..." />
          <div class="job-card">Job 1</div>
          <div class="job-card">Job 2</div>
          <div class="job-card">Job 3</div>
          <div class="job-card">Job 4</div>
          <div class="job-card">Job 5</div>
        </body>
      </html>
    `;

    const dom = new JSDOM(html, { url: 'https://example.com/jobs/search?q=developer' });
    const result = detectJobPage(dom.window.document, dom.window.location.href);

    expect(result.isJobPage).toBe(false);
    expect(result.job).toBeNull();
  });
});
