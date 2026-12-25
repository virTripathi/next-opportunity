import { z } from 'zod';
import { datasetCase } from '../contracts';

export type Case = Omit<z.infer<typeof datasetCase>, 'input'> & { input: Data };
export type Data = Record<string, unknown>;
export type Checks = Record<string, boolean | null>;
export const observation = z
  .object({
    id: z.string().min(1),
    stage: z.enum([
      'raw',
      'parsed',
      'validated',
      'final',
      'baseline',
      'heuristic',
      'reconciled',
      'extension',
      'export',
    ]),
    output: z.union([z.string(), z.record(z.unknown())]),
  })
  .strict();
export type Observation = z.infer<typeof observation>;
export const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
export const norm = (v: unknown) => text(v).normalize('NFKC').toLowerCase().replace(/\s+/g, ' ');
export const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
export const object = (v: unknown): Data =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Data) : {};
export const records = (v: unknown) => list(v).map(object);
export const equal = (a: unknown, b: unknown) =>
  typeof b === 'string' ? norm(a) === norm(b) : a === b;
export const includes = (items: unknown[], value: unknown) => items.some((x) => equal(x, value));
export const contains = (body: unknown, term: unknown) =>
  !!norm(term) && norm(body).includes(norm(term));
export function compare(expected: Data, facts: Data): Checks {
  return Object.fromEntries(
    Object.entries(expected).map(([key, value]) => {
      const actual = facts[key];
      if (!Object.hasOwn(facts, key)) return [key, null];
      if (Array.isArray(value))
        return [
          key,
          Array.isArray(actual) &&
            actual.length === value.length &&
            value.every((v) => includes(actual, v)),
        ];
      return [key, Array.isArray(actual) ? includes(actual, value) : equal(actual, value)];
    }),
  );
}
