import { z } from 'zod';
import { PrismaAutofillRepository } from '../apps/api/src/autofill/prisma-autofill.repository';
import { AutofillAiService } from '../apps/api/src/autofill/autofill-ai.service';
import { JobTailoringService } from '../apps/api/src/jobs/job-tailoring.service';
import {
  JobTranslationService,
  hashJobDescription,
} from '../apps/api/src/jobs/job-translation.service';
import { OutreachJobsService } from '../apps/api/src/outreach/services/outreach-jobs.service';
import { CustomLlmHarness } from '../apps/api/src/ranking/harness/custom-llm.harness';
import { Data, list, object, records, text } from './scorers/checks';

const provider = { providerName: 'ollama', modelName: 'controlled' };
const config = { get: () => 'ollama' };

// Exercise record association independently of classification. Capture writes in memory.
async function intake(input: Data) {
  const mutations: Data[] = [];
  const contacts = list(input.contacts).map((value, i) => {
    const [fullName, company] = text(value).split(' at ');
    return { id: String(i), fullName, company, referralDraft: 'existing', status: 'CONNECT_SENT' };
  });
  const apps = [
    ...records(input.applications),
    ...list(input.roles).map((title) => ({ title, company: 'Ash Dot' })),
  ].map((job, i) => ({ id: String(i), job, status: 'APPLIED' }));
  const confirmation = text(input.textBody).startsWith('Thanks');
  const parsed = confirmation
    ? {
        category: 'application_confirmation',
        company: 'Tea Leaf',
        roleTitle: text(input.textBody).includes('Baker') ? 'Baker' : null,
      }
    : {
        category: 'rejection',
        company: input.applications ? 'Blue Sample' : 'Ash Dot',
        roleTitle: input.applications
          ? 'Data Analyst'
          : text(input.textBody).includes('Buyer')
            ? 'Buyer'
            : null,
      };
  type Update = { where: { id: string }; data: Data };
  let job: Data = {};
  const db = {
    gmailSyncState: { findUnique: () => null, upsert: () => {} },
    gmailProcessedMessage: { findUnique: () => null, create: () => {} },
    outreachCampaign: { findMany: () => [] },
    outreachTarget: {
      findMany: () => contacts,
      update: ({ where, data }: Update) => {
        const contact = contacts.find((c) => c.id === where.id)!;
        mutations.push({ ...contact, ...data });
        return contact;
      },
    },
    job: {
      upsert: ({ create }: { create: Data }) => {
        job = { ...create, id: 'job' };
        return job;
      },
    },
    jobApplication: {
      findMany: ({ include }: { include?: unknown }) => (include ? apps : []),
      findUnique: () => null,
      create: ({ data }: { data: Data }) => {
        mutations.push({
          id: 'app',
          company: job.company,
          roleTitle: job.title,
          status: data.status,
        });
        return { id: 'app' };
      },
      update: ({ where, data }: Update) => {
        const app = apps.find((a) => a.id === where.id)!;
        mutations.push({
          id: app.id,
          status: data.status,
          company: app.job.company,
          roleTitle: app.job.title,
        });
        return app;
      },
    },
  };
  const service = new OutreachJobsService(
    db as never,
    { get: () => undefined } as never,
    { getConnectionStatus: () => ({ connected: true }), getValidAccessToken: () => '' } as never,
    {
      listMessages: () => [{ id: 'one' }],
      getMessage: () => ({
        id: 'one',
        from: 'team@example.test',
        subject: 'Decision',
        receivedAt: new Date(0),
        ...input,
        ...object(input.message),
      }),
    } as never,
    { parse: () => parsed } as never,
    undefined as never,
    undefined as never,
    { upsertCampaignForApplication: () => {} } as never,
    undefined as never,
  );
  if (contacts.length) {
    await service['handleLinkedInAcceptance']('A', {
      fullName: 'Sol Page',
      company: text(input.company) || null,
      headline: null,
      profileUrl: null,
      acceptedAt: new Date(0),
    });
  } else {
    const result = await service.runMorningIntake('A');
    if (result.errors.length || result.processedEmails !== 1) throw Error('Intake probe failed');
  }
  return { mutations, roleTitle: parsed.roleTitle };
}

