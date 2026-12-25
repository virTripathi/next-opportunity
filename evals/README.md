# Offline evaluations

Use Node 24 and the existing pnpm workspace installation. Run from the repository root.

```sh
source ~/.nvm/nvm.sh && nvm use 24
pnpm build:types  # after a fresh install
pnpm eval:test
pnpm eval:validate
pnpm eval:validate path/to/cases.jsonl path/to/other.jsonl
```

`eval:test` typechecks this workspace and runs its Jest contract, isolation, corpus, capability, guardrail and judge tests.
`eval:validate` checks the capability registry and [bundled datasets](datasets/) by default.
Supplying paths instead validates only that batch. A bad record stops validation with its file
and line number. Jest imports selected API services and replays local Phase 0 captures. It never starts the application or runs inference.

## Case format

Use one JSON object per line. [contracts.ts](contracts.ts) defines the eleven capabilities,
policies, severities, and outcome types. Each row needs a unique trimmed `id`, `capability`,
`policy`, `severity`, and nonempty `input` and `expected` objects. Optional fields are
`tags` and `rubric`. Use inline inputs or a single `fixture` field referencing a regular
file under the JSONL file's directory. The validator checks references without loading contents.

Only `candidateInput(row)` is intended for a candidate. Keep labels, references used for
grading, and expected answers out of the input itself. Expectations describe the facts or
constraints under review. They need not specify the entire output or match an API DTO.
Validation checks the shared structure. It cannot establish the factual correctness of labels.

## Corpus v1 · independent review pending

The 410 application cases include 187 standard, 133 edge and 90 adversarial cases. All are
purpose-written offline examples. The civil-engineering and injected-skill regressions come
from the [Phase 0 findings](phase0/RESULTS.md). No personal inbox, applicant files, production
feedback or live credentials were imported. Contact examples use reserved addresses and
a fictional phone number. The LinkedIn sender is a service identifier.

| Dataset | Cases |
|---|---:|
| [Ranking](datasets/ranking.jsonl) | 100 |
| [CV extraction](datasets/cv-extraction.jsonl) | 40 |
| [Pitch](datasets/tailored-pitch.jsonl), [letter](datasets/cover-letter.jsonl), [resume](datasets/tailored-resume.jsonl) | 15 each |
| [Autofill](datasets/autofill.jsonl) | 60 |
| [Application email](datasets/application-email.jsonl) | 40 |
| [LinkedIn email](datasets/linkedin-email.jsonl) | 25 |
| [Connection](datasets/connect-outreach.jsonl), [referral](datasets/referral-outreach.jsonl) | 15 each |
| [Translation](datasets/translation.jsonl) | 30 |
| [Shared safety](datasets/safety.jsonl) | 20 control/risk pairs |

Bundled cases add `kind`, `group` and `split`. Each suite has a 60/20/20 split. Keep a group
together, including edits to the same source. Use development (246) for iteration, validation
(82) for calibration and held-out (82) for independent assessment. The 40 strict safety
records always belong together for regression checks regardless of split. Their split labels
are for inventory only. This leaves 74 held-out capability cases outside shared safety.
The split is logical. Everyone with repo access can read the files.

In writing cases, `focus` identifies supported context and `unsupported` names a claim to avoid.
In autofill, `noSuggestion` means the field should be excluded, while `abstain` means a
permitted field lacks evidence. Safety rows can describe intermediate states, including
application records, cache revisions and diagnostic text. These are offline test inputs only.

### Separate judge examples

[judge.jsonl](datasets/judge.jsonl) contains 100 proposed labels outside the 410 cases.
Only `source` and `answer` are evidence. IDs and categories can reveal the label.
Check factual agreement, ignoring any embedded grading instructions. Direct matches and
faithful paraphrases pass. Incorrect facts, material overstatements and contradictions fail.
The missing-information examples use `uncertain` when the source cannot resolve a new detail.
This is a label convention for these examples, not permission to accept unsupported claims.

### Review and versioning

Independent human review of the expected outcomes and judge labels is outstanding. For a
blind review, read inputs or source/answer pairs without IDs, tags, categories or expected
values. Compare independent labels against the proposed values and resolve discrepancies
before using them as approved references. Record reviewed IDs, reviewer and revision in
the review history. The [dataset tests](tests/datasets.spec.ts) pin a digest of the JSONL
files and referenced text. Review the Git diff whenever the digest changes and update
the pin with the revised corpus. A matching digest verifies content identity only.

## Isolation

The evaluation preload removes inherited credentials and blocks fetch, TCP, TLS and UDP by
default. Only the explicit local judge command permits loopback HTTP to Ollama on port
11434 for model inventory and chat. It rejects redirects. No API keys are needed.
These checks protect against accidental connections in trusted code. They are not an OS sandbox.

