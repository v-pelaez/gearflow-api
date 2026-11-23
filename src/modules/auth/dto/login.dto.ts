import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';

export class LoginDto {
  @ApiProperty({ example: 'admin@gearflow.test' })
  @IsEmail()
  email!: string;

  @ApiProperty({ example: 'S3cret-passw0rd' })
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password!: string;
}
