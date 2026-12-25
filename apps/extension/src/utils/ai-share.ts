import {
  formatScoreLabel,
  type ExtractedJobData,
  type ExtensionIngestResponse,
} from '@runglane/shared-types';

export type AiShareTarget = 'chatgpt' | 'claude';

type ShareableRanking = ExtensionIngestResponse['ranking'];

const MAX_QUERY_PROMPT_CHARS = 1500;

function formatJobSummaryLines(job: ExtractedJobData, ranking?: ShareableRanking): string[] {
  const lines = [
    `Role: ${job.title} at ${job.company}`,
    `Location: ${job.location || 'Not specified'}`,
    `Work mode: ${job.workMode || 'Not specified'}`,
    `Compensation: ${job.rawSalary || 'Not specified'}`,
    `URL: ${job.applyUrl || job.canonicalUrl}`,
  ];

  if (ranking) {
    lines.push(
      `Match score: ${formatScoreLabel(ranking.score)}${ranking.verdict ? ` (${ranking.verdict})` : ''}`,
    );
    if (ranking.missingSkills?.length) {
      lines.push(`Gaps noted: ${ranking.missingSkills.join(', ')}`);
    }
  }

  return lines;
}

/**
 * Builds a concise URL-safe prompt for ChatGPT/Claude web query parameters.
 */
export function buildAiCompactPrompt(job: ExtractedJobData, ranking?: ShareableRanking): string {
  const header =
    'Please review this job role against my background, highlight any key blockers or gaps, and suggest how to tailor my application:';
  const summary = formatJobSummaryLines(job, ranking).join('\n');
  const description = (job.description || '').replace(/\s+/g, ' ').trim();

  const base = `${header}\n\n${summary}`;
  const remaining = MAX_QUERY_PROMPT_CHARS - base.length - 24;

  if (!description || remaining <= 120) {
    return base.slice(0, MAX_QUERY_PROMPT_CHARS);
  }

  const snippet =
    description.length > remaining ? `${description.slice(0, remaining - 3)}...` : description;

  return `${base}\n\nDescription excerpt:\n${snippet}`;
}

/**
 * Builds the full job + match context copied to clipboard for pasting into AI chats.
 */
export function buildAiFullContext(job: ExtractedJobData, ranking?: ShareableRanking): string {
  const lines = [
    ...formatJobSummaryLines(job, ranking),
    '',
    'Job Description:',
    job.description || 'No description extracted.',
  ];

  if (ranking?.explanation) {
    lines.push('', 'Initial Fit Summary:', ranking.explanation);
  }

  return lines.join('\n');
}

/**
 * Builds the web deep-link URL for ChatGPT or Claude with a pre-filled prompt.
 */
export function buildAiTargetUrl(target: AiShareTarget, prompt: string): string {
  const encoded = encodeURIComponent(prompt);
  if (target === 'claude') {
    return `https://claude.ai/new?q=${encoded}`;
  }
  return `https://chatgpt.com/?q=${encoded}`;
}

/**
 * Opens the role in ChatGPT or Claude web with a pre-filled prompt and copies full context to clipboard.
 */
export async function shareJobWithAi(
  target: AiShareTarget,
  job: ExtractedJobData,
  ranking?: ShareableRanking,
): Promise<{ url: string; copiedFullContext: boolean }> {
  const compactPrompt = buildAiCompactPrompt(job, ranking);
  const fullContext = buildAiFullContext(job, ranking);
  const url = buildAiTargetUrl(target, compactPrompt);

  let copiedFullContext = false;
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(fullContext);
      copiedFullContext = true;
    } catch {
      copiedFullContext = false;
    }
  }

  if (typeof chrome !== 'undefined' && chrome.tabs?.create) {
    chrome.tabs.create({ url });
  } else if (typeof window !== 'undefined') {
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  return { url, copiedFullContext };
}
