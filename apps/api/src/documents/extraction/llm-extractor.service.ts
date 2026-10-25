import { Injectable, Logger } from '@nestjs/common';
import { z } from 'zod';
import { LlmHarness } from '../../ranking/harness/llm-harness.interface';
import { RawExtractedData, RawExtractedDataSchema } from '@next-opportunity/shared-types';

@Injectable()
export class LlmExtractorService {
  private readonly logger = new Logger(LlmExtractorService.name);

  constructor(private readonly harness: LlmHarness) {}

  get modelName(): string {
    return `${this.harness.providerName}-${this.harness.modelName}`;
  }

  /**
   * Invokes the LLM (Gemini or Ollama) to produce structured candidate profile data.
   */
  async extract(text: string, heuristicSeed?: RawExtractedData): Promise<RawExtractedData> {
    const systemPrompt = `You are an expert technical recruiter and document intelligence parser.
Analyze the candidate's resume/CV text and extract structured information into strict JSON.

Rules:
1. Extract canonical skill names (e.g. "TypeScript", "PostgreSQL", "Kubernetes", "Next.js", "Docker").
2. Estimate accurate years of experience from employment dates whenever possible.
3. Classify skill category into one of: "language", "framework", "database", "cloud_devops", "architecture", "tools", "other".
4. Identify inferred target job titles (e.g. "Senior Backend Engineer", "Distributed Systems Engineer").
5. Infer seniority ("entry" | "mid" | "senior" | "lead") and preferred work modes ("remote" | "hybrid" | "onsite").
6. Extract career experience history with company, dates, bullet summary, and skills used in that role.
7. Headline should be concise: e.g. "Senior Backend Engineer | Distributed Systems & Kafka".
8. bioSummary should be a 2-3 sentence narrative highlighting core strengths and technical passion.`;

    const seedHint =
      heuristicSeed && heuristicSeed.skills.length > 0
        ? `\n\nDetected keyword signals: ${heuristicSeed.skills.map((s) => s.name).join(', ')}`
        : '';

    const userPrompt = `Candidate Resume/CV Content:
-----------------------------
${text.slice(0, 12000)}
-----------------------------
${seedHint}

Extract the structured candidate data now in valid JSON format.`;

    const responseSchema = {
      type: 'OBJECT',
      properties: {
        headline: { type: 'STRING' },
        bioSummary: { type: 'STRING' },
        skills: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              name: { type: 'STRING' },
              category: {
                type: 'STRING',
                enum: [
                  'language',
                  'framework',
                  'database',
                  'cloud_devops',
                  'architecture',
                  'tools',
                  'other',
                ],
              },
              years: { type: 'NUMBER' },
              contextSnippet: { type: 'STRING' },
            },
            required: ['name'],
          },
        },
        targetTitles: { type: 'ARRAY', items: { type: 'STRING' } },
        inferredSeniority: { type: 'ARRAY', items: { type: 'STRING' } },
        inferredWorkModes: { type: 'ARRAY', items: { type: 'STRING' } },
        experiences: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              title: { type: 'STRING' },
              company: { type: 'STRING' },
              location: { type: 'STRING' },
              workMode: { type: 'STRING' },
              startDate: { type: 'STRING' },
              endDate: { type: 'STRING' },
              isCurrent: { type: 'BOOLEAN' },
              summary: { type: 'STRING' },
              skills: { type: 'ARRAY', items: { type: 'STRING' } },
            },
            required: ['title'],
          },
        },
      },
      required: ['skills', 'targetTitles', 'inferredSeniority', 'inferredWorkModes'],
    };

    const normalizeCategory = (cat?: string): any => {
      if (!cat) return 'other';
      const lower = cat.toLowerCase().trim();
      if (lower.includes('language') || lower === 'languages') return 'language';
      if (lower.includes('framework') || lower === 'frontend' || lower === 'backend')
        return 'framework';
      if (lower.includes('database') || lower.includes('persistence')) return 'database';
      if (lower.includes('cloud') || lower.includes('devops') || lower.includes('infrastructure'))
        return 'cloud_devops';
      if (lower.includes('architecture') || lower.includes('systems') || lower.includes('async'))
        return 'architecture';
      if (lower.includes('tool') || lower.includes('practice') || lower.includes('testing'))
        return 'tools';
      return 'other';
    };

    const raw = await this.harness.generateStructured<Record<string, unknown>>({
      systemPrompt,
      userPrompt,
      schema: z.record(z.unknown()),
      temperature: 0.1,
      responseSchema,
    });

    if (Array.isArray(raw.skills)) {
      raw.skills = (raw.skills as Array<Record<string, unknown>>).map((s) => ({
        ...s,
        category: normalizeCategory(s.category as string | undefined),
      }));
    }

    return RawExtractedDataSchema.parse(raw);
  }
}
