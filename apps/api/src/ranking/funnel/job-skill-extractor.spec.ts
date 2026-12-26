import {
  evaluateJobSkillFit,
  extractJobSkills,
  filterGroundedSkills,
  isSkillEvidencedInText,
} from './job-skill-extractor';

describe('job-skill-extractor', () => {
  const aisiDescription = [
    'About the role: We are hiring a Software Engineer to build simple, maintainable Python software',
    'to run large-scale multi-agent evaluations and monitor sandboxes on AWS, Kubernetes, Docker, and Linux.',
    'Strong focus on sandboxing, cybersecurity, and AI safety.',
  ].join(' ');

  it('extracts concrete technical skills from the job posting cleanly without hallucinating PyTorch/LangChain', () => {
    const skills = extractJobSkills('Software Engineer - Science of Evaluation', aisiDescription);
    expect(skills).toEqual(
      expect.arrayContaining(['Python', 'AWS', 'Kubernetes', 'Docker', 'Linux', 'Cybersecurity']),
    );
    expect(skills).not.toContain('PyTorch');
    expect(skills).not.toContain('LangChain');
    expect(skills).not.toContain('TypeScript');
    expect(skills).not.toContain('PHP');
  });

  it('computes matchedSkills and missingSkills against JD requirements rather than polluting gaps with unrelated CV skills', () => {
    const candidateSkills = [
      'TypeScript',
      'JavaScript',
      'PHP',
      'Laravel',
      'CakePHP',
      'React',
      'Node.js',
      'SQL',
      'AWS',
      'Docker',
      'Linux',
    ];

    const fit = evaluateJobSkillFit(
      'Software Engineer - Science of Evaluation',
      aisiDescription,
      candidateSkills,
    );

    expect(fit.matchedSkills).toEqual(expect.arrayContaining(['AWS', 'Docker', 'Linux']));
    expect(fit.matchedSkills).not.toContain('TypeScript');
    expect(fit.matchedSkills).not.toContain('PHP');

    expect(fit.missingSkills).toEqual(expect.arrayContaining(['Python', 'Kubernetes']));
    expect(fit.missingSkills).not.toContain('TypeScript');
    expect(fit.missingSkills).not.toContain('typescript');
    expect(fit.missingSkills).not.toContain('php');
    expect(fit.missingSkills).not.toContain('laravel');
    expect(fit.missingSkills).not.toContain('cakephp');
    expect(fit.missingSkills).not.toContain('aws');
  });

  it('handles aliases like Postgres/PostgreSQL and K8s/Kubernetes cleanly', () => {
    const fit = evaluateJobSkillFit(
      'Backend Engineer',
      'Experience with PostgreSQL, Kubernetes, and Node.js required.',
      ['Postgres', 'k8s', 'Node'],
    );
    expect(fit.score).toBe(1.0);
    expect(fit.missingSkills).toEqual([]);
  });

  it('filters out LLM-hallucinated or duplicate skills via filterGroundedSkills', () => {
    const jdText = `Software Engineer - Science of Evaluation ${aisiDescription}`;
    const candidateSkills = ['TypeScript', 'AWS', 'Docker', 'Laravel'];

    const grounded = filterGroundedSkills({
      jobText: jdText,
      candidateSkills,
      llmMatched: ['TypeScript', 'AWS', 'Docker', 'React'],
      llmMissing: ['Python', 'PyTorch', 'LangChain', 'aws', 'laravel', 'Kubernetes'],
      deterministicMatched: ['AWS', 'Docker'],
      deterministicMissing: ['Python', 'Kubernetes'],
    });

    expect(grounded.matchedSkills).toEqual(['AWS', 'Docker']);
    expect(grounded.missingSkills).toEqual(['Python', 'Kubernetes']);
  });

  it('checks token evidence cleanly for C++, C#, and non-word punctuation skills', () => {
    expect(isSkillEvidencedInText('Looking for C++ and C# engineers', 'C++')).toBe(true);
    expect(isSkillEvidencedInText('Looking for JavaScript engineers', 'Java')).toBe(false);
  });

  it('avoids bare "node" false positives in JD text while still matching Node candidate skills', () => {
    const iosTreeJob = 'Build SwiftUI apps managing tree node rendering and scene node graphs.';
    expect(extractJobSkills('Senior iOS Engineer', iosTreeJob)).not.toContain('Node.js');

    const fit = evaluateJobSkillFit(
      'Backend Engineer',
      'Build REST APIs with Node.js, AWS SQS, RAG, and MCP.',
      ['Node', 'AWS', 'SQS', 'RAG', 'MCP', 'REST APIs'],
    );
    expect(fit.score).toBe(1.0);
    expect(fit.missingSkills).toEqual([]);
  });

  it('weights nice-to-have skills lower than required skills', () => {
    const jd = [
      'Requirements:',
      'Strong TypeScript, NestJS, and PostgreSQL.',
      'Nice to have:',
      'Experience with Rust, Kubernetes, and Terraform.',
    ].join('\n');
    const fit = evaluateJobSkillFit('Backend Engineer', jd, ['TypeScript', 'NestJS', 'PostgreSQL']);
    // 3 required matched (3.0) out of 3.0 + 3 * 0.35 (4.05) => ~0.741 instead of 0.50
    expect(fit.score).toBeGreaterThan(0.7);
    expect(fit.score).toBeCloseTo(3 / 4.05, 2);
    expect(fit.missingSkills).toEqual(expect.arrayContaining(['Rust', 'Kubernetes', 'Terraform']));
  });

  it('caps single-skill coverage in long JDs so one generic hit never scores 100%', () => {
    const hardwareJd =
      'Racking and stacking servers, FPGAs, low-latency NICs, physical patching across three data centers, plus solid Linux skills for maintenance windows.';
    const fit = evaluateJobSkillFit('Data Center Operations Engineer', hardwareJd, [
      'TypeScript',
      'Linux',
    ]);
    expect(fit.matchedSkills).toEqual(['Linux']);
    expect(fit.score).toBeLessThanOrEqual(0.45);
  });
});
