import { z } from 'zod';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type {
  AuthStatusResponse,
  AuthUser,
  LoginRequest,
  RegisterRequest,
  TokenResponse,
  UserRole,
} from '@next-opportunity/shared-types';

export const RegisterDtoSchema = z.object({
  email: z.string().email('Invalid email address').max(255).toLowerCase().trim(),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters long')
    .max(128, 'Password must not exceed 128 characters')
    .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
    .regex(/[0-9]/, 'Password must contain at least one digit'),
  name: z.string().min(1, 'Name is required').max(100).trim(),
});

export class RegisterDto implements RegisterRequest {
  @ApiProperty({
    example: 'candidate@example.com',
    description: 'Unique email address of the user',
    maxLength: 255,
  })
  email!: string;

  @ApiProperty({
    example: 'StrongPass123!',
    description: 'Password (min 8 chars, at least 1 uppercase letter and 1 digit)',
    minLength: 8,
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
    example: 'StrongPass123!',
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
