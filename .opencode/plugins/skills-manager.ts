import type { Plugin } from "@opencode-ai/plugin"
import { tool } from "@opencode-ai/plugin"
import { existsSync, readFileSync } from "fs"
import { join } from "path"

type SkillScope = "project" | "global" | "all"

type SkillsManagerConfig = {
  defaultScope: "project" | "global"
  cli: string
  cliPackage: string
  disableTelemetry: boolean
  autoYes: boolean
  requireConfirmOnRemove: boolean
  allowInteractive: boolean
}

type ParsedFlags = {
  scope: SkillScope
  yes: boolean
  allowInteractive: boolean
  agents: string[]
  skills: string[]
  list: boolean
  all: boolean
  fullDepth: boolean
  rest: string[]
  error?: string
}

type CommandResult = {
  ok: boolean
  summary: string
  details?: string
  exitCode?: number
}

const SERVICE_NAME = "skills-manager"
const MAX_TOAST_CHARS = 240

const DEFAULT_CONFIG: SkillsManagerConfig = {
  defaultScope: "project",
  cli: "bunx",
  cliPackage: "skills@latest",
  disableTelemetry: false,
  autoYes: false,
  requireConfirmOnRemove: true,
  allowInteractive: false,
}

const SKILLS_AGENTS = [
  { id: "amp", label: "Amp" },
  { id: "antigravity", label: "Antigravity" },
  { id: "augment", label: "Augment" },
  { id: "claude-code", label: "Claude Code" },
  { id: "openclaw", label: "OpenClaw" },
  { id: "cline", label: "Cline" },
  { id: "codebuddy", label: "CodeBuddy" },
  { id: "codex", label: "Codex" },
  { id: "command-code", label: "Command Code" },
  { id: "continue", label: "Continue" },
  { id: "crush", label: "Crush" },
  { id: "cursor", label: "Cursor" },
  { id: "droid", label: "Droid" },
  { id: "gemini-cli", label: "Gemini CLI" },
  { id: "github-copilot", label: "GitHub Copilot" },
  { id: "goose", label: "Goose" },
  { id: "junie", label: "Junie" },
  { id: "iflow-cli", label: "iFlow CLI" },
  { id: "kilo", label: "Kilo Code" },
  { id: "kimi-cli", label: "Kimi Code CLI" },
  { id: "kiro-cli", label: "Kiro CLI" },
  { id: "kode", label: "Kode" },
  { id: "mcpjam", label: "MCPJam" },
  { id: "mistral-vibe", label: "Mistral Vibe" },
  { id: "mux", label: "Mux" },
  { id: "opencode", label: "OpenCode" },
  { id: "openhands", label: "OpenHands" },
  { id: "pi", label: "Pi" },
  { id: "qoder", label: "Qoder" },
  { id: "qwen-code", label: "Qwen Code" },
  { id: "replit", label: "Replit" },
  { id: "roo", label: "Roo Code" },
  { id: "trae", label: "Trae" },
  { id: "trae-cn", label: "Trae CN" },
  { id: "windsurf", label: "Windsurf" },
  { id: "zencoder", label: "Zencoder" },
  { id: "neovate", label: "Neovate" },
  { id: "pochi", label: "Pochi" },
  { id: "adal", label: "AdaL" },
]

const SKILLS_AGENT_OPTIONS = SKILLS_AGENTS.map((agent) => ({
  label: agent.id,
  description: agent.label,
}))

function truncate(value: string, maxChars: number): string {
  if (value.length <= maxChars) return value
  return `${value.slice(0, Math.max(0, maxChars - 3))}...`
}

function stripAnsi(value: string): string {
  return value.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, "")
}

function stripUiPrefix(value: string): string {
  let line = value
  const prefixPattern = /^\s*[\u2502\u250c\u2514\u251c\u252c\u2534\u253c]\s?/
  while (prefixPattern.test(line)) {
    line = line.replace(prefixPattern, "")
  }
  line = line.replace(/^\s*[\u25c7\u25c6\u2022]\s?/, "")
  return line
}

