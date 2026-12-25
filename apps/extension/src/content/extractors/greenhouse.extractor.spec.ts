import { describe, expect, it } from 'vitest';
import { JSDOM } from 'jsdom';
import { extractFromGreenhouse } from './greenhouse.extractor';

function buildSearchPageHtml(options: {
  title?: string;
  companyHeader?: string;
  logoAlt?: string;
  titleHref?: string;
  tags?: string[];
  description?: string;
  formTags?: string[];
}): string {
  const {
    title = 'Lead Software Engineer',
    companyHeader = 'Billtrust India Careers',
    logoAlt = 'Billtrust India Careers',
    titleHref = 'https://www.billtrust.com/careers/job-openings/?gh_jid=7711509003',
    tags = ['In person', 'Hyderabad, TG'],
    description = 'Lead backend systems across payments.',
    formTags = [],
  } = options;

  const tagMarkup = (values: string[]) =>
    values
      .map(
        (value) =>
          `<span class="tag-container tag-container--sm"><span class="tag-content"><span class="tag-text tag-text--sm">${value}</span></span></span>`,
      )
      .join('');

  return `
    <!doctype html>
    <html>
      <head><title>MyGreenhouse</title></head>
      <body>
        <div id="app">
          <div class="list-column">
            <a class="link" href="https://my.greenhouse.io/jobs/otherco/123456">
              <img class="company-logo__logo" alt="OtherCo" />
              <h4 class="section-title">Unrelated Card</h4>
              <p class="body">OtherCo</p>
              ${tagMarkup(['Remote', 'Pune, MH', 'Contract'])}
            </a>
          </div>
          <div class="details-column">
            <div class="header">
              <div class="company-logo large">
                ${logoAlt ? `<img class="company-logo__logo" alt="${logoAlt}" />` : ''}
              </div>
              <div>
                ${
                  titleHref
                    ? `<a class="w-full" href="${titleHref}"><h2 class="application-form-header--title">${title}</h2></a>`
                    : `<h2 class="application-form-header--title">${title}</h2>`
                }
                ${
                  companyHeader
                    ? `<h3 class="application-form-header--company-name">${companyHeader}</h3>`
                    : ''
                }
              </div>
              <button class="btn btn--rounded btn--medium btn__primary">Apply</button>
            </div>
            <div class="meta">
              ${tagMarkup(tags)}
              <p class="body body__secondary">Posted · 1 month ago</p>
            </div>
            <div class="application-description body rich-text">
              <p>${description}</p>
              ${tagMarkup(['Ignored Desc Tag'])}
            </div>
            <div class="jben-form jben-form--container">
              ${tagMarkup(formTags)}
            </div>
          </div>
        </div>
      </body>
    </html>
  `;
}

describe('extractFromGreenhouse', () => {
  it('returns null for non-Greenhouse URLs without gh_jid', () => {
    const dom = new JSDOM(buildSearchPageHtml({}), { url: 'https://example.com/jobs/1' });
    expect(extractFromGreenhouse(dom.window.document, dom.window.location.href)).toBeNull();
  });

  it('returns null when no active job header is rendered', () => {
    const dom = new JSDOM('<!doctype html><html><body><div>No results</div></body></html>', {
      url: 'https://my.greenhouse.io/jobs/search?query=unknown',
    });
    expect(extractFromGreenhouse(dom.window.document, dom.window.location.href)).toBeNull();
  });

  it('returns null when company cannot be extracted from the details pane', () => {
    const dom = new JSDOM(buildSearchPageHtml({ companyHeader: '', logoAlt: '' }), {
      url: 'https://my.greenhouse.io/jobs/search?query=laravel',
    });
    expect(extractFromGreenhouse(dom.window.document, dom.window.location.href)).toBeNull();
  });

  it('falls back to the details pane company logo alt when header company element is absent', () => {
    const dom = new JSDOM(
      buildSearchPageHtml({ companyHeader: '', logoAlt: 'Billtrust India Careers' }),
      { url: 'https://my.greenhouse.io/jobs/search?query=laravel' },
    );
    const job = extractFromGreenhouse(dom.window.document, dom.window.location.href);
    expect(job?.company).toBe('Billtrust India Careers');
  });

  it('rejects unsafe javascript: title links and falls back to pageUrl', () => {
    const searchUrl = 'https://my.greenhouse.io/jobs/search?query=laravel';
    const dom = new JSDOM(buildSearchPageHtml({ titleHref: 'javascript:alert(1)' }), {
      url: searchUrl,
    });
    const job = extractFromGreenhouse(dom.window.document, dom.window.location.href);
    expect(job?.canonicalUrl).toBe(searchUrl);
    expect(job?.applyUrl).toBe(searchUrl);
    expect(job?.sourceJobId).toBeNull();
  });

  it('extracts sourceJobId from standalone my.greenhouse.io job pathname when title has no gh_jid link', () => {
    const dom = new JSDOM(buildSearchPageHtml({ titleHref: '' }), {
      url: 'https://my.greenhouse.io/jobs/billtrust1/7711511003',
    });
    const job = extractFromGreenhouse(
      dom.window.document,
      'my.greenhouse.io/jobs/billtrust1/7711511003',
    );
    expect(job?.sourceJobId).toBe('7711511003');
    expect(job?.canonicalUrl).toBe('https://my.greenhouse.io/jobs/billtrust1/7711511003');
  });

  it('skips salary, description, and form tags when parsing metadata from details pane', () => {
    const dom = new JSDOM(
      buildSearchPageHtml({
        tags: ['$120,000 - $150,000', 'Hybrid', 'Full-time', 'Bengaluru, KA'],
        formTags: ['Remote', 'Ignored Form Location'],
      }),
      { url: 'https://my.greenhouse.io/jobs/search?query=laravel' },
    );
    const job = extractFromGreenhouse(dom.window.document, dom.window.location.href);
    expect(job?.workMode).toBe('hybrid');
    expect(job?.employmentType).toBe('full_time');
    expect(job?.location).toBe('Bengaluru, KA');
    expect(job?.postedAt).toBeNull();
  });

  it('supports employer career URLs with gh_jid query param', () => {
    const url = 'https://www.billtrust.com/careers/job-openings/?gh_jid=7711511003';
    const dom = new JSDOM(
      buildSearchPageHtml({
        title: 'Senior Software Engineer-PHP',
        titleHref: '',
        tags: ['Remote', 'India'],
      }),
      { url },
    );
    const job = extractFromGreenhouse(dom.window.document, url);
    expect(job?.sourceJobId).toBe('7711511003');
    expect(job?.company).toBe('Billtrust India Careers');
    expect(job?.workMode).toBe('remote');
    expect(job?.location).toBe('India');
  });
});
