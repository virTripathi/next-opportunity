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
  { canonical: 'Node.js', aliases: ['node.js', 'nodejs', 'node'] },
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
  { canonical: 'Tailwind CSS', aliases: ['tailwind', 'tailwindcss', 'tailwind css'] },
  { canonical: 'PostgreSQL', aliases: ['postgresql', 'postgres'] },
  { canonical: 'MySQL', aliases: ['mysql'] },
  { canonical: 'Redis', aliases: ['redis'] },
  { canonical: 'MongoDB', aliases: ['mongodb', 'mongo'] },
  { canonical: 'Elasticsearch', aliases: ['elasticsearch'] },
  { canonical: 'Prisma', aliases: ['prisma'] },
  { canonical: 'GraphQL', aliases: ['graphql'] },
  { canonical: 'REST APIs', aliases: ['rest api', 'rest apis', 'restful'] },
  { canonical: 'gRPC', aliases: ['grpc'] },
  { canonical: 'Microservices', aliases: ['microservices', 'microservice'] },
  { canonical: 'Event-Driven Architecture', aliases: ['event-driven', 'event driven'] },
  { canonical: 'Kafka', aliases: ['kafka', 'apache kafka'] },
  { canonical: 'RabbitMQ', aliases: ['rabbitmq'] },
  { canonical: 'AWS', aliases: ['aws', 'amazon web services'] },
  { canonical: 'GCP', aliases: ['gcp', 'google cloud', 'google cloud platform'] },
  { canonical: 'Azure', aliases: ['azure', 'microsoft azure'] },
  { canonical: 'Docker', aliases: ['docker', 'containers', 'containerization'] },
  { canonical: 'Kubernetes', aliases: ['kubernetes', 'k8s'] },
  { canonical: 'Terraform', aliases: ['terraform'] },
  { canonical: 'Linux', aliases: ['linux', 'unix'] },
  { canonical: 'CI/CD', aliases: ['ci/cd', 'cicd', 'github actions', 'gitlab ci', 'jenkins'] },
  { canonical: 'PyTorch', aliases: ['pytorch'] },
  { canonical: 'TensorFlow', aliases: ['tensorflow'] },
  { canonical: 'LangChain', aliases: ['langchain'] },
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
  return ALIAS_TO_CANONICAL.get(trimmed.toLowerCase()) ?? trimmed;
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

export function extractJobSkills(title: string, description?: string | null): string[] {
  const combinedText = `${title} ${description ?? ''}`;
  const found: string[] = [];
  const seen = new Set<string>();

  for (const def of SKILL_TAXONOMY) {
    const isPresent = def.aliases.some((alias) => isTokenInText(combinedText, alias));
    if (isPresent) {
      const key = def.canonical.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        found.push(def.canonical);
      }
    }
  }

  return found;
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
  const jobSkills = extractJobSkills(title, description);

  const candidateKeySet = new Set(candidateSkills.map((s) => normalizeSkillKey(s)).filter(Boolean));
  const cleanCandidateSkills = candidateSkills.map((s) => s.trim()).filter(Boolean);

  if (jobSkills.length > 0) {
    const matchedSkills: string[] = [];
    const missingSkills: string[] = [];

    for (const reqSkill of jobSkills) {
      if (candidateKeySet.has(reqSkill.toLowerCase())) {
        matchedSkills.push(reqSkill);
      } else {
        missingSkills.push(reqSkill);
      }
    }

    // Also include non-taxonomy custom candidate skills explicitly mentioned in the JD
    const matchedKeys = new Set(matchedSkills.map((s) => s.toLowerCase()));
    for (const cand of cleanCandidateSkills) {
      const key = normalizeSkillKey(cand);
      if (!matchedKeys.has(key) && isSkillEvidencedInText(jobText, cand)) {
        matchedKeys.add(key);
        matchedSkills.push(canonicalizeSkill(cand));
      }
    }

    const totalDenominator = matchedSkills.length + missingSkills.length;
    const coverage = totalDenominator > 0 ? matchedSkills.length / totalDenominator : 0;

    return {
      score: Number(Math.min(1.0, Math.max(0.0, coverage)).toFixed(3)),
      jobRequiredCount: totalDenominator,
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
