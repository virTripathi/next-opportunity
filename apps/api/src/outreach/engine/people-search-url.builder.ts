import { Injectable } from '@nestjs/common';
import { OutreachPersona, SearchUrlsByPlatform } from '@next-opportunity/shared-types';

/**
 * Deterministically builds people-search URLs for LinkedIn and X across
 * engineering, engineering management, and recruiting personas.
 */
@Injectable()
export class PeopleSearchUrlBuilder {
  buildForCompany(company: string): SearchUrlsByPlatform {
    const cleanCompany = (company || '').trim();

    const linkedInKeywords: Record<OutreachPersona, string> = {
      engineer: `"${cleanCompany}" ("Software Engineer" OR "Backend Engineer" OR "Staff Engineer")`,
      em: `"${cleanCompany}" ("Engineering Manager" OR "Tech Lead" OR "Director of Engineering")`,
      recruiter: `"${cleanCompany}" ("Recruiter" OR "Talent Acquisition" OR "Technical Recruiter")`,
    };

    const xQueries: Record<OutreachPersona, string> = {
      engineer: `${cleanCompany} engineer`,
      em: `${cleanCompany} "engineering manager"`,
      recruiter: `${cleanCompany} recruiter`,
    };

    return {
      linkedin: {
        engineer: `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(linkedInKeywords.engineer)}&origin=GLOBAL_SEARCH_HEADER`,
        em: `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(linkedInKeywords.em)}&origin=GLOBAL_SEARCH_HEADER`,
        recruiter: `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(linkedInKeywords.recruiter)}&origin=GLOBAL_SEARCH_HEADER`,
      },
      x: {
        engineer: `https://x.com/search?q=${encodeURIComponent(xQueries.engineer)}&f=user`,
        em: `https://x.com/search?q=${encodeURIComponent(xQueries.em)}&f=user`,
        recruiter: `https://x.com/search?q=${encodeURIComponent(xQueries.recruiter)}&f=user`,
      },
    };
  }
}
