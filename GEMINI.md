# Ground Rules for AI Development & Scope Discipline

## 1. Strict Scope Discipline & Minimal Implementations
- **Exact Requirements Only**: Implement strictly and solely what the user explicitly requested—no more, no less.
- **No Unrequested Features**: Never add unrequested features, speculative UI elements, mock shortcuts (e.g., demo bypasses, single-click sign-in), or third-party authentication providers (e.g., Google, Apple, GitHub login) unless explicitly discussed and approved by the user.
- **Lean Architecture**: Keep all code changes, data structures, and UI alterations minimal, focused, and clean.

## 2. Zero Verbosity & Concise Communication
- **Minimal Verbosity**: Be as concise as possible in all responses and code comments.
- **No AI Filler or Irrelevant Info**: Do not include conversational filler, speculative explanations, unnecessary preamble, or unasked-for generated commentary. Answer directly and precisely.

## 3. UI Minimalism (No Unprompted Marketing, Claims, or Badges)
- **Zero Marketing Fluff**: Do not display unrequested marketing claims, self-promotional badges, or fluff in the UI (e.g., do not add tags/badges like "100% Private & Local", "AI Powered", etc.).
- **Clean and Intentional UI**: UI components should display only functional, requested elements without unprompted decorative badges or claims.

## 4. No Dummy, Mock, or Fallback Data (Fail Fast & Truthful Responses)
- **Zero Fallback/Dummy Data**: Never use dummy, mock, or synthetic fallback data in the UI or API responses to mask failures or make features artificially appear to work during testing.
- **No False Success**: Never swallow API, network, or validation errors (e.g., HTTP 500, unhandled exceptions) or pretend an operation succeeded.
- **Accurate Error Reporting**: Always surface genuine, unmasked error messages directly in the UI and API responses so issues are immediately caught, diagnosed, and resolved rather than hidden during testing.

## 5. Strict Adherence to SOLID Principles
All code across packages (NestJS API, React Web, Chrome Extension, Shared Types) must adhere to SOLID design principles:
- **Single Responsibility Principle (SRP)**: Each class, service, module, or component must have one, and only one, clear reason to change.
- **Open/Closed Principle (OCP)**: Modules and classes should be open for extension but closed for modification (utilize strategy patterns, connectors, hooks, and clean abstractions).
- **Liskov Substitution Principle (LSP)**: Implementations or subclasses must be completely substitutable for their contracts/interfaces without breaking application correctness.
- **Interface Segregation Principle (ISP)**: Create small, cohesive, client-specific interfaces rather than monolithic, bloated interfaces.
- **Dependency Inversion Principle (DIP)**: Depend on abstractions rather than concrete implementations. Utilize dependency injection (e.g., NestJS DI tokens and services) and decoupled interfaces.

## 6. Environment & Tooling
- **Node Version**: Always use Node 24 (`source ~/.nvm/nvm.sh && nvm use 24`). All commands, builds, tests, and package management (`pnpm`, `npm`, `node`) must execute under Node 24.

## 7. Pre-Planning UX & Practicality Audit
- **UX Audit Before Planning**: Whenever the user requests a new feature or UX change, audit it from an end-user perspective **before** proposing an implementation plan or writing code.
- **Evaluate Real-World Friction**: Explicitly assess whether the idea will feel overly technical (especially for non-tech users), clunky, unreliable/glitchy, or genuinely smooth—and present this honest assessment first in the response.
- **User Decision Gate**: Do not blindly validate or suggest extra scope; state the UX trade-offs and risks clearly upfront so the user can decide whether to proceed, adjust, or drop it.
