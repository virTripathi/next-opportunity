import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../config/configuration';

type Mail = { to: string; subject: string; text: string; id: string };
type Provider = 'resend' | 'brevo';
export type Submission = { provider: Provider } & (
  | { state: 'accepted'; messageId: string }
  | { state: 'unknown' | 'failed' | 'retry'; error: string }
);

@Injectable()
export class TransactionalMailService {
  constructor(private readonly config: ConfigService<AppConfig, true>) {}

  async send(mail: Mail): Promise<Submission> {
    const primary = await this.submit('resend', mail);
    // A timeout or 5xx may occur after acceptance. Only retry confirmed pre-acceptance failures.
    return primary.state === 'retry' ? this.submit('brevo', mail) : primary;
  }

  private async submit(provider: Provider, mail: Mail): Promise<Submission> {
    const from = this.config.get('EMAIL_FROM', { infer: true })!;
    const resend = provider === 'resend';
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (resend) {
      headers.Authorization = 'Bearer ' + this.config.get('RESEND_API_KEY', { infer: true });
      headers['Idempotency-Key'] = 'gmail-reminder/' + mail.id;
    } else {
      headers['api-key'] = this.config.get('BREVO_API_KEY', { infer: true })!;
    }
    const url = resend ? 'https://api.resend.com/emails' : 'https://api.brevo.com/v3/smtp/email';
    const payload = resend
      ? { from, to: [mail.to], subject: mail.subject, text: mail.text }
      : {
          sender: { email: from },
          to: [{ email: mail.to }],
          subject: mail.subject,
          textContent: mail.text,
        };
    try {
      const response = await fetch(url, {
        method: 'POST',
        redirect: 'error',
        headers,
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) {
        const status = response.status;
        return {
          provider,
          state: status === 429 ? 'retry' : status >= 500 || status === 408 ? 'unknown' : 'failed',
          error: provider + ' HTTP ' + status,
        };
      }
      const data = (await response.json()) as { id?: string; messageId?: string };
      const messageId = resend ? data.id : data.messageId;
      if (!messageId)
        return { provider, state: 'unknown', error: provider + ' returned no message ID' };
      return { provider, state: 'accepted', messageId };
    } catch (error) {
      const code = (error as { cause?: { code?: string } })?.cause?.code;
      const beforeConnect =
        code &&
        ['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'UND_ERR_CONNECT_TIMEOUT'].includes(code);
      return {
        provider,
        state: beforeConnect ? 'retry' : 'unknown',
        error:
          provider + ' ' + (code ?? (error instanceof Error ? error.message : 'submission failed')),
      };
    }
  }
}