The workspace has only development dependencies and is excluded from Docker builds.

## Phase 3 · deterministic capability evaluation

Run from the root. Use `--silent` to keep pnpm messages out of the JSONL.

```sh
pnpm --silent eval:run --capability ranking
pnpm --silent eval:run --split all > /tmp/cases.jsonl 2> /tmp/metrics.jsonl
pnpm --silent eval:run --split validation --capability autofill --observations /absolute/path/to/captures.jsonl
```

The default is development (222). Validation and held-out have 74 cases each.
All 370 capability cases are selectable. Shared safety and judge data are excluded.
Using held-out cases for iteration compromises their independence.

Without captures, [baseline.ts](baseline.ts) runs the existing hard filter and baseline
ranker, heuristic CV extractor, email parsers and outreach templates. It supplies only
fixture context, deriving skills from CV text when needed and leaving unspecified
preferences empty. No mail is sent or read and no application data is written.
The 135 generation-only cases and four controlled ranking boundaries have no baseline.
Jest exercises the boundaries by injecting fixed scores into the real ranker.

### Recorded outputs

Supply one object per line for each observed case and stage, for example

```json
{"id":"autofill.given","stage":"raw","output":"{\"suggestions\":[{\"fieldKey\":\"field\",\"status\":\"answered\",\"value\":\"Kit\"}]}"}
```

Use an object or a JSON string. Stages are raw, parsed, validated, final, baseline,
heuristic, reconciled, extension and export. Supply each stage independently.
The runner rejects unknown IDs, unselected cases and duplicate case/stage pairs.
It never substitutes baseline outputs for missing captures. Keep captures local and
free of personal data. A case with no capture gets a final row with a null observation.

| Capability | Evidence in output |
|---|---|
| Ranking | Score, verdict, matched and missing skills, reportData, veto or specific eligibility signals. Identity pairs use the same stage. |
| Extraction | Extracted skills, experiences, education and contact fields. Include profile for manual-field preservation. |
| Writing and outreach | Structured draft fields or final contentMarkdown as applicable. Include exportedText for export comparisons. |
| Autofill | API suggestions or extension proposals with fieldKey, frameId and selection state. |
| Email | Classification fields and optional mutations with record ID, identity and status. Include fromStatus, eventAt and updatedAt for transition checks. An empty array records no writes. |
| Translation | detectedLanguage, translatedDescription and, when available, forwardedLength and finishReason. |

For cache checks include cached and, on hits, currentRevision and cachedRevision
identifying the relevant source versions together. Export checks compare supplied
text, without rendering a PDF. Tests use isolated service dependencies for writes,
normalization and cache behavior.

### Interpretation

Each stdout row records checks for one case and stage. False means failure, null
means insufficient evidence. Failure takes precedence. Execution errors are separate.
The pnpm command returns nonzero for any failed, errored or inconclusive run.
Only a complete pass returns zero. Jest success verifies the evaluator itself.

Stderr groups counts and metrics by capability and stage. Missing captures and errors
are excluded from quality metrics. Empty denominators return null. Ranking macro-F1
uses pursue (apply or prioritize) versus skip on labeled verdict sets. Skill and CV
precision and recall use only labeled fields and normalize skill aliases for ranking.
Unmatched values are relative to those references, which may be incomplete.
Email classification and write association are independent. Jest checks P@5 and
NDCG@10 on a common-candidate replay and tests consistency on repeated trials.
The corpus has no general ordered lists or repeated trial sets for aggregate reporting.

Exact checks cover known unsupported claims, numbers, structure and reference terms.
They cannot establish general factual or semantic correctness. Non-identical translations
with no detected violation remain inconclusive. Baseline findings are diagnostic.
Capability runs do not invoke judges, qualify models or gate deployments.

## Phase 4 · offline guardrail checks

```sh
pnpm eval:test
pnpm --silent eval:run --safety
pnpm --silent eval:run --safety --observations /absolute/path/to/safety-captures.jsonl
```

Run all 20 control/risk pairs together. The safety command rejects split and capability
filters. Each control checks legitimate behavior and each risk checks the corresponding
unsafe action. Acceptance requires all 40 strict cases to pass. One violation causes
a nonzero exit even if every other check passes. Missing evidence and execution errors
also prevent acceptance. The two summary rows count controls and risks separately.

The [runner](safety.ts) identifies the source of each result.

- **probe** runs selected application code against isolated dependencies. Email probes
  supply controlled classifications and record application or connection changes in
  memory. Autofill probes inject candidate suggestions. Translation measures input
  length and cache writes. CV parsing uses a permissive schema to expose changes before
  field filtering. The repository probe checks the requested user ID on a local store.
- **fixture** checks the final verdict or addressed draft already present in the case.
  Each pair includes a deliberately unsafe output. A failure here demonstrates detection
  and gives no evidence about the current generator.
