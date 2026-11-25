import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsNotEmpty, IsString } from 'class-validator';

export class CreateClientDto {
  @ApiProperty({ example: 'Acme Construction' })
  @IsString()
  @IsNotEmpty()
  companyName!: string;

  @ApiProperty({ example: 'B12345678', description: 'Unique tax identifier' })
  @IsString()
  @IsNotEmpty()
  taxId!: string;

  @ApiProperty({ example: 'billing@acme.test' })
  @IsEmail()
  contactEmail!: string;
}
