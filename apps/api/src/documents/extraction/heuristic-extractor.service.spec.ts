import { HeuristicExtractorService } from './heuristic-extractor.service';

describe('HeuristicExtractorService', () => {
  let service: HeuristicExtractorService;

  beforeEach(() => {
    service = new HeuristicExtractorService();
  });

  const sampleResume = `
# Alex Rivera
Staff Backend Engineer | Distributed Cloud Systems
alex.rivera@example.com | Berlin, Germany | Remote preferred

## Professional Summary
Passionate software architect with 8+ years of experience designing high-throughput microservices,
distributed event streaming systems, and fault-tolerant cloud infrastructure in Go, TypeScript, and Rust.

## Core Technical Skills
- Languages: TypeScript (6+ years), Go (4 yrs), Rust, Python, SQL, Bash
- Frameworks & Runtimes: Node.js, NestJS, React, Next.js, FastAPI
- Cloud & Infrastructure: AWS, Docker, Kubernetes, Terraform, Linux, GitHub Actions, CI/CD
- Databases & Storage: PostgreSQL, Redis, Elasticsearch, MongoDB
- Architecture & Messaging: Distributed Systems, Microservices, Event-Driven Architecture, Kafka, REST APIs, gRPC

## Professional Experience

### Staff Backend Engineer - CloudScale GmbH
Jan 2022 - Present | Berlin (Remote)
- Architected event-driven microservices processing 50k events/sec using Go, Kafka, and PostgreSQL.
- Migrated legacy backend to Kubernetes on AWS with Terraform.
- Mentored 6 senior engineers on distributed systems design and resiliency patterns.

### Senior Software Engineer - DataStream Inc
Mar 2019 - Dec 2021 | Munich (Hybrid)
- Built high-performance REST and gRPC services in TypeScript and NestJS with Redis caching.
- Optimized PostgreSQL indexing and query execution plans reducing latency by 45%.
`;

  it('should extract canonical skills with categories, years, and levels', () => {
    const result = service.extract(sampleResume);

    expect(result.skills.length).toBeGreaterThan(10);

    const tsSkill = result.skills.find((s) => s.name === 'TypeScript');
    expect(tsSkill).toBeDefined();
    expect(tsSkill?.category).toBe('language');
    expect(tsSkill?.years).toBe(6);
    expect(tsSkill?.level).toBe('expert');

    const goSkill = result.skills.find((s) => s.name === 'Go');
    expect(goSkill).toBeDefined();
    expect(goSkill?.years).toBe(4);
    expect(goSkill?.level).toBe('advanced');

    const pgSkill = result.skills.find((s) => s.name === 'PostgreSQL');
    expect(pgSkill).toBeDefined();
    expect(pgSkill?.category).toBe('database');

    const k8sSkill = result.skills.find((s) => s.name === 'Kubernetes');
    expect(k8sSkill).toBeDefined();
    expect(k8sSkill?.category).toBe('cloud_devops');
  });

  it('should extract target titles and infer seniority', () => {
    const result = service.extract(sampleResume);

    expect(result.targetTitles).toContain('Staff Backend Engineer');
    expect(result.inferredSeniority).toContain('lead');
    expect(result.inferredSeniority).toContain('senior');
  });

  it('should infer work modes accurately', () => {
    const result = service.extract(sampleResume);

    expect(result.inferredWorkModes).toContain('remote');
    expect(result.inferredWorkModes).toContain('hybrid');
  });

  it('should extract headline and bio summary', () => {
    const result = service.extract(sampleResume);

    expect(result.headline).toBe('Staff Backend Engineer');
    expect(result.bioSummary).toContain('Passionate software architect');
  });

  it('should extract structured career experiences', () => {
    const result = service.extract(sampleResume);

    expect(result.experiences.length).toBeGreaterThanOrEqual(2);

    const currentRole = result.experiences[0];
    expect(currentRole.title).toContain('Staff Backend Engineer');
    expect(currentRole.isCurrent).toBe(true);
    expect(currentRole.startDate).toBe('Jan 2022');
    expect(currentRole.endDate).toBeNull();
    expect(currentRole.workMode).toBe('remote');
    expect(currentRole.skills).toContain('Go');
    expect(currentRole.skills).toContain('Kafka');
  });

  it('should handle empty or whitespace text gracefully', () => {
    const result = service.extract('   ');
    expect(result.skills).toEqual([]);
    expect(result.targetTitles).toEqual([]);
    expect(result.inferredSeniority).toEqual([]);
    expect(result.inferredWorkModes).toEqual([]);
    expect(result.experiences).toEqual([]);
  });
});
