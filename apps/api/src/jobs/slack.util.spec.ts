import { HttpClientService } from '../common/http/http-client.service';
import { escapeSlackMrkdwn, notifyMissedJob } from './slack.util';

describe('slack.util security', () => {
  let postSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    postSpy = jest.spyOn(HttpClientService.prototype, 'post').mockResolvedValue({
      status: 200,
      statusText: 'OK',
      data: 'ok',
      headers: new Headers(),
      durationMs: 1,
      attempts: 1,
    });
    process.env.SLACK_WEBHOOK_URL = 'https://hooks.slack.com/services/T00/B00/XXX';
  });

  afterEach(() => {
    postSpy.mockRestore();
    delete process.env.SLACK_WEBHOOK_URL;
  });

  it('escapes Slack mrkdwn special characters including formatting and newlines', () => {
    expect(
      escapeSlackMrkdwn(
        '<!here> & <https://evil.com|Click> *bold* _italic_ ~strike~ `code`\n>quote',
      ),
    ).toBe(
      "&lt;!here&gt; &amp; &lt;https://evil.com│Click&gt; ∗bold∗ \u200B_italic\u200B_ ∼strike∼ 'code' &gt;quote",
    );
  });

  it('escapes user-supplied title, message, domain, and metadata in notifyMissedJob', async () => {
    await notifyMissedJob({
      reportId: 'rep-1',
      url: 'https://jobs.example.com/1',
      domain: 'jobs.example.com',
      title: '<!channel> Senior Dev',
      message: 'Check <https://phish.example|this> & ```break```',
      hasSnapshot: true,
      metadata: { note: '<!everyone>' },
      userEmail: 'user@example.com',
    });

    expect(postSpy).toHaveBeenCalledTimes(1);
    const body = postSpy.mock.calls[0][1] as { blocks: unknown[] };
    const blockText = JSON.stringify(body.blocks);
    expect(blockText).not.toContain('<!channel>');
    expect(blockText).not.toContain('<!everyone>');
    expect(blockText).toContain('&lt;!channel&gt;');
  });
});
