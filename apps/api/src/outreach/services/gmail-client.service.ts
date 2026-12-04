import { Injectable, Optional } from '@nestjs/common';
import { HttpClientService } from '../../common/http/http-client.service';
import { GmailMessagePayload } from '../contracts/gmail-parser.interface';

interface GmailListResponse {
  messages?: Array<{ id: string; threadId: string }>;
}

interface GmailMessagePart {
  mimeType?: string;
  body?: { data?: string };
  parts?: GmailMessagePart[];
}

interface GmailApiMessage {
  id: string;
  threadId: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  payload?: GmailMessagePart & {
    headers?: Array<{ name: string; value: string }>;
  };
}

/**
 * Thin Gmail REST API v1 client routed through HttpClientService (redaction + retries).
 */
@Injectable()
export class GmailClientService {
  private readonly httpClient: HttpClientService;

  constructor(@Optional() httpClient?: HttpClientService) {
    this.httpClient = httpClient ?? new HttpClientService();
  }

  async listMessages(
    accessToken: string,
    query: string,
    maxResults = 30,
  ): Promise<Array<{ id: string; threadId: string }>> {
    const params = new URLSearchParams({
      q: query,
      maxResults: String(maxResults),
    });

    const res = await this.httpClient.get<GmailListResponse>(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages?${params.toString()}`,
      {
        serviceName: 'Gmail-API',
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );

    return res.data?.messages ?? [];
  }

  async getMessage(accessToken: string, messageId: string): Promise<GmailMessagePayload> {
    const res = await this.httpClient.get<GmailApiMessage>(
      `https://gmail.googleapis.com/gmail/v1/users/me/messages/${encodeURIComponent(messageId)}?format=full`,
      {
        serviceName: 'Gmail-API',
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );

    const msg = res.data;
    const headers = msg.payload?.headers ?? [];
    const headerVal = (name: string) =>
      headers.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? '';

    const { plain, html } = this.extractBodies(msg.payload);
    const links = this.extractLinks(html || plain);
    const textBody = (plain || this.stripHtml(html) || msg.snippet || '').trim();
    const receivedAt = msg.internalDate ? new Date(Number(msg.internalDate)) : new Date();

    return {
      id: msg.id,
      threadId: msg.threadId,
      subject: headerVal('Subject'),
      from: headerVal('From'),
      to: headerVal('To'),
      receivedAt,
      snippet: msg.snippet ?? '',
      textBody,
      links,
      labelIds: msg.labelIds ?? [],
    };
  }

  private extractBodies(part?: GmailMessagePart): { plain: string; html: string } {
    if (!part) return { plain: '', html: '' };
    let plain = '';
    let html = '';

    const walk = (node: GmailMessagePart) => {
      if (node.mimeType === 'text/plain' && node.body?.data && !plain) {
        plain = this.decodeBase64Url(node.body.data);
      } else if (node.mimeType === 'text/html' && node.body?.data && !html) {
        html = this.decodeBase64Url(node.body.data);
      }
      if (Array.isArray(node.parts)) {
        for (const child of node.parts) {
          walk(child);
        }
      }
    };

    walk(part);
    return { plain, html };
  }

  private decodeBase64Url(data: string): string {
    const normalized = data.replace(/-/g, '+').replace(/_/g, '/');
    return Buffer.from(normalized, 'base64').toString('utf-8');
  }

  private stripHtml(html: string): string {
    return html
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/gi, ' ')
      .replace(/&amp;/gi, '&')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private extractLinks(input: string): string[] {
    if (!input) return [];
    const matches = input.match(/https?:\/\/[^\s"'<>()]+/gi) ?? [];
    const seen = new Set<string>();
    for (const raw of matches) {
      const cleaned = raw.replace(/&amp;/g, '&').replace(/[.,;]+$/, '');
      seen.add(cleaned);
    }
    return Array.from(seen);
  }
}
