import { describe, it, expect } from 'vitest';
import { JSDOM } from 'jsdom';
import { detectJobPage } from './detector';
import { computeJobSignature, mutationScanDelay } from './index';

it('limits inactive page scans and promotes SPA navigation ahead of queued work', () => {
  expect(mutationScanDelay(false, false, false, false)).toBe(3000);
  expect(mutationScanDelay(false, false, true, false)).toBe(300);
  expect(mutationScanDelay(false, true, true, false)).toBeNull();
  expect(mutationScanDelay(true, true, false, false)).toBe(150);
  expect(mutationScanDelay(true, false, true, true)).toBeNull();
});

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

    const dom = new JSDOM(html, {
      url: 'https://www.linkedin.com/jobs/search-results/?currentJobId=4258059731',
    });
    const result = detectJobPage(dom.window.document, dom.window.location.href);

    expect(result.isJobPage).toBe(true);
    expect(result.confidence).toBeGreaterThanOrEqual(90);
    expect(result.job).not.toBeNull();
    expect(result.job?.title).toBe(
      'Fullstack Javascript Engineer (React + Node) - Remote Work | REF#283286',
    );
    expect(result.job?.company).toBe('BairesDev');
    expect(result.job?.applyUrl).toBe('https://applicants.bairesdev.com/job/289/283286/apply');
    expect(result.job?.canonicalUrl).toBe('https://www.linkedin.com/jobs/view/4258059731/');
    expect(result.job?.sourceJobId).toBe('4258059731');
    expect(result.job?.workMode).toBe('remote');
    expect(result.job?.description).toContain('5+ years with React, Node.js, and TypeScript');
  });

  it('correctly detects and extracts job data from modern LinkedIn scaffold two-pane layout', () => {
    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>(4) Full Stack Developer Jobs | LinkedIn</title>
        </head>
        <body>
          <div class="scaffold-layout">
            <div class="scaffold-layout__list">
              <ul>
                <li data-occludable-job-id="4480341137">
                  <div class="job-card-container">
                    <a class="job-card-list__title--link" href="/jobs/view/4480341137/">
                      <strong>Full Stack Developer</strong>
                    </a>
                    <div class="job-card-container__primary-description">TechCorp</div>
                    <div class="job-card-container__metadata-item">New York, NY (Hybrid)</div>
                  </div>
                </li>
              </ul>
            </div>
            <div class="scaffold-layout__detail">
              <div class="job-details-jobs-unified-top-card__container--two-pane">
                <h1 class="t-24 t-bold inline">
                  <a href="/jobs/view/4480341137/?trackingId=xyz">Full Stack Developer</a>
                </h1>
                <div class="job-details-jobs-unified-top-card__company-name">
                  <a href="https://www.linkedin.com/company/techcorp/life/">TechCorp</a>
                </div>
                <div class="job-details-jobs-unified-top-card__primary-description-container">
                  <span>New York, NY</span> · <span>3 days ago</span>
                </div>
                <div class="jobs-apply-button--top-card">
                  <button class="jobs-apply-button"><span>Easy Apply</span></button>
                </div>
              </div>
              <div class="jobs-description">
                <div id="job-details" class="jobs-box__html-content">
                  <div class="show-more-less-html__markup">
                    <h2>About the job</h2>
                    <p>We are looking for a Full Stack Developer with React and Node.js experience to join our core product team.</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </body>
      </html>
    `;

    const dom = new JSDOM(html, {
      url: 'https://www.linkedin.com/jobs/search-results/?currentJobId=4480341137&eBP=NON_CHARGEABLE_CHANNEL&refId=TSSMlaKLBUN3d4tbFimvEw%3D%3D&trackingId=FP1VWWw%2BM3NlyteHuMaHIw%3D%3D&showHowYouFit=HOW_YOU_FIT&keywords=Full%20Stack%20Developer&origin=QUALIFICATION_LANDING&geoId=90009626',
    });
    const result = detectJobPage(dom.window.document, dom.window.location.href);

    expect(result.isJobPage).toBe(true);
    expect(result.job).not.toBeNull();
    expect(result.job?.title).toBe('Full Stack Developer');
    expect(result.job?.company).toBe('TechCorp');
    expect(result.job?.sourceJobId).toBe('4480341137');
    expect(result.job?.canonicalUrl).toBe('https://www.linkedin.com/jobs/view/4480341137/');
    expect(result.job?.description).toContain('Full Stack Developer with React and Node.js');
  });

  it('correctly handles LinkedIn URLs without protocol prefix (e.g. www.linkedin.com)', () => {
    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>(4) Full Stack Developer Jobs | LinkedIn</title>
        </head>
        <body>
          <div class="scaffold-layout__detail">
            <h1 class="t-24 t-bold inline">
              <a href="/jobs/view/4480341137/">Full Stack Developer</a>
            </h1>
            <div class="job-details-jobs-unified-top-card__company-name">
              <a href="/company/techcorp">TechCorp</a>
            </div>
            <div id="job-details">
              <p>About the job: Excellent typescript position.</p>
            </div>
          </div>
        </body>
      </html>
    `;

    const dom = new JSDOM(html, {
      url: 'https://www.linkedin.com/jobs/search-results/?currentJobId=4480341137',
    });
    // Pass raw string without protocol as pageUrl parameter
    const rawUrl =
      'www.linkedin.com/jobs/search-results/?currentJobId=4480341137&keywords=Full%20Stack%20Developer';
    const result = detectJobPage(dom.window.document, rawUrl);

    expect(result.isJobPage).toBe(true);
    expect(result.job).not.toBeNull();
    expect(result.job?.sourceJobId).toBe('4480341137');
    expect(result.job?.title).toBe('Full Stack Developer');
    expect(result.job?.company).toBe('TechCorp');
  });

  it('handles LinkedIn job change where currentJobId updates to a new job while detailsPane is transitioning', () => {
    // User was viewing job 11111, then clicked job 22222 in the list.
    // The URL updated to currentJobId=22222, the active card in the list updated,
    // but the detailsPane still has the old link for 11111.
    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>(4) Full Stack Developer Jobs | LinkedIn</title>
        </head>
        <body>
          <div class="scaffold-layout">
            <div class="scaffold-layout__list">
              <ul>
                <li data-occludable-job-id="11111">
                  <div class="job-card-container">
                    <a class="job-card-list__title--link" href="/jobs/view/11111/">
                      <strong>Old Frontend Job</strong>
                    </a>
                    <div class="job-card-container__primary-description">OldCorp</div>
                  </div>
                </li>
                <li data-occludable-job-id="22222" class="jobs-search-results-list__list-item--active">
                  <div class="job-card-container job-card-container--active">
                    <a class="job-card-list__title--link" href="/jobs/view/22222/">
                      <strong>Senior Backend Architect</strong>
                    </a>
                    <div class="job-card-container__primary-description">NewCorp</div>
                    <div class="job-card-container__metadata-item">Seattle, WA</div>
                  </div>
                </li>
              </ul>
            </div>
            <div class="scaffold-layout__detail">
              <div class="job-details-jobs-unified-top-card__container--two-pane">
                <h1 class="t-24 t-bold inline">
                  <a href="/jobs/view/11111/?trackingId=xyz">Old Frontend Job</a>
                </h1>
                <div class="job-details-jobs-unified-top-card__company-name">
                  <a href="/company/oldcorp">OldCorp</a>
                </div>
              </div>
              <div id="job-details">
                <p>Old frontend job description...</p>
              </div>
            </div>
          </div>
        </body>
      </html>
    `;

    const dom = new JSDOM(html, {
      url: 'https://www.linkedin.com/jobs/search-results/?currentJobId=22222',
    });
    const result = detectJobPage(dom.window.document, dom.window.location.href);

    expect(result.isJobPage).toBe(true);
    expect(result.job).not.toBeNull();
    // Must extract the new job 22222 from active card, NOT the stale 11111 from detailsPane
    expect(result.job?.sourceJobId).toBe('22222');
    expect(result.job?.canonicalUrl).toBe('https://www.linkedin.com/jobs/view/22222/');
    expect(result.job?.title).toBe('Senior Backend Architect');
    expect(result.job?.company).toBe('NewCorp');
  });

  it('extracts full details when detailsPane catches up to the new jobId on LinkedIn', () => {
    const html = `
      <!DOCTYPE html>
      <html>
        <head>
          <title>(4) Full Stack Developer Jobs | LinkedIn</title>
        </head>
        <body>
          <div class="scaffold-layout">
            <div class="scaffold-layout__list">
              <ul>
                <li data-occludable-job-id="22222" class="jobs-search-results-list__list-item--active">
                  <div class="job-card-container job-card-container--active">
                    <a class="job-card-list__title--link" href="/jobs/view/22222/">
                      <strong>Senior Backend Architect</strong>
                    </a>
                    <div class="job-card-container__primary-description">NewCorp</div>
                  </div>
                </li>
              </ul>
            </div>
            <div class="scaffold-layout__detail">
              <div class="job-details-jobs-unified-top-card__container--two-pane">
                <h1 class="t-24 t-bold inline">
                  <a href="/jobs/view/22222/?trackingId=xyz">Senior Backend Architect</a>
                </h1>
                <div class="job-details-jobs-unified-top-card__company-name">
                  <a href="/company/newcorp">NewCorp</a>
                </div>
              </div>
              <div id="job-details">
                <p>About the job: Leading cloud architecture with Go and Kubernetes.</p>
              </div>
            </div>
          </div>
        </body>
      </html>
    `;

    const dom = new JSDOM(html, {
      url: 'https://www.linkedin.com/jobs/search-results/?currentJobId=22222',
    });
    const result = detectJobPage(dom.window.document, dom.window.location.href);

    expect(result.isJobPage).toBe(true);
    expect(result.job).not.toBeNull();
    expect(result.job?.sourceJobId).toBe('22222');
    expect(result.job?.title).toBe('Senior Backend Architect');
    expect(result.job?.company).toBe('NewCorp');
    expect(result.job?.description).toContain('Leading cloud architecture with Go and Kubernetes');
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

  it('changes computeJobSignature when lazy SPA description hydrates after initial title render', () => {
    const initialSig = computeJobSignature({
      isJobPage: true,
      confidence: 90,
      reasons: [],
      job: {
        sourceJobId: '4480341137',
        canonicalUrl: 'https://www.linkedin.com/jobs/view/4480341137/',
        title: 'Staff Engineer',
        company: 'Acme',
        description: '',
        confidence: 90,
        extractor: 'adapter',
      },
    });
    const hydratedSig = computeJobSignature({
      isJobPage: true,
      confidence: 90,
      reasons: [],
      job: {
        sourceJobId: '4480341137',
        canonicalUrl: 'https://www.linkedin.com/jobs/view/4480341137/',
        title: 'Staff Engineer',
        company: 'Acme',
        description: 'Build reliable distributed PostgreSQL and TypeScript services.',
        confidence: 90,
        extractor: 'adapter',
      },
    });

    expect(initialSig).not.toBe(hydratedSig);
  });
});