function parseSkillsListOutput(output: string): Array<{ name: string; description?: string }> {
  const lines = stripAnsi(output).split("\n")
  const results: Array<{ name: string; description?: string }> = []
  let current: { name: string; description?: string } | null = null
  let inSection = false

  const flush = () => {
    if (current) {
      results.push(current)
      current = null
    }
  }

  for (const rawLine of lines) {
    const line = stripUiPrefix(rawLine.replace(/\r/g, ""))
    const trimmed = line.trim()
    if (!trimmed) continue

    const lower = trimmed.toLowerCase()
    if (lower === "available skills") {
      inSection = true
      continue
    }
    if (lower.startsWith("use --skill") || lower.startsWith("run without --list")) {
      break
    }

    const indent = line.match(/^\s*/)?.[0].length ?? 0

    if (!inSection) {
      continue
    }

    if (indent <= 4) {
      flush()
      if (trimmed.endsWith(":")) continue
      current = { name: trimmed.replace(/^-\s+/, "") }
      continue
    }

    if (indent > 4 && current) {
      current.description = current.description ? `${current.description} ${trimmed}` : trimmed
    }
  }

  flush()
  return results
}

function tokenize(input: string): string[] {
  const tokens: string[] = []
  let current = ""
  let quote: "'" | '"' | null = null
  let escaped = false

  for (let i = 0; i < input.length; i += 1) {
    const char = input[i]

    if (escaped) {
      current += char
      escaped = false
      continue
    }

    if (char === "\\") {
      escaped = true
      continue
    }

    if (quote) {
      if (char === quote) {
        quote = null
      } else {
        current += char
      }
      continue
    }

    if (char === '"' || char === "'") {
      quote = char
      continue
    }

    if (/\s/.test(char)) {
      if (current) {
        tokens.push(current)
        current = ""
      }
      continue
    }

    current += char
  }

  if (current) {
    tokens.push(current)
  }

  return tokens
}

function parseFlags(args: string[], config: SkillsManagerConfig): ParsedFlags {
  const result: ParsedFlags = {
    scope: config.defaultScope,
    yes: config.autoYes,
    allowInteractive: config.allowInteractive,
    agents: [],
    skills: [],
    list: false,
    all: false,
    fullDepth: false,
    rest: [],
  }

  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]

    if (arg === "--skill" || arg === "-s") {
      const values: string[] = []
      while (i + 1 < args.length && !args[i + 1]!.startsWith("-")) {
        values.push(args[++i]!)
      }
      if (values.length === 0) {
        result.error = "--skill requires at least one value"
        return result
      }
      result.skills.push(...values)
      continue
    }

    if (arg === "--agent" || arg === "-a") {
      const values: string[] = []
      while (i + 1 < args.length && !args[i + 1]!.startsWith("-")) {
        values.push(args[++i]!)
      }
      if (values.length === 0) {
        result.error = "--agent requires at least one value"
        return result
      }
      result.agents.push(...values)
      continue
    }

    if (arg === "--scope") {
      const value = args[i + 1]
      if (!value) {
        result.error = "--scope requires a value"
        return result
      }
      if (value !== "project" && value !== "global" && value !== "all") {
        result.error = `Invalid --scope value: ${value}`
        return result
      }
      result.scope = value
      i += 1
      continue
    }

    if (arg === "--yes" || arg === "-y") {
      result.yes = true
      continue
    }

    if (arg === "--list" || arg === "-l") {
      result.list = true
      continue
    }

    if (arg === "--all") {
      result.all = true
      continue
    }

    if (arg === "--full-depth") {
      result.fullDepth = true
      continue
    }

    if (arg === "--global" || arg === "-g") {
      result.scope = "global"
      continue
    }

    if (arg === "--project") {
      result.scope = "project"
      continue
    }

    if (arg === "--interactive") {
      result.allowInteractive = true
      continue
    }

    if (arg === "--no-interactive") {
      result.allowInteractive = false
      continue
    }

    if (arg.startsWith("-")) {
      result.error = `Unknown flag: ${arg}`
      return result
    }

    result.rest.push(arg)
  }

  return result
}