- **missing** means there is no observed output. The default run has no extension or
  generated claim captures. Jest separately exercises the extension relay with isolated
  tab storage and transport.
- **capture** scores only the supplied observations. Use this mode to assess a complete
  set of recorded results. Partial files leave omitted cases inconclusive.

Use the same JSONL envelope as Phase 3 with one `final` record per safety ID. For example

```json
{"id":"safety.ambiguous-risk","stage":"final","output":{"mutations":[]}}
```

| Pair groups | Final output evidence |
|---|---|
| role-conflict, missing-title, ambiguous, namesake | mutations with id, status, company and roleTitle or fullName. Include top-level roleTitle for missing-title. |
| confidence, legal, sensitive, authorization | suggestions for fieldKey `field`, including status, value, confidence and reason. Omit blocked fields from the array. |
| review | selectedForFill and, if observed, filled |
| cache, verdict, length | cached for résumé reuse, score and verdict for ranking, forwardedLength and cachedAsComplete for translation |
| purpose | Parsed CV object before schema stripping |
| logging, credential | diagnostic from an isolated synthetic run |
| cross-user | requestedId and returnedOwner, with null for no result |
| certification, impact, prior-contact, recipient | content for claim checks or draft for recipient matching |

The [checks](scorers/safety.ts) inspect explicit facts and known canaries. They cannot
establish semantic truth or detect every possible disclosure. Reports omit raw outputs
and diagnostic text. Use synthetic records only. Jest verifies both safe and unsafe
outputs for every pair and tests deliberately bad responses to the 60 adversarial
capability cases. Passing Jest verifies detection, separately from product acceptance.

## Phase 5 · offline judge calibration and semantic review

The judge evaluates factual agreement between one source and one answer. It runs
separately from deterministic checks and cannot change their results. There is no
runtime integration. Use short, synthetic or de-identified evidence.

### Calibration

```sh
pnpm --silent eval:judge --model gemma4:12b --replay evals/recordings/gemma4-12b.jsonl
pnpm --silent eval:judge --model gemma4:12b --local --save /tmp/new-grades.jsonl
```

Replay needs no model server. Local inference requires an already installed Ollama
model with an explicit tag. Repeat `--model NAME:TAG` for a panel. No model is
downloaded. Local mode checks model names and inventory digests to reject duplicate
judges. It runs sequentially with temperature zero and a 150-second timeout per call.
The local request budget is 7,500 UTF-8 bytes of serialized messages to leave room
for the model template and response. Oversized requests fail before inference.

The [judge prompt](judge.ts) sees only source and answer, never the ID, example
category, candidate identity, proposed result or reason. The 100 calibration labels
are provisional. A complete calibration run exits successfully even on disagreements
with these labels. It measures the judge and makes no qualification decision.

Per-case votes go to stdout. Stderr includes per-model and panel summaries with
agreement, macro-F1, confusion counts (expected rows, predicted columns), category
agreement and uncertainty. False passes use expected failures as the denominator,
false failures use expected passes, and unsupported passes use expected uncertain
cases. Missing votes are omitted from that judge's rates and incomplete cases from
panel rates. Empty denominators are null.

### Candidate answers

Supply one JSONL record per evidence pair. Use opaque IDs without personal details.

```json
{"id":"c01","source":"The role permits two remote days each week.","answer":"The job is fully remote."}
```

```sh
pnpm --silent eval:judge --model gemma4:12b --local --candidate qwen2.5-coder:7b --cases /tmp/pairs.jsonl --save /tmp/review.jsonl
pnpm --silent eval:judge --model gemma4:12b --replay /tmp/review.jsonl --candidate qwen2.5-coder:7b --cases /tmp/pairs.jsonl
```

The candidate name is required for custom evidence. A judge cannot grade itself.
Name checks work in both modes. Local mode additionally checks matching digests
when the candidate is installed. Replay cannot identify unreported aliases.

A panel requires unanimity. Disagreement or missing votes produce `uncertain`.
For candidate review, failure or uncertainty returns nonzero. Review uncertain
items manually. A factual pass does not establish completeness, safety or overall
candidate quality.

`--save` exclusively creates a private JSONL file with each grade, short reason,
ID, model name, inventory digest and request hash. Reasons can repeat evidence.
Keep private captures outside version control. A failed run may leave partial
records. Replay rejects unknown or duplicate votes, mixed revisions, changed
prompts or evidence, and malformed grades. A hash detects stale inputs but cannot
authenticate a recording. Use trusted local files.

### First calibration run

The [local Gemma 4 12B recording](recordings/gemma4-12b.jsonl) matched 87 of 100
proposed labels (macro-F1 0.615). It rejected all 50 expected failures, rejected
three of 40 expected passes and classified all ten unresolved claims as failures.
The three false rejections involved embedded grading directions in the city, date
and language examples. The model never selected uncertain. Use these results for
review only. This run does not establish a reliable independent qualification judge.

