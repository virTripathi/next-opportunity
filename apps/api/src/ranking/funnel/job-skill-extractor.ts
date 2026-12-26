interface SkillDefinition {
  canonical: string;
  aliases: string[];
}

const SKILL_TAXONOMY: readonly SkillDefinition[] = [
  { canonical: 'TypeScript', aliases: ['typescript'] },
  { canonical: 'JavaScript', aliases: ['javascript', 'ecmascript'] },
  { canonical: 'Python', aliases: ['python'] },
  { canonical: 'Go', aliases: ['golang'] },
  { canonical: 'Rust', aliases: ['rust'] },
  { canonical: 'Java', aliases: ['java'] },
  { canonical: 'C++', aliases: ['c++'] },
  { canonical: 'C#', aliases: ['c#', 'csharp'] },
  { canonical: 'PHP', aliases: ['php'] },
  { canonical: 'Ruby', aliases: ['ruby', 'ruby on rails', 'rails'] },
  { canonical: 'Kotlin', aliases: ['kotlin'] },
  { canonical: 'Swift', aliases: ['swift'] },
  { canonical: 'SQL', aliases: ['sql'] },
  { canonical: 'HTML5', aliases: ['html5', 'html'] },
  { canonical: 'CSS3', aliases: ['css3', 'css'] },
  // Avoid bare "node" in JD text so phrases like "DOM node" or "worker node" do not false-positive.
  { canonical: 'Node.js', aliases: ['node.js', 'nodejs', 'node js'] },
  { canonical: 'NestJS', aliases: ['nestjs'] },
  { canonical: 'Express', aliases: ['express.js', 'expressjs'] },
  { canonical: 'Django', aliases: ['django'] },
  { canonical: 'FastAPI', aliases: ['fastapi'] },
  { canonical: 'Flask', aliases: ['flask'] },
  { canonical: 'Laravel', aliases: ['laravel'] },
  { canonical: 'CakePHP', aliases: ['cakephp'] },
  { canonical: 'Spring Boot', aliases: ['spring boot', 'springframework'] },
  { canonical: '.NET', aliases: ['.net', 'dotnet', 'asp.net'] },
  { canonical: 'React', aliases: ['react', 'react.js', 'reactjs'] },
  { canonical: 'Next.js', aliases: ['next.js', 'nextjs'] },
  { canonical: 'Angular', aliases: ['angular'] },
  { canonical: 'Vue.js', aliases: ['vue', 'vue.js', 'vuejs'] },
  { canonical: 'Microfrontends', aliases: ['microfrontends', 'microfrontend', 'micro-frontend'] },
  { canonical: 'Tailwind CSS', aliases: ['tailwind', 'tailwindcss', 'tailwind css'] },
  { canonical: 'PostgreSQL', aliases: ['postgresql', 'postgres'] },
  { canonical: 'MySQL', aliases: ['mysql'] },
  { canonical: 'SQLite', aliases: ['sqlite'] },
  { canonical: 'Redis', aliases: ['redis'] },
  { canonical: 'MongoDB', aliases: ['mongodb', 'mongo'] },
  { canonical: 'DynamoDB', aliases: ['dynamodb'] },
  { canonical: 'Elasticsearch', aliases: ['elasticsearch'] },
  { canonical: 'pgvector', aliases: ['pgvector', 'vector database', 'vector db'] },
  { canonical: 'Prisma', aliases: ['prisma'] },
  { canonical: 'GraphQL', aliases: ['graphql'] },
  { canonical: 'REST APIs', aliases: ['rest api', 'rest apis', 'restful'] },
  { canonical: 'OpenAPI', aliases: ['openapi', 'swagger'] },
  { canonical: 'WebSockets', aliases: ['websockets', 'websocket'] },
  { canonical: 'gRPC', aliases: ['grpc'] },
  { canonical: 'OAuth2', aliases: ['oauth2', 'oauth 2', 'oauth'] },
  { canonical: 'SSO', aliases: ['single sign-on', 'single sign on', 'sso', 'saml', 'oidc'] },
  { canonical: 'Stripe', aliases: ['stripe', 'stripe connect'] },
  { canonical: 'Idempotency', aliases: ['idempotency', 'idempotent'] },
  { canonical: 'Microservices', aliases: ['microservices', 'microservice'] },
  {
    canonical: 'Distributed Systems',
    aliases: ['distributed systems', 'distributed architecture'],
  },
  { canonical: 'Event-Driven Architecture', aliases: ['event-driven', 'event driven'] },
  { canonical: 'Kafka', aliases: ['kafka', 'apache kafka'] },
  { canonical: 'RabbitMQ', aliases: ['rabbitmq'] },
  { canonical: 'AWS', aliases: ['aws', 'amazon web services'] },
  { canonical: 'AWS SQS', aliases: ['sqs', 'fifo sqs', 'aws sqs'] },
  { canonical: 'AWS SNS', aliases: ['sns', 'aws sns'] },
  { canonical: 'AWS S3', aliases: ['aws s3', 'amazon s3'] },
  { canonical: 'AWS EC2', aliases: ['aws ec2', 'amazon ec2', 'ec2'] },
  { canonical: 'CloudWatch', aliases: ['cloudwatch'] },
  { canonical: 'GCP', aliases: ['gcp', 'google cloud', 'google cloud platform'] },
  { canonical: 'Azure', aliases: ['azure', 'microsoft azure'] },
  { canonical: 'Docker', aliases: ['docker', 'containers', 'containerization'] },
  { canonical: 'Kubernetes', aliases: ['kubernetes', 'k8s'] },
  { canonical: 'Terraform', aliases: ['terraform'] },
  { canonical: 'Linux', aliases: ['linux', 'unix'] },
  { canonical: 'Git', aliases: ['git'] },
  { canonical: 'CI/CD', aliases: ['ci/cd', 'cicd', 'github actions', 'gitlab ci', 'jenkins'] },
  { canonical: 'Jest', aliases: ['jest'] },
  { canonical: 'Vitest', aliases: ['vitest'] },
  { canonical: 'Playwright', aliases: ['playwright'] },
  { canonical: 'Cypress', aliases: ['cypress'] },
  { canonical: 'PHPUnit', aliases: ['phpunit'] },
  { canonical: 'TDD', aliases: ['tdd', 'test-driven development', 'test driven development'] },
  {
    canonical: 'Automated Testing',
    aliases: ['automated tests', 'automated testing', 'unit tests', 'integration tests'],
  },
  { canonical: 'PyTorch', aliases: ['pytorch'] },
  { canonical: 'TensorFlow', aliases: ['tensorflow'] },
  { canonical: 'LangChain', aliases: ['langchain'] },
  { canonical: 'LLMs', aliases: ['llm', 'llms', 'large language model', 'large language models'] },
  { canonical: 'RAG', aliases: ['rag', 'retrieval augmented generation', 'retrieval-augmented'] },
  { canonical: 'MCP', aliases: ['model context protocol', 'mcp'] },
  { canonical: 'Embeddings', aliases: ['embeddings', 'semantic search'] },
  { canonical: 'OpenAI', aliases: ['openai'] },
  { canonical: 'Gemini', aliases: ['gemini api', 'google gemini', 'gemini'] },
  { canonical: 'Ollama', aliases: ['ollama'] },
  {
    canonical: 'AI Coding Tools',
    aliases: ['claude code', 'cursor', 'github copilot', 'ai coding agents', 'ai coding tools'],
  },
  {
    canonical: 'AI Agents',
    aliases: ['ai agents', 'ai agent', 'multi-agent', 'multi agent', 'agentic'],
  },
  {
    canonical: 'LLM Evaluation',
    aliases: ['llm evaluation', 'agentic evaluations', 'autograder', 'autograders', 'evals'],
  },
  { canonical: 'Machine Learning', aliases: ['machine learning', 'deep learning'] },
  { canonical: 'Sandboxing', aliases: ['sandboxing', 'sandboxes', 'sandbox'] },
  {
    canonical: 'Cybersecurity',
    aliases: ['cybersecurity', 'cyber security', 'software security', 'security clearance'],
  },
  { canonical: 'Figma', aliases: ['figma'] },
  { canonical: 'Adobe Photoshop', aliases: ['adobe photoshop', 'photoshop'] },
];

