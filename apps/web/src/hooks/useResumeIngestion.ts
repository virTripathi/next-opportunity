import { useState, useCallback } from 'react';
import { api } from '../api/client';
import type {
  CandidateSkill,
  DocumentExtractionResult,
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
  documentId?: string | null;
}

/**
 * Shared hook encapsulating resume upload/parse extraction and profile/preferences persistence.
 */
export function useResumeIngestion() {
  const [isWorking, setIsWorking] = useState(false);
  const [statusMessage, setStatusMessage] = useState('');

  const parseResume = useCallback(async (input: ParseResumeInput): Promise<ParseResumeOutput> => {
    const { file, text, title } = input;
    if (!file && !text?.trim()) {
      throw new Error('Select a resume file or paste resume text to continue.');
    }

    setIsWorking(true);
    try {
      if (file) {
        setStatusMessage('Uploading resume...');
        const accounts =
          typeof api.getStorageAccounts === 'function' ? await api.getStorageAccounts() : [];
        const targetProvider = accounts.some((a) => a.provider === 'google_drive')
          ? 'google_drive'
          : 'local';
        const doc = await api.uploadDocument(file, title || file.name, targetProvider);

        setStatusMessage('Extracting skills and roles...');
        const extraction = await api.extractDocument(doc.id);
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
    } finally {
      setIsWorking(false);
      setStatusMessage('');
    }
  }, []);

  return {
    isWorking,
    statusMessage,
    parseResume,
    saveCandidateSetup,
  };
}
