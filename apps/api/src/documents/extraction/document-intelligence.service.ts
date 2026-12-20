import { HttpException, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../../config/configuration';
import { RequestContext } from '../../common/context/request-context';
import { LlmQuotaExceededError } from '../../ranking/harness/llm-quota-exceeded.error';
import { HeuristicExtractorService } from './heuristic-extractor.service';
import { LlmExtractorService } from './llm-extractor.service';
import { CandidateContext, ReconciliationService } from './reconciliation.service';
import { DocumentExtractionResult, RawExtractedData } from '@nextop/shared-types';

@Injectable()
export class DocumentIntelligenceService {
  private readonly logger = new Logger(DocumentIntelligenceService.name);

  constructor(
    private readonly heuristicExtractor: HeuristicExtractorService,
    private readonly llmExtractor: LlmExtractorService,
    private readonly reconciliationService: ReconciliationService,
    private readonly configService: ConfigService<AppConfig, true>,
  ) {}

  /**
   * Executes the hybrid two-tier extraction pipeline:
   * Tier 1: Local heuristic tokenizer & section detector.
   * Tier 2: Structured LLM extractor (Gemini/Ollama) with strict Zod validation.
   * Fallback: If Tier 2 fails or is offline, falls back gracefully to Tier 1.
   */
  async extract(
    text: string,
    _metadata?: { documentId?: string; documentTitle?: string },
  ): Promise<{ data: RawExtractedData; modelUsed: string }> {
    if (!text || text.trim().length === 0) {
      return {
        data: {
          skills: [],
          targetTitles: [],
          inferredSeniority: [],
          inferredWorkModes: [],
          experiences: [],
        },
        modelUsed: 'none',
      };
    }

    // 1. Tier 1: Local heuristic extraction
    const heuristicData = this.heuristicExtractor.extract(text);

    // 2. Check LLM provider availability (HTTP uses BYOK, or explicitly scoped first-CV server allowance)
    const byok = RequestContext.getByokCredentials();
    const allowServerLlm = Boolean(RequestContext.getStore()?.allowServerLlmFallback);
    const provider = this.configService.get('RANKING_PROVIDER', { infer: true });
    const serverProviderAvailable = provider === 'gemini' || provider === 'ollama';
    const isLlmAvailable =
      Boolean(byok) ||
      (serverProviderAvailable && (allowServerLlm || RequestContext.getSource() !== 'http'));

    if (!isLlmAvailable) {
      this.logger.debug('LLM provider not active; using Tier 1 heuristic extractor.');
      return {
        data: heuristicData,
        modelUsed: 'heuristic-tier1',
      };
    }

    // 3. Tier 2: LLM Structured Extractor
    try {
      this.logger.debug(`Invoking Tier 2 LLM extractor (${this.llmExtractor.modelName})...`);
      let modelUsed = this.llmExtractor.modelName;
      const llmData = await this.llmExtractor.extract(text, heuristicData, (provider, model) => {
        modelUsed = provider + '-' + model;
      });

      // Merge any heuristic skills missed by LLM if needed
      const mergedSkills = [...llmData.skills];
      const existingSkillNames = new Set(llmData.skills.map((s) => s.name.toLowerCase()));
      for (const hSkill of heuristicData.skills) {
        if (!existingSkillNames.has(hSkill.name.toLowerCase())) {
          mergedSkills.push(hSkill);
          existingSkillNames.add(hSkill.name.toLowerCase());
        }
      }

      return {
        data: {
          ...llmData,
          skills: mergedSkills,
          headline: llmData.headline || heuristicData.headline,
          bioSummary: llmData.bioSummary || heuristicData.bioSummary,
          autofillContact: {
            ...heuristicData.autofillContact,
            ...llmData.autofillContact,
          },
          educations:
            llmData.educations && llmData.educations.length > 0
              ? llmData.educations
              : heuristicData.educations,
          certifications:
            llmData.certifications && llmData.certifications.length > 0
              ? llmData.certifications
              : heuristicData.certifications,
          languages:
            llmData.languages && llmData.languages.length > 0
              ? llmData.languages
              : heuristicData.languages,
        },
        modelUsed,
      };
    } catch (err: unknown) {
      if (
        err instanceof HttpException ||
        err instanceof LlmQuotaExceededError ||
        (this.configService.get('OPENAI_FALLBACK_ENABLED', { infer: true }) &&
          !byok &&
          provider === 'gemini')
      ) {
        throw err;
      }
      const msg = err instanceof Error ? err.message : String(err);
      this.logger.warn(
        `Tier 2 LLM extraction failed (${msg}). Falling back gracefully to Tier 1 heuristic extractor.`,
      );

      return {
        data: heuristicData,
        modelUsed: 'heuristic-tier1-fallback',
      };
    }
  }

  /**
   * Full extraction & diff pipeline returning both the reconciled result and raw extraction data
   * so callers can synchronize autofill in the same single pass without double LLM calls.
   */
  async extractAndReconcileWithRaw(
    text: string,
    context: CandidateContext,
    metadata?: { documentId?: string; documentTitle?: string },
  ): Promise<{ result: DocumentExtractionResult; rawData: RawExtractedData }> {
    const { data, modelUsed } = await this.extract(text, metadata);
    const diff = this.reconciliationService.computeDiff(data, context);

    const result = this.reconciliationService.buildResult(data, diff, {
      documentId: metadata?.documentId,
      documentTitle: metadata?.documentTitle,
      modelUsed,
    });
    return { result, rawData: data };
  }

  /**
   * Full extraction & diff pipeline:
   * Extracts entities and computes diff against candidate's profile and preferences.
   */
  async extractAndReconcile(
    text: string,
    context: CandidateContext,
    metadata?: { documentId?: string; documentTitle?: string },
  ): Promise<DocumentExtractionResult> {
    const { result } = await this.extractAndReconcileWithRaw(text, context, metadata);
    return result;
  }
}
