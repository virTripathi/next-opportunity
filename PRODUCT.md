# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Individual job seekers across both self-hosted local-first deployments (community edition) and hosted multi-user deployments (Pro edition), working across the desktop web workspace (`apps/web`) and the Chrome companion extension (`apps/extension`) while browsing external job boards and ATS application forms.

## Product Purpose

Help job seekers aggregate and deduplicate job postings from configurable sources, rank opportunities deterministically and via pluggable AI scoring against their own resume and preferences, track applications through pipeline stages, manage outreach, and capture or autofill job applications directly from browser tabs with complete data transparency.

## Positioning

A privacy-first, self-hostable job-discovery and 3-stage ranking workspace paired with a Chrome MV3 side-panel and popup companion (`apps/extension`) that extracts live job postings directly from browser tabs, scores fit against the candidate's verified profile, and autofills applications without third-party tracking or synthetic results.

## Operating Context

- **Web Workspace (`apps/web`)**: React 19 + Vite SPA supporting light and dark themes across core task surfaces: Jobs radar (`/radar`), Job detail (`/jobs/:id`), Application tracker (`/tracker`), Outreach hub (`/outreach`), Profile & connections (`/profile` covering resume, preferences, autofill profile, and Google Drive/Gmail OAuth), Setup journey (`/setup`), and Auth (`/auth`).
- **Chrome MV3 Extension (`apps/extension`)**: Side panel (`sidepanel.html`) and popup (`popup.html`) running alongside active job-board and ATS pages (LinkedIn, AshbyHQ, JSON-LD, and heuristic extractors) for one-click job ingestion, match inspection, outreach profile checks, and form autofill.
- **API & Shared Contracts (`apps/api`, `packages/shared-types`)**: NestJS + Prisma/PostgreSQL backend with isolated job-source connectors (`arbeitnow`, `remotive`, `hn-who-is-hiring`), baseline deterministic and optional Gemini ranking, and Zod-typed shared contracts.

## Capabilities and Constraints

- **Strict Scope Discipline (`AGENTS.md`)**: Implement strictly what is requested—never add speculative UI widgets, unrequested features, demo/mock sign-in shortcuts, or unapproved third-party login providers.
- **Zero Dummy, Mock, or Fallback Data (`AGENTS.md`)**: Never use synthetic fallback arrays or placeholder records to hide missing data or make features appear functional; fail fast and surface genuine API, network, and validation errors directly in the UI.
- **Zero Marketing Fluff (`AGENTS.md`)**: Never display unrequested promotional copy, self-congratulatory claims, or decorative badges (such as "100% Private & Local" or "AI Powered").
- **Architecture & Tooling**: Preserve SOLID boundaries across packages, validate external links (`isSafeHttpUrl`) before rendering/navigating, and run builds, typechecks, and tests under Node 24 with `pnpm`.
- **Shared Monorepo Scope**: This root `PRODUCT.md` is inherited by both `apps/web` and `apps/extension`. Visual system tokens and component styling rules live separately in `DESIGN.md` when documented, not here.

## Brand Commitments

- **Product Naming**: Use **Next Opportunity** in the web navbar and **Next-Opportunity Job Companion** in the Chrome extension.
- **Voice & Copy**: Factual, direct, functional, and concise—no hype, filler, or unrequested promotional claims.
- **Existing Brand Assets**: `apps/web/public/favicon.svg` and `apps/web/public/icons.svg` (keep visual token documentation separate in `DESIGN.md`).

## Evidence on Hand

- Product documentation and deployment architecture in `README.md`, `DEPLOYMENT.md`, and `docs/swagger.json`.
- Real brand SVG assets in `apps/web/public/favicon.svg` and `apps/web/public/icons.svg`.
- Absences future work must never fabricate: do not invent testimonials, customer logos, benchmarks, pricing tables, or compliance/security badges.

## Product Principles

- **Truth over polish**: Surface real ranking explanations, connector status, and unmasked errors; never substitute placeholder data.
- **Precision over ornament**: Prioritize clarity, density control, and task completion across discovery, evaluation, tracking, and outreach.
- **User-owned context**: Keep resumes, OAuth credentials, and extracted job records scoped strictly to the authenticated candidate.
- **Browser-to-workspace continuity**: Treat the Chrome extension and web workspace as one continuous workflow without contradicting terminology or state.

## Accessibility & Inclusion

- Meet **WCAG 2.1 AA** across `apps/web` (both light and dark themes) and `apps/extension` (side panel and popup), including sufficient text/control contrast, semantic labels, and keyboard accessibility.
