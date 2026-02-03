---
description: Manage skills from the TUI
---
Skill manager wizard. Args: $ARGUMENTS
Use the question tool to drive a modal flow (list/find/add/remove/check/update). If args include an action keyword or repo/skill spec, treat them as preselected inputs. Always use multi-select for skills/agent lists. Only ask for agent filtering when explicitly requested; remove defaults to auto-detected agents. When an agent picker is needed, call `skills_agents` and use all returned options plus "No agent filter." For add, call `skills_repo_list` to populate the skills picker. Never rely on CLI prompts; use the wizard selections as confirmation and pass `yes: true` to `skills_add`/`skills_remove`. Only ask for an extra confirmation on destructive removal when `--all` is selected or the user typed freeform skill names. Run `skills_*` tools, summarize, and ask for another action.
