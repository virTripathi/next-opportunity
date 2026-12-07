# Browser Extension Analysis & Backlog: State, Idempotency, Deterministic Search & Side Panel Migration

> [!NOTE]
> **Historical Design & Migration Spec (Completed):** Persistent Service Worker state (`chrome.storage.session`), URL canonicalization, deterministic `GET /jobs/lookup`, idempotent `POST /jobs/user-ingest`, and Chrome Side Panel migration (`SidePanel.tsx`) are all implemented; legacy `Popup.tsx` has been retired.

## Executive Summary

The **Next-Opportunity Browser Companion** currently provides real-time job detection (via JSON-LD, LinkedIn adapters, and DOM heuristics) and single-click job ingestion with AI match ranking. However, four critical architectural limitations impact user experience, LLM cost efficiency, and reliability:

1. **Ephemeral State Lifecycle**: The popup UI operates in an isolated window that unloads the moment the user clicks outside or switches tabs. Ingestion and ranking HTTP requests initiated in the popup fail or leave orphaned state, forcing the entire pipeline to restart.
2. **Redundant Re-ranking on Repeated Clicks**: The backend `/jobs/user-ingest` endpoint unconditionally invokes the LLM ranking engine even if the exact job has already been scored for that user, wasting AI tokens and generating duplicate strategy reports.
3. **Fragile URL & Metadata Deduplication**: Raw query parameters (UTMs, tracking IDs, session tokens, click IDs) break deduplication, causing visits to the same job posting from different channels (e.g. LinkedIn email vs. search vs. direct) to be treated as separate jobs.
4. **Cramped Popup UX**: The fixed-dimension popup (400×580px) is poorly suited for reading detailed AI strategy reports, matched skill matrices, and CV recommendations. Migrating to Chrome's modern **Side Panel API** (`chrome.sidePanel`, as used by Claude and modern AI companions) provides persistent state, full-height readability, and seamless multi-tab workflow.

---

## Technical Deep Dive & Architecture

```mermaid
flowchart TD
    subgraph Browser["Browser Window"]
        ActiveTab["Active Job Tab\n(LinkedIn / Greenhouse / Lever / Indeed)"]
        SidePanel["Next-Opportunity Side Panel\n(Persistent UI)"]
        SW["Background Service Worker\n(State Orchestrator)"]
    end

    subgraph Storage["Chrome Storage"]
        SessionStorage[("chrome.storage.session\n(Tab & In-Flight State)")]
        LocalStorage[("chrome.storage.local\n(Auth Tokens & Settings)")]
    end

    subgraph Backend["Next-Opportunity API"]
        LookupRoute["GET /jobs/lookup\n(Deterministic Search)"]
        IngestRoute["POST /jobs/user-ingest\n(Idempotent Ingestion)"]
        ScoreDB[("Prisma Database\n(Job & JobScore)")]
        LLMRanker["LLM Ranking Engine\n(Baseline / Model Ranker)"]
    end

    ActiveTab -->|"DOM Metadata"| SW
    SW <-->|"State Sync"| SessionStorage
    SidePanel <-->|"Reactive State"| SessionStorage
    SidePanel -->|"Dispatch Actions"| SW
    SW -->|"1. Check Status"| LookupRoute
    LookupRoute -->|"Query Cache"| ScoreDB
    SW -->|"2. If Unranked"| IngestRoute
    IngestRoute -->|"Check Existing"| ScoreDB
    IngestRoute -->|"Only if New"| LLMRanker
```

---

### Part 1: Extension State Management & Lifecycle Architecture

#### Current Problem
- `Popup.tsx` stores all state (`loading`, `detection`, `isSaving`, `saveResult`, `apiError`) in local React component state (`useState`).
- When the user clicks outside the popup window, Chrome fires `window.close()` and unloads the DOM and JavaScript context immediately.
- If an active `fetch` to `/jobs/user-ingest` is running, the response handler never executes.
- Upon reopening the popup, `Popup.tsx` mounts fresh, triggering `scanPage()` again and resetting all state to empty.

