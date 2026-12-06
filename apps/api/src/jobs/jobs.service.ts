import { Injectable } from '@nestjs/common';
import { JobRepository, FindJobsOptions, FindRankedJobsOptions } from './jobs.repository';
import { JobRecord, RankedJobRecord, JobDetailResponse } from '@next-opportunity/shared-types';
import { NotFoundError } from '../common/errors';

@Injectable()
export class JobsService {
  constructor(private readonly jobRepository: JobRepository) {}

  async findAll(options?: FindJobsOptions): Promise<JobRecord[]> {
    return this.jobRepository.findAll(options);
  }

  async findRanked(options?: FindRankedJobsOptions): Promise<RankedJobRecord[]> {
    return this.jobRepository.findRanked(options);
  }

  async findById(id: string, userId?: string): Promise<JobRecord> {
    const job = await this.jobRepository.findById(id, userId);
    if (!job) throw new NotFoundError('Job', id);
    return job;
  }

  async findDetailById(id: string, userId: string): Promise<JobDetailResponse> {
    const detail = await this.jobRepository.findDetailById(id, userId);
    if (!detail) throw new NotFoundError('Job', id);
    return detail;
  }

  async count(): Promise<number> {
    return this.jobRepository.count();
  }
}
