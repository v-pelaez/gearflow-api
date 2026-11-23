import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Roles } from '../../common/decorators/roles.decorator';
import type { PaginatedResult } from '../../common/pagination';
import { ClientsService } from './clients.service';
import { ClientResponseDto, PaginatedClientsDto } from './dto/client-response.dto';
import { CreateClientDto } from './dto/create-client.dto';
import { ListClientsQueryDto } from './dto/list-clients-query.dto';
import { UpdateClientDto } from './dto/update-client.dto';

@ApiTags('clients')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing or invalid access token' })
@ApiForbiddenResponse({ description: 'Role not allowed' })
@Roles('ADMIN', 'MANAGER')
@Controller('clients')
export class ClientsController {
  constructor(private readonly clients: ClientsService) {}

  @Get()
  @ApiOperation({
    summary: 'List clients (roles: ADMIN, MANAGER)',
    description: 'Paginated; optionally filter by `isActive`.',
  })
  @ApiOkResponse({ type: PaginatedClientsDto })
  list(@Query() query: ListClientsQueryDto): Promise<PaginatedResult<ClientResponseDto>> {
    return this.clients.list(query);
  }

  @Post()
  @ApiOperation({ summary: 'Create a client (roles: ADMIN, MANAGER)' })
  @ApiCreatedResponse({ type: ClientResponseDto })
  @ApiBadRequestResponse({ description: 'Invalid payload' })
  @ApiConflictResponse({ description: 'A client with this taxId already exists' })
  create(@Body() dto: CreateClientDto): Promise<ClientResponseDto> {
    return this.clients.create(dto);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Update a client; taxId is immutable (roles: ADMIN, MANAGER)',
    description: 'Partial update of companyName, contactEmail and isActive.',
  })
  @ApiOkResponse({ type: ClientResponseDto })
  @ApiBadRequestResponse({ description: 'Invalid id or payload' })
  @ApiNotFoundResponse({ description: 'Client not found' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateClientDto,
  ): Promise<ClientResponseDto> {
    return this.clients.update(id, dto);
  }
}