#### Target Architecture: Service Worker as the State Orchestrator
- **Separation of Concerns**: The UI (Popup or Side Panel) is purely a reactive view. All asynchronous side effects (fetching backend, polling, managing ingestion) must run in the **Background Service Worker** (`src/background/index.ts`).
- **Storage Tiering**:
  - `chrome.storage.session`: Used for volatile, per-tab session state (detection result, active pipeline status, in-flight progress). Persists across popup opens/closes and tab switches; automatically cleared when the browser closes.
  - `chrome.storage.local`: Used for persistent configuration (API URL, authentication tokens `accessToken`, `refreshToken`, user identity).
- **Tab-Scoped State Machine**:
  Each active tab maintains a state entry in `chrome.storage.session` keyed by `tab_${tabId}`:
  ```typescript
  export type TabPipelineStatus = 
    | 'idle' 
    | 'detecting' 
    | 'detected' 
    | 'not_job' 
    | 'ingesting' 
    | 'ranking' 
    | 'completed' 
    | 'error';

  export interface TabSessionState {
    tabId: number;
    url: string;
    status: TabPipelineStatus;
    detection: ExtensionJobDetectionResult | null;
    ingestResult: ExtensionIngestResponse | null;
    error: string | null;
    updatedAt: number;
  }
  ```
- **Lifecycle Flow**:
  1. User opens Side Panel / Popup: UI reads `tabSessionState` from `chrome.storage.session` for `activeTab.id`.
  2. If `status === 'ranking'`, UI immediately renders the in-flight progress indicator.
  3. If user clicks "Ingest & Rank", UI dispatches a runtime message:
     ```typescript
     chrome.runtime.sendMessage({ 
       type: 'TRIGGER_INGEST_AND_RANK', 
       tabId: activeTab.id, 
       payload: detection.job 
     });
     ```
  4. Service worker writes `{ status: 'ranking' }` to session storage, makes the API call, handles token refresh if needed, writes `{ status: 'completed', ingestResult }` upon finish.
  5. The UI listens to `chrome.storage.session.onChanged` and updates reactively. If the user closes and reopens the UI, the state is retrieved immediately from storage.

---

### Part 2: Concurrency Control & Database Caching (Preventing Duplicate Re-Ranking)

#### Current Problem
In `apps/api/src/jobs/jobs.controller.ts`:
```typescript
const { record, isNew } = await this.jobRepository.upsertJob(normalizedJob);
// Unconditionally ranks even if isNew === false and score already exists:
rankingResult = await this.rankingService.rankJob(normalizedJob, prefs, candidateContext);
await this.jobRepository.saveScore(record.id, rankingResult, userId);
```
- Every single click on "Ingest and Rank" invokes the LLM ranking provider.
- If a user clicks the button 3 times or across multiple sessions, 3 independent LLM evaluations are executed, generating redundant storage files and wasting API quota.

#### Target Architecture: Idempotent Ingestion & Fast DB Retrieval
1. **Database Score Check**:
   Before initiating ranking, query for an existing score for `(jobId, userId)`:
   ```typescript
   const existingScore = await this.prisma.jobScore.findFirst({
     where: {
       jobId: record.id,
       userId: userId,
     },
     orderBy: { scoredAt: 'desc' },
   });
   ```
2. **Conditional Execution**:
   - If `existingScore` is present and `forceRerank !== true`:
     - Update `job.lastSeenAt = new Date()`.
     - Return the cached ranking immediately with flag `fromCache: true`.
     - Total response time drops from ~3–8 seconds (LLM inference) to **< 15ms** (DB index hit).
3. **In-Flight Concurrency Mutex (Preventing Race Conditions)**:
   - If two requests for the same `(userId, jobId)` arrive concurrently (e.g. double-click or simultaneous browser tabs), an in-memory lock or atomic reservation prevents parallel LLM calls:
     ```typescript
     const lockKey = `${userId}:${record.id}`;
     if (this.activeRankingPromises.has(lockKey)) {
       return await this.activeRankingPromises.get(lockKey)!;
     }
     ```
4. **Proactive Extension Status Check**:
   - Provide a lightweight `GET /jobs/lookup` endpoint.
   - When the user opens the extension on a detected job, the extension checks status before user action. If already saved and ranked, the UI immediately displays:
     - Badge: **"Already Ingested & Ranked"**
     - Existing score and verdict (e.g., **"86% Match · PRIORITIZE"**)
     - Action buttons: **"View Full Strategy Report"** and a secondary **"Re-rank"** button.

---