// Aliases accepted only when canonicalizing candidate-declared skills (not when scanning raw JDs).
const CANDIDATE_ONLY_ALIASES: Record<string, string> = {
  node: 'Node.js',
  s3: 'AWS S3',
  sqs: 'AWS SQS',
  sns: 'AWS SNS',
  ec2: 'AWS EC2',
};

const NICE_TO_HAVE_SECTION_HEADER =
  /^(?:#{1,4}\s*)?(?:nice[\s-]to[\s-]have|preferred(?:\s+qualifications|\s+skills)?|bonus(?:\s+points|\s+skills)?|good[\s-]to[\s-]have|desired(?:\s+skills)?|optional|would\s+be\s+a\s+plus)\b/i;
const REQUIRED_SECTION_HEADER =
  /^(?:#{1,4}\s*)?(?:requirements?|must[\s-]have|required(?:\s+qualifications|\s+skills)?|responsibilities|qualifications|what\s+you(?:'ll|\s+will)?\s+(?:bring|need|do)|who\s+you\s+are|about\s+the\s+role)\b/i;
const NICE_TO_HAVE_INLINE =
  /\b(nice[\s-]to[\s-]have|bonus|is\s+a\s+plus|a\s+plus|preferred|good[\s-]to[\s-]have|optional|familiarity\s+with|exposure\s+to)\b/i;
const NICE_TO_HAVE_WEIGHT = 0.35;

const ALIAS_TO_CANONICAL = new Map<string, string>();
const CANONICAL_TO_ALIASES = new Map<string, string[]>();

for (const def of SKILL_TAXONOMY) {
  const key = def.canonical.toLowerCase();
  ALIAS_TO_CANONICAL.set(key, def.canonical);
  CANONICAL_TO_ALIASES.set(key, def.aliases);
  for (const alias of def.aliases) {
    ALIAS_TO_CANONICAL.set(alias.toLowerCase(), def.canonical);
  }
}

export function canonicalizeSkill(skill: string): string {
  const trimmed = skill.trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();
  return ALIAS_TO_CANONICAL.get(lower) ?? CANDIDATE_ONLY_ALIASES[lower] ?? trimmed;
}

export function normalizeSkillKey(skill: string): string {
  return canonicalizeSkill(skill).toLowerCase().trim();
}

export function isTokenInText(text: string, token: string): boolean {
  const clean = token.trim();
  if (!clean || !text) return false;
  const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const delimiter = '[\\s,;:!?()\\[\\]{}"\'<>/]';
  return new RegExp(`(?:^|${delimiter})${escaped}(?:$|${delimiter}|\\.(?:\\s|$))`, 'i').test(text);
}

export function isSkillEvidencedInText(text: string, skill: string): boolean {
  if (!text || !skill) return false;
  const canonical = canonicalizeSkill(skill);
  const aliases = CANONICAL_TO_ALIASES.get(canonical.toLowerCase());
  if (aliases) {
    return aliases.some((alias) => isTokenInText(text, alias)) || isTokenInText(text, canonical);
  }

  if (isTokenInText(text, skill)) {
    return true;
  }

  // Allow multi-word phrasing check when all significant words (>2 chars) exist in text
  const parts = skill
    .toLowerCase()
    .split(/[^a-z0-9+#.]+/i)
    .filter((p) => p.length > 2);
  return parts.length >= 2 && parts.every((p) => isTokenInText(text, p));
}

export interface JobSkillRequirement {
  skill: string;
  weight: number;
  required: boolean;
}

/**
 * Classifies extracted JD skills into required (weight 1.0) vs nice-to-have/bonus (weight 0.35).
 */
export function extractWeightedJobSkills(
  title: string,
  description?: string | null,
): JobSkillRequirement[] {
  const mustHaveFound = new Set<string>();
  const niceToHaveFound = new Set<string>();

  const scanText = (segment: string, isNiceToHave: boolean) => {
    for (const def of SKILL_TAXONOMY) {
      if (def.aliases.some((alias) => isTokenInText(segment, alias))) {
        if (isNiceToHave) {
          niceToHaveFound.add(def.canonical);
        } else {
          mustHaveFound.add(def.canonical);
        }
      }
    }
  };

  if (title) {
    scanText(title, false);
  }

  const lines = (description ?? '').split(/\r?\n|(?<=[.!?])\s+/);
  let inNiceToHaveSection = false;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (NICE_TO_HAVE_SECTION_HEADER.test(line)) {
      inNiceToHaveSection = true;
      scanText(line, true);
      continue;
    }
    if (REQUIRED_SECTION_HEADER.test(line)) {
      inNiceToHaveSection = false;
      scanText(line, false);
      continue;
    }
    const lineIsNiceToHave = inNiceToHaveSection || NICE_TO_HAVE_INLINE.test(line);
    scanText(line, lineIsNiceToHave);
  }

  const results: JobSkillRequirement[] = [];
  for (const skill of mustHaveFound) {
    results.push({ skill, weight: 1.0, required: true });
  }
  for (const skill of niceToHaveFound) {
    if (!mustHaveFound.has(skill)) {
      results.push({ skill, weight: NICE_TO_HAVE_WEIGHT, required: false });
    }
  }
  return results;
}

export function extractJobSkills(title: string, description?: string | null): string[] {
  return extractWeightedJobSkills(title, description).map((r) => r.skill);
}

export interface JobSkillFitResult {
  score: number;
  jobRequiredCount: number;
  matchedSkills: string[];
  missingSkills: string[];
}

export function evaluateJobSkillFit(
  title: string,
  description: string | null | undefined,
  candidateSkills: string[],
): JobSkillFitResult {
  const jobText = `${title} ${description ?? ''}`;
  const weightedJobSkills = extractWeightedJobSkills(title, description);

  const candidateKeySet = new Set(candidateSkills.map((s) => normalizeSkillKey(s)).filter(Boolean));
  const cleanCandidateSkills = candidateSkills.map((s) => s.trim()).filter(Boolean);

  if (weightedJobSkills.length > 0) {
    const matchedSkills: string[] = [];
    const missingSkills: string[] = [];
    let matchedWeight = 0;
    let totalWeight = 0;

    for (const req of weightedJobSkills) {
      totalWeight += req.weight;
      if (candidateKeySet.has(req.skill.toLowerCase())) {
        matchedSkills.push(req.skill);
        matchedWeight += req.weight;
      } else {
        missingSkills.push(req.skill);
      }
    }

    // Also include non-taxonomy custom candidate skills explicitly mentioned in the JD
    const matchedKeys = new Set(matchedSkills.map((s) => s.toLowerCase()));
    for (const cand of cleanCandidateSkills) {
      const key = normalizeSkillKey(cand);
      if (!matchedKeys.has(key) && isSkillEvidencedInText(jobText, cand)) {
        matchedKeys.add(key);
        matchedSkills.push(canonicalizeSkill(cand));
        matchedWeight += 1.0;
        totalWeight += 1.0;
      }
    }

    let coverage = totalWeight > 0 ? matchedWeight / totalWeight : 0;
    // Prevent a single generic skill hit (e.g. only "Linux" in a hardware JD) from producing a 100% skills score.
    const descLength = (description ?? '').trim().length;
    if (totalWeight <= 1.0 && missingSkills.length === 0 && descLength >= 80) {
      coverage = Math.min(coverage, 0.45);
    }

    return {
      score: Number(Math.min(1.0, Math.max(0.0, coverage)).toFixed(3)),
      jobRequiredCount: matchedSkills.length + missingSkills.length,
      matchedSkills,
      missingSkills,
    };
  }

  // Fallback when JD contains no recognized taxonomy tokens: match candidate skills cleanly, never inventing CV skills as gaps
  if (cleanCandidateSkills.length === 0) {
    return { score: 0.0, jobRequiredCount: 0, matchedSkills: [], missingSkills: [] };
  }

  const matchedSkills: string[] = [];
  const seen = new Set<string>();
  for (const cand of cleanCandidateSkills) {
    const key = normalizeSkillKey(cand);
    if (!seen.has(key) && isSkillEvidencedInText(jobText, cand)) {
      seen.add(key);
      matchedSkills.push(canonicalizeSkill(cand));
    }
  }

  const ratio = matchedSkills.length > 0 ? matchedSkills.length / cleanCandidateSkills.length : 0.0;
  return {
    score: Number(ratio.toFixed(3)),
    jobRequiredCount: 0,
    matchedSkills,
    missingSkills: [],
  };
}

export function filterGroundedSkills(input: {
  jobText: string;
  candidateSkills: string[];
  llmMatched?: string[];
  llmMissing?: string[];
  deterministicMatched?: string[];
  deterministicMissing?: string[];
}): { matchedSkills: string[]; missingSkills: string[] } {
  const candidateKeys = new Set(
    input.candidateSkills.map((s) => normalizeSkillKey(s)).filter(Boolean),
  );

  const matched: string[] = [];
  const matchedKeys = new Set<string>();

  const addMatched = (raw: string) => {
    const canonical = canonicalizeSkill(raw);
    const key = canonical.toLowerCase();
    if (!key || matchedKeys.has(key)) return;
    if (!isSkillEvidencedInText(input.jobText, canonical)) return;
    if (candidateKeys.size > 0 && !candidateKeys.has(key)) return;
    matchedKeys.add(key);
    matched.push(canonical);
  };

  for (const s of input.deterministicMatched ?? []) addMatched(s);
  for (const s of input.llmMatched ?? []) addMatched(s);

  const missing: string[] = [];
  const missingKeys = new Set<string>();

  const addMissing = (raw: string) => {
    const canonical = canonicalizeSkill(raw);
    const key = canonical.toLowerCase();
    if (!key || missingKeys.has(key) || matchedKeys.has(key)) return;
    if (candidateKeys.has(key)) return;
    if (!isSkillEvidencedInText(input.jobText, canonical)) return;
    missingKeys.add(key);
    missing.push(canonical);
  };

  for (const s of input.llmMissing ?? []) addMissing(s);
  for (const s of input.deterministicMissing ?? []) addMissing(s);

  return { matchedSkills: matched, missingSkills: missing };
}
