import { z } from 'zod';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type {
  AuthStatusResponse,
  AuthUser,
  ExtensionExchangeRequest,
  ExtensionHandoffCodeResponse,
  LoginRequest,
  RegisterRequest,
  TokenResponse,
  UserRole,
} from '@runglane/shared-types';

export const RegisterDtoSchema = z.object({
  email: z.string().trim().email('Invalid email address').max(255).toLowerCase(),
  password: z.string().refine((value) => {
    const length = Array.from(value).length;
    return length >= 15 && length <= 128 && new Set(value).size > 1;
  }, 'Use 15–128 characters and avoid repeated characters.'),
  name: z
    .string()
    .trim()
    .min(1, 'Name is required')
    .max(100)
    .regex(/^[^\r\n]+$/),
});

export const VerificationSchema = z.object({
  token: z.string().regex(/^[a-f0-9]{64}$/, 'Invalid verification link.'),
  binding: z.string().max(64).optional(),
  password: z.string().max(256).optional(),
});

export class VerificationPendingDto {
  @ApiProperty({ example: true })
  verificationRequired!: true;
  @ApiProperty({
    description: 'Short-lived browser binding. A link from the email is also required.',
  })
  binding!: string;
}

export class RegisterDto implements RegisterRequest {
  @ApiProperty({
    example: 'candidate@example.com',
    description: 'Unique email address of the user',
    maxLength: 255,
  })
  email!: string;

  @ApiProperty({
    example: 'long and unique passphrase',
    description: 'Password (15–128 characters)',
    minLength: 15,
    maxLength: 128,
  })
  password!: string;

  @ApiProperty({
    example: 'Jane Doe',
    description: 'Full name of the candidate',
    maxLength: 100,
  })
  name!: string;
}

export const LoginDtoSchema = z.object({
  email: z.string().email('Invalid email address').toLowerCase().trim(),
  password: z.string().min(1, 'Password is required'),
});

export class LoginDto implements LoginRequest {
  @ApiProperty({
    example: 'candidate@example.com',
    description: 'Registered user email address',
  })
  email!: string;

  @ApiProperty({
    example: 'long and unique passphrase',
    description: 'User password',
  })
  password!: string;
}

export const RefreshTokenDtoSchema = z.object({
  refreshToken: z.string().min(1, 'Refresh token is required').optional(),
});

export class RefreshTokenDto {
  @ApiPropertyOptional({
    example: '4f9b8c0e2a3d4f5g6h7i8j9k...',
    description: 'Optional refresh token if not provided in HttpOnly cookie',
  })
  refreshToken?: string;
}

export class UserSummaryDto implements AuthUser {
  @ApiProperty({
    example: 'usr_8c22ab88-6677-44aa-99aa-123456789abc',
    description: 'User unique identifier',
  })
  id!: string;

  @ApiProperty({ example: 'candidate@example.com', description: 'User email' })
  email!: string;

  @ApiProperty({ example: 'user', enum: ['user', 'admin'], description: 'Role assigned to user' })
  role!: UserRole | string;

  @ApiPropertyOptional({ example: 'Jane Doe', description: 'Display name' })
  name?: string;
}

export class AuthResponseDto implements Partial<TokenResponse> {
  @ApiProperty({
    example: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...',
    description: 'Signed JWT access token (15-min expiry)',
  })
  accessToken!: string;

  @ApiPropertyOptional({
    example: '4f9b8c0e2a3d4f5g6h7i8j9k...',
    description: 'Opaque refresh token (also set in HttpOnly cookie)',
  })
  refreshToken?: string;

  @ApiProperty({ type: UserSummaryDto, description: 'Authenticated user profile' })
  user!: UserSummaryDto;
}

export type AuthResponse = AuthResponseDto;

export class AuthMessageDto {
  @ApiProperty({ example: 'Logged out successfully', description: 'Operation status message' })
  message!: string;
}

export class AuthStatusDto implements AuthStatusResponse {
  @ApiPropertyOptional()
  hostedBeta?: boolean;
  @ApiProperty({
    example: 'community',
    enum: ['community', 'pro'],
    description: 'Active application edition',
  })
  edition!: 'community' | 'pro';

  @ApiProperty({
    example: false,
    description: 'Whether new user account registration is allowed',
  })
  registrationAllowed!: boolean;

  @ApiProperty({
    example: true,
    description: 'Whether an administrator account has already been registered',
  })
  hasAdmin!: boolean;

  @ApiProperty({
    example: 1,
    description: 'Total number of registered users in the database',
  })
  userCount!: number;
}

export interface JwtPayload {
  sub: string;
  email: string;
  role: string;
  iat?: number;
  exp?: number;
}

export class ExtensionHandoffCodeDto implements ExtensionHandoffCodeResponse {
  @ApiProperty({
    example: '9f8e7d6c5b4a3928172635445566778899aabbccddeeff001122334455667788',
    description: 'Single-use opaque handoff code (60-second TTL)',
  })
  code!: string;

  @ApiProperty({
    example: '2026-12-07T10:40:00.000Z',
    description: 'ISO 8601 UTC timestamp when the handoff code expires',
  })
  expiresAt!: string;
}

export const ExtensionExchangeDtoSchema = z.object({
  code: z
    .string()
    .trim()
    .min(16, 'Valid handoff code is required')
    .max(256, 'Handoff code exceeds maximum length'),
});

export class ExtensionExchangeDto implements ExtensionExchangeRequest {
  @ApiProperty({
    example: '9f8e7d6c5b4a3928172635445566778899aabbccddeeff001122334455667788',
    description: 'Single-use handoff code generated by POST /auth/extension-handoff',
  })
  code!: string;
}
