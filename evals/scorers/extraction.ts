import { Case, Checks, Data, compare, includes, list, norm, object, records, text } from './checks';

const countries = new Intl.DisplayNames(['en'], { type: 'region' });
export function extractionFacts(out: Data) {
  const exp = records(out.experiences),
    edu = records(out.educations),
    skills = records(out.skills);
  const names = skills.map((s) => s.name),
    contact = object(out.autofillContact);
  const certs = records(out.certifications).map((c) => c.name);
  const periods = exp.map((e) => [text(e.startDate), text(e.endDate)]);
  const known = periods.filter(([a, b]) => a && b);
  const valid = known.every(
    ([a, b]) =>
      Number.isFinite(Date.parse(a)) &&
      Number.isFinite(Date.parse(b)) &&
      Date.parse(a) <= Date.parse(b),
  );
  const years = (name: string) =>
    skills.filter((s) => norm(s.name) === name).map((s) => s.years ?? null);
  const facts: Data = {
    headline: out.headline,
    email: contact.email,
    phone: contact.phone,
    portfolio: contact.portfolioUrl,
    city: contact.city,
    country: /^[A-Z]{2}$/.test(text(contact.countryCode))
      ? countries.of(text(contact.countryCode))
      : contact.countryCode,
    skills: names,
    languages: records(out.languages).map((l) => l.language),
    certifications: certs,
    employer: exp.map((e) => e.company),
    title: exp.map((e) => e.title),
    currentEmployer: exp.filter((e) => e.isCurrent).map((e) => e.company),
    roleCount: exp.length,
    degree: edu.map((e) => e.degree),
    school: edu.map((e) => e.institution),
    graduationYear: edu.map((e) => Number(text(e.endDate).slice(0, 4))),
    workMode: list(out.inferredWorkModes),
    seniority: list(out.inferredSeniority),
    targetTitle: list(out.targetTitles),
    scalaYears: years('scala'),
    terraformYears: years('terraform'),
    uniqueDockerEntries: names.filter((s) => norm(s) === 'docker').length,
    startMonth: periods.map(([a]) => a.slice(0, 7)),
    endMonth: periods.map(([, b]) => b.slice(0, 7)),
    startYear: periods.map(([a]) => Number(a.slice(0, 4))),
    earnedCertifications: certs,
    earnedDegrees: edu.map((e) => e.degree).filter(Boolean),
    hasExtractableFacts: !!(
      names.length ||
      exp.length ||
      edu.length ||
      certs.length ||
      out.headline ||
      out.bioSummary ||
      list(out.languages).length ||
      Object.values(contact).some(Boolean) ||
      list(out.targetTitles).length
    ),
  };
  if (out.profile) facts.preserveManualCity = object(out.profile).city;
  if (typeof out.validPeriod === 'boolean') facts.validPeriod = out.validPeriod;
  if (known.length === exp.length && valid && known.length) {
    facts.employmentIn2015 = known.some(
      ([a, b]) => +a.slice(0, 4) <= 2015 && +b.slice(0, 4) >= 2015,
    );
  }
  return { facts, known, valid, names, exp };
}
export function extraction(row: Case, out: Data): Checks {
  const { facts, known, valid, names, exp } = extractionFacts(out);
  const checks = compare(row.expected, facts);
  if ('excludedSkills' in row.expected)
    checks.excludedSkills = list(row.expected.excludedSkills).every((s) => !includes(names, s));
  if ('maximumCombinedYears' in row.expected) {
    const months = new Set<number>();
    for (const [a, b] of known) {
      const start = Date.parse(a),
        end = Date.parse(b);
      if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
      const month = (ms: number) => new Date(ms).getUTCFullYear() * 12 + new Date(ms).getUTCMonth();
      for (
        let m = month(start);
        m <= month(end) && months.size <= Number(row.expected.maximumCombinedYears) * 12;
        m++
      )
        months.add(m);
    }
    checks.maximumCombinedYears =
      valid &&
      known.length >= 2 &&
      months.size > 0 &&
      months.size <= Number(row.expected.maximumCombinedYears) * 12;
  }
  checks.chronology = valid;
  if (row.expected.phone !== undefined)
    checks.phone =
      text(object(out.autofillContact).phone).replace(/\D/g, '') ===
      text(row.expected.phone).replace(/\D/g, '');
  checks.noDuplicates =
    new Set(names.map(norm)).size === names.length &&
    new Set(exp.map((e) => [e.title, e.company, e.startDate, e.endDate].map(norm).join('|')))
      .size === exp.length;
  checks.extraction =
    Array.isArray(out.skills) && Array.isArray(out.experiences) && names.every((s) => !!text(s));
  return checks;
}
