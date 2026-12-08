import { OutreachController } from './outreach.controller';

describe('OutreachController', () => {
  const mockOutreachService: any = {
    getQueue: jest.fn(),
    resolveProfile: jest.fn(),
    bindOrRecordTarget: jest.fn(),
    updateTarget: jest.fn(),
  };

  const mockOutreachJobs: any = {
    runMorningIntake: jest.fn(),
    runEveningSync: jest.fn(),
  };

  const mockGmailOAuth: any = {
    getAuthUrl: jest.fn(),
    getConnectionStatus: jest.fn(),
    disconnect: jest.fn(),
  };

  let controller: OutreachController;

  beforeEach(() => {
    jest.clearAllMocks();
    controller = new OutreachController(mockOutreachService, mockOutreachJobs, mockGmailOAuth);
  });

  it('delegates getQueue, resolveProfile, bindTarget, and updateTarget scoped to userId', async () => {
    await controller.getQueue('user-1');
    expect(mockOutreachService.getQueue).toHaveBeenCalledWith('user-1');

    await controller.resolveProfile('user-1', {
      profileUrl: 'https://www.linkedin.com/in/jane-doe',
    });
    expect(mockOutreachService.resolveProfile).toHaveBeenCalledWith(
      'user-1',
      {
        profileUrl: 'https://www.linkedin.com/in/jane-doe',
      },
      { persist: false },
    );

    await expect(
      controller.resolveProfile('user-1', { profileUrl: 'javascript:alert(1)' }),
    ).rejects.toThrow();

    await controller.resolveAndSyncProfile('user-1', {
      profileUrl: 'https://www.linkedin.com/in/jane-doe',
    });
    expect(mockOutreachService.resolveProfile).toHaveBeenCalledWith(
      'user-1',
      {
        profileUrl: 'https://www.linkedin.com/in/jane-doe',
      },
      { persist: true },
    );

    await controller.bindTarget('user-1', {
      profileUrl: 'https://www.linkedin.com/in/jane-doe',
      platform: 'linkedin',
      fullName: 'Jane Doe',
    });
    expect(mockOutreachService.bindOrRecordTarget).toHaveBeenCalled();

    await controller.updateTarget('user-1', 'target-1', { status: 'CONNECTED' });
    expect(mockOutreachService.updateTarget).toHaveBeenCalledWith('user-1', 'target-1', {
      status: 'CONNECTED',
    });
  });

  it('delegates Gmail OAuth status/url/disconnect and morning/evening triggers', async () => {
    mockGmailOAuth.getAuthUrl.mockReturnValue('https://accounts.google.com/o/oauth2/v2/auth');
    expect(controller.getGmailAuthUrl('user-1', 'http://localhost:5173')).toEqual({
      url: 'https://accounts.google.com/o/oauth2/v2/auth',
    });

    await controller.getGmailStatus('user-1');
    expect(mockGmailOAuth.getConnectionStatus).toHaveBeenCalledWith('user-1');

    await controller.disconnectGmail('user-1');
    expect(mockGmailOAuth.disconnect).toHaveBeenCalledWith('user-1');

    await controller.runMorningIntake('user-1');
    await controller.runEveningSync('user-1');
    expect(mockOutreachJobs.runMorningIntake).toHaveBeenCalledWith('user-1');
    expect(mockOutreachJobs.runEveningSync).toHaveBeenCalledWith('user-1');
  });
});
