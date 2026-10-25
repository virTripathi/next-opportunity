# Project Rules & Scope Discipline

## Critical Rule: No Unrequested Functionality
- **No Unrequested Functionality**: Never add unrequested features, third-party authentication providers (e.g., "Continue with Google", Apple, GitHub login), mock shortcuts (e.g., "1-Click Sign In", demo bypasses), or speculative UI elements unless explicitly discussed, specified, and requested by the user.
- **Strict Adherence to Requirements**: Implement strictly and solely what the user asked for. Keep solutions minimal, lean, and direct.
- **No False Success or Fallback Logins**: Never swallow API failures or errors (e.g., HTTP 500, network error, validation failure) with a fallback that pretends the action succeeded or logs the user in. Always surface real error messages to the user.

## Environment & Tooling
- **Node Version**: Always use Node 24 (`source ~/.nvm/nvm.sh && nvm use 24`). All commands, builds, and package management (`pnpm`, `npm`, `node`) must run under Node 24.
