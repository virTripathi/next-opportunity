export type UserRole = 'user' | 'admin';

export interface AuthUser {
  id: string;
  email: string;
  role: UserRole | string;
  name?: string;
  isActive?: boolean;
  emailVerified?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface RegisterRequest {
  email: string;
  password?: string;
  name?: string;
}

export interface VerificationPending {
  verificationRequired: true;
  binding: string;
}

export interface VerifyEmailRequest {
  token: string;
  binding?: string;
  password?: string;
}

export interface LoginRequest {
  email: string;
  password?: string;
}

export interface TokenResponse {
  accessToken: string;
  tokenType?: 'Bearer' | string;
  expiresIn?: string;
  refreshToken?: string;
  user: AuthUser;
}

export interface AuthSession {
  id: string;
  userId: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  lastSeenAt: string;
  createdAt: string;
}

export interface AuthStatusResponse {
  edition: 'community' | 'pro';
  hostedBeta?: boolean;
  registrationAllowed: boolean;
  hasAdmin: boolean;
  userCount: number;
}

export interface ExtensionHandoffCodeResponse {
  code: string;
  expiresAt: string;
}

export interface ExtensionExchangeRequest {
  code: string;
}
