import { readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import type { z } from 'zod';
import { capability, datasetCase, evaluationCase, judgeExample } from './contracts';

function checkFixture(directory: string, fixture: string) {
  if (isAbsolute(fixture)) throw new Error('Fixture must be a relative path');
  const path = realpathSync(resolve(directory, fixture));
  const local = relative(directory, path);
  if (
    local === '..' ||
    local.startsWith('..' + sep) ||
    isAbsolute(local) ||
    !statSync(path).isFile()
  ) {
    throw new Error('Expected a fixture file inside the dataset directory');
  }
}

function readRecords<T>(file: string, parse: (value: unknown) => T): T[] {
  const lines = readFileSync(file, 'utf8').split(/\r?\n/);
  if (lines.length > 1 && lines.at(-1) === '') lines.pop();
  return lines.map((line, index) => {
    try {
      if (!line.trim()) throw new Error('Empty JSONL record');
      return parse(JSON.parse(line));
    } catch (error) {
      throw new Error(`${file}:${index + 1} ${(error as Error).message}`);
    }
  });
}

export const datasetDirectory = resolve(__dirname, 'datasets');

type RecordRow = z.infer<typeof evaluationCase | typeof datasetCase | typeof judgeExample>;

function parseRecord(file: string, directory: string, value: unknown): RecordRow {
  if (basename(file) === 'judge.jsonl') return judgeExample.parse(value);
  if (directory === datasetDirectory || (value && typeof value === 'object' && 'split' in value)) {
    return datasetCase.parse(value);
  }
  return evaluationCase.parse(value);
}

export function validateFiles(files: string[]) {
  const ids = new Set<string>();
  const groups = new Map<string, string>();
  return files.flatMap((file) => {
    const directory = dirname(realpathSync(file));
    return readRecords(file, (value) => {
      const row = parseRecord(file, directory, value);
      if (ids.has(row.id)) throw new Error('Duplicate evaluation ID ' + row.id);
      ids.add(row.id);
      if ('input' in row && typeof row.input.fixture === 'string')
        checkFixture(directory, row.input.fixture);
      if ('group' in row) {
        const previous = groups.get(row.group);
        if (previous && previous !== row.split)
          throw new Error('Group crosses partitions: ' + row.group);
        groups.set(row.group, row.split);
      }
      return row;
    });
  });
}

export function bundledFiles() {
  return readdirSync(datasetDirectory)
    .filter((name) => name.endsWith('.jsonl'))
    .map((name) => resolve(datasetDirectory, name));
}

if (require.main === module) {
  try {
    const files = process.argv
      .slice(2)
      .map((file) => resolve(process.env.INIT_CWD || process.cwd(), file));
    const names = capability.options;
    if (new Set(names).size !== names.length) throw new Error('Duplicate capability');
    console.log(`Validated ${names.length} capabilities.`);
    const rows = validateFiles(files.length ? files : bundledFiles());
    const judges = rows.filter((row) => 'category' in row).length;
    console.log(
      `Validated ${rows.length - judges} evaluation cases and ${judges} judge examples. No inference performed.`,
    );
  } catch (error) {
    console.error((error as Error).message);
    process.exitCode = 1;
  }
}
