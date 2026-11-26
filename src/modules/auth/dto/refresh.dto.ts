import { IsJWT } from 'class-validator';

export class RefreshDto {
  /** Refresh token returned by login or a previous refresh */
  @IsJWT()
  refreshToken!: string;
}
