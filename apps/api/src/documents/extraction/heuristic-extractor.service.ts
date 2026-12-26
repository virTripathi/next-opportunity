import { Injectable, Logger } from '@nestjs/common';
import {
  DocumentSeniority as Seniority,
  DocumentWorkMode as WorkMode,
  ExtractedAutofillContact,
  ExtractedCertification,
  ExtractedEducation,
  ExtractedExperience,
  ExtractedLanguage,
  ExtractedSkill,
  ExtractedSkillCategory,
  RawExtractedData,
} from '@runglane/shared-types';
import {
  parseCompensationSummary,
  parseLocationCityAndCountry,
  splitCandidateFullName,
} from '../../autofill/autofill-normalizer.util';

interface SkillDefinition {
  name: string;
  category: ExtractedSkillCategory;
  patterns: RegExp[];
}

const SEED_SKILLS: SkillDefinition[] = [
  // Programming Languages
  {
    name: 'TypeScript',
    category: 'language',
    patterns: [/\btypescript\b/i, /\bts\b/],
  },
  {
    name: 'JavaScript',
    category: 'language',
    patterns: [/\bjavascript\b/i, /\bjs\b/i, /\becmascript\b/i],
  },
  {
    name: 'Python',
    category: 'language',
    patterns: [/\bpython\b/i, /\bpython3\b/i],
  },
  {
    name: 'Go',
    category: 'language',
    patterns: [/\bgolang\b/i, /\bGo\b/],
  },
  {
    name: 'Java',
    category: 'language',
    patterns: [/\bjava\b/i],
  },
  {
    name: 'Rust',
    category: 'language',
    patterns: [/\brust\b/i],
  },
  {
    name: 'C++',
    category: 'language',
    patterns: [/\bc\+\+\b/i, /\bcpp\b/i],
  },
  {
    name: 'C#',
    category: 'language',
    patterns: [/\bc#\b/i, /\bcsharp\b/i],
  },
  {
    name: 'Ruby',
    category: 'language',
    patterns: [/\bruby\b/i],
  },
  {
    name: 'PHP',
    category: 'language',
    patterns: [/\bphp\b/i],
  },
  {
    name: 'Swift',
    category: 'language',
    patterns: [/\bswift\b/i],
  },
  {
    name: 'Kotlin',
    category: 'language',
    patterns: [/\bkotlin\b/i],
  },
  {
    name: 'SQL',
    category: 'language',
    patterns: [/\bsql\b/i],
  },
  {
    name: 'Bash',
    category: 'language',
    patterns: [/\bbash\b/i, /\bshell\b/i],
  },

  // Frameworks & Libraries
  {
    name: 'React',
    category: 'framework',
    patterns: [/\breact(?:\.js|js)?\b/i],
  },
  {
    name: 'Next.js',
    category: 'framework',
    patterns: [/\bnext(?:\.js|js)?\b/i],
  },
  {
    name: 'Node.js',
    category: 'framework',
    patterns: [/\bnode(?:\.js|js)?\b/i],
  },
  {
    name: 'NestJS',
    category: 'framework',
    patterns: [/\bnest(?:\.js|js)?\b/i],
  },
  {
    name: 'Express',
    category: 'framework',
    patterns: [/\bexpress(?:\.js|js)?\b/i],
  },
  {
    name: 'Vue.js',
    category: 'framework',
    patterns: [/\bvue(?:\.js|js)?\b/i],
  },
  {
    name: 'Angular',
    category: 'framework',
    patterns: [/\bangular\b/i],
  },
  {
    name: 'Django',
    category: 'framework',
    patterns: [/\bdjango\b/i],
  },
  {
    name: 'FastAPI',
    category: 'framework',
    patterns: [/\bfastapi\b/i],
  },
  {
    name: 'Flask',
    category: 'framework',
    patterns: [/\bflask\b/i],
  },
  {
    name: 'Spring Boot',
    category: 'framework',
    patterns: [/\bspring\s*boot\b/i, /\bspring\s*framework\b/i],
  },
  {
    name: 'Ruby on Rails',
    category: 'framework',
    patterns: [/\bruby\s*on\s*rails\b/i, /\brails\b/i],
  },
  {
    name: 'Svelte',
    category: 'framework',
    patterns: [/\bsvelte(?:kit)?\b/i],
  },

  // Databases & Storage
  {
    name: 'PostgreSQL',
    category: 'database',
    patterns: [/\bpostgres(?:ql)?\b/i],
  },
  {
    name: 'MySQL',
    category: 'database',
    patterns: [/\bmysql\b/i],
  },
  {
    name: 'SQLite',
    category: 'database',
    patterns: [/\bsqlite\b/i],
  },
  {
    name: 'MongoDB',
    category: 'database',
    patterns: [/\bmongo(?:db)?\b/i],
  },
  {
    name: 'Redis',
    category: 'database',
    patterns: [/\bredis\b/i],
  },
  {
    name: 'Elasticsearch',
    category: 'database',
    patterns: [/\belasticsearch\b/i],
  },
  {
    name: 'DynamoDB',
    category: 'database',
    patterns: [/\bdynamodb\b/i],
  },
  {
    name: 'Cassandra',
    category: 'database',
    patterns: [/\bcassandra\b/i],
  },

  // Cloud & DevOps
  {
    name: 'AWS',
    category: 'cloud_devops',
    patterns: [/\baws\b/i, /\bamazon\s*web\s*services\b/i],
  },
  {
    name: 'GCP',
    category: 'cloud_devops',
    patterns: [/\bgcp\b/i, /\bgoogle\s*cloud(?:\s*platform)?\b/i],
  },
  {
    name: 'Azure',
    category: 'cloud_devops',
    patterns: [/\bazure\b/i, /\bmicrosoft\s*azure\b/i],
  },
  {
    name: 'Docker',
    category: 'cloud_devops',
    patterns: [/\bdocker\b/i],
  },
  {
    name: 'Kubernetes',
    category: 'cloud_devops',
    patterns: [/\bkubernetes\b/i, /\bk8s\b/i],
  },
  {
    name: 'Terraform',
    category: 'cloud_devops',
    patterns: [/\bterraform\b/i],
  },
  {
    name: 'CI/CD',
    category: 'cloud_devops',
    patterns: [/\bci\/cd\b/i, /\bcicd\b/i, /\bcontinuous\s*integration\b/i],
  },
  {
    name: 'GitHub Actions',
    category: 'cloud_devops',
    patterns: [/\bgithub\s*actions\b/i],
  },
  {
    name: 'Linux',
    category: 'cloud_devops',
    patterns: [/\blinux\b/i],
  },

  // Architecture & Messaging
  {
    name: 'Microservices',
    category: 'architecture',
    patterns: [/\bmicroservices?\b/i],
  },
  {
    name: 'Event-Driven Architecture',
    category: 'architecture',
    patterns: [/\bevent[- ]driven(?:\s*architecture)?\b/i],
  },
  {
    name: 'Distributed Systems',
    category: 'architecture',
    patterns: [/\bdistributed\s*systems\b/i],
  },
  {
    name: 'REST APIs',
    category: 'architecture',
    patterns: [/\brest(?:ful)?(?:\s*apis?)?\b/i],
  },
  {
    name: 'GraphQL',
    category: 'architecture',
    patterns: [/\bgraphql\b/i],
  },
  {
    name: 'gRPC',
    category: 'architecture',
    patterns: [/\bgrpc\b/i],
  },
  {
    name: 'Kafka',
    category: 'architecture',
    patterns: [/\bkafka\b/i, /\bapache\s*kafka\b/i],
  },
  {
    name: 'RabbitMQ',
    category: 'architecture',
    patterns: [/\brabbitmq\b/i],
  },

  // Tools
  {
    name: 'Git',
    category: 'tools',
    patterns: [/\bgit\b/i],
  },
  {
    name: 'Prisma',
    category: 'tools',
    patterns: [/\bprisma\b/i],
  },
  {
    name: 'Jest',
    category: 'tools',
    patterns: [/\bjest\b/i],
  },
];

@Injectable()
export class HeuristicExtractorService {
  private readonly logger = new Logger(HeuristicExtractorService.name);

  /**
   * Performs deterministic, local rule-based entity extraction from CV/resume text.
   */
  extract(rawText: string): RawExtractedData {
    if (!rawText || rawText.trim().length === 0) {
      return {
        skills: [],
        targetTitles: [],
        inferredSeniority: [],
        inferredWorkModes: [],
        experiences: [],
      };
    }

    const normalizedText = this.normalize(rawText);
    const sections = this.detectSections(normalizedText);

    const skills = this.extractSkills(normalizedText, sections);
    const targetTitles = this.extractTargetTitles(normalizedText, sections);
    const inferredSeniority = this.inferSeniority(normalizedText, targetTitles);
    const inferredWorkModes = this.inferWorkModes(normalizedText);
    const headline = this.extractHeadline(normalizedText, targetTitles);
    const bioSummary = this.extractBio(sections);
    const experiences = this.extractExperiences(sections.experience, skills);
    const autofillContact = this.extractAutofillContact(normalizedText, sections);
    const educations = this.extractEducations(sections.education);
    const certifications = this.extractCertifications(sections.certifications);
    const languages = this.extractLanguages(sections.languages);

    return {
      headline,
      bioSummary,
      skills,
      targetTitles,
      inferredSeniority,
      inferredWorkModes,
      experiences,
      autofillContact,
      educations,
      certifications,
      languages,
    };
  }

  private normalize(text: string): string {
    return text
      .replace(/\r\n/g, '\n')
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/[\u2013\u2014]/g, '-')
      .replace(/[•*·]/g, '-');
  }

  private detectSections(text: string): {
    summary: string;
    skills: string;
    experience: string;
    education: string;
    certifications: string;
    languages: string;
    projects: string;
    all: string;
  } {
    const buildPattern = (phrases: string[]): RegExp => {
      const parts = phrases.map((phrase) => {
        return phrase
          .split(' ')
          .map((word) => word.split('').join('\\s*'))
          .join('\\s+');
      });
      return new RegExp('(?:^|\\n)#{0,3}\\s*(?:' + parts.join('|') + ')\\b[:\\s]*', 'i');
    };

    const sectionHeaders: { name: string; pattern: RegExp }[] = [
      {
        name: 'summary',
        pattern: buildPattern(['summary', 'about me', 'professional summary', 'profile', 'bio']),
      },
      {
        name: 'skills',
        pattern: buildPattern([
          'skills',
          'technical skills',
          'core competencies',
          'key competencies',
          'technologies',
          'tech stack',
          'proficiencies',
        ]),
      },
      {
        name: 'experience',
        pattern: buildPattern([
          'experience',
          'work experience',
          'professional experience',
          'employment history',
          'career history',
        ]),
      },
      {
        name: 'education',
        pattern: buildPattern(['education', 'academic background']),
      },
      {
        name: 'certifications',
        pattern: buildPattern([
          'certifications',
          'certificates',
          'licenses',
          'licenses and certifications',
        ]),
      },
      {
        name: 'languages',
        pattern: buildPattern(['languages']),
      },
      {
        name: 'projects',
        pattern: buildPattern([
          'projects',
          'personal projects',
          'open source',
          'technical writings',
        ]),
      },
    ];

    const matches: { name: string; index: number }[] = [];
    for (const header of sectionHeaders) {
      if (header.name === 'languages') {
        // Ignore inline "Languages: TypeScript, PHP, SQL..." sub-labels inside Technical Skills.
        const globalPattern = new RegExp(header.pattern.source, 'gi');
        let langMatch: RegExpExecArray | null;
        while ((langMatch = globalPattern.exec(text)) !== null) {
          const lineEnd = text.indexOf('\n', langMatch.index + langMatch[0].length);
          const inlineTail = text
            .slice(langMatch.index + langMatch[0].length, lineEnd === -1 ? text.length : lineEnd)
            .trim();
          const isInlineTechList =
            inlineTail.length > 0 && this.containsTechLanguageToken(inlineTail);
          if (!isInlineTechList) {
            matches.push({ name: header.name, index: langMatch.index });
            break;
          }
        }
        continue;
      }

      const match = header.pattern.exec(text);
      if (match) {
        matches.push({ name: header.name, index: match.index });
      }
    }

    matches.sort((a, b) => a.index - b.index);

    const result: Record<string, string> = {
      summary: '',
      skills: '',
      experience: '',
      education: '',
      certifications: '',
      languages: '',
      projects: '',
      all: text,
    };

    for (let i = 0; i < matches.length; i++) {
      const current = matches[i];
      const nextIndex = i + 1 < matches.length ? matches[i + 1].index : text.length;
      result[current.name] = text.slice(current.index, nextIndex).trim();
    }

    return result as {
      summary: string;
      skills: string;
      experience: string;
      education: string;
      certifications: string;
      languages: string;
      projects: string;
      all: string;
    };
  }

  private extractSkills(
    text: string,
    sections: { skills: string; experience: string; summary: string },
  ): ExtractedSkill[] {
    const extracted: ExtractedSkill[] = [];
    const seen = new Set<string>();

    for (const def of SEED_SKILLS) {
      let matched = false;
      let contextSnippet: string | undefined;

      for (const pattern of def.patterns) {
        const match = pattern.exec(text);
        if (match) {
          matched = true;
          // Capture context snippet (surrounding 60 chars)
          const start = Math.max(0, match.index - 30);
          const end = Math.min(text.length, match.index + match[0].length + 30);
          contextSnippet = text.slice(start, end).replace(/\s+/g, ' ').trim();
          break;
        }
      }

      if (matched && !seen.has(def.name.toLowerCase())) {
        seen.add(def.name.toLowerCase());

        // Attempt to deduce years from nearby text
        const years = this.deduceYears(def.name, text, sections);

        extracted.push({
          name: def.name,
          category: def.category,
          years,
          contextSnippet,
        });
      }
    }

    return extracted;
  }

  private deduceYears(
    skillName: string,
    fullText: string,
    sections: { skills: string; experience: string },
  ): number | undefined {
    // Regex for direct statements: "5 years of TypeScript", "TypeScript (4+ yrs)", "3 yrs React"
    const escaped = skillName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const directYearsRegex = new RegExp(
      `(?:(?:(\\d+)\\+?\\s*(?:years?|yrs?)(?:\\s+of)?\\s+${escaped})|(?:${escaped}\\s*[(:-]?\\s*(\\d+)\\+?\\s*(?:years?|yrs?)))`,
      'i',
    );

    const match = directYearsRegex.exec(fullText);
    let years: number | undefined;

    if (match) {
      const numStr = match[1] || match[2];
      const parsed = parseInt(numStr, 10);
      if (!isNaN(parsed) && parsed > 0 && parsed <= 40) {
        years = parsed;
      }
    }

    // Proximity check in experience sections
    if (!years && sections.experience) {
      const expSnippetIndex = sections.experience.toLowerCase().indexOf(skillName.toLowerCase());
      if (expSnippetIndex !== -1) {
        // Look within 150 chars for year range: e.g. 2019 - 2023
        const chunk = sections.experience.slice(
          Math.max(0, expSnippetIndex - 100),
          Math.min(sections.experience.length, expSnippetIndex + 100),
        );
        const dateRangeMatch = /(\b20\d{2}\b)\s*[-–—]\s*(\b20\d{2}\b|present|current)/i.exec(chunk);
        if (dateRangeMatch) {
          const startYear = parseInt(dateRangeMatch[1], 10);
          const endYear = /present|current/i.test(dateRangeMatch[2])
            ? new Date().getFullYear()
            : parseInt(dateRangeMatch[2], 10);
          if (endYear >= startYear) {
            years = Math.max(1, endYear - startYear);
          }
        }
      }
    }

    return years;
  }

  private extractTargetTitles(
    text: string,
    sections: { summary: string; experience: string },
  ): string[] {
    const titles = new Set<string>();
    const titleRegex =
      /\b(?:Senior|Lead|Staff|Principal|Junior|Mid-level|Full-Stack|Full\s*Stack|Backend|Frontend|Cloud|DevOps|Platform|Data|Machine\s*Learning|AI|Software|Systems)\s+(?:Software\s+Engineer|Backend\s+Engineer|Frontend\s+Engineer|Engineer|Developer|Architect|Tech\s*Lead|Specialist)\b/gi;

    // Search header lines first (first 10 lines of document)
    const topLines = text.split('\n').slice(0, 10).join('\n');
    let m: RegExpExecArray | null;
    while ((m = titleRegex.exec(topLines)) !== null) {
      titles.add(this.canonicalizeTitle(m[0]));
    }

    // Search summary and experience
    const searchArea = `${sections.summary}\n${sections.experience.slice(0, 500)}`;
    while ((m = titleRegex.exec(searchArea)) !== null) {
      titles.add(this.canonicalizeTitle(m[0]));
    }

    return Array.from(titles).slice(0, 5);
  }

  private canonicalizeTitle(title: string): string {
    return title
      .replace(/\s+/g, ' ')
      .trim()
      .split(' ')
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(' ')
      .replace(/Full Stack/i, 'Full-Stack');
  }

  private inferSeniority(text: string, targetTitles: string[]): Seniority[] {
    const seniority = new Set<Seniority>();
    const combined = `${targetTitles.join(' ')} ${text.slice(0, 1500)}`.toLowerCase();

    if (/\b(?:staff|principal|lead|architect|director|head of)\b/.test(combined)) {
      seniority.add('lead');
    }
    if (/\b(?:senior|sr\.?)\b/.test(combined)) {
      seniority.add('senior');
    }
    if (/\b(?:junior|jr\.?|intern|entry)\b/.test(combined)) {
      seniority.add('entry');
    }
    if (
      /\b(?:mid-level|mid level|software engineer|developer)\b/.test(combined) &&
      seniority.size === 0
    ) {
      seniority.add('mid');
    }

    if (seniority.size === 0) {
      seniority.add('senior');
    }

    return Array.from(seniority);
  }

  private inferWorkModes(text: string): WorkMode[] {
    const modes = new Set<WorkMode>();
    const lower = text.toLowerCase();

    if (/\bremote\b/.test(lower)) {
      modes.add('remote');
    }
    if (/\bhybrid\b/.test(lower)) {
      modes.add('hybrid');
    }
    if (/\bon-?site\b/.test(lower)) {
      modes.add('onsite');
    }

    if (modes.size === 0) {
      modes.add('remote');
    }

    return Array.from(modes);
  }

  private extractHeadline(text: string, targetTitles: string[]): string | undefined {
    if (targetTitles.length > 0) {
      return targetTitles[0];
    }
    const lines = text
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (lines.length > 1 && lines[1].length < 100) {
      return lines[1].replace(/^[#\-* ]+/, '');
    }
    return undefined;
  }

  private extractBio(sections: { summary: string }): string | undefined {
    if (!sections.summary) return undefined;
    const cleaned = sections.summary
      .replace(/^#{0,3}\s*(?:summary|about\s+me|professional\s+summary|profile|bio)\b[:\s]*/i, '')
      .trim();
    return cleaned.length > 20 ? cleaned.slice(0, 500) : undefined;
  }

  private extractExperiences(
    experienceSection: string,
    extractedSkills: ExtractedSkill[],
  ): ExtractedExperience[] {
    if (!experienceSection) return [];

    const experiences: ExtractedExperience[] = [];
    const lines = experienceSection.split('\n').filter((l) => l.trim().length > 0);

    // Group blocks by header lines
    const dateRegex =
      /(\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+20\d{2}|20\d{2})\s*[-–—]\s*(Present|Current|\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+20\d{2}|20\d{2})/i;

    let currentExp: Partial<ExtractedExperience> | null = null;
    let summaryLines: string[] = [];

    const flush = () => {
      if (currentExp && currentExp.title) {
        const fullSummary = summaryLines.join(' ').trim();
        const mentionedSkills = extractedSkills
          .filter((s) => fullSummary.toLowerCase().includes(s.name.toLowerCase()))
          .map((s) => s.name);

        experiences.push({
          title: currentExp.title,
          company: currentExp.company,
          location: currentExp.location,
          workMode: currentExp.workMode,
          employmentType: 'full_time',
          startDate: currentExp.startDate,
          endDate: currentExp.endDate,
          isCurrent: currentExp.isCurrent ?? false,
          summary: fullSummary.slice(0, 1000) || undefined,
          skills: mentionedSkills,
        });
      }
      currentExp = null;
      summaryLines = [];
    };

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const dateMatch = dateRegex.exec(line);
      if (dateMatch) {
        flush();
        const isCurrent = /present|current/i.test(dateMatch[2]);
        let titleAndCompany = line
          .slice(0, dateMatch.index)
          .trim()
          .replace(/[-|, ]+$/, '');
        if (!titleAndCompany && i > 0) {
          titleAndCompany = lines[i - 1].replace(/^#{1,4}\s*/, '').trim();
        }
        const parts = titleAndCompany.split(/(?: at | @ | - | \| )/i);

        currentExp = {
          title: parts[0]?.trim() || 'Software Engineer',
          company: parts[1]?.trim() || undefined,
          startDate: dateMatch[1].trim(),
          endDate: isCurrent ? null : dateMatch[2].trim(),
          isCurrent,
          workMode: /remote/i.test(line) ? 'remote' : /hybrid/i.test(line) ? 'hybrid' : undefined,
        };
      } else if (currentExp) {
        summaryLines.push(line.replace(/^[-* ]+/, '').trim());
      }
    }
    flush();

    return experiences.slice(0, 10);
  }

  private extractAutofillContact(
    text: string,
    sections: { summary: string },
  ): ExtractedAutofillContact {
    const headerLines = text
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(0, 20);
    const headerText = headerLines.join('\n');

    const contact: ExtractedAutofillContact = {};

    // Name from top header lines (strip leading markdown headings)
    for (const rawLine of headerLines.slice(0, 4)) {
      const candidate = rawLine
        .replace(/^#{1,4}\s*/, '')
        .split(/[|•]/)[0]
        .trim();
      if (
        candidate &&
        !/[@\d:/]/.test(candidate) &&
        candidate.split(/\s+/).length >= 2 &&
        candidate.split(/\s+/).length <= 4 &&
        !/\b(summary|resume|curriculum vitae|engineer|developer|architect|experience|skills)\b/i.test(
          candidate,
        )
      ) {
        const split = splitCandidateFullName(candidate);
        if (split.firstName) contact.firstName = split.firstName;
        if (split.middleName) contact.middleName = split.middleName;
        if (split.lastName) contact.lastName = split.lastName;
        break;
      }
    }

    const emailMatch =
      /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.exec(headerText) ||
      /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.exec(text);
    if (emailMatch) {
      contact.email = emailMatch[0].trim();
    }

    const phoneRegex = /(?:\+\d{1,3}[\s.-]?)?(?:\(?\d{2,5}\)?[\s.-]?){2,4}\d{3,5}/g;
    let pm: RegExpExecArray | null;
    while ((pm = phoneRegex.exec(headerText)) !== null) {
      const candidate = pm[0].trim();
      const digits = candidate.replace(/\D/g, '');
      if (digits.length >= 10 && digits.length <= 15 && !/^(19|20)\d{2}/.test(digits)) {
        contact.phone = candidate;
        break;
      }
    }

    const linkedinMatch = /((?:https?:\/\/)?(?:www\.)?linkedin\.com\/in\/[A-Za-z0-9_-]+)/i.exec(
      text,
    );
    if (linkedinMatch) {
      contact.linkedinUrl = linkedinMatch[1].startsWith('http')
        ? linkedinMatch[1]
        : `https://www.${linkedinMatch[1].replace(/^www\./i, '')}`;
    }

    const githubMatch = /((?:https?:\/\/)?(?:www\.)?github\.com\/[A-Za-z0-9_-]+)/i.exec(text);
    if (githubMatch) {
      contact.githubUrl = githubMatch[1].startsWith('http')
        ? githubMatch[1]
        : `https://${githubMatch[1].replace(/^www\./i, '')}`;
    }

    const urlRegex = /https?:\/\/[^\s|,)<>]+/gi;
    let um: RegExpExecArray | null;
    while ((um = urlRegex.exec(headerText)) !== null) {
      const u = um[0];
      if (!/linkedin\.com|github\.com/i.test(u)) {
        contact.portfolioUrl = u;
        break;
      }
    }

    const extractedFullName = [contact.firstName, contact.middleName, contact.lastName]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    for (const line of headerLines.slice(0, 8)) {
      if (line.startsWith('#')) continue;
      for (const rawSeg of line.split(/[|•;]/)) {
        const seg = rawSeg.trim();
        if (
          !seg ||
          seg.length > 60 ||
          /\.\s/.test(seg) ||
          seg.toLowerCase() === extractedFullName
        ) {
          continue;
        }
        const hasExplicitLabel = /^(?:location|address|based\s+in|city)\s*:/i.test(seg);
        const parsedLoc = parseLocationCityAndCountry(seg);
        const isStructuredLocation =
          hasExplicitLabel ||
          Boolean(parsedLoc.countryCode) ||
          (seg.includes(',') && Boolean(parsedLoc.city && parsedLoc.countryCode));
        if (!isStructuredLocation) continue;
        if (parsedLoc.city || parsedLoc.countryCode) {
          if (parsedLoc.city && !contact.city) contact.city = parsedLoc.city;
          if (parsedLoc.countryCode && !contact.countryCode) {
            contact.countryCode = parsedLoc.countryCode;
          }
        }
      }
      if (contact.city && contact.countryCode) break;
    }

    const noticeMatch = /\bnotice\s*period[:\s-]+(?:(\d{1,3})\s*days?|immediate(?:ly)?)\b/i.exec(
      text,
    );
    if (noticeMatch) {
      contact.noticePeriodDays = noticeMatch[1] ? parseInt(noticeMatch[1], 10) : 0;
    }

    const targetCompMatch =
      /\b(?:expected|target)\s*(?:ctc|salary|compensation)[:\s-]+([^\n|;]+)/i.exec(text);
    if (targetCompMatch) {
      contact.targetCompensation = targetCompMatch[1].trim();
      const parsed = parseCompensationSummary(contact.targetCompensation);
      if (parsed.currency) contact.salaryCurrency = parsed.currency;
      if (parsed.period) contact.salaryPeriod = parsed.period;
    }

    const currentCompMatch = /\bcurrent\s*(?:ctc|salary|compensation)[:\s-]+([^\n|;]+)/i.exec(text);
    if (currentCompMatch) {
      contact.currentCompensation = currentCompMatch[1].trim();
    }

    if (!contact.email && sections.summary) {
      const sumEmail = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.exec(sections.summary);
      if (sumEmail) contact.email = sumEmail[0];
    }

    return contact;
  }

  private extractEducations(educationSection: string): ExtractedEducation[] {
    if (!educationSection) return [];
    const lines = educationSection
      .split('\n')
      .map((l) => l.replace(/^#{0,3}\s*[-*]?\s*/, '').trim())
      .filter((l) => l && !/^education|academic background$/i.test(l));

    const results: ExtractedEducation[] = [];
    const degreeRegex =
      /\b(B\.?Tech|B\.?E\.?|B\.?Sc\.?|B\.?S\.?|B\.?A\.?|Bachelor(?:'s)?|M\.?Tech|M\.?S\.?|M\.?Sc\.?|M\.?A\.?|Master(?:'s)?|MBA|Ph\.?D\.?|Doctorate|Diploma)\b(?:\s+(?:of|in)\s+([^,|(\-\d]+))?/i;
    const institutionRegex =
      /\b(University|Institute|College|School|Academy|Polytechnic|IIT|NIT|IIIT|BITS)\b/i;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const hasInst = institutionRegex.test(line);
      const degMatch = degreeRegex.exec(line);
      if (!hasInst && !degMatch) continue;

      const yearRange = /(\b(?:19|20)\d{2}\b)\s*[-–—]\s*(Present|Current|\b(?:19|20)\d{2}\b)/i.exec(
        line,
      );
      const gpaMatch = /(?:GPA|CGPA)[:\s]*(\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)?)/i.exec(line);

      let institution = '';
      if (hasInst) {
        institution = line
          .replace(degreeRegex, '')
          .replace(yearRange?.[0] || '', '')
          .replace(/(?:GPA|CGPA)[:\s]*\S+/i, '')
          .split(/[|•]/)[0]
          .replace(/^[-,:\s]+|[-,:\s]+$/g, '')
          .trim();
      }
      if (!institution && i > 0 && institutionRegex.test(lines[i - 1])) {
        institution = lines[i - 1].split(/[|•]/)[0].trim();
      }
      if (!institution && i + 1 < lines.length && institutionRegex.test(lines[i + 1])) {
        institution = lines[i + 1].split(/[|•]/)[0].trim();
      }
      if (!institution) continue;

      results.push({
        institution: institution.slice(0, 160),
        degree: degMatch ? degMatch[1].trim() : undefined,
        fieldOfStudy: degMatch?.[2]?.trim() || undefined,
        gpa: gpaMatch?.[1]?.replace(/\s+/g, '') || undefined,
        startDate: yearRange?.[1],
        endDate: yearRange && !/present|current/i.test(yearRange[2]) ? yearRange[2] : undefined,
        isCurrent: Boolean(yearRange && /present|current/i.test(yearRange[2])),
      });
    }

    return results.slice(0, 6);
  }

  private extractCertifications(certSection: string): ExtractedCertification[] {
    if (!certSection) return [];
    const lines = certSection
      .split('\n')
      .map((l) => l.replace(/^#{0,3}\s*[-*]?\s*/, '').trim())
      .filter(
        (l) =>
          l && !/^(certifications?|certificates?|licenses?(?: and certifications?)?)$/i.test(l),
      );

    return lines.slice(0, 10).map((line) => {
      const parts = line.split(/\s*[-–|]\s*/);
      return {
        name: parts[0].trim().slice(0, 160),
        authority: parts[1]?.trim() || undefined,
      };
    });
  }

  private containsTechLanguageToken(text: string): boolean {
    return SEED_SKILLS.some((def) => def.patterns.some((p) => p.test(text)));
  }

  private isTechTerm(token: string): boolean {
    const normalized = token.trim().toLowerCase();
    if (!normalized) return true;
    const extraNonHumanTerms = new Set([
      'apis',
      'rest apis',
      'workflows',
      'websockets',
      'microservices',
      'frontend',
      'backend',
      'databases',
      'html',
      'html5',
      'css',
      'css3',
      'es6',
      'cakephp',
      'laravel',
      'nestjs',
      'nodejs',
      'node',
      'typescript',
      'javascript',
      'php',
      'sql',
      'nosql',
      'graphql',
      'grpc',
      'python',
      'java',
      'golang',
      'rust',
      'ruby',
      'kotlin',
      'swift',
      'bash',
      'shell',
      'react',
      'nextjs',
      'angular',
      'vue',
      'svelte',
      'docker',
      'kubernetes',
      'aws',
      'gcp',
      'azure',
      'redis',
      'mysql',
      'postgres',
      'postgresql',
      'mongodb',
    ]);
    if (extraNonHumanTerms.has(normalized)) return true;
    return SEED_SKILLS.some((def) => def.name.toLowerCase() === normalized);
  }

  private extractLanguages(langSection: string): ExtractedLanguage[] {
    if (!langSection) return [];
    const cleaned = langSection
      .replace(/^#{0,3}\s*languages?\b[:\s]*/i, '')
      .split(/[,;\n•|]/)
      .map((s) => s.replace(/^[-*]\s*/, '').trim())
      .filter(Boolean);

    const results: ExtractedLanguage[] = [];
    for (const token of cleaned) {
      const match =
        /^([A-Za-z][A-Za-z\s]{1,30}?)(?:\s*[-:(]\s*(native|bilingual|fluent|professional|intermediate|basic)\)?|$)/i.exec(
          token,
        );
      if (!match) continue;
      const lang = match[1].trim();
      if (this.isTechTerm(lang)) continue;
      const rawProf = (match[2] || '').toLowerCase();
      let proficiency: ExtractedLanguage['proficiency'] = 'fluent';
      if (rawProf === 'native' || rawProf === 'bilingual') proficiency = 'native';
      else if (rawProf === 'professional') proficiency = 'professional';
      else if (rawProf === 'intermediate') proficiency = 'intermediate';
      else if (rawProf === 'basic') proficiency = 'basic';
      results.push({ language: lang, proficiency });
    }
    return results.slice(0, 10);
  }
}
