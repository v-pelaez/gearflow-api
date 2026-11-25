import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Roles } from '../../common/decorators/roles.decorator';
import type { PaginatedResult } from '../../common/pagination';
import { CreateModelDto } from './dto/create-model.dto';
import { ListModelsQueryDto } from './dto/list-models-query.dto';
import { ModelResponseDto, PaginatedModelsDto } from './dto/model-response.dto';
import { ModelsService } from './models.service';

@ApiTags('models')
@ApiBearerAuth()
@ApiUnauthorizedResponse({ description: 'Missing or invalid access token' })
@Controller('models')
export class ModelsController {
  constructor(private readonly models: ModelsService) {}

  @Get()
  @ApiOperation({
    summary: 'List equipment models (any authenticated role)',
    description: 'Paginated; filter by exact `category` and by `search` on name or sku.',
  })
  @ApiOkResponse({ type: PaginatedModelsDto })
  @ApiBadRequestResponse({ description: 'Invalid query parameters' })
  list(@Query() query: ListModelsQueryDto): Promise<PaginatedResult<ModelResponseDto>> {
    return this.models.list(query);
  }

  @Post()
  @Roles('ADMIN', 'MANAGER')
  @ApiOperation({ summary: 'Create an equipment model (roles: ADMIN, MANAGER)' })
  @ApiCreatedResponse({ type: ModelResponseDto })
  @ApiBadRequestResponse({ description: 'Invalid payload' })
  @ApiConflictResponse({ description: 'A model with this sku already exists' })
  @ApiForbiddenResponse({ description: 'Role not allowed' })
  create(@Body() dto: CreateModelDto): Promise<ModelResponseDto> {
    return this.models.create(dto);
  }
}
