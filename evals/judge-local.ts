import { z } from 'zod';
import { Capture, Evidence, request, fingerprint, grade, checkModels } from './judge';

async function local(path: 'tags' | 'chat', body?: object) {
  const response = await fetch('http://127.0.0.1:11434/api/' + path, {
    redirect: 'error',
    signal: AbortSignal.timeout(150000),
    ...(body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : {}),
  });
  if (!response.ok) throw Error('Local judge HTTP ' + response.status);
  return response.json();
}

export async function* generate(rows: Evidence[], models: string[], candidate?: string) {
  checkModels(models, candidate);
  const tags = z
    .object({
      models: z.array(
        z.object({
          name: z.string(),
          digest: z.string().regex(/^[a-f0-9]{64}$/),
          remote_model: z.string().optional(),
          remote_host: z.string().optional(),
        }),
      ),
    })
    .parse(await local('tags'));
  const selected = models.map((name) => {
    const tag = tags.models.find((t) => t.name === name);
    if (!tag || tag.remote_host || tag.remote_model) throw Error('Select an installed local model');
    return tag;
  });
  const candidateDigest = tags.models.find((t) => t.name === candidate)?.digest;
  if (
    new Set(selected.map((m) => m.digest)).size !== models.length ||
    selected.some((t) => t.digest === candidateDigest)
  )
    throw Error('Judge weights must be independent');
  for (const { name: model, digest } of selected) {
    for (const row of rows) {
      const body = request(row);
      if (Buffer.byteLength(JSON.stringify(body.messages)) > 7500)
        throw Error('Judge evidence exceeds the local context budget');
      const response = z
        .object({
          model: z.literal(model),
          done: z.literal(true),
          done_reason: z.literal('stop'),
          message: z.object({ content: z.string() }),
          prompt_eval_count: z.number().int().min(1).max(8011),
        })
        .parse(await local('chat', { model, ...body }));
      const result: Capture = {
        model,
        digest,
        id: row.id,
        hash: fingerprint(body),
        grade: grade.parse(JSON.parse(response.message.content)),
      };
      yield result;
    }
  }
}
