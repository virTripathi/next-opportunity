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

  it('should extract canonical skills with categories and years', () => {
    const result = service.extract(sampleResume);

    expect(result.skills.length).toBeGreaterThan(10);

    const tsSkill = result.skills.find((s) => s.name === 'TypeScript');
    expect(tsSkill).toBeDefined();
    expect(tsSkill?.category).toBe('language');
    expect(tsSkill?.years).toBe(6);

    const goSkill = result.skills.find((s) => s.name === 'Go');
    expect(goSkill).toBeDefined();
    expect(goSkill?.years).toBe(4);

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

  it('extracts autofill contact details, notice period, compensation, education, certifications, and languages', () => {
    const fullCv = `
# Virat Tripathi
Bengaluru, India | +91 9876543210 | virat@example.com
https://www.linkedin.com/in/virattripathi | https://github.com/virattripathi | https://virat.dev
Notice Period: 30 days | Expected CTC: 2800000 INR

## Education
- B.Tech in Computer Science - NIT Karnataka (2017 - 2021) CGPA: 8.9/10

## Certifications
- AWS Certified Solutions Architect - Amazon Web Services

## Languages
- English (Native), Hindi (Fluent)
`;
    const result = service.extract(fullCv);
    expect(result.autofillContact?.firstName).toBe('Virat');
    expect(result.autofillContact?.lastName).toBe('Tripathi');
    expect(result.autofillContact?.email).toBe('virat@example.com');
    expect(result.autofillContact?.phone).toContain('9876543210');
    expect(result.autofillContact?.city).toBe('Bengaluru');
    expect(result.autofillContact?.countryCode).toBe('IN');
    expect(result.autofillContact?.linkedinUrl).toBe('https://www.linkedin.com/in/virattripathi');
    expect(result.autofillContact?.githubUrl).toBe('https://github.com/virattripathi');
    expect(result.autofillContact?.portfolioUrl).toBe('https://virat.dev');
    expect(result.autofillContact?.noticePeriodDays).toBe(30);
    expect(result.autofillContact?.salaryCurrency).toBe('INR');
    expect(result.educations?.length).toBe(1);
    expect(result.educations?.[0].institution).toContain('NIT Karnataka');
    expect(result.educations?.[0].degree).toBe('B.Tech');
    expect(result.certifications?.length).toBe(1);
    expect(result.certifications?.[0].name).toBe('AWS Certified Solutions Architect');
    expect(result.languages?.map((l) => l.language)).toEqual(['English', 'Hindi']);
  });

  it('ignores comma-separated summary prose in location extraction and inline technical Languages sub-labels', () => {
    const trickyCv = `
VIRAT TRIPATHI
Software Engineer | Full-Stack Engineer
Backend-focused Full Stack Engineer with nearly 4 years of experience building and operating multi-tenant
platforms and distributed web systems. Experienced in Node.js/NestJS and PHP/Laravel, event-driven AWS workflows.
viratofficial07@gmail.com | +91 9695397301
TECHNICAL SKILLS
Languages: TypeScript, JavaScript (ES6+), PHP, SQL, HTML5, CSS3
Backend & APIs: Node.js, NestJS, Laravel, CakePHP, REST APIs, Microservices, WebSockets
EXPERIENCE
Software Engineer | Cimpress - Remote / India Dec 2024 - Present
- Built microservices.
EDUCATION
M.Sc. in Bioinformatics - Jamia Millia Islamia, New Delhi, India Oct 2021 - May 2023
`;
    const result = service.extract(trickyCv);
    expect(result.autofillContact?.city).toBeUndefined();
    expect(result.languages).toEqual([]);
  });

  it('skips inline programming Languages line and still extracts real spoken Languages section', () => {
    const cvWithBoth = `
# Jane Doe
Munich, Germany | jane@example.com
TECHNICAL SKILLS
Languages: TypeScript, Go, SQL
EXPERIENCE
Engineer - Acme Jan 2022 - Present
- Built APIs.
LANGUAGES
English (Fluent), German (Intermediate)
`;
    const result = service.extract(cvWithBoth);
    expect(result.autofillContact?.city).toBe('Munich');
    expect(result.autofillContact?.countryCode).toBe('DE');
    expect(result.languages?.map((l) => l.language)).toEqual(['English', 'German']);
  });
});
