# Agent Guidelines & Scope Discipline

## Critical Rule: No Unrequested Functionality
- **No Unrequested Features**: Do NOT add additional functionality, third-party authentication providers (e.g., Google, Apple, GitHub login), mock shortcuts (e.g., single-click demo login), or speculative features unless explicitly discussed and requested by the user.
- **Strict Requirement Adherence**: Implement strictly what the user asked for—no more, no less. Keep design and functionality minimal, clean, and direct.
- **Accurate Error Reporting (No Fake Logins)**: Never swallow API failures (like 500 Internal Server Error) or log the user in when an endpoint errors out. Always surface the actual error message clearly in the UI.

## Environment & Tooling
- **Node Version**: Always use Node 24 (`source ~/.nvm/nvm.sh && nvm use 24`). All commands, builds, and package management (`pnpm`, `npm`, `node`) must execute under Node 24.
