# Managed Skills

Wizard-driven skill management for OpenCode using modal question flows (no ANSI prompts).

## Features
- Install, remove, list, find, check, and update skills via the Skills CLI.
- Modal picker flow for skills/agents with multi-select.
- Uses repo-scoped skill lists to avoid stale search results.

## Installation

### Project-local
1. Copy `.opencode/plugins/skills-manager.ts` into your project at `.opencode/plugins/skills-manager.ts`.
2. Copy `.opencode/commands/manage-skills.md` into your project at `.opencode/commands/manage-skills.md`.
3. Restart OpenCode.

### Global
1. Copy `.opencode/plugins/skills-manager.ts` into `~/.config/opencode/plugins/skills-manager.ts`.
2. Copy `.opencode/commands/manage-skills.md` into `~/.config/opencode/commands/manage-skills.md`.
3. Restart OpenCode.

## Usage
- `/manage-skills` opens the wizard.
- `/manage-skills add <repo>` pre-fills the wizard with a repo.

## Credits
This plugin wraps the Skills CLI and ecosystem from skills.sh.
- https://skills.sh
- https://github.com/vercel-labs/skills
