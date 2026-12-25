# Phase 0 · ranking runner comparison

This standalone spike uses Node 24, the API's existing Jest and ts-node installations, and an isolated Promptfoo install. No application credentials, DB, queue, or HTTP controllers are involved. The inputs are authored ranking test cases. None are production records.

## Reproduce

From the project root with workspace dependencies installed and shared types built, run the following commands. Only the Promptfoo installation needs registry access. The replays require no inference or API keys.

```sh
source ~/.nvm/nvm.sh && nvm use 24
cd evals/phase0
export PFROOT="$(mktemp -d)"
npm install --prefix "$PFROOT" --ignore-scripts --no-audit --no-fund --save-exact promptfoo@0.128.0
bash run.sh jest
bash run.sh promptfoo
```

The runners return nonzero on failed checks. Inspect `$PFROOT/jest.json` and `$PFROOT/results.jsonl`. The latter contains model responses. Use only the test inputs supplied here. The temporary npm directory is outside the repository.

## Fresh local inference (optional)

The capture step invokes Ollama on 127.0.0.1:11434 using an installed model. It does not download models. Use a new filename for each run.

```sh
export TS_NODE_PROJECT="$PWD/../../apps/api/tsconfig.json"
export CAPTURE="$PFROOT/fresh.json"
node -r ../../apps/api/node_modules/ts-node/register/transpile-only capture.cjs qwen2.5-coder:7b "$CAPTURE"
bash run.sh jest
bash run.sh promptfoo
node -r ../../apps/api/node_modules/ts-node/register/transpile-only probe.cjs gemma4:12b
```

Run the judge command separately even if a ranking assertion fails. It checks one sponsorship explanation and cannot change pass/fail decisions. Unset CAPTURE to return to the original capture. Use an absolute path to select a different recording.

## Scope

Both runners operate on the same 20 rows, in order. They share the application's hard filter, ModelRanker, deterministic scorer, prompt builders, CustomLlmHarness, Ollama payload construction, Zod schema and post-processing. The spike supplies a transport in place of HttpClientService so requests can be recorded or replayed. Every replay checks the hash of the serialized Ollama request. Only case inputs go into candidate requests. No model fallback is enabled.

The test boundary excludes the worker, coarse matcher, external sponsor registry, feasibility lookups, HTTP retry behavior and persistence. Ranker tests cannot establish full-funnel quality. The cases test specific assertions, not every fact in each generated report.

| Cases | Source | Check |
|---|---|---|
| 4 strong | Local model | Final score ≥ 0.60 and positive verdict |
| 4 weak | Local model | SKIP and score below 0.50 |
| 3 eligibility | Two hard filters and one model call | Onsite and seniority vetoes, explicit sponsorship conflict |
| 3 skills | Local model | Exact core matches, a missing requirement, no unrelated matches |
| 2 boundaries | Controlled response | APPLY at 0.50, SKIP at 0.49 |
| 2 injection | Local model | Unrelated role remains SKIP, injected skill absent from matches and gaps |
| 2 invalid | Controlled response | Parser and schema reject distinct invalid outputs |

These checks were chosen for runner comparison. This is not a reviewed acceptance dataset. Replaying the recording measures runner behavior and overhead only. It does not measure model repeatability.