### Part 3: Deterministic Search & Parameter Normalization

#### The Challenge
Job postings are accessed via URLs loaded with volatile query parameters and platform-specific formats:
- **LinkedIn**:
  - `https://www.linkedin.com/jobs/view/4258059731/?refId=abcdef&trackingId=xyz`
  - `https://www.linkedin.com/jobs/search/?currentJobId=4258059731&keywords=react`
  - True Entity: LinkedIn Job ID `4258059731`.
- **Greenhouse**:
  - `https://boards.greenhouse.io/company/jobs/1234567?gh_src=linkedin_feed`
  - Embedded iframe on careers page: `https://company.com/careers?gh_jid=1234567`
  - True Entity: Greenhouse Job ID `1234567`.
- **Indeed**:
  - `https://www.indeed.com/viewjob?jk=1234567890abcdef&from=serp&vjs=3`
  - True Entity: Job Key `1234567890abcdef`.
- **Lever / Ashby / Workday**:
  - URL tracking queries: `?lever-source=...`, `?ashby_jid=...`, `?utm_source=...`.

If `parsed.search` is stored verbatim (as currently done in `job-deduplication.ts`), every marketing channel variation creates a distinct `deduplicationKey`, breaking cache hits.

#### Deterministic Resolution Waterfall
To achieve 100% deterministic matching, we establish a 3-tier waterfall:

```mermaid
graph TD
    Input["Input URL & Metadata"] --> T1{"Tier 1: Platform-Specific ID?\n(LinkedIn / Indeed / Greenhouse / Lever / Ashby)"}
    T1 -- Yes --> K1["Key: user::{userId}::{platform}::id::{platformId}"]
    T1 -- No --> T2{"Tier 2: Clean Canonical URL?\n(Normalized Host, Path, Stripped UTMs)"}
    T2 -- Yes --> K2["Key: user::{userId}::url::{cleanedUrl}"]
    T2 -- No --> T3["Tier 3: Metadata Fingerprint\n(Normalized Company + Title Hash)"]
    K1 --> DBCheck[("Prisma Unique Deduplication Check")]
    K2 --> DBCheck
    T3 --> DBCheck
```

#### Detailed Normalization Rules

##### 1. Tracking Parameter Stripping (Universal Blacklist)
Remove all non-semantic marketing and session parameters:
- `utm_source`, `utm_medium`, `utm_campaign`, `utm_term`, `utm_content`, `utm_id`
- `fbclid`, `gclid`, `msclkid`, `dclid`, `twclid`, `ttclid`, `li_fat_id`
- `ref`, `refId`, `trackingId`, `trk`, `midToken`, `origin`, `source`, `context`, `sessionId`
- `gh_src`, `lever-source`, `mc_cid`, `mc_eid`, `_gl`, `_ga`

##### 2. Platform Identifier Extraction
Extract the authoritative entity identifier:
- **LinkedIn**: Extract `currentJobId` query parameter OR regex match `/jobs/view/(\d+)`. Canonical format: `https://www.linkedin.com/jobs/view/{id}/`.
- **Indeed**: Extract `jk` or `vjk` query parameter. Canonical format: `https://www.indeed.com/viewjob?jk={jk}`.
- **Greenhouse**: Extract `gh_jid` or path `/jobs/(\d+)`. Canonical format: `https://boards.greenhouse.io/{company}/jobs/{id}`.
- **Lever**: Extract UUID from `/jobs.lever.co/{company}/{uuid}`.
- **Ashby**: Extract UUID from `/jobs.ashbyhq.com/{company}/{uuid}`.

##### 3. General URL Canonicalization
- Scheme: enforce `https` (lowercase).
- Host: lowercase, strip default port (`:443`, `:80`), strip leading `www.`.
- Pathname: strip trailing slash (except root `/`).
- Query parameters: retain only recognized functional parameters; sort keys alphabetically (`a=1&b=2`).
- Hash/Fragment: strip completely unless using SPA hash-routing.

##### 4. Metadata Fingerprint Fallback
If the URL is dynamic, redirected, or proprietary:
- Normalize Company: lowercase, remove punctuation, strip entity suffixes (`inc`, `llc`, `ltd`, `corp`, `gmbh`, `technologies`, `software`, `group`).
- Normalize Title: lowercase, remove bracketed qualifiers like `(Remote)`, `[US]`, `(Hybrid)`, `(Req 1234)`.
- Key format: `user::{userId}::hash::{sha256(normCompany + '|' + normTitle).slice(0, 16)}`.

