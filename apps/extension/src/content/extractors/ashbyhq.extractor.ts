import { ExtractedJobData } from '@next-opportunity/shared-types';

/**
 * Auto-generated Ashbyhq extractor via Switch Agent.
 * Parses Schema.org JobPosting JSON-LD metadata.
 */
export function extractFromAshbyhq(document: Document, pageUrl: string): ExtractedJobData | null {
  const scripts = Array.from(document.querySelectorAll('script[type="application/ld+json"]'));

  for (const script of scripts) {
    try {
      const data = JSON.parse(script.textContent || '');
      const list = Array.isArray(data) ? data : [data];
      for (const item of list) {
        if (item?.['@type'] === 'JobPosting' || item?.['@type']?.includes?.('JobPosting')) {
          const title = item.title?.trim();
          const company = item.hiringOrganization?.name?.trim() || 'Ashby';
          const description = item.description?.trim();

          if (title) {
            return {
              canonicalUrl: pageUrl,
              title,
              company,
              description: description || null,
              location:
                typeof item.jobLocation === 'string'
                  ? item.jobLocation
                  : item.jobLocation?.address?.addressLocality || null,
              employmentType: item.employmentType || null,
              postedAt: item.datePosted || null,
              confidence: 0.95,
              extractor: 'adapter',
            };
          }
        }
      }
    } catch {
      // Continue to next script
    }
  }

  return null;
}
