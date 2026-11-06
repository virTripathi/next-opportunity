import { Logger } from '@nestjs/common';
import { HttpClientService } from '../common/http/http-client.service';

const logger = new Logger('SlackNotifier');
const httpClient = new HttpClientService();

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
  const titleText = payload.title ? ` (${payload.title})` : '';
  const text = `🔍 Missed Job Page Reported: ${payload.url}${titleText}`;
  const blocks: unknown[] = [
    {
      type: 'header',
      text: { type: 'plain_text', text: '🔍 Missed Job Page Reported' },
    },
    {
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*URL:* <${payload.url}|${payload.title || payload.url}>\n*Domain:* \`${payload.domain || 'unknown'}\`\n*Client DOM Snapshot:* ${payload.hasSnapshot ? '✅ Included (Tier 0)' : '⚠️ Not captured'}\n*Reported By:* ${payload.userEmail || 'Anonymous'}\n*User Note:* ${payload.message || 'None'}\n*Metadata:* \`\`\`${JSON.stringify(payload.metadata || {}, null, 2).slice(0, 1000)}\`\`\``,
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
  const text = `💬 Feedback for ${payload.jobTitle} at ${payload.company}`;
  const markdownSnippet = payload.pageMarkdown.slice(0, 2000);
  const blocks = [
    {
      type: 'header',
      text: { type: 'plain_text', text: '💬 Job Analysis Feedback' },
    },
    {
      type: 'section',
      text: {
        type: 'mrkdwn',
        text: `*Job:* <${payload.jobUrl}|${payload.jobTitle} (${payload.company})>\n*Client DOM Snapshot:* ${payload.hasSnapshot ? '✅ Included' : '⚠️ Not captured'}\n*User:* ${payload.userEmail}\n*Feedback:* ${payload.feedback}`,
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

