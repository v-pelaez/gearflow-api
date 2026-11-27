import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { ApiConflictResponse, ApiCreatedResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiAuth, ApiInvalidPayload, ApiPaginated, RolesWithDocs } from '../../common/swagger';
import type { PaginatedResult } from '../../common/pagination';
import { CreateModelDto } from './dto/create-model.dto';
import { ListModelsQueryDto } from './dto/list-models-query.dto';
import { ModelResponseDto, PaginatedModelsDto } from './dto/model-response.dto';
import { ModelsService } from './models.service';

@ApiTags('models')
@ApiAuth()
@Controller('models')
export class ModelsController {
  constructor(private readonly models: ModelsService) {}

  @Get()
  @ApiOperation({
    summary: 'List equipment models (any authenticated role)',
    description: 'Paginated; filter by exact `category` and by `search` on name or sku.',
  })
  @ApiPaginated(PaginatedModelsDto)
  list(@Query() query: ListModelsQueryDto): Promise<PaginatedResult<ModelResponseDto>> {
    return this.models.list(query);
  }

  @Post()
  @RolesWithDocs('ADMIN', 'MANAGER')
  @ApiOperation({ summary: 'Create an equipment model (roles: ADMIN, MANAGER)' })
  @ApiCreatedResponse({ type: ModelResponseDto })
  @ApiInvalidPayload()
  @ApiConflictResponse({ description: 'A model with this sku already exists' })
  create(@Body() dto: CreateModelDto): Promise<ModelResponseDto> {
    return this.models.create(dto);
  }
}