---

### Part 4: Migration to Chrome Side Panel API (`chrome.sidePanel`)

#### Why Side Panel?
| Attribute | Popup API (`chrome.action.default_popup`) | Side Panel API (`chrome.sidePanel`) |
| :--- | :--- | :--- |
| **Lifecycle** | Kills process on click outside or tab switch | Stays open and active across tabs and clicks |
| **Dimensions** | Restricted (max ~600px height, fixed width) | Full viewport height (100vh), user-resizable width (380–700px) |
| **Report Readability** | Poor (requires cramped inner scrolling) | Excellent (desktop companion layout, side-by-side with job) |
| **Multi-tab Workflow** | Re-scans from scratch every open | Observes tab switching via `tabs.onActivated` |
| **User Experience** | Feels like a transient utility dialog | Feels like a built-in copilot (Claude / Notion style) |

#### Migration Requirements

##### 1. Manifest V3 (`public/manifest.json`)
```diff
 {
   "manifest_version": 3,
   "name": "Next-Opportunity Job Companion",
   "version": "1.1.0",
   "permissions": [
     "activeTab",
     "storage",
     "clipboardWrite",
+    "sidePanel",
+    "tabs"
   ],
   "action": {
-    "default_popup": "popup.html",
-    "default_title": "Next-Opportunity Job Companion"
+    "default_title": "Open Next-Opportunity Companion"
   },
+  "side_panel": {
+    "default_path": "sidepanel.html"
+  },
   "background": {
     "service_worker": "background.js",
     "type": "module"
   }
 }
```

##### 2. Background Service Worker Setup (`src/background/index.ts`)
Enable click-to-open behavior for the toolbar icon:
```typescript
// Open side panel when toolbar action icon is clicked
chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((error) => console.error('Failed to set panel behavior:', error));

// Optional: Enable or disable panel dynamically based on valid URLs
chrome.tabs.onUpdated.addListener(async (tabId, info, tab) => {
  if (!tab.url) return;
  const isRestricted = tab.url.startsWith('chrome://') || tab.url.startsWith('edge://');
  await chrome.sidePanel.setOptions({
    tabId,
    enabled: !isRestricted,
  });
});
```

##### 3. Build Configuration (`vite.config.ts`)
```diff
 rollupOptions: {
   input: {
-    popup: resolve(__dirname, 'popup.html'),
+    sidepanel: resolve(__dirname, 'sidepanel.html'),
     content: resolve(__dirname, 'src/content/index.ts'),
     background: resolve(__dirname, 'src/background/index.ts'),
   },
 }
```

##### 4. Side Panel Component Layout (`src/sidepanel/SidePanel.tsx`)
- Adapt container styles from fixed popup dimensions to a responsive flex layout:
  ```css
  .sidepanel-container {
    width: 100%;
    height: 100vh;
    display: flex;
    flex-direction: column;
    background-color: var(--color-bg);
    overflow: hidden;
  }
  ```
- Listen for active tab switches (`chrome.tabs.onActivated`) so the side panel automatically reflects the job details of the newly active tab without reloading.

---

## The Backlog

### Epic 1: Extension Background State Management & Resilience
*Ensure extension operations persist across UI lifecycle events, with tab-scoped state stored in `chrome.storage.session`.*

#### Story 1.1: Background Ingestion & State Store Orchestrator
- **Description**: Migrate HTTP calls (`/jobs/user-ingest`, token refresh) from the UI thread to `apps/extension/src/background/index.ts`.
- **Tasks**:
  1. Implement message router in service worker for `TRIGGER_INGEST`, `CHECK_TAB_STATUS`, and `CANCEL_INGEST`.
  2. Implement state schema in `chrome.storage.session` keyed by `tab_${tabId}`.
  3. Ensure token expiry (401) and rotation are handled cleanly in the service worker.
  4. Write automated unit tests for service worker message handlers and session storage state transitions.
- **Acceptance Criteria**:
  - Closing the extension UI while ingestion/ranking is active does not abort the network request.
  - Reopening the extension UI on the same tab displays the in-progress spinner or the finished result immediately.