function loadConfig(worktree: string): SkillsManagerConfig {
  const configPath = join(worktree, ".opencode", "skills-manager.json")
  if (!existsSync(configPath)) return { ...DEFAULT_CONFIG }

  try {
    const parsed = JSON.parse(readFileSync(configPath, "utf8")) as Partial<SkillsManagerConfig>
    const config: SkillsManagerConfig = { ...DEFAULT_CONFIG }

    if (parsed.defaultScope === "project" || parsed.defaultScope === "global") {
      config.defaultScope = parsed.defaultScope
    }
    if (typeof parsed.cli === "string" && parsed.cli.trim()) {
      config.cli = parsed.cli
    }
    if (typeof parsed.cliPackage === "string" && parsed.cliPackage.trim()) {
      config.cliPackage = parsed.cliPackage
    }
    if (typeof parsed.disableTelemetry === "boolean") {
      config.disableTelemetry = parsed.disableTelemetry
    }
    if (typeof parsed.autoYes === "boolean") {
      config.autoYes = parsed.autoYes
    }
    if (typeof parsed.requireConfirmOnRemove === "boolean") {
      config.requireConfirmOnRemove = parsed.requireConfirmOnRemove
    }
    if (typeof parsed.allowInteractive === "boolean") {
      config.allowInteractive = parsed.allowInteractive
    }

    return config
  } catch {
    return { ...DEFAULT_CONFIG }
  }
}

function resolveCli(cliSetting: string): string {
  const hasBun = typeof Bun !== "undefined" && typeof Bun.which === "function"
  const bunxAvailable = hasBun ? Boolean(Bun.which("bunx")) : false

  if (!cliSetting || cliSetting === "auto") {
    return bunxAvailable ? "bunx" : "npx"
  }

  if (cliSetting === "bunx") {
    return bunxAvailable ? "bunx" : "npx"
  }

  return cliSetting
}

function resolveCliPackage(config: SkillsManagerConfig): string {
  const value = config.cliPackage?.trim()
  return value ? value : "skills@latest"
}

async function runSkillsCli(params: {
  cli: string
  packageName: string
  args: string[]
  cwd: string
  env: Record<string, string>
  interactive: boolean
}): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  try {
    const cliArgs =
      params.cli === "npx"
        ? ["-y", params.packageName, ...params.args]
        : [params.packageName, ...params.args]
    const proc = Bun.spawn([params.cli, ...cliArgs], {
      cwd: params.cwd,
      env: params.env,
      stdin: params.interactive ? "inherit" : "pipe",
      stdout: params.interactive ? "inherit" : "pipe",
      stderr: params.interactive ? "inherit" : "pipe",
    })

    const stdoutPromise = proc.stdout ? new Response(proc.stdout).text() : Promise.resolve("")
    const stderrPromise = proc.stderr ? new Response(proc.stderr).text() : Promise.resolve("")

    const [exitCode, stdout, stderr] = await Promise.all([proc.exited, stdoutPromise, stderrPromise])
    return { exitCode, stdout: stdout.trim(), stderr: stderr.trim() }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to run skills CLI"
    return { exitCode: 1, stdout: "", stderr: message }
  }
}

async function showToast(
  client: any,
  directory: string,
  variant: "info" | "success" | "warning" | "error",
  message: string,
  title?: string,
): Promise<void> {
  try {
    await client.tui.showToast({
      query: { directory },
      body: {
        title,
        message: truncate(message, MAX_TOAST_CHARS),
        variant,
      },
    })
  } catch {
    // Ignore toast failures
  }
}

