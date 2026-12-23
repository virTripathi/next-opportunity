import { MailModule } from '../mail/mail.module';
import { BetaRegistrationService } from './beta-registration.service';
import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AuthService } from './auth.service';
import { AuthController } from './auth.controller';
import { JwtStrategy } from './strategies/jwt.strategy';
import { StorageModule } from '../storage/storage.module';
import { AppConfig } from '../config/configuration';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { StrictJwtAuthGuard } from './guards/strict-jwt-auth.guard';
import { RolesGuard } from './guards/roles.guard';
import { ResourceOwnershipGuard } from './guards/resource-ownership.guard';
import { RegistrationGuard } from './guards/registration.guard';
import { CsrfOriginGuard } from './guards/csrf-origin.guard';

@Module({
  imports: [
    StorageModule,
    MailModule,
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService<AppConfig, true>) => ({
        secret: configService.get('JWT_SECRET', { infer: true }),
        signOptions: {
          expiresIn: configService.get('JWT_ACCESS_EXPIRATION', { infer: true }) as any,
        },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    BetaRegistrationService,
    AuthService,
    JwtStrategy,
    JwtAuthGuard,
    StrictJwtAuthGuard,
    RolesGuard,
    ResourceOwnershipGuard,
    RegistrationGuard,
    CsrfOriginGuard,
  ],
  exports: [
    AuthService,
    JwtAuthGuard,
    StrictJwtAuthGuard,
    RolesGuard,
    ResourceOwnershipGuard,
    RegistrationGuard,
    CsrfOriginGuard,
    JwtModule,
  ],
})
export class AuthModule {}
