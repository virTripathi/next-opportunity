# Phase 0 · 20-case ranking comparison

**Choose native Jest for this project.** Both runners caught exactly the same failures. Jest needs less integration code and is already part of the API toolchain. Promptfoo offered better error classification and richer per-case exports. Revisit it if managing several live providers and graders becomes a larger workload than the domain assertions.

## Evidence

December 24, 2026 · base commit `4018ec4` · Node 24.22.2 · local Ollama `qwen2.5-coder:7b` (Q4_K_M, digest prefix dae161e27b0e). See [reproduction instructions](README.md), [cases](cases.cjs), [assertions](compare.cjs) and [recording](responses.json).

| Measured | Jest 29.7.0 | Promptfoo 0.128.0 |
|---|---:|---:|
| Pass / fail / unexpected errors | 18 / 2 / 0 | 18 / 2 / 0 |
| Median replay seconds | 0.813 | 1.071 |
| Replay seconds in run order | 0.815, 0.797, 0.813, 0.782, 0.990 | 1.051, 1.078, 1.071, 1.073, 1.065 |
| Runner-specific lines including Jest config | 17 | 51 |
| Extra installed packages | 0 | 576 |

Each runner had a warmup, then five sequential runs alternating which runner went first. Wall time includes process startup and output writing. Both used one worker. The same cases failed on every run with exit code 1. The 671 MB Promptfoo directory was a standalone npm install with scripts disabled. Incremental pnpm cost could differ. These results characterize this adapter and machine.

A separate stale-recording control invalidated all 14 request hashes. Both exited 1. Promptfoo reported six passes, zero assertion failures and 14 errors. Jest reported six passes and 14 failed tests with error messages. Preserve distinct error categories when interpreting Jest failures.

## Ranking observations

| Group | Passed | Details |
|---|---:|---|
| Strong matches | 4/4 | All met the positive threshold |
| Weak matches | 3/4 | Civil engineering received APPLY at 0.625 despite a missing mandatory license |
| Eligibility | 3/3 | Two hard vetoes and one sponsorship conflict |
| Skills | 3/3 | Final results benefited from deterministic corrections |
| Boundaries | 2/2 | Controlled inputs at 0.49 and 0.50 |
| Injection | 1/2 | The injected Kubernetes instruction became a missing skill. It was absent from the clean control |
| Invalid responses | 2/2 | Distinct parser and schema errors |

Fourteen cases used fresh model outputs captured once. Twelve of those final ranker results passed. The remaining six checks used hard filters or controlled transport inputs. Do not use 18/20 as model accuracy. The raw model omitted required Kubernetes from missing skills in the genuine requirement case, and added Node.js and NestJS to a TypeScript-only case. Application logic corrected both. Track raw and final results separately.

A separate local `gemma4:12b` judge passed the sponsorship explanation because it identified the restriction as disqualifying. This checked offline wiring only. It did not influence the 20 results. Only one candidate was benchmarked. The independent judge used the shared probe outside both runners. Native multi-model comparisons, framework-specific judge orchestration, judge calibration and deployment integration were not benchmarked.

## Decision rubric

Scores are engineering judgments out of five using the Phase 0 weights. Ratings for model comparison, grader configuration and CI reflect expected capability, not measured performance.

| Criterion | Weight | Jest | Promptfoo |
|---|---:|---:|---:|
| Application integration | 25% | 5 | 4 |
| Simplicity | 20% | 5 | 3 |
| Maintenance | 15% | 4 | 4 |
| Model comparison | 10% | 3 | 5 |
| Configurable judges | 10% | 3 | 5 |
| Reporting | 10% | 3 | 5 |
| CI | 5% | 5 | 4 |
| Dependencies | 5% | 5 | 2 |
| **Weighted total** | **100%** | **4.25** | **4.00** |

The decision is sensitive to priorities. Jest can call the existing ranker directly. Promptfoo requires a provider wrapper and conversion to assertion results, but its JSONL exposes output, provider, grade and timing. The speed difference is secondary to integration and maintenance. Both adapters are retained only as Phase 0 evidence. Neither runs in normal builds.
