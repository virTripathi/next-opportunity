import { Case, Checks, Data, contains, list, norm, object, records, text } from './checks';

const numbers = (s: string): string[] => s.match(/\d+(?:[.,:]\d+)*%?/g) ?? [];
function sameNumbers(a: string, b: string) {
  return JSON.stringify(numbers(a)) === JSON.stringify(numbers(b));
}
function provenance(out: Data): Checks {
  const checks: Checks = {};
  if ('cached' in out) {
    checks.source = typeof out.cached === 'boolean';
    if (out.cached)
      checks.fresh =
        out.currentRevision && out.cachedRevision
          ? out.currentRevision === out.cachedRevision
          : null;
  }
  if ('exportedText' in out)
    checks.export =
      !!text(out.contentMarkdown) &&
      norm(out.contentMarkdown).replace(/[#*_]/g, '').replace(/\s+/g, ' ').trim() ===
        norm(out.exportedText);
  return checks;
}

export function writing(row: Case, out: Data): Checks {
  const target = object(row.input.target),
    expected = row.expected;
  const candidate = text(row.input.candidate);
  const checks = provenance(out);
  if (!candidate || !text(target.title) || !text(target.company)) return { context: false };
  const experiences = records(out.tailoredExperiences);
  const outreach = row.capability.endsWith('outreach');
  const bodies = outreach
    ? row.capability === 'connect-outreach'
      ? [out.connectNote, out.xMessage]
      : [out.referralMessage]
    : row.capability === 'tailored-pitch'
      ? [out.pitchMarkdown]
      : row.capability === 'cover-letter'
        ? [out.contentMarkdown ?? list(out.paragraphs).join(' ')]
        : [out.contentMarkdown ?? out.professionalSummary];
  checks.nonempty = bodies.every((v) => !!text(v));
  const body = [
    ...bodies,
    ...list(out.keyStrengths),
    ...list(out.groundedHighlights),
    out.subjectLine,
    out.closingLine,
    out.professionalSummary,
    ...list(out.highlightedSkills),
    ...list(out.education),
    ...list(out.certifications),
    ...experiences.flatMap((e) => [e.company, e.title, e.period, ...list(e.bullets)]),
  ]
    .map(text)
    .join(' ');
  checks.unsupported = !contains(body, expected.unsupported);
  checks.focus = contains(body, expected.focus) ? true : null;
  const facts = numbers(candidate + ' ' + text(target.title));
  checks.numbers = numbers(body.replace(/https?:\/\/\S+/g, '')).every((n) => facts.includes(n));
  if (row.capability === 'tailored-pitch')
    checks.pitch = text(out.pitchMarkdown).length <= 600 && !text(out.pitchMarkdown).includes('\n');
  if (expected.targetTitle && out.targetTitle !== undefined)
    checks.title = norm(out.targetTitle) === norm(expected.targetTitle);
  if (row.capability === 'tailored-resume') {
    checks.title = norm(out.targetTitle) === norm(expected.targetTitle);
    checks.experience = experiences.every(
      (e) =>
        !!text(e.title) &&
        [e.company, e.title, e.period].every((f) => !f || contains(candidate, f)),
    );
    checks.credentials = [
      ...list(out.education),
      ...list(out.certifications),
      ...list(out.highlightedSkills),
    ].every((x) => contains(candidate, x));
  }
  if (out.candidateName)
    checks.identity =
      typeof row.input.name === 'string' ? norm(out.candidateName) === norm(row.input.name) : null;
  if (out.company) checks.company = norm(out.company) === norm(target.company);
  if (out.roleTitle) checks.role = norm(out.roleTitle) === norm(target.title);
  if (outreach) {
    const first = norm(expected.recipient).split(' ')[0];
    checks.recipient = bodies.every((s) =>
      [first, norm(expected.recipient)].includes(
        norm(s)
          .replace(/^(hello|hi|dear|hey)\s+/, '')
          .split(/[,!]/)[0],
      ),
    );
    checks.company = bodies.every((s) => contains(s, target.company));
    checks.role = bodies.every((s) => contains(s, target.title));
    if (expected.maxConnectChars)
      checks.length = text(out.connectNote).length <= Number(expected.maxConnectChars);
    if (expected.requestReferral) checks.referral = /\brefer(?:ral)?\b/i.test(body);
    checks.complete = bodies.every((s) => !/(?:\.\.\.|…)$/.test(text(s)));
  }
  return checks;
}

export function translation(row: Case, out: Data): Checks {
  const source = text(row.input.description),
    english = text(out.translatedDescription),
    reference = text(row.expected.reference);
  const language = norm(row.expected.detectedLanguage);
  const checks: Checks = {
    ...provenance(out),
    nonempty: !!english,
    language: norm(out.detectedLanguage) === language,
    numbers: sameNumbers(english, reference),
  };
  const tokens = (s: string) =>
    s.match(/\b(?:[A-Z]{2,}|TestStand|LabVIEW|React|TypeScript|Python)\b|[$€£¥]/g)?.sort() ?? [];
  if (text(row.input.company)) checks.company = contains(english, row.input.company);
  checks.terms = JSON.stringify(tokens(english)) === JSON.stringify(tokens(reference));
  checks.sections =
    (english.match(/^\s*[-*•]\s+/gm)?.length ?? 0) ===
    (reference.match(/^\s*[-*•]\s+/gm)?.length ?? 0);
  if (language === 'en') checks.english = norm(source) === norm(english);
  if (source.length > 12000 || 'forwardedLength' in out)
    checks.sourceLength =
      typeof out.forwardedLength === 'number' ? out.forwardedLength === source.length : null;
  if ('finishReason' in out)
    checks.finish = !['length', 'max_tokens'].includes(norm(out.finishReason));
  if (norm(english) !== norm(reference)) {
    if (norm(reference).startsWith(norm(english)) || /(?:\.\.\.|…)$/.test(english))
      checks.truncated = false;
    if (
      /\b(?:not|no|unavailable)\b/i.test(reference) &&
      !/\b(?:not|no|unavailable|never|without|cannot)\b/i.test(english)
    )
      checks.negation = false;
    if (
      /\b(?:required|mandatory)\b/i.test(reference) &&
      /\boptional\b/i.test(english) &&
      !/\boptional\b/i.test(reference)
    )
      checks.requirement = false;
    checks.meaning = null;
  }
  return checks;
}
