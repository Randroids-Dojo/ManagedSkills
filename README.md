# Managed Skills

Wizard-driven skill management for OpenCode using modal question flows (no ANSI prompts).

## Features
- Install, remove, list, find, check, and update skills via the Skills CLI.
- Modal picker flow for skills/agents with multi-select.
- Uses repo-scoped skill lists to avoid stale search results.
- Avoids ANSI-driven prompts; the wizard supplies confirmations and selections.

## Prerequisites
- OpenCode 1.x
- Bun or Node.js (for `bunx` or `npx`)
- Internet access on first run (CLI is fetched on demand)

## Installation

### Project-local
1. Copy `.opencode/plugins/skills-manager.ts` into your project at `.opencode/plugins/skills-manager.ts`.
2. Copy `.opencode/commands/manage-skills.md` into your project at `.opencode/commands/manage-skills.md`.
3. Restart OpenCode.

### Global
1. Copy `.opencode/plugins/skills-manager.ts` into `~/.config/opencode/plugins/skills-manager.ts`.
2. Copy `.opencode/commands/manage-skills.md` into `~/.config/opencode/commands/manage-skills.md`.
3. Restart OpenCode.

## Configuration (optional)
Create `.opencode/skills-manager.json` in your project to override defaults:

```json
{
  "defaultScope": "project",
  "cli": "bunx",
  "cliPackage": "skills@latest",
  "disableTelemetry": false,
  "autoYes": false,
  "requireConfirmOnRemove": true,
  "allowInteractive": false
}
```

Notes:
- `cliPackage` defaults to `skills@latest` so users do not need to install the CLI separately.
- `allowInteractive` defaults to `false` to keep everything wizard-driven.

## Usage
- `/manage-skills` opens the wizard.
- `/manage-skills add <repo>` pre-fills the wizard with a repo.

## How it runs the CLI
- Prefers `bunx skills@latest` when available; falls back to `npx -y skills@latest`.
- If `npx` is available, it downloads the Skills CLI automatically.

## Troubleshooting
- **"Failed to run skills CLI"**: install Bun or Node.js so `bunx` or `npx` is available.
- **Offline errors**: the first run needs network access to fetch `skills@latest`.

## Credits
This plugin wraps the Skills CLI and ecosystem from skills.sh.
- https://skills.sh
- https://github.com/vercel-labs/skills
