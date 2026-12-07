import { z } from 'zod';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { HttpUrlSchema } from '@next-opportunity/shared-types';

const optionalTrimmedString = z.preprocess(
  (val) =>
    typeof val === 'string' && val.trim() === ''
      ? null
      : typeof val === 'string'
        ? val.trim()
        : val,
  z.string().nullable().optional(),
);

const optionalUrlString = z.preprocess(
  (val) =>
    typeof val === 'string' && val.trim() === ''
      ? null
      : typeof val === 'string'
        ? val.trim()
        : val,
  HttpUrlSchema.nullable().optional(),
);

const optionalDateInput = z.preprocess(
  (val) => (typeof val === 'string' && val.trim() === '' ? null : val),
  z.string().nullable().optional(),
);

export const WorkAuthRuleSchema = z.object({
  authorized: z.boolean(),
  requiresSponsorship: z.boolean(),
});

export const OptionalEeoPreferencesSchema = z.object({
  gender: optionalTrimmedString,
  veteranStatus: optionalTrimmedString,
  disabilityStatus: optionalTrimmedString,
});

export const UpsertAutofillProfileSchema = z.object({
  firstName: z.string().trim().min(1, 'First name is required'),
  middleName: optionalTrimmedString,
  lastName: z.string().trim().min(1, 'Last name is required'),
  preferredName: optionalTrimmedString,
  mobilePhone: optionalTrimmedString,
  homePhone: optionalTrimmedString,
  addressLine1: optionalTrimmedString,
  addressLine2: optionalTrimmedString,
  city: optionalTrimmedString,
  stateProvince: optionalTrimmedString,
  postalCode: optionalTrimmedString,
  countryCode: optionalTrimmedString,
  linkedinUrl: optionalUrlString,
  githubUrl: optionalUrlString,
  portfolioUrl: optionalUrlString,
  noticePeriodDays: z.number().int().min(0).max(3650).nullable().optional(),
  earliestStartDate: optionalDateInput,
  salaryExpectationMin: z.number().int().min(0).nullable().optional(),
  salaryExpectationMax: z.number().int().min(0).nullable().optional(),
  salaryCurrency: optionalTrimmedString,
  salaryPeriod: z.enum(['annual', 'monthly', 'hourly']).nullable().optional(),
  workAuthByCountry: z.record(z.string(), WorkAuthRuleSchema).default({}),
  eeoPreferences: OptionalEeoPreferencesSchema.nullable().optional(),
  preferredDocFormat: z.enum(['pdf', 'docx']).default('pdf'),
});

export type UpsertAutofillProfileInput = z.infer<typeof UpsertAutofillProfileSchema>;

export class UpsertAutofillProfileDto {
  @ApiProperty({ example: 'Virat' })
  firstName!: string;

  @ApiPropertyOptional({ example: null })
  middleName?: string | null;

  @ApiProperty({ example: 'Tripathi' })
  lastName!: string;

  @ApiPropertyOptional({ example: null })
  preferredName?: string | null;

  @ApiPropertyOptional({ example: '+91 9876543210' })
  mobilePhone?: string | null;

  @ApiPropertyOptional({ example: null })
  homePhone?: string | null;

  @ApiPropertyOptional({ example: '42 MG Road' })
  addressLine1?: string | null;

  @ApiPropertyOptional({ example: null })
  addressLine2?: string | null;

  @ApiPropertyOptional({ example: 'Bengaluru' })
  city?: string | null;

  @ApiPropertyOptional({ example: 'Karnataka' })
  stateProvince?: string | null;

  @ApiPropertyOptional({ example: '560001' })
  postalCode?: string | null;

  @ApiPropertyOptional({ example: 'IN' })
  countryCode?: string | null;

  @ApiPropertyOptional({ example: 'https://www.linkedin.com/in/example' })
  linkedinUrl?: string | null;

  @ApiPropertyOptional({ example: 'https://github.com/example' })
  githubUrl?: string | null;

