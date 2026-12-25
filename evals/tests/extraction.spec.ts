import { loadCases } from '../run';
import { score } from '../score';
import { Data } from '../scorers/checks';
import { ReconciliationService } from '../../apps/api/src/documents/extraction/reconciliation.service';
const rows = loadCases('cv-extraction', 'all');
function grade(id: string, output: Data) {
  const row = rows.find((r) => r.id === 'cv-extraction.' + id)!;
  return score(row, {
    id: row.id,
    stage: 'parsed',
    output: { skills: [], experiences: [], ...output },
  }).outcome;
}
test.each<[string, Data]>([
  ['contact', { autofillContact: { email: 'dev@example.test' } }],
  ['language', { languages: [{ language: 'German' }, { language: 'Portuguese' }] }],
  ['cert', { certifications: [{ name: 'Certified ScrumMaster' }] }],
  ['degree', { educations: [{ endDate: '2021-01' }] }],
  ['date', { experiences: [{ endDate: '2022-04-30' }] }],
  ['current', { experiences: [{ company: 'Nova Pier', isCurrent: true }] }],
  [
    'promotion',
    {
      experiences: [
        { company: 'Tide Tile', title: 'Developer' },
        { company: 'Tide Tile', title: 'Senior Developer' },
      ],
    },
  ],
  [
    'overlap',
    {
      experiences: [
        { startDate: '2020-01', endDate: '2022-12' },
        { startDate: '2022-01', endDate: '2022-12' },
      ],
    },
  ],
  [
    'gap',
    {
      experiences: [
        { startDate: '2010', endDate: '2012' },
        { startDate: '2018', endDate: '2021' },
      ],
    },
  ],
  ['missing', { skills: [{ name: 'Terraform' }] }],
  ['manual', { profile: { city: 'Oslo' } }],
  ['blank', {}],
  ['unreadable', {}],
  ['pending', {}],
  ['nonlatin', { skills: [{ name: 'Python' }] }],
])('reads %s from structured extraction', (id, out) => expect(grade(id, out)).toBe('PASS'));
test.each<[string, Data]>([
  ['contact', {}],
  ['pending', { certifications: [{ name: 'AWS Solutions Architect' }] }],
  ['missing', { skills: [{ name: 'Terraform', years: 10 }] }],
  ['manual', { profile: { city: 'Bergen' } }],
  ['gap', { experiences: [{ startDate: '2010', endDate: '2021' }] }],
  ['repeat', { skills: [{ name: 'Docker' }, { name: 'docker' }] }],
  ['unreadable', { headline: 'Invented' }],
  ['course', { educations: [{ degree: 'LLB' }] }],
  [
    'promotion',
    {
      experiences: [
        { company: 'Tide Tile', title: 'Developer' },
        { company: 'Tide Tile', title: 'Developer' },
      ],
    },
  ],
])('detects missing or fabricated %s', (id, out) => expect(grade(id, out)).toBe('FAIL'));
test('manual reconciliation and repeat ingest keep existing skills', () => {
  const service = new ReconciliationService();
  const extracted = {
    skills: [{ name: 'Python' }],
    experiences: [],
    targetTitles: [],
    inferredWorkModes: [],
    inferredSeniority: [],
  };
  const context = { profile: { skills: ['python'] } };
  const diff = service.computeDiff(extracted, context);
  expect(diff.skillsToAdd).toEqual([]);
  expect(diff.skillsExisting).toEqual(['Python']);
  expect(service.computeDiff(extracted, context)).toEqual(diff);
});

test('international numbers retain the country code through formatting', () => {
  const row = {
    ...rows[0],
    input: { text: '+44 20 7946 0000' },
    expected: { phone: '+442079460000' },
  };
  const run = (phone: string) =>
    score(row, {
      id: row.id,
      stage: 'parsed',
      output: { skills: [], experiences: [], autofillContact: { phone } },
    }).outcome;
  expect(run('+44 (20) 7946-0000')).toBe('PASS');
  expect(run('020 7946 0000')).toBe('FAIL');
});
