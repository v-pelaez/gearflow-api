import { createHash, timingSafeEqual } from 'node:crypto';
import { Controller, Headers, HttpCode, Post, UnauthorizedException } from '@nestjs/common';
import {
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../../common/decorators/public.decorator';
import { AppConfigService } from '../../config/app-config.service';
import { DemoService } from './demo.service';

// Hashing first gives equal-length buffers, so the compare is constant-time for any input length.
function tokensMatch(provided: string, expected: string): boolean {
  const digest = (v: string): Buffer => createHash('sha256').update(v).digest();
  return timingSafeEqual(digest(provided), digest(expected));
}

@ApiTags('demo')
@Controller('demo')
export class DemoController {
  constructor(
    private readonly demo: DemoService,
    private readonly config: AppConfigService,
  ) {}

  // Stricter than the global limit so the token cannot be brute-forced, yet an external scheduler is fine.
  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('reset')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Truncate and re-seed the demo data (public, token-guarded, DEMO_MODE only)',
  })
  @ApiHeader({ name: 'X-Demo-Reset-Token', required: true })
  @ApiOkResponse({ description: 'Demo data re-seeded; returns the reset timestamp' })
  @ApiUnauthorizedResponse({ description: 'Missing or invalid reset token' })
  @ApiTooManyRequestsResponse({ description: 'Rate limit exceeded' })
  async reset(
    @Headers('x-demo-reset-token') token: string | undefined,
  ): Promise<{ resetAt: string }> {
    const expected = this.config.get('DEMO_RESET_TOKEN');
    if (!token || !expected || !tokensMatch(token, expected)) {
      throw new UnauthorizedException('Invalid demo reset token');
    }
    return { resetAt: (await this.demo.reset()).toISOString() };
  }
}
