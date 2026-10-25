import { Injectable, Logger } from '@nestjs/common';
import {
  DocumentSeniority as Seniority,
  DocumentWorkMode as WorkMode,
  ExtractedExperience,
  ExtractedSkill,
  ExtractedSkillCategory,
  RawExtractedData,
  SkillLevel,
} from '@next-opportunity/shared-types';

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

    return {
      headline,
      bioSummary,
      skills,
      targetTitles,
      inferredSeniority,
      inferredWorkModes,
      experiences,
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
    projects: string;
    all: string;
  } {
    const sectionHeaders: { name: string; pattern: RegExp }[] = [
      {
        name: 'summary',
        pattern:
          /(?:^|\n)#{0,3}\s*(?:summary|about\s+me|professional\s+summary|profile|bio)\b[:\s]*/i,
      },
      {
        name: 'skills',
        pattern:
          /(?:^|\n)#{0,3}\s*(?:skills|technical\s+skills|core\s+competencies|technologies|tech\s+stack|proficiencies)\b[:\s]*/i,
      },
      {
        name: 'experience',
        pattern:
          /(?:^|\n)#{0,3}\s*(?:experience|work\s+experience|professional\s+experience|employment\s+history|career\s+history)\b[:\s]*/i,
      },
      {
        name: 'education',
        pattern: /(?:^|\n)#{0,3}\s*(?:education|academic\s+background)\b[:\s]*/i,
      },
      {
        name: 'projects',
        pattern: /(?:^|\n)#{0,3}\s*(?:projects|personal\s+projects|open\s+source)\b[:\s]*/i,
      },
    ];

    const matches: { name: string; index: number }[] = [];
    for (const header of sectionHeaders) {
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

        // Attempt to deduce years and level from nearby text
        const { years, level } = this.deduceYearsAndLevel(def.name, text, sections);

        extracted.push({
          name: def.name,
          category: def.category,
          years,
          level,
          contextSnippet,
        });
      }
    }

    return extracted;
  }

  private deduceYearsAndLevel(
    skillName: string,
    fullText: string,
    sections: { skills: string; experience: string },
  ): { years?: number; level?: SkillLevel } {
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

    // Deduce level
    let level: SkillLevel | undefined;
    if (years !== undefined) {
      if (years >= 6) level = 'expert';
      else if (years >= 3) level = 'advanced';
      else if (years >= 1) level = 'intermediate';
      else level = 'beginner';
    } else {
      // Look for expert/lead keywords near skill
      const lower = fullText.toLowerCase();
      if (
        lower.includes(`senior ${skillName.toLowerCase()}`) ||
        lower.includes(`lead ${skillName.toLowerCase()}`)
      ) {
        level = 'expert';
      }
    }

    return { years, level };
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
}