  @ApiPropertyOptional({ example: 'https://example.dev' })
  portfolioUrl?: string | null;

  @ApiPropertyOptional({ example: 30 })
  noticePeriodDays?: number | null;

  @ApiPropertyOptional({ example: '2026-12-01' })
  earliestStartDate?: string | null;

  @ApiPropertyOptional({ example: 2500000 })
  salaryExpectationMin?: number | null;

  @ApiPropertyOptional({ example: 3200000 })
  salaryExpectationMax?: number | null;

  @ApiPropertyOptional({ example: 'INR' })
  salaryCurrency?: string | null;

  @ApiPropertyOptional({ enum: ['annual', 'monthly', 'hourly'] })
  salaryPeriod?: 'annual' | 'monthly' | 'hourly' | null;

  @ApiPropertyOptional({ type: Object })
  workAuthByCountry?: Record<string, { authorized: boolean; requiresSponsorship: boolean }>;

  @ApiPropertyOptional({ type: Object })
  eeoPreferences?: {
    gender?: string | null;
    veteranStatus?: string | null;
    disabilityStatus?: string | null;
  } | null;

  @ApiPropertyOptional({ enum: ['pdf', 'docx'], default: 'pdf' })
  preferredDocFormat?: 'pdf' | 'docx';
}

export const EducationSchema = z.object({
  institution: z.string().trim().min(1, 'Institution is required'),
  degree: optionalTrimmedString,
  fieldOfStudy: optionalTrimmedString,
  gpa: optionalTrimmedString,
  startDate: optionalDateInput,
  endDate: optionalDateInput,
  isCurrent: z.boolean().default(false),
  displayOrder: z.number().int().min(0).default(0),
});

export const UpdateEducationSchema = EducationSchema.partial();

export type CreateEducationInput = z.infer<typeof EducationSchema>;
export type UpdateEducationInput = z.infer<typeof UpdateEducationSchema>;

export class CreateEducationDto {
  @ApiProperty({ example: 'National Institute of Technology' })
  institution!: string;

  @ApiPropertyOptional({ example: 'Bachelor of Technology' })
  degree?: string | null;

  @ApiPropertyOptional({ example: 'Computer Science' })
  fieldOfStudy?: string | null;

  @ApiPropertyOptional({ example: '8.9/10' })
  gpa?: string | null;

  @ApiPropertyOptional({ example: '2016-08-01' })
  startDate?: string | null;

  @ApiPropertyOptional({ example: '2020-05-30' })
  endDate?: string | null;

  @ApiPropertyOptional({ default: false })
  isCurrent?: boolean;

  @ApiPropertyOptional({ default: 0 })
  displayOrder?: number;
}

export class UpdateEducationDto extends CreateEducationDto {}

export const CertificationSchema = z.object({
  name: z.string().trim().min(1, 'Certification name is required'),
  authority: optionalTrimmedString,
  credentialId: optionalTrimmedString,
  issueDate: optionalDateInput,
  expiryDate: optionalDateInput,
  credentialUrl: optionalUrlString,
});

export const UpdateCertificationSchema = CertificationSchema.partial();

export type CreateCertificationInput = z.infer<typeof CertificationSchema>;
export type UpdateCertificationInput = z.infer<typeof UpdateCertificationSchema>;

export class CreateCertificationDto {
  @ApiProperty({ example: 'AWS Certified Developer - Associate' })
  name!: string;

  @ApiPropertyOptional({ example: 'Amazon Web Services' })
  authority?: string | null;

  @ApiPropertyOptional({ example: 'AWS-DEV-12345' })
  credentialId?: string | null;

  @ApiPropertyOptional({ example: '2024-06-01' })
  issueDate?: string | null;

  @ApiPropertyOptional({ example: '2027-06-01' })
  expiryDate?: string | null;

  @ApiPropertyOptional({ example: 'https://aws.amazon.com/verification' })
  credentialUrl?: string | null;
}

export class UpdateCertificationDto extends CreateCertificationDto {}