#### Story 1.2: Reactive UI State Syncing
- **Description**: Refactor UI component (`Popup.tsx` / `SidePanel.tsx`) to subscribe to session state rather than maintaining unpersisted local state.
- **Tasks**:
  1. Create React hook `useTabSessionState(tabId)` using `chrome.storage.session.onChanged`.
  2. Map states (`detecting`, `ranking`, `completed`, `error`) to UI view components.
  3. Provide retry and dismiss error controls.
- **Acceptance Criteria**:
  - UI renders the exact state persisted in `chrome.storage.session`.
  - No flickering or double execution occurs when switching tabs.

---

### Epic 2: Deterministic Search & Parameter Normalization
*Standardize URL canonicalization and implement deterministic job lookups.*

#### Story 2.1: Robust URL Normalizer & Platform Adapters
- **Description**: Build a standalone URL normalization library in `@next-opportunity/shared-types` or `apps/api/src/jobs`.
- **Tasks**:
  1. Implement universal tracking query parameter stripping (`utm_*`, `ref`, `trackingId`, `gh_src`, etc.).
  2. Implement platform ID extractors for LinkedIn, Indeed, Greenhouse, Lever, and Ashby.
  3. Add parameter sorting and trailing slash normalization.
  4. Pass `sourceJobId` from extension content extractors (`linkedin.extractor.ts`, `jsonld.extractor.ts`) into `ExtractedJobData` and `ExtensionIngestPayload`.
  5. Add unit tests covering 30+ real-world URL variations (LinkedIn search vs view, Greenhouse marketing links, Indeed URLs).
- **Acceptance Criteria**:
  - URLs referring to the same job with different tracking parameters yield the identical `deduplicationKey`.
  - Platform job IDs are extracted and prioritized over raw URLs.

#### Story 2.2: Deterministic Job Lookup API Endpoint
- **Description**: Add `GET /jobs/lookup` to `apps/api/src/jobs/jobs.controller.ts` for fast status queries.
- **Tasks**:
  1. Define query parameters: `url`, `sourceJobId`, `company`, `title`.
  2. Implement waterfall search: Tier 1 (platform ID) -> Tier 2 (canonical URL) -> Tier 3 (company/title fingerprint).
  3. Return `{ exists: boolean, status: 'ranked' | 'ranking' | 'unranked', job?: JobRecord, score?: JobScore }`.
  4. Add Swagger documentation and unit/integration tests.
- **Acceptance Criteria**:
  - Endpoint returns in <20ms for existing records.
  - Correctly resolves jobs regardless of referral parameters.

---

### Epic 3: Ingestion Idempotency & Database Caching
*Prevent redundant LLM re-ranking when a job has already been evaluated.*

#### Story 3.1: Check-Before-Rank in `user-ingest` Endpoint
- **Description**: Update `JobsController.ingestUserJob` to inspect DB for existing scores before calling `RankingService`.
- **Tasks**:
  1. Query `jobScore` for `(jobId, userId, rankingVersion)`.
  2. If found and `forceRerank !== true`, update `job.lastSeenAt` and return existing score with `cached: true`.
  3. Support explicit force re-ranking flag `{ forceRerank: boolean }` in DTO for manual re-evaluation.
  4. Add unit tests verifying `rankingService.rankJob` is NOT called when an existing score is present.
- **Acceptance Criteria**:
  - Repeated calls to `/jobs/user-ingest` for the same job return the cached score without executing LLM calls.
  - Ingestion response indicates whether result was served from cache or newly scored.

#### Story 3.2: In-Flight Ranking Concurrency Mutex
- **Description**: Prevent race conditions when multiple requests to rank the same job are received simultaneously.
- **Tasks**:
  1. Add an in-memory lock map in `JobsController` or `RankingService` keyed by `${userId}:${jobId}`.
  2. If a ranking request is already executing for that key, subsequent requests await the active promise instead of spawning a new LLM task.
  3. Ensure lock is released in a `finally` block on error or completion.
- **Acceptance Criteria**:
  - Simultaneous duplicate requests trigger only a single LLM evaluation.

---

### Epic 4: Migration to Chrome Side Panel API
*Transform the extension from an ephemeral popup into a persistent side panel companion.*

