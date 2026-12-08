import { Logger } from '@nestjs/common';
import { isSafeHttpUrl } from '@next-opportunity/shared-types';
import { HttpClientService } from '../common/http/http-client.service';

const logger = new Logger('SlackNotifier');
const httpClient = new HttpClientService();

/**
 * Escapes Slack mrkdwn special characters to prevent link/mention/formatting injection.
 */
export function escapeSlackMrkdwn(text: string): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/`/g, "'")
    .replace(/\|/g, '│')
    .replace(/\*/g, '∗')
    .replace(/_/g, '\u200B_')
    .replace(/~/g, '∼')
    .replace(/[\r\n]+/g, ' ')
    .trim();
}

function formatSlackLink(url: string, label: string): string {
  const safeLabel = escapeSlackMrkdwn(label);
  if (!isSafeHttpUrl(url)) {
    return safeLabel;
  }
  const cleanUrl = url.replace(/[<>]/g, '');
  return `<${cleanUrl}|${safeLabel}>`;
}

export function isSlackConfigured(): boolean {
  return Boolean(process.env.SLACK_WEBHOOK_URL && process.env.SLACK_WEBHOOK_URL.trim().length > 0);
}

export async function sendSlackAlert(text: string, blocks?: unknown[]): Promise<void> {
  const webhookUrl = process.env.SLACK_WEBHOOK_URL?.trim();
  if (!webhookUrl) {
    logger.warn('SLACK_WEBHOOK_URL not configured. Slack notification skipped.');
    return;
  }

  try {
    await httpClient.post(
      webhookUrl,
      { text, ...(blocks ? { blocks } : {}) },
      { timeoutMs: 5000, serviceName: 'Slack', responseType: 'text' },
    );
  } catch (err: any) {
    logger.error(`Failed to send Slack alert: ${err.message}`);
  }
}

export async function notifyMissedJob(payload: {
  reportId?: string;
  url: string;
  domain?: string;
  title?: string;
  message?: string;
  hasSnapshot?: boolean;
  metadata?: Record<string, unknown>;
  userEmail?: string;
}): Promise<void> {
  const safeTitle = payload.title ? escapeSlackMrkdwn(payload.title) : '';
  const titleText = safeTitle ? ` (${safeTitle})` : '';
  const text = `🔍 Missed Job Page Reported: ${escapeSlackMrkdwn(payload.url)}${titleText}`;
  const urlLink = formatSlackLink(payload.url, payload.title || payload.url);
  const metaPreview = escapeSlackMrkdwn(
    JSON.stringify(payload.metadata || {}, null, 2).slice(0, 1000),
  );
  const blocks: unknown[] = [
    {
      type: 'header',
      text: { type: 'plain_text', text: '🔍 Missed Job Page Reported' },
    },
    {
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*URL:* ${urlLink}\n*Domain:* \`${escapeSlackMrkdwn(payload.domain || 'unknown')}\`\n*Client DOM Snapshot:* ${payload.hasSnapshot ? '✅ Included (Tier 0)' : '⚠️ Not captured'}\n*Reported By:* ${escapeSlackMrkdwn(payload.userEmail || 'Anonymous')}\n*User Note:* ${escapeSlackMrkdwn(payload.message || 'None')}\n*Metadata:* \`\`\`${metaPreview}\`\`\``,
      },
    },
    {
      type: 'actions',
      elements: [
        {
          type: 'button',
          text: {
            type: 'plain_text',
            text: '⚡ Generate Parser PR',
            emoji: true,
          },
          style: 'primary',
          value: JSON.stringify({
            action: 'TRIGGER_AUTO_PR',
            reportId: payload.reportId,
            url: payload.url,
            domain: payload.domain,
          }),
          action_id: 'trigger_auto_pr',
        },
      ],
    },
  ];

  await sendSlackAlert(text, blocks);
}

export async function notifyJobFeedback(payload: {
  jobTitle: string;
  company: string;
  jobUrl: string;
  userEmail: string;
  feedback: string;
  pageMarkdown: string;
  hasSnapshot?: boolean;
}): Promise<void> {
  const safeJobTitle = escapeSlackMrkdwn(payload.jobTitle);
  const safeCompany = escapeSlackMrkdwn(payload.company);
  const text = `💬 Feedback for ${safeJobTitle} at ${safeCompany}`;
  const markdownSnippet = escapeSlackMrkdwn(payload.pageMarkdown.slice(0, 2000));
  const jobLink = formatSlackLink(payload.jobUrl, `${payload.jobTitle} (${payload.company})`);
  const blocks = [
    {
      type: 'header',
      text: { type: 'plain_text', text: '💬 Job Analysis Feedback' },
    },
    {
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*Job:* ${jobLink}\n*Client DOM Snapshot:* ${payload.hasSnapshot ? '✅ Included' : '⚠️ Not captured'}\n*User:* ${escapeSlackMrkdwn(payload.userEmail)}\n*Feedback:* ${escapeSlackMrkdwn(payload.feedback)}`,
      },
    },
    {
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*Page Markdown (Preview):*\n\`\`\`\n${markdownSnippet}\n\`\`\``,
      },
    },
  ];

  await sendSlackAlert(text, blocks);
}
