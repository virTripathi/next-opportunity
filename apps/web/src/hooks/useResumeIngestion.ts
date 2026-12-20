import { useState, useCallback } from 'react';
import { api } from '../api/client';
import type {
  CandidateSkill,
  DocumentExtractionResult,
  ExtractedExperience,
  LocationOption,
  Seniority,
  WorkMode,
} from '@nextop/shared-types';

export interface ParseResumeInput {
  file?: File | null;
  text?: string;
  title?: string;
}

export interface ParseResumeOutput {
  documentId: string | null;
  extraction: DocumentExtractionResult;
}

export interface SaveCandidateSetupInput {
  name: string;
  headline: string;
  bio: string;
  targetCompensation?: string;
  skills: CandidateSkill[];
  targetTitles: string[];
  targetWorkModes: WorkMode[];
  targetSeniority: Seniority[];
  authorizedCountries?: string[];
  preferredLocations?: LocationOption[];
  experiences?: ExtractedExperience[];
  documentId?: string | null;
}

/**
 * Shared hook encapsulating resume upload/parse extraction and profile/preferences persistence.
 */
export function useResumeIngestion() {
  const [isWorking, setIsWorking] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');

  const resolveTargetProvider = async (): Promise<'google_drive' | 'local'> => {
    const accounts =
      typeof api.getStorageAccounts === 'function' ? await api.getStorageAccounts() : [];
    return accounts.some((a) => a.provider === 'google_drive') ? 'google_drive' : 'local';
  };

  const storeResumeOnly = useCallback(
    async (file: File, title?: string): Promise<{ id: string }> => {
      setIsWorking(true);
      setStatusMessage('Storing resume...');
      try {
        const targetProvider = await resolveTargetProvider();
        return await api.uploadDocument(file, title || file.name, targetProvider, {
          skipAutoSync: true,
        });
      } finally {
        setIsWorking(false);
        setStatusMessage('');
      }
    },
    [],
  );

  const parseResume = useCallback(async (input: ParseResumeInput): Promise<ParseResumeOutput> => {
    const { file, text, title } = input;
    if (!file && !text?.trim()) {
      throw new Error('Select a resume file or paste resume text to continue.');
    }

    setIsWorking(true);
    try {
      if (file) {
        setStatusMessage('Uploading resume...');
        const targetProvider = await resolveTargetProvider();
        const doc = await api.uploadDocument(file, title || file.name, targetProvider, {
          skipAutoSync: true,
        });

        setStatusMessage('Extracting skills and roles...');
        const extraction = await api.extractDocument(doc.id, { syncAutofill: true });
        return { documentId: doc.id, extraction };
      }

      setStatusMessage('Parsing resume text...');
      const extraction = await api.parsePreview(text!.trim(), title || 'Resume.txt');
      return { documentId: null, extraction };
    } finally {
      setIsWorking(false);
      setStatusMessage('');
    }
  }, []);

  const saveCandidateSetup = useCallback(async (input: SaveCandidateSetupInput): Promise<void> => {
    if (input.skills.length === 0 && input.targetTitles.length === 0) {
      throw new Error('Add at least one skill or target role before continuing.');
    }

    setIsWorking(true);
    setStatusMessage('Saving profile...');
    try {
      await api.updateProfile({
        name: input.name.trim() || 'Candidate',
        headline: input.headline.trim() || input.targetTitles[0] || undefined,
        bio: input.bio.trim(),
        targetCompensation: input.targetCompensation?.trim() || undefined,
        skills: input.skills,
        targetTitles: input.targetTitles,
        targetWorkModes: input.targetWorkModes,
        targetSeniority: input.targetSeniority,
        targetWorkTypes: ['full_time', 'b2b'],
        ...(input.authorizedCountries !== undefined && {
          authorizedCountries: input.authorizedCountries,
        }),
        ...(input.preferredLocations !== undefined && {
          preferredLocations: input.preferredLocations,
          targetLocations: input.preferredLocations.map((l) => l.label),
        }),
      });

      await api.updatePreferences({
        skills: input.skills.map((s) => s.name).filter(Boolean),
        targetTitles: input.targetTitles,
        workModes: input.targetWorkModes,
        seniority: input.targetSeniority,
        ...(input.authorizedCountries !== undefined && {
          authorizedCountries: input.authorizedCountries,
        }),
        ...(input.preferredLocations !== undefined && {
          preferredLocations: input.preferredLocations,
          locations: input.preferredLocations.map((l) => l.label),
        }),
      });

      if (
        input.experiences &&
        input.experiences.length > 0 &&
        typeof api.createExperience === 'function'
      ) {
        for (const exp of input.experiences.slice(0, 10)) {
          if (!exp.title?.trim()) continue;
          await api
            .createExperience({
              type: 'job',
              title: exp.title.trim(),
              company: exp.company?.trim() || undefined,
              location: exp.location?.trim() || undefined,
              workMode: exp.workMode,
              employmentType: exp.employmentType,
              isCurrent: Boolean(exp.isCurrent),
              summary: exp.summary?.trim() || undefined,
              skills: exp.skills ?? [],
              notes: exp.anecdotes?.trim() || undefined,
            })
            .catch(() => {
              // Non-blocking individual experience persistence
            });
        }
      }
    } finally {
      setIsWorking(false);
      setStatusMessage('');
    }
  }, []);

  return {
    isWorking,
    statusMessage,
    parseResume,
    storeResumeOnly,
    saveCandidateSetup,
  };
}
