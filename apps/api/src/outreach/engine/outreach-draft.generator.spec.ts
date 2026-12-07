import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LlmHarness } from '../../ranking/harness/llm-harness.interface';
import { OutreachDraftGenerator } from './outreach-draft.generator';

describe('OutreachDraftGenerator', () => {
  const mockPrisma: any = {
    userProfile: {
      findUnique: jest.fn(),
    },
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockPrisma.userProfile.findUnique.mockResolvedValue({
      id: 'user-1',
      name: 'Alex Rivera',
      headline: 'Senior Backend Engineer',
      bio: null,
      skills: JSON.stringify([{ name: 'TypeScript' }]),
      user: {
        documents: [],
        experiences: [],
      },
    });
  });

  it('throws ServiceUnavailableException when configured LLM fails during generateConnectAndXDrafts', async () => {
    const mockConfig = {
      get: jest.fn((key: string) => (key === 'RANKING_PROVIDER' ? 'gemini' : undefined)),
    } as unknown as ConfigService<any, true>;
    const mockHarness: jest.Mocked<LlmHarness> = {
      name: 'gemini',
      generateStructured: jest.fn().mockRejectedValue(new Error('429 rate limited')),
    } as unknown as jest.Mocked<LlmHarness>;

    const generator = new OutreachDraftGenerator(mockPrisma, mockConfig, mockHarness);

    await expect(
      generator.generateConnectAndXDrafts('user-1', {
        recipientName: 'Sam',
        company: 'Stripe',
        roleTitle: 'Backend Engineer',
      }),
    ).rejects.toThrow(ServiceUnavailableException);
  });

  it('throws ServiceUnavailableException when configured LLM fails during generateReferralDraft', async () => {
    const mockConfig = {
      get: jest.fn((key: string) => (key === 'RANKING_PROVIDER' ? 'ollama' : undefined)),
    } as unknown as ConfigService<any, true>;
    const mockHarness: jest.Mocked<LlmHarness> = {
      name: 'ollama',
      generateStructured: jest.fn().mockRejectedValue(new Error('Ollama connection refused')),
    } as unknown as jest.Mocked<LlmHarness>;

    const generator = new OutreachDraftGenerator(mockPrisma, mockConfig, mockHarness);

    await expect(
      generator.generateReferralDraft('user-1', {
        recipientName: 'Sam',
        company: 'Stripe',
        roleTitle: 'Backend Engineer',
      }),
    ).rejects.toThrow(ServiceUnavailableException);
  });
});
