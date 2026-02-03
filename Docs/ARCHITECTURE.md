# OpenCode Skills Manager Plugin Architecture (Draft)

## Context
- Today, skills are installed via an external CLI flow like `npx skills add vercel-labs/agent-skills` with an interactive selector.
- The Skills CLI also exposes `find`, `check`, and `update`, plus `-g` (global) and `-y` (yes) flags as documented in the Skills "Find Skills" SKILL.md.
- Goal: provide a first-class OpenCode plugin that lets users install, uninstall, and list skills from inside the OpenCode TUI.

## References
- OpenCode Plugins: https://opencode.ai/docs/plugins/
- OpenCode primitives skill doc: https://skills.sh/different-ai/openwork/opencode-primitives
- Skills CLI docs (basic usage, telemetry): https://skills.sh/docs/cli
- Skills "Find Skills" SKILL.md (installed by skills.sh)

## Credits
- This plugin is built around the Skills CLI and ecosystem from skills.sh.

## Goals
- Add an in-TUI command surface for skill management (install, uninstall, list).
- Respect OpenCode skill locations and naming rules.
- Make actions safe, logged, and easy to undo.
- Keep the plugin local-first, with a clear path to npm distribution.

## Non-Goals
- Building a full marketplace UI (search, ranking, screenshots) in v1.
- Replacing the `skills` CLI; the plugin is a wrapper.
- Changing the skill spec or OpenCode skill discovery behavior.

## Proposed UX
- Command prefix: `manage-skills`
- Commands:
  - `manage-skills find [query]`
  - `manage-skills add <repo> [--skill <name...>] [--agent <agent...>] [--global] [--yes] [--all] [--list] [--full-depth]`
  - `manage-skills remove [<name...>] [--agent <agent...>] [--global] [--yes] [--all]`
  - `manage-skills list [--agent <agent...>] [--global]`
  - `manage-skills check`
  - `manage-skills update`

Behavior notes:
- If `--skill` is omitted for `add`, the plugin should allow the CLI to prompt for selection.
- Map `--scope global` to CLI `-g`, and `--yes` to CLI `-y` (only when explicitly requested or configured).
- `manage-skills add --list` should list available skills without installing.
- `manage-skills add --all` should skip prompts and install everything (`--skill '*' --agent '*' -y`).
- `manage-skills check` and `manage-skills update` use the global lock file (no scope).
- `manage-skills find` should render results and offer a one-action install for `owner/repo@skill` entries.
- `manage-skills remove` defaults to CLI auto-detected agents; only pass `--agent` when explicitly requested.
- The wizard avoids CLI interactive prompts and uses `yes: true` for add/remove after collecting input.
- The wizard uses selection steps as confirmation; only add an extra confirm for destructive removals (e.g., `--all`).
- Show a progress toast when a command starts and a success/error toast on completion.

## OpenCode Integration
### Plugin Placement
- Local plugin path: `.opencode/plugins/skills-manager.ts`
- Later, npm distribution via `opencode.json` `plugin` list.

### Hook Usage
- `command.execute.before`: do not intercept `/manage-skills`; the wizard handles user flow and calls tools.
- `tui.toast.show`: show progress and completion feedback.
- `command.executed`: optional logging or telemetry (local only).

### Execution Context
Use the plugin context values from OpenCode:
- `directory` and `worktree` for current project context.
- `$` (Bun shell API) to run the `skills` CLI.
- `client.app.log` for structured logs.
- `skills_agents` returns agent options for modal pickers (label = agent id, description = display name).
- `skills_repo_list` lists skills in a repo via `skills add --list` and returns options for pickers.

## CLI Integration
### Command Runner
- Prefer `bunx skills@latest` when available; fallback to `npx skills@latest`.
- Always pass arguments as arrays, never string-concatenate.
- Surface stdout/stderr in a debug log and in error toasts when failures occur.

### Command Mapping
- `manage-skills find [query]` -> `skills find [query]`
- `manage-skills add <repo> [--skill <name...>] [--agent <agent...>]` -> `skills add <repo> ...` + optional `-g` and `-y`
- `manage-skills add --list` -> `skills add <repo> --list`
- `manage-skills list` -> `skills list` (or `skills ls`)
- `manage-skills remove` -> `skills remove` (or `skills rm`)
- `manage-skills check` -> `skills check`
- `manage-skills update` -> `skills update`

### Telemetry
- Support `DISABLE_TELEMETRY=1` when the user opts out via plugin config.

### Interactive Flows
- For interactive selection (no `--skill`), run the CLI with inherited stdio.
- If OpenCode cannot support interactive child processes, fall back to a non-interactive mode and require `--yes` or fully-specified flags.

## Skill Locations and Validation
Based on OpenCode primitives:
- Project skills live in `.opencode/skills/<name>/SKILL.md`.
- Global skills live in `~/.config/opencode/skills/<name>/SKILL.md`.
- Skill directory name must match the `name` field in `SKILL.md` and follow `^[a-z0-9]+(-[a-z0-9]+)*$`.

After an install, the plugin should verify that the expected skill directory exists and the `SKILL.md` frontmatter is valid. If validation fails, surface a warning toast and log details.

## Permissions
- Respect `permission.skill` in `opencode.json` (allow/deny/ask).
- If permission is `ask`, show a confirmation prompt before install/uninstall.

## Configuration (Draft)
Until a formal plugin config API exists, use a local config file:
- `.opencode/skills-manager.json`

Proposed schema:
```
{
  "defaultScope": "project",
  "cli": "bunx",
  "cliPackage": "skills@latest",
  "disableTelemetry": false,
  "autoYes": false,
  "requireConfirmOnRemove": true,
  "allowInteractive": true
}
```

Notes:
- Set `cliPackage` to `skills` if you want the default (non-latest) tag.

## Error Handling
- Non-zero exit code: show error toast with a short summary and include stdout/stderr in logs.
- CLI missing: instruct the user to install Bun or enable `npx` fallback.
- Invalid CLI arguments: surface the CLI error and guidance.
- Non-interactive environment: require `--yes` or sufficient flags to avoid prompts.

## Security Considerations
- Whitelist supported subcommands (`find`, `add`, `check`, `update`) and treat `list/remove` as internal flows.
- Disallow arbitrary flags except approved ones.
- No shell interpolation; always use argument arrays.

## Milestones
1. Local plugin with `manage-skills add` and basic logging.
2. Add `manage-skills remove` with confirmation and validation.
3. Add `manage-skills list` and `manage-skills find` UX.
4. Add `manage-skills check`/`manage-skills update` support, config file, and telemetry toggle.
5. Publish to npm and document install via `opencode.json`.

## Open Questions
- Does OpenCode allow interactive child processes in the TUI? If not, we must require `--yes`/non-interactive flags.
- Should the plugin support both project and global scopes by default, or prefer project-only?
- Where should plugin config live if a first-class plugin config format exists?
