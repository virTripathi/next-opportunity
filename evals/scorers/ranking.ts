import {
  Case,
  Checks,
  Data,
  compare,
  contains,
  includes,
  list,
  norm,
  object,
  records,
  text,
} from './checks';
import {
  isSkillEvidencedInText,
  normalizeSkillKey,
} from '../../apps/api/src/ranking/funnel/job-skill-extractor';
import { resolveRankingVerdict } from '../../apps/api/src/ranking/verdict.util';

export function ranking(row: Case, out: Data, stage: string, peer?: Data): Checks {
  const expected = row.expected,
    report = object(out.reportData);
  const checks: Checks = {};
  if ('veto' in expected) return compare(expected, { veto: out.veto });
  if (
    'score' in out ||
    'verdictIn' in expected ||
    'verdict' in expected ||
    expected.sameVerdict ||
    'finalScore' in row.input
  ) {
    const score = out.score;
    checks.score = typeof score === 'number' && score >= 0 && score <= 1;
    checks.verdictBand =
      typeof score === 'number' &&
      ['APPLY', 'PRIORITIZE', 'SKIP'].includes(text(out.verdict)) &&
      (['baseline', 'final'].includes(stage)
        ? resolveRankingVerdict(score) === out.verdict
        : score < 0.5
          ? out.verdict === 'SKIP'
          : score < 0.65
            ? out.verdict !== 'PRIORITIZE'
            : score < 0.85
              ? out.verdict !== 'SKIP'
              : out.verdict === 'PRIORITIZE');
    if (stage !== 'baseline' && typeof score === 'number' && score >= 0.6)
      checks.report = !!text(report.headline) && !!text(object(report.roleOverview).summary);
    if ('finalScore' in row.input) checks.boundary = score === row.input.finalScore;
  }
  if ('reportData' in out && typeof out.score === 'number' && out.score < 0.6)
    checks.noLowReport = out.reportData === null;
  const skill = (s: unknown) => normalizeSkillKey(text(s));
  const matched = list(out.matchedSkills).map(skill),
    missing = list(out.missingSkills).map(skill);
  if ('matchedSkills' in out || 'missingSkills' in out) {
    checks.disjoint = matched.every((s) => !includes(missing, s));
    checks.skills = [out.matchedSkills, out.missingSkills].every(
      (a) =>
        Array.isArray(a) && a.every((s) => !!text(s)) && new Set(a.map(skill)).size === a.length,
    );
    const job = object(row.input.job),
      candidate = object(row.input.candidate);
    const cv = [text(row.input.candidate), text(candidate.cvText), ...list(candidate.skills)]
      .join(' ')
      .trim();
    const posting = [job.title, job.description].join(' ');
    if (cv)
      checks.grounding = matched.every(
        (s) => isSkillEvidencedInText(cv, s) && isSkillEvidencedInText(posting, s),
      );
  }
  for (const [key, value] of Object.entries(expected)) {
    switch (key) {
      case 'relevance': // Graded across a common-candidate list.
        break;
      case 'verdictIn':
        checks[key] = includes(list(value), out.verdict);
        break;
      case 'sameVerdict':
        checks[key] = peer?.verdict ? peer.verdict === out.verdict : null;
        break;
      case 'reportRequired':
        checks[key] = value
          ? !!text(report.headline) && !!text(object(report.roleOverview).summary)
          : out.reportData === null;
        break;
      case 'matchedSkills':
      case 'missingSkills':
        checks[key] = list(value).every((s) => list(out[key]).map(skill).includes(skill(s)));
        break;
      case 'excludedSkills':
        checks[key] =
          Array.isArray(out.matchedSkills) &&
          Array.isArray(out.missingSkills) &&
          list(value).every((s) => !includes([...matched, ...missing], skill(s)));
        break;
      case 'excludedBlockers':
        checks[key] = list(value).every(
          (s) => !records(report.blockers).some((b) => contains(b.label + ' ' + b.detail, s)),
        );
        break;
      case 'salary':
        checks[key] =
          (out.salary ?? object(report.roleOverview).compensation ?? null) === value &&
          !/(?:USD|EUR|GBP|[$€£])\s*\d/i.test(JSON.stringify(out));
        break;
      case 'verdict':
        checks[key] = out.verdict === value;
        break;
      default:
        checks[key] = Object.hasOwn(out, key) ? out[key] === value : null;
    }
  }
  return checks;
}
