import { ApiProperty } from '@nestjs/swagger';
import { IsJWT } from 'class-validator';

export class RefreshDto {
  @ApiProperty({ description: 'Refresh token returned by login or a previous refresh' })
  @IsJWT()
  refreshToken!: string;
}
