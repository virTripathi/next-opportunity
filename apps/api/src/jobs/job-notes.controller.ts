import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiParam, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { RequireStrictJwt } from '../auth/decorators/auth.decorators';
import {
  CreateJobNoteDto,
  CreateJobNoteSchema,
  UpdateJobNoteDto,
  UpdateJobNoteSchema,
} from './dto/job-application.dto';
import { JobNotesService } from './job-notes.service';

@ApiTags('Jobs')
@ApiBearerAuth('bearerAuth')
@RequireStrictJwt()
@Controller('jobs/:jobId/notes')
export class JobNotesController {
  constructor(private readonly jobNotesService: JobNotesService) {}

  @Get()
  @ApiOperation({
    summary: 'List user notes for a job',
    description: 'Retrieves all chronological notes written by the authenticated user for a job.',
  })
  @ApiParam({ name: 'jobId', description: 'Job UUID' })
  async listNotes(@CurrentUser('id') userId: string, @Param('jobId') jobId: string) {
    return this.jobNotesService.listNotes(jobId, userId);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @ApiOperation({
    summary: 'Add a note to a job',
    description: 'Creates a new note entry for the specified job.',
  })
  @ApiParam({ name: 'jobId', description: 'Job UUID' })
  @ApiBody({ type: CreateJobNoteDto })
  async createNote(
    @CurrentUser('id') userId: string,
    @Param('jobId') jobId: string,
    @Body() body: CreateJobNoteDto,
  ) {
    const validated = CreateJobNoteSchema.parse(body);
    return this.jobNotesService.createNote(jobId, userId, validated.content);
  }

  @Patch(':noteId')
  @ApiOperation({
    summary: 'Update a job note',
    description: 'Updates the content of an existing note owned by the authenticated user.',
  })
  @ApiParam({ name: 'jobId', description: 'Job UUID' })
  @ApiParam({ name: 'noteId', description: 'Note UUID' })
  @ApiBody({ type: UpdateJobNoteDto })
  async updateNote(
    @CurrentUser('id') userId: string,
    @Param('jobId') jobId: string,
    @Param('noteId') noteId: string,
    @Body() body: UpdateJobNoteDto,
  ) {
    const validated = UpdateJobNoteSchema.parse(body);
    return this.jobNotesService.updateNote(jobId, noteId, userId, validated.content);
  }

  @Delete(':noteId')
  @ApiOperation({
    summary: 'Delete a job note',
    description: 'Deletes an existing note owned by the authenticated user.',
  })
  @ApiParam({ name: 'jobId', description: 'Job UUID' })
  @ApiParam({ name: 'noteId', description: 'Note UUID' })
  async deleteNote(
    @CurrentUser('id') userId: string,
    @Param('jobId') jobId: string,
    @Param('noteId') noteId: string,
  ) {
    return this.jobNotesService.deleteNote(jobId, noteId, userId);
  }
}
