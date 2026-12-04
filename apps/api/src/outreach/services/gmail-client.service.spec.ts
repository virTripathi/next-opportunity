import { GmailClientService } from './gmail-client.service';

describe('GmailClientService', () => {
  const httpClientMock: any = {
    get: jest.fn(),
  };

  let service: GmailClientService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new GmailClientService(httpClientMock);
  });

  it('lists Gmail messages with URL-encoded query and Bearer authorization header', async () => {
    httpClientMock.get.mockResolvedValue({
      data: { messages: [{ id: 'msg-1', threadId: 'thr-1' }] },
    });

    const messages = await service.listMessages('ya29.token', 'from:invitations@linkedin.com', 10);

    expect(messages).toEqual([{ id: 'msg-1', threadId: 'thr-1' }]);
    expect(httpClientMock.get).toHaveBeenCalledWith(
      expect.stringContaining('maxResults=10'),
      expect.objectContaining({
        headers: { Authorization: 'Bearer ya29.token' },
      }),
    );
  });

  it('decodes multipart base64url bodies, headers, and extracted HTTP links cleanly', async () => {
    const htmlBody =
      '<p>View role <a href="https://www.linkedin.com/in/jane-doe">Profile</a> &amp; apply</p>';
    const encodedHtml = Buffer.from(htmlBody, 'utf8')
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');

    httpClientMock.get.mockResolvedValue({
      data: {
        id: 'msg-2',
        threadId: 'thr-2',
        labelIds: ['INBOX'],
        snippet: 'Accepted',
        internalDate: String(new Date('2026-12-01T10:00:00Z').getTime()),
        payload: {
          headers: [
            { name: 'Subject', value: 'Jane Doe accepted your invitation' },
            { name: 'From', value: 'invitations@linkedin.com' },
            { name: 'To', value: 'candidate@example.com' },
          ],
          parts: [{ mimeType: 'text/html', body: { data: encodedHtml } }],
        },
      },
    });

    const parsed = await service.getMessage('ya29.token', 'msg-2');
    expect(parsed.subject).toBe('Jane Doe accepted your invitation');
    expect(parsed.links).toEqual(['https://www.linkedin.com/in/jane-doe']);
    expect(parsed.textBody).toContain('View role');
  });
});
