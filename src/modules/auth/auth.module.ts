import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { UsersModule } from '../users/users.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { TokenService } from './token.service';

@Module({
  // Secrets differ per token type, so they are passed on every sign/verify call.
  imports: [JwtModule.register({}), UsersModule],
  controllers: [AuthController],
  providers: [AuthService, TokenService],
  // JwtModule is exported so the root-level JwtAuthGuard (APP_GUARD) can inject JwtService.
  exports: [TokenService, JwtModule],
})
export class AuthModule {}
