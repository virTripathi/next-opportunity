import { readFileSync } from 'node:fs';
import { connect } from 'node:net';
import { connect as tlsConnect } from 'node:tls';
import { createSocket } from 'node:dgram';
import { resolve } from 'node:path';

test('offline commands run without application or evaluation credentials', () => {
  for (const key of [
    'DATABASE_URL',
    'DIRECT_URL',
    'OPENAI_API_KEY',
    'GEMINI_API_KEY',
    'EVAL_API_KEY',
    'GOOGLE_CLIENT_SECRET',
    'SLACK_WEBHOOK_URL',
  ])
    expect(process.env[key]).toBeUndefined();
});

test.each([
  ['provider requests', () => fetch('https://provider.invalid')],
  ['Gmail', () => fetch('https://gmail.invalid')],
  ['Slack', () => fetch('https://slack.invalid')],
  ['database and quota writes', () => connect(5432, 'db.invalid')],
  ['local model calls', () => connect(11434, '127.0.0.1')],
  ['TLS', () => tlsConnect(443, 'service.invalid')],
  ['UDP', () => createSocket('udp4')],
] as const)('blocks %s before transport', (_, attempt) => {
  expect(attempt).toThrow('Offline evaluation forbids network access');
});

test('evals are private, dev-only and excluded from the production Docker context', () => {
  const manifest = JSON.parse(readFileSync(resolve(__dirname, '../package.json'), 'utf8'));
  expect(manifest.private).toBe(true);
  expect(manifest.dependencies).toBeUndefined();
  expect(manifest.scripts.build).toBeUndefined();
  expect(readFileSync(resolve(__dirname, '../../.dockerignore'), 'utf8')).toMatch(/^evals$/m);
});