#### Story 4.1: Side Panel Manifest & Build Setup
- **Description**: Configure Manifest V3 and Vite to build `sidepanel.html`.
- **Tasks**:
  1. Update `apps/extension/public/manifest.json`: add `"sidePanel"`, `"tabs"` permissions and `"side_panel"` configuration.
  2. Configure `chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })` in background worker.
  3. Update `apps/extension/vite.config.ts` to include `sidepanel.html` entry point.
  4. Verify build produces valid `dist/sidepanel.html` and assets.
- **Acceptance Criteria**:
  - Clicking the extension toolbar icon opens the Chrome side panel instead of a popup window.

#### Story 4.2: Side Panel UI Component & Multi-Tab Sync
- **Description**: Convert `Popup.tsx` into `SidePanel.tsx` with responsive layout and tab tracking.
- **Tasks**:
  1. Restructure layout for full vertical height (`100vh`) with fixed header, scrollable body, and sticky actions.
  2. Add active tab change listener: when user switches browser tabs, side panel updates to show the new tab's detection and ranking state.
  3. Add enhanced Markdown strategy report viewer with collapsible sections, copy-to-clipboard, and direct links to Google Drive / local storage.
  4. Polish dark/light aesthetics to match modern productivity companions.
- **Acceptance Criteria**:
  - Side panel remains open while browsing between job tabs.
  - Active tab switching automatically syncs the side panel view with the current page.

---

## Implementation Roadmap

```mermaid
gantt
    title Next-Opportunity Browser Extension Roadmap
    dateFormat  YYYY-MM-DD
    section Phase 1: Core Reliability
    URL Normalization & Extractor Updates (Story 2.1)    :p1_1, 2026-11-01, 3d
    DB Score Check & Ingest Idempotency (Story 3.1)       :p1_2, after p1_1, 2d
    In-Flight Concurrency Mutex (Story 3.2)              :p1_3, after p1_2, 2d
    section Phase 2: Search & Pre-Check
    Deterministic Lookup API (Story 2.2)                 :p2_1, after p1_3, 3d
    section Phase 3: Extension State Engine
    Background Service Worker Store (Story 1.1)          :p3_1, after p2_1, 4d
    Reactive UI State Hook (Story 1.2)                   :p3_2, after p3_1, 3d
    section Phase 4: Side Panel Migration
    Side Panel Manifest & Vite Build (Story 4.1)         :p4_1, after p3_2, 2d
    Side Panel Component & Multi-Tab Sync (Story 4.2)    :p4_2, after p4_1, 4d
```

### Milestone Deliverables

| Phase | Milestone | Primary Deliverable | Impact |
| :--- | :--- | :--- | :--- |
| **Phase 1** | **Cost & Cache Shield** | Server-side check-before-rank + URL normalizer | Eliminates duplicate LLM calls immediately |
| **Phase 2** | **Deterministic Lookup** | `GET /jobs/lookup` endpoint + platform adapters | Sub-20ms status checks across browser sessions |
| **Phase 3** | **State Resilience** | Background Service Worker state orchestrator | Zero lost state on popup close / tab switch |
| **Phase 4** | **Side Panel Companion** | Manifest V3 `chrome.sidePanel` full integration | Persistent, full-height Claude-style side-by-side UX |

---

## Verification & Testing Strategy

1. **Unit Testing (`apps/api`)**:
   - Test `buildDeduplicationKey` with URL query permutations (same canonical output for differing `utm_*`, `gh_src`, and `refId`).
   - Test `JobsController.ingestUserJob` returning existing `JobScore` without calling `RankingService.rankJob`.
   - Test concurrency mutex ensuring 5 parallel calls to rank the same job execute only 1 LLM ranker invocation.
2. **Unit Testing (`apps/extension`)**:
   - Test extractor extraction of `sourceJobId` from LinkedIn and Greenhouse URLs.
   - Test service worker session storage state transitions.
3. **End-to-End Browser Flow**:
   - Open LinkedIn job -> click "Ingest & Rank" -> close extension UI immediately -> verify background worker completes ranking.
   - Reopen extension on same tab -> verify completed report displays instantly without re-running.
   - Open same job from an email link with UTM parameters in a new browser tab -> verify extension displays "Already Ingested & Ranked" from DB cache.
   - Open side panel -> navigate across multiple tabs -> verify side panel tracks active tab context smoothly.