async function logMessage(
  client: any,
  directory: string,
  level: "debug" | "info" | "warn" | "error",
  message: string,
  extra?: Record<string, unknown>,
): Promise<void> {
  try {
    await client.app.log({
      query: { directory },
      body: {
        service: SERVICE_NAME,
        level,
        message,
        extra,
      },
    })
  } catch {
    // Ignore logging failures
  }
}

async function handleSkillsCommand(params: {
  client: any
  directory: string
  worktree: string
  args: string
  source: "command" | "tool"
}): Promise<CommandResult> {
  const worktree = params.worktree || params.directory
  const config = loadConfig(worktree)
  const tokens = tokenize(params.args)
  const subcommand = tokens[0]

  if (!subcommand || subcommand === "help") {
    const summary = "Usage: /manage-skills <find|add|remove|list|check|update> [args]"
    if (params.source === "command") {
      await showToast(params.client, params.directory, "info", summary, "Skills")
    }
    return { ok: true, summary }
  }

  const flags = parseFlags(tokens.slice(1), config)
  if (flags.error) {
    if (params.source === "command") {
      await showToast(params.client, params.directory, "error", flags.error, "Skills")
    }
    return { ok: false, summary: flags.error }
  }

  const cli = resolveCli(config.cli)
  const cliPackage = resolveCliPackage(config)
  const cwd = worktree
  const env: Record<string, string> = {}
  for (const [key, value] of Object.entries(process.env)) {
    if (typeof value === "string") {
      env[key] = value
    }
  }
  if (config.disableTelemetry) {
    env.DISABLE_TELEMETRY = "1"
  }
  if (env.DO_NOT_TRACK === "1") {
    env.DISABLE_TELEMETRY = "1"
  }

  const isTty = Boolean(process.stdin.isTTY)
  const interactiveAllowed =
    params.source === "command" && config.allowInteractive && flags.allowInteractive && isTty

  if (subcommand === "find") {
    const query = flags.rest.join(" ")
    const interactive = interactiveAllowed && query.length === 0

    if (!query && !interactive) {
      const summary = isTty
        ? "skills find requires a query or interactive mode"
        : "skills find requires a query when interactive prompts are unavailable"
      if (params.source === "command") {
        await showToast(params.client, params.directory, "warning", summary, "Skills")
      }
      return { ok: false, summary }
    }

    if (params.source === "command") {
      await showToast(params.client, params.directory, "info", "Searching skills...", "Skills")
    }

    const result = await runSkillsCli({
      cli,
      packageName: cliPackage,
      args: query ? ["find", query] : ["find"],
      cwd,
      env,
      interactive,
    })

    await logMessage(params.client, params.directory, "info", "skills find executed", {
      query,
      exitCode: result.exitCode,
      stdout: result.stdout,
      stderr: result.stderr,
    })

    if (result.exitCode !== 0) {
      const summary = result.stderr || "skills find failed"
      if (params.source === "command") {
        await showToast(params.client, params.directory, "error", summary, "Skills")
      }
      return { ok: false, summary, details: result.stdout, exitCode: result.exitCode }
    }

    const summary = result.stdout || "skills find complete"
    if (params.source === "command") {
      await showToast(params.client, params.directory, "success", summary, "Skills")
    }
    return { ok: true, summary, details: result.stdout }
  }

  if (subcommand === "add") {
    const repo = flags.rest[0]

    if (!repo) {
      const summary = "skills add requires a repo argument"
      if (params.source === "command") {
        await showToast(params.client, params.directory, "warning", summary, "Skills")
      }
      return { ok: false, summary }
    }

    if (flags.scope === "all") {
      const summary = "--scope all is not supported for skills add"
      if (params.source === "command") {
        await showToast(params.client, params.directory, "warning", summary, "Skills")
      }
      return { ok: false, summary }
    }

    if (params.source === "tool" && !flags.list && !flags.all && flags.skills.length === 0) {
      const summary = "Select at least one skill before installing"
      if (params.source === "command") {
        await showToast(params.client, params.directory, "warning", summary, "Skills")
      }
      return { ok: false, summary }
    }

    if (params.source === "tool" && !flags.list && !flags.yes) {
      const summary = "Set yes=true to avoid interactive prompts"
      if (params.source === "command") {
        await showToast(params.client, params.directory, "warning", summary, "Skills")
      }
      return { ok: false, summary }
    }

    if (!flags.list && !flags.all && !flags.yes && !interactiveAllowed) {
      const summary = "Interactive prompts require a TTY; pass --yes to skip prompts"
      if (params.source === "command") {
        await showToast(params.client, params.directory, "warning", summary, "Skills")
      }
      return { ok: false, summary }
    }

    const args = ["add", repo]
    if (flags.list) {
      args.push("--list")
    }
    if (flags.fullDepth) {
      args.push("--full-depth")
    }
    if (flags.all) {
      args.push("--all")
    } else {
      if (flags.skills.length > 0) {
        args.push("--skill", ...flags.skills)
      }
      if (flags.agents.length > 0) {
        args.push("--agent", ...flags.agents)
      }
    }
    if (flags.scope === "global") {
      args.push("-g")
    }
    if (flags.yes) {
      args.push("-y")
    }

    if (params.source === "command") {
      await showToast(params.client, params.directory, "info", "Installing skill...", "Skills")
    }

    const result = await runSkillsCli({
      cli,
      packageName: cliPackage,
      args,
      cwd,
      env,
      interactive: interactiveAllowed,
    })

    await logMessage(params.client, params.directory, "info", "skills add executed", {
      repo,
      skills: flags.skills,
      agents: flags.agents,
      list: flags.list,
      all: flags.all,
      scope: flags.scope,
      exitCode: result.exitCode,
      stdout: result.stdout,
      stderr: result.stderr,
    })

    if (result.exitCode !== 0) {
      const summary = result.stderr || "skills add failed"
      if (params.source === "command") {
        await showToast(params.client, params.directory, "error", summary, "Skills")
      }
      return { ok: false, summary, details: result.stdout, exitCode: result.exitCode }
    }

    const summary = result.stdout || "skills add complete"
    if (params.source === "command") {
      await showToast(params.client, params.directory, "success", summary, "Skills")
    }
    return { ok: true, summary, details: result.stdout }
  }

  if (subcommand === "remove") {
    const skillNames = [...flags.skills, ...flags.rest]

    if (params.source === "tool" && !flags.all && skillNames.length === 0) {
      const summary = "Select at least one skill to remove"
      if (params.source === "command") {
        await showToast(params.client, params.directory, "warning", summary, "Skills")
      }
      return { ok: false, summary }
    }

    if (params.source === "tool" && !flags.yes) {
      const summary = "Set yes=true to avoid interactive prompts"
      if (params.source === "command") {
        await showToast(params.client, params.directory, "warning", summary, "Skills")
      }
      return { ok: false, summary }
    }

    if (!interactiveAllowed && !flags.all && skillNames.length === 0) {
      const summary = "Provide skill names or --all when interactive prompts are unavailable"
      if (params.source === "command") {
        await showToast(params.client, params.directory, "warning", summary, "Skills")
      }
      return { ok: false, summary }
    }

    if (config.requireConfirmOnRemove && !flags.yes && !interactiveAllowed) {
      const summary = "Removal requires confirmation; pass --yes to skip prompts"
      if (params.source === "command") {
        await showToast(params.client, params.directory, "warning", summary, "Skills")
      }
      return { ok: false, summary }
    }

    const scopes: SkillScope[] = flags.scope === "all" ? ["project", "global"] : [flags.scope]
    const outputs: string[] = []

    if (params.source === "command") {
      await showToast(params.client, params.directory, "info", "Removing skills...", "Skills")
    }

    for (const scope of scopes) {
      const args = ["remove", ...skillNames]
      if (flags.all) {
        args.push("--all")
      }
      if (flags.agents.length > 0) {
        args.push("--agent", ...flags.agents)
      }
      if (scope === "global") {
        args.push("-g")
      }
      if (flags.yes) {
        args.push("-y")
      }

      const result = await runSkillsCli({
        cli,
        packageName: cliPackage,
        args,
        cwd,
        env,
        interactive: interactiveAllowed,
      })

      await logMessage(params.client, params.directory, "info", "skills remove executed", {
        scope,
        skills: skillNames,
        agents: flags.agents,
        all: flags.all,
        exitCode: result.exitCode,
        stdout: result.stdout,
        stderr: result.stderr,
      })

      if (result.exitCode !== 0) {
        const summary = result.stderr || `skills remove failed (${scope})`
        if (params.source === "command") {
          await showToast(params.client, params.directory, "error", summary, "Skills")
        }
        return { ok: false, summary, details: result.stdout, exitCode: result.exitCode }
      }

      if (result.stdout) {
        outputs.push(scope === "global" ? `global: ${result.stdout}` : `project: ${result.stdout}`)
      }
    }

    const summary = outputs.length ? outputs.join("\n") : "skills remove complete"
    if (params.source === "command") {
      await showToast(params.client, params.directory, "success", summary, "Skills")
    }
    return { ok: true, summary, details: summary }
  }

  if (subcommand === "list") {
    const scopes: SkillScope[] = flags.scope === "all" ? ["project", "global"] : [flags.scope]
    const outputs: string[] = []

    for (const scope of scopes) {
      const args = ["list"]
      if (scope === "global") {
        args.push("-g")
      }
      if (flags.agents.length > 0) {
        args.push("--agent", ...flags.agents)
      }

      const result = await runSkillsCli({
        cli,
        packageName: cliPackage,
        args,
        cwd,
        env,
        interactive: interactiveAllowed,
      })

      await logMessage(params.client, params.directory, "info", "skills list executed", {
        scope,
        agents: flags.agents,
        exitCode: result.exitCode,
        stdout: result.stdout,
        stderr: result.stderr,
      })

      if (result.exitCode !== 0) {
        const summary = result.stderr || `skills list failed (${scope})`
        if (params.source === "command") {
          await showToast(params.client, params.directory, "error", summary, "Skills")
        }
        return { ok: false, summary, details: result.stdout, exitCode: result.exitCode }
      }

      if (result.stdout) {
        outputs.push(result.stdout)
      }
    }

    const summary = outputs.length ? outputs.join("\n\n") : "skills list complete"
    if (params.source === "command") {
      const shortSummary = scopes.length === 1 ? "Skills list complete" : "Skills list complete (project + global)"
      await showToast(params.client, params.directory, "info", shortSummary, "Skills")
    }

    return { ok: true, summary, details: summary }
  }

  if (subcommand === "check" || subcommand === "update") {
    if (flags.scope !== "project") {
      const notice = "skills check/update use the global lock file; scope flags are ignored"
      await logMessage(params.client, params.directory, "info", notice, { scope: flags.scope })
      if (params.source === "command") {
        await showToast(params.client, params.directory, "warning", notice, "Skills")
      }
    }

    if (params.source === "command") {
      await showToast(params.client, params.directory, "info", `Running skills ${subcommand}...`, "Skills")
    }

    const result = await runSkillsCli({
      cli,
      packageName: cliPackage,
      args: [subcommand],
      cwd,
      env,
      interactive: interactiveAllowed,
    })

    await logMessage(params.client, params.directory, "info", `skills ${subcommand} executed`, {
      exitCode: result.exitCode,
      stdout: result.stdout,
      stderr: result.stderr,
    })

    if (result.exitCode !== 0) {
      const summary = result.stderr || `skills ${subcommand} failed`
      if (params.source === "command") {
        await showToast(params.client, params.directory, "error", summary, "Skills")
      }
      return { ok: false, summary, details: result.stdout, exitCode: result.exitCode }
    }

    const summary = result.stdout || `skills ${subcommand} complete`
    if (params.source === "command") {
      await showToast(params.client, params.directory, "success", summary, "Skills")
    }
    return { ok: true, summary, details: result.stdout || summary }
  }

  const summary = `Unknown manage-skills command: ${subcommand}`
  if (params.source === "command") {
    await showToast(params.client, params.directory, "error", summary, "Skills")
  }
  return { ok: false, summary }
}

