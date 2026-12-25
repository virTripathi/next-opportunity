const { createRequire } = require('node:module');
const { evaluate } = createRequire(process.env.PFROOT + '/package.json')('promptfoo');
const { cases, model, replay, check } = require('./compare.cjs');
async function main() {
  const run = await evaluate(
    {
      prompts: ['{{id}}'],
      providers: [
        {
          id: () => 'replay:' + model,
          async callApi(id) {
            try {
              return { output: JSON.stringify(await replay(cases.find((c) => c.id === id))) };
            } catch (e) {
              return { error: e.message };
            }
          },
        },
      ],
      tests: cases.map((c) => ({
        vars: { id: c.id },
        assert: [
          {
            type: 'javascript',
            value: (output) => {
              try {
                check(c, JSON.parse(output));
                return true;
              } catch (e) {
                if (e.code !== 'ERR_ASSERTION') throw e;
                return { pass: false, score: 0, reason: e.message };
              }
            },
          },
        ],
      })),
      writeLatestResults: false,
      outputPath: process.env.PFROOT + '/results.jsonl',
    },
    { cache: false, maxConcurrency: 1, showProgressBar: false },
  );
  const { stats, results } = await run.toEvaluateSummary();
  console.log(stats.successes, stats.failures, stats.errors);
  for (const row of results)
    if (!row.success) console.error(row.vars.id, row.error || row.gradingResult?.reason);
  if (results.length !== cases.length || stats.successes !== cases.length) process.exitCode = 1;
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 2;
});
