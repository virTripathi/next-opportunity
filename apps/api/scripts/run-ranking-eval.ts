import * as fs from 'node:fs';
import * as path from 'node:path';
import { ConfigService } from '@nestjs/config';
import { DEFAULT_RANKING_WEIGHTS, NormalizedJob, SearchPreferences } from '@runglane/shared-types';
import { AppConfig } from '../src/config/configuration';
import { DeterministicScorerService } from '../src/ranking/funnel/deterministic-scorer.service';
import { LocalCoarseMatcher } from '../src/ranking/funnel/local-coarse-matcher.service';
import {
  BenchmarkJobEntry,
  evaluateRankingMetrics,
  ScoredBenchmarkItem,
} from '../src/ranking/eval/ranking-eval';

interface BenchmarkFile {
  name: string;
  description: string;
  candidate: {
    targetTitles: string[];
    skills: string[];
    workModes: string[];
    seniority: string[];
    totalExperienceYears: number;
    targetCompensation: string;
  };
  jobs: BenchmarkJobEntry[];
}

function getArgValue(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  return undefined;
}

function main() {
  const inputPath =
    getArgValue('--input') ?? path.resolve(__dirname, '../src/ranking/eval/benchmark-jobs.json');
  const outDir = getArgValue('--out-dir') ?? path.resolve(__dirname, '../../../eval-results');

  const benchmark = JSON.parse(fs.readFileSync(inputPath, 'utf8')) as BenchmarkFile;
  const prefs: SearchPreferences<Date> = {
    id: 'eval-pref',
    name: benchmark.name,
    targetTitles: benchmark.candidate.targetTitles,
    skills: benchmark.candidate.skills,
    locations: [],
    workModes: benchmark.candidate.workModes,
    seniority: benchmark.candidate.seniority,
    excludedCompanies: [],
    excludedKeywords: [],
    rankingWeights: DEFAULT_RANKING_WEIGHTS,
  };

  const configMock = {
    get: (key: keyof AppConfig) => {
      const defaults: Partial<Record<keyof AppConfig, number>> = {
        RANKING_WEIGHT_SKILLS: 0.45,
        RANKING_WEIGHT_TITLE: 0.3,
        RANKING_WEIGHT_SENIORITY: 0.15,
        RANKING_WEIGHT_WORK_MODE: 0.1,
        RANKING_COARSE_THRESHOLD: 0.35,
        RANKING_MAX_LLM_CANDIDATES: 15,
      };
      return defaults[key];
    },
  } as unknown as ConfigService<AppConfig, true>;

  const scorer = new DeterministicScorerService();
  const coarseMatcher = new LocalCoarseMatcher(configMock);

  const details: Array<
    ScoredBenchmarkItem & {
      title: string;
      company: string;
      note: string;
      unknownDimensions: string[];
      matchedSkills: string[];
      missingSkills: string[];
      coarseScore: number;
    }
  > = [];

  for (const entry of benchmark.jobs) {
    const job: NormalizedJob = {
      ...entry.job,
      postedAt: entry.job.postedAt ? new Date(entry.job.postedAt) : null,
    };
    const coarse = coarseMatcher.score(job, prefs);
    const det = scorer.evaluate(job, prefs, {
      totalExperienceYears: benchmark.candidate.totalExperienceYears,
      targetCompensation: benchmark.candidate.targetCompensation,
      targetSeniority: benchmark.candidate.seniority,
      targetWorkModes: benchmark.candidate.workModes,
    });

    details.push({
      id: entry.id,
      label: entry.label,
      score: det.finalScore,
      coarseEligible: coarse.isEligibleForLlm,
      title: job.title,
      company: job.company,
      note: entry.note,
      unknownDimensions: det.breakdown.unknownDimensions ?? [],
      matchedSkills: det.matchedSkills,
      missingSkills: det.missingSkills,
      coarseScore: coarse.coarseScore,
    });
  }

  const metrics = evaluateRankingMetrics(details);
  const ranked = [...details].sort((a, b) => b.score - a.score);

  fs.mkdirSync(outDir, { recursive: true });
  const jsonPath = path.join(outDir, 'ranking-eval-latest.json');
  const mdPath = path.join(outDir, 'ranking-eval-latest.md');

  const payload = {
    generatedAt: new Date().toISOString(),
    benchmark: benchmark.name,
    metrics,
    ranked,
  };
  fs.writeFileSync(jsonPath, JSON.stringify(payload, null, 2));

  const mdLines = [
    `# Ranking Evaluation Report (${benchmark.name})`,
    '',
    `Generated: ${payload.generatedAt}`,
    '',
    '## Metrics',
    `- Sample size: ${metrics.sampleSize}`,
    `- NDCG@10: **${metrics.ndcgAt10}**`,
    `- Precision@10: **${metrics.precisionAt10}**`,
    `- Stage-2 Recall (label >= 1): **${metrics.stage2Recall}**`,
    `- Spearman rho: **${metrics.spearmanRho}**`,
    `- MAE (vs label/2): **${metrics.mae}**`,
    `- False Positive Rate (label=0 & score >= 0.70): **${metrics.falsePositiveRate}**`,
    '',
    '## Ranked Results',
    '| Rank | Score | Label | Coarse | Role | Unknown | Matched | Missing |',
    '| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |',
    ...ranked.map(
      (r, idx) =>
        `| ${idx + 1} | ${r.score.toFixed(3)} | ${r.label} | ${r.coarseScore.toFixed(2)} (${r.coarseEligible ? 'pass' : 'prune'}) | ${r.title} (${r.company}) | ${r.unknownDimensions.join(', ') || '-'} | ${r.matchedSkills.length} | ${r.missingSkills.length} |`,
    ),
    '',
  ];
  fs.writeFileSync(mdPath, mdLines.join('\n'));

  console.log(JSON.stringify({ metrics, jsonPath, mdPath }, null, 2));
}

main();