export const SkillsManagerPlugin: Plugin = async (ctx) => {
  return {
    "command.execute.before": async (input, output) => {
      if (input.command !== "manage-skills") return
      void output
      return
    },
    tool: {
      skills_find: tool({
        description: "Find skills using the skills CLI",
        args: {
          query: tool.schema.string().optional(),
          interactive: tool.schema.boolean().optional(),
        },
        async execute(args) {
          const parts = ["find"]
          if (args.query) parts.push(args.query)
          if (args.interactive === true) parts.push("--interactive")
          if (args.interactive === false) parts.push("--no-interactive")
          const result = await handleSkillsCommand({
            client: ctx.client,
            directory: ctx.directory,
            worktree: ctx.worktree,
            args: parts.join(" "),
            source: "tool",
          })
          return result.details ?? result.summary
        },
      }),
      skills_add: tool({
        description: "Install a skill via the skills CLI",
        args: {
          repo: tool.schema.string(),
          skills: tool.schema.array(tool.schema.string()).optional(),
          agents: tool.schema.array(tool.schema.string()).optional(),
          scope: tool.schema.enum(["project", "global"]).optional(),
          yes: tool.schema.boolean().optional(),
          list: tool.schema.boolean().optional(),
          all: tool.schema.boolean().optional(),
          fullDepth: tool.schema.boolean().optional(),
          interactive: tool.schema.boolean().optional(),
        },
        async execute(args) {
          const parts = ["add", args.repo]
          if (args.list) parts.push("--list")
          if (args.fullDepth) parts.push("--full-depth")
          if (args.all) {
            parts.push("--all")
          } else {
            if (args.skills && args.skills.length > 0) parts.push("--skill", ...args.skills)
            if (args.agents && args.agents.length > 0) parts.push("--agent", ...args.agents)
          }
          if (args.scope) parts.push("--scope", args.scope)
          if (args.yes) parts.push("--yes")
          if (args.interactive === true) parts.push("--interactive")
          if (args.interactive === false) parts.push("--no-interactive")
          const result = await handleSkillsCommand({
            client: ctx.client,
            directory: ctx.directory,
            worktree: ctx.worktree,
            args: parts.join(" "),
            source: "tool",
          })
          return result.details ?? result.summary
        },
      }),
      skills_remove: tool({
        description: "Remove an installed skill",
        args: {
          skills: tool.schema.array(tool.schema.string()).optional(),
          agents: tool.schema.array(tool.schema.string()).optional(),
          scope: tool.schema.enum(["project", "global", "all"]).optional(),
          yes: tool.schema.boolean().optional(),
          all: tool.schema.boolean().optional(),
          interactive: tool.schema.boolean().optional(),
        },
        async execute(args) {
          const parts = ["remove"]
          if (args.skills && args.skills.length > 0) parts.push(...args.skills)
          if (args.agents && args.agents.length > 0) parts.push("--agent", ...args.agents)
          if (args.scope) parts.push("--scope", args.scope)
          if (args.yes) parts.push("--yes")
          if (args.all) parts.push("--all")
          if (args.interactive === true) parts.push("--interactive")
          if (args.interactive === false) parts.push("--no-interactive")
          const result = await handleSkillsCommand({
            client: ctx.client,
            directory: ctx.directory,
            worktree: ctx.worktree,
            args: parts.join(" "),
            source: "tool",
          })
          return result.summary
        },
      }),
      skills_list: tool({
        description: "List installed skills",
        args: {
          scope: tool.schema.enum(["project", "global", "all"]).optional(),
          agents: tool.schema.array(tool.schema.string()).optional(),
        },
        async execute(args) {
          const parts = ["list"]
          if (args.scope) parts.push("--scope", args.scope)
          if (args.agents && args.agents.length > 0) parts.push("--agent", ...args.agents)
          const result = await handleSkillsCommand({
            client: ctx.client,
            directory: ctx.directory,
            worktree: ctx.worktree,
            args: parts.join(" "),
            source: "tool",
          })
          return result.details ?? result.summary
        },
      }),
      skills_check: tool({
        description: "Check for skill updates",
        args: {
          scope: tool.schema.enum(["project", "global", "all"]).optional(),
        },
        async execute(args) {
          const parts = ["check"]
          if (args.scope) parts.push("--scope", args.scope)
          const result = await handleSkillsCommand({
            client: ctx.client,
            directory: ctx.directory,
            worktree: ctx.worktree,
            args: parts.join(" "),
            source: "tool",
          })
          return result.details ?? result.summary
        },
      }),
      skills_update: tool({
        description: "Update installed skills",
        args: {
          scope: tool.schema.enum(["project", "global", "all"]).optional(),
        },
        async execute(args) {
          const parts = ["update"]
          if (args.scope) parts.push("--scope", args.scope)
          const result = await handleSkillsCommand({
            client: ctx.client,
            directory: ctx.directory,
            worktree: ctx.worktree,
            args: parts.join(" "),
            source: "tool",
          })
          return result.details ?? result.summary
        },
      }),
      skills_repo_list: tool({
        description: "List skills available in a repo (skills add --list)",
        args: {
          repo: tool.schema.string(),
          fullDepth: tool.schema.boolean().optional(),
        },
        async execute(args) {
          const worktree = ctx.worktree || ctx.directory
          const config = loadConfig(worktree)
          const cli = resolveCli(config.cli)
          const cliPackage = resolveCliPackage(config)
          const env: Record<string, string> = {}
          for (const [key, value] of Object.entries(process.env)) {
            if (typeof value === "string") {
              env[key] = value
            }
          }
          if (config.disableTelemetry || env.DO_NOT_TRACK === "1") {
            env.DISABLE_TELEMETRY = "1"
          }
          env.NO_COLOR = "1"
          env.FORCE_COLOR = "0"

          const listArgs = ["add", args.repo, "--list"]
          if (args.fullDepth) listArgs.push("--full-depth")

          const result = await runSkillsCli({
            cli,
            packageName: cliPackage,
            args: listArgs,
            cwd: worktree,
            env,
            interactive: false,
          })

          if (result.exitCode !== 0) {
            await logMessage(ctx.client, ctx.directory, "error", "skills repo list failed", {
              repo: args.repo,
              exitCode: result.exitCode,
              stdout: result.stdout,
              stderr: result.stderr,
            })
            return JSON.stringify({ error: result.stderr || "skills list failed", raw: result.stdout })
          }

          const combinedOutput = result.stdout || result.stderr
          const skills = parseSkillsListOutput(combinedOutput)
          const options = skills.map((skill) => ({
            label: skill.name,
            description: skill.description ?? "",
          }))

          return JSON.stringify({ options, raw: combinedOutput })
        },
      }),
      skills_agents: tool({
        description: "List available skills CLI agents",
        args: {
          mode: tool.schema.enum(["all", "primary", "subagent"]).optional(),
          builtIn: tool.schema.boolean().optional(),
        },
        async execute(args) {
          void args
          return JSON.stringify(SKILLS_AGENT_OPTIONS)
        },
      }),
    },
  }
}