export const LanguageSchema = z.object({
  language: z.string().trim().min(1, 'Language is required'),
  proficiency: z
    .enum(['native', 'fluent', 'professional', 'intermediate', 'basic'])
    .default('fluent'),
});

export const UpdateLanguageSchema = LanguageSchema.partial();

export type CreateLanguageInput = z.infer<typeof LanguageSchema>;
export type UpdateLanguageInput = z.infer<typeof UpdateLanguageSchema>;

export class CreateLanguageDto {
  @ApiProperty({ example: 'English' })
  language!: string;

  @ApiPropertyOptional({
    enum: ['native', 'fluent', 'professional', 'intermediate', 'basic'],
    default: 'fluent',
  })
  proficiency?: 'native' | 'fluent' | 'professional' | 'intermediate' | 'basic';
}

export class UpdateLanguageDto extends CreateLanguageDto {}

export const AiSuggestFieldSchema = z.object({
  fieldKey: z.string().trim().min(1),
  label: z.string().trim().min(1).max(600),
  sectionTitle: z.string().trim().max(300).optional(),
  controlKind: z.enum([
    'text',
    'textarea',
    'email',
    'tel',
    'number',
    'date',
    'select',
    'radio',
    'checkbox',
    'file',
    'custom_combobox',
  ]),
  required: z.boolean().optional().default(false),
  placeholder: z.string().max(300).optional(),
  maxLength: z.number().int().positive().nullable().optional(),
  options: z
    .array(
      z.object({
        value: z.string().max(300),
        label: z.string().max(300),
      }),
    )
    .max(400)
    .optional(),
  currentValue: z.string().max(2000).optional(),
});

export const AiSuggestSchema = z.object({
  fields: z.array(AiSuggestFieldSchema).min(1, 'At least one field is required').max(30),
  jobContext: z
    .object({
      title: z.string().max(300).optional(),
      company: z.string().max(300).optional(),
      url: z.string().max(2000).optional(),
      description: z.string().max(12000).optional(),
      atsPlatform: z.string().max(50).optional(),
    })
    .optional(),
  resumeId: z.string().max(120).optional(),
});

export type AiSuggestInput = z.infer<typeof AiSuggestSchema>;

export class AiSuggestDto {
  @ApiProperty({ type: Array })
  fields!: AiSuggestInput['fields'];

  @ApiPropertyOptional({ type: Object })
  jobContext?: AiSuggestInput['jobContext'];

  @ApiPropertyOptional()
  resumeId?: string;
}

export const BatchSaveApplicationAnswersSchema = z.object({
  answers: z
    .array(
      z.object({
        questionText: z.string().trim().min(1, 'Question text is required').max(600),
        answerText: z.string().trim().min(1, 'Answer text is required').max(8000),
        canonicalSlot: z.string().max(80).nullable().optional(),
        answerFormat: z.enum(['text', 'option', 'boolean']).optional().default('text'),
        source: z.enum(['ai_draft', 'manual', 'saved_answer']).optional().default('manual'),
      }),
    )
    .min(1, 'At least one answer is required')
    .max(50),
  jobUrl: z.string().max(2000).optional(),
  jobTitle: z.string().max(300).optional(),
  company: z.string().max(300).optional(),
});

export type BatchSaveApplicationAnswersDtoInput = z.infer<typeof BatchSaveApplicationAnswersSchema>;

export class BatchSaveApplicationAnswersDto {
  @ApiProperty({ type: Array })
  answers!: BatchSaveApplicationAnswersDtoInput['answers'];

  @ApiPropertyOptional()
  jobUrl?: string;

  @ApiPropertyOptional()
  jobTitle?: string;

  @ApiPropertyOptional()
  company?: string;
}

export const SyncFromCvSchema = z.object({
  documentId: z.string().uuid('documentId must be a valid UUID').optional(),
});

export class SyncFromCvDto {
  @ApiPropertyOptional({
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: 'Optional document UUID to sync from (defaults to primary CV)',
  })
  documentId?: string;
}