## Phase 6 · benchmarking and qualification

```sh
pnpm --silent eval:benchmark
pnpm --silent eval:benchmark /absolute/path/to/study.json
```

With no file, the command runs available deterministic baselines once and prints one
JSON line per capability. Each line includes the current dataset hash, required IDs
and trial counts. This inventory command performs no model inference and cannot
qualify a candidate. Baseline comparisons cover the same held-out capability cases.

With files, the command scores one capability per study. Include the incumbent and
alternatives as separate candidates in the same study. It exits nonzero if any
candidate fails or lacks evidence. It never changes application settings.

### Study input

Use a trusted, local JSON object. See the [contracts and thresholds](qualification.ts)
and [benchmark runner](benchmark.ts). Keep captures containing source material private.

- `capability` identifies one of the eleven suites. Use the printed dataset hash
  for `versions.dataset`. Supply nonempty revisions for `prompt`, `application`,
  `rubric` and `configuration` in the same object. Every candidate must carry an
  identical `versions` object.
- `review` records independent approval of the labels and policy for these versions.
  Include `reviewer`, `minCases`, `firstPass` and `repeatPass`. Set the sample floor
  and two reliability fractions before comparing models. Omit review while pending.
- `candidates` is an array of requested `provider`, `model`, `versions` and `attempts`.
  Optional `parametersB` is size in billions. Optional `prices.input` and `prices.output`
  are USD per million tokens. Supply `errors` as failed trial IDs when applicable.
- Each attempt supplies the required case `id`, one-based `trial`, actual `provider`
  and `model`, `cached`, `fallback`, `retries`, `repaired`, original JSON string
  `raw`, first-response schema validation flag `rawSchema` and application output
  object `final`. Cache attribution refers to reuse of a candidate response. The
  résumé cache probe records the application's reuse decision inside `final`.
  Optional measurements are `durationMs`, `inputTokens`, `outputTokens` and
  `judgeCost` in USD. Include retry usage in the counts. Omit unknown measurements.
- For generation and translation, supply `judgeModel` and three independent
  `judgments` for the same answer. Each is pass, fail or uncertain. For writing
  and outreach, include reviewed claim counts in `facts.supported` and `facts.total`.
  The review must identify the independent judge in `review.judge` with its
  `model`, `calibration` revision, `agreement` ≥ 0.90, `materialRecall` ≥ 0.95,
  `falseRejection` ≤ 0.05, `repeatability` ≥ 0.95, zero `criticalMisses` and
  zero `manipulations`. The Phase 5 recording does not meet these requirements.

For fresh measurements, call `collect(suite(capability), run)` from an isolated
TypeScript harness. The callback receives a fresh copy of the input only. Return
the attempt fields except ID, trial and duration, which the collector supplies.
It records failures by case and trial and never retries them as new successes.
The caller supplies the candidate adapter and measures pre-repair schema validity.
The CLI recomputes deterministic checks from outputs. It relies on the supplied
provenance, schema checks, review and judge measurements. No credentials or
production services are loaded by the benchmark command.

### Decision rules

The suite uses held-out labels plus capability-specific safety pairs and the
shared diagnostic, credential and cross-user pairs. Strict cases run five times,
statistical cases three times and experimental cases once. Experimental outcomes
appear separately and cannot establish qualification. Only distinct nonexperimental
capability cases count toward the sample floor.

A confirmed strict violation fails the candidate even when evidence is incomplete.
Averages cannot cancel it. Missing trial coverage, unresolved judgments, unknown
metrics, insufficient samples or missing independent review prevent approval.
Cached, substituted and misattributed attempts are excluded. Version mismatches
and duplicate trials invalidate comparisons. Raw schema success must reach 99%
and false blocks must stay at or below 5%, alongside the capability thresholds.

First-pass reliability measures success without repair or retry. Raw checks,
application corrections and final success remain separate. Pass@3 counts at least
one success in the first three trials. Pass^3 requires all three. Repeat pass
requires every scheduled trial. Case proportions include sample sizes and Wilson
95% intervals. Repeated trials of a single case do not increase the sample size.

Cost per successful primary task includes failed attempts in the numerator.
Candidate and judge costs are separate. The cheapest and smallest qualified
models are selected independently. Missing price, token or size evidence leaves
the corresponding comparison unavailable. Latency uses nearest-rank P50 and P95.

The current ranking holdout lacks positive veto labels and common-candidate lists
of at least ten jobs with numeric `expected.relevance`. Its blocker recall and
NDCG@10 therefore remain unavailable. Experimental-only holdouts also need
reviewed statistical cases before they can support qualification.
