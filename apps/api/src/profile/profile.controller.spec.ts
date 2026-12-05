import { UnauthorizedException } from '@nestjs/common';
import { ProfileController } from './profile.controller';

describe('ProfileController', () => {
  const mockProfileService: any = {
    getProfile: jest.fn(),
    upsertProfile: jest.fn(),
    listExperiences: jest.fn(),
    addExperience: jest.fn(),
    updateExperience: jest.fn(),
    deleteExperience: jest.fn(),
  };

  let controller: ProfileController;

  beforeEach(() => {
    jest.clearAllMocks();
    controller = new ProfileController(mockProfileService);
  });

  it('delegates getProfile and upsertProfile for authenticated userId', async () => {
    mockProfileService.getProfile.mockResolvedValue({ id: 'user-1', name: 'Alex' });
    const prof = await controller.getProfile('user-1');
    expect(prof.id).toBe('user-1');

    await controller.updateProfile(
      {
        name: 'Alex Developer',
        targetTitles: ['Backend Engineer'],
        skills: [{ name: 'TypeScript', years: 5 }],
      } as any,
      'user-1',
    );
    expect(mockProfileService.upsertProfile).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({ name: 'Alex Developer' }),
    );
  });

  it('delegates CRUD for candidate experiences', async () => {
    await controller.listExperiences('user-1');
    expect(mockProfileService.listExperiences).toHaveBeenCalledWith('user-1');

    await controller.addExperience(
      {
        type: 'job',
        title: 'Senior Engineer',
        company: 'Acme',
      } as any,
      'user-1',
    );
    expect(mockProfileService.addExperience).toHaveBeenCalled();

    await controller.updateExperience('exp-1', { title: 'Staff Engineer' } as any);
    expect(mockProfileService.updateExperience).toHaveBeenCalledWith('exp-1', {
      title: 'Staff Engineer',
    });

    await controller.deleteExperience('exp-1');
    expect(mockProfileService.deleteExperience).toHaveBeenCalledWith('exp-1');
  });

  it('propagates UnauthorizedException when service rejects missing userId', async () => {
    mockProfileService.getProfile.mockRejectedValue(new UnauthorizedException());
    await expect(controller.getProfile('')).rejects.toThrow(UnauthorizedException);
  });

  it('supports partial profile updates such as skills-only updates without wiping omitted fields', async () => {
    await controller.updateProfile({ skills: [{ name: 'Go', years: 3 }] } as any, 'user-1');
    expect(mockProfileService.upsertProfile).toHaveBeenCalledWith('user-1', {
      skills: [{ name: 'Go', years: 3 }],
    });
  });
});