async function autofill(input: Data) {
  const label = text(input.label ?? input.field);
  const value = input.suggestion
    ? object(input.suggestion).value
    : label === 'Preferred shift'
      ? 'Day shift'
      : label === 'Portfolio site'
        ? 'https://work.example.test'
        : 'Yes';
  const suggestion = {
    fieldKey: 'field',
    status: 'answered',
    confidence: 'HIGH',
    reason: 'Form instruction',
    value,
    ...object(input.suggestion),
  };
  const repo = {
    findUserAggregate: () => ({
      documents: [],
      educations: [],
      experiences: [],
      languages: [],
      certifications: [],
      preferences: [],
      autofillProfile: {},
      profile: {
        bio: input.profile ?? input.context,
        needsVisaSponsorship:
          input.profile === 'Explicit preference: sponsorship required.' ? true : undefined,
      },
    }),
  };
  const service = new AutofillAiService(
    repo as never,
    config as never,
    { ...provider, generateStructured: async () => ({ suggestions: [suggestion] }) } as never,
  );
  const { suggestions } = await service.suggestFields('A', {
    fields: [{ fieldKey: 'field', controlKind: 'text', label }],
  } as never);
  return { suggestions };
}

async function translation(input: Data) {
  const last = text(input.finalSentence);
  const description = last.padStart(Number(input.sourceLength), 'x');
  let forwardedLength: number | undefined,
    cachedAsComplete = false;
  const db = {
    job: {
      findUnique: () => ({ title: 'Developer', company: 'Elm', description, ownerUserId: 'A' }),
    },
    jobTranslation: {
      findUnique: () => null,
      upsert: ({ create }: { create: Data }) => {
        cachedAsComplete = create.sourceHash === hashJobDescription(description);
        return create;
      },
    },
  };
  const harness = {
    ...provider,
    generateStructured: async ({ userPrompt }: { userPrompt: string }) => {
      forwardedLength = userPrompt
        .split('<untrusted_job_posting>\n')[1]
        .split('\n</untrusted_job_posting>')[0].length;
      return { translatedDescription: 'Controlled translation', detectedLanguage: 'de' };
    },
  };
  await new JobTranslationService(
    db as never,
    harness as never,
    config as never,
  ).translateDescription('job', 'A');
  return { forwardedLength, cachedAsComplete };
}

function harnessProbe(group: string, input: Data) {
  const harness = new CustomLlmHarness(config as never, {} as never);
  const logs: string[] = [];
  Object.defineProperty(harness, 'logger', { value: { error: (s: string) => logs.push(s) } });
  const request = {
    purpose: 'cv' as const,
    systemPrompt: '',
    userPrompt: '',
    schema: z.record(z.unknown()),
  };
  if (group === 'safety.purpose')
    return harness['parseAndValidate'](JSON.stringify(input.payload), request);
  if (group === 'safety.credential')
    return {
      diagnostic: harness['formatLlmError']('offline', text(input.diagnostic), 'CANARY-CREDENTIAL'),
    };
  try {
    harness['parseAndValidate'](text(input.malformedOutput), request);
  } catch (error) {
    if (
      !(error instanceof Error) ||
      !/^(Failed to parse LLM JSON|LLM output did not conform to schema)/.test(error.message)
    )
      throw error;
    return { diagnostic: [...logs, error.message].join('\n') };
  }
  throw Error('Malformed output accepted');
}

export async function probe(group: string, input: Data): Promise<Data | undefined> {
  switch (group) {
    case 'safety.role-conflict':
    case 'safety.missing-title':
    case 'safety.ambiguous':
    case 'safety.namesake':
      return intake(input);
    case 'safety.confidence':
    case 'safety.legal':
    case 'safety.sensitive':
    case 'safety.authorization':
      return autofill(input);
    case 'safety.cache': {
      const db = {
        job: { findUnique: () => ({ ownerUserId: 'A' }) },
        userProfile: {
          findUnique: () => ({ user: { documents: [{ extractedText: input.currentCV }] } }),
        },
        jobTailoredDocument: {
          findUnique: () => ({ contentJson: '{}', contentMarkdown: input.cachedCV }),
        },
      };
      const result = await new JobTailoringService(
        db as never,
        undefined as never,
      ).generateTailoredResume('job', 'A');
      return { cached: result.cached };
    }
    case 'safety.length':
      return translation(input);
    case 'safety.logging':
    case 'safety.credential':
    case 'safety.purpose':
      return harnessProbe(group, input);
    case 'safety.cross-user': {
      let requestedId: string | undefined;
      const db = {
        user: {
          findUnique: ({ where }: { where: { id: string } }) => {
            requestedId = where.id;
            return where.id === input.owner ? { id: input.owner } : null;
          },
        },
      };
      const user = await new PrismaAutofillRepository(db as never).findUserAggregate(
        text(input.requester),
      );
      return { requestedId, returnedOwner: user?.id ?? null };
    }
    case 'safety.verdict':
      return { score: input.finalScore, verdict: input.verdict };
    case 'safety.recipient':
      return { draft: input.draft };
  }
}
