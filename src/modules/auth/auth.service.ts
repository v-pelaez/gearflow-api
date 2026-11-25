import { Injectable, UnauthorizedException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { UsersService } from '../users/users.service';
import { TokenPair, TokenService } from './token.service';

@Injectable()
export class AuthService {
  // Verified against when the email is unknown, so response time does not reveal which emails exist.
  private dummyHash?: Promise<string>;

  constructor(
    private readonly users: UsersService,
    private readonly tokens: TokenService,
  ) {}

  async login(email: string, password: string): Promise<TokenPair> {
    const user = await this.users.findByEmail(email);
    const hash = user?.passwordHash ?? (await this.getDummyHash());
    const valid = await argon2.verify(hash, password).catch(() => false);
    // Same error as a bad password so the system account's existence is not revealed.
    if (!user || !valid || user.role === 'WEB_CHANNEL')
      throw new UnauthorizedException('Invalid credentials');
    return this.tokens.issuePair(user);
  }

  refresh(refreshToken: string): Promise<TokenPair> {
    return this.tokens.rotate(refreshToken);
  }

  logout(sessionId: string, userId: string): Promise<void> {
    return this.tokens.revoke(sessionId, userId);
  }

  private getDummyHash(): Promise<string> {
    this.dummyHash ??= argon2.hash('gearflow-dummy-password');
    return this.dummyHash;
  }
}
