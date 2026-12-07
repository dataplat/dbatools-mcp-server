import type { DbatoolsCommandHelp } from "./types.js";
import type { ToolAnnotations } from "@modelcontextprotocol/sdk/types.js";

const READONLY_VERBS = new Set([
  "Get", "Test", "Find", "Measure", "Select", "Show",
  "Watch", "Compare", "Search", "Resolve", "Read", "ConvertTo", "Format", "Where",
]);

const DESTRUCTIVE_VERBS = new Set([
  "Remove", "Drop", "Delete", "Uninstall", "Revoke", "Disable", "Reset",
  "Clear", "Unregister", "Restore", "Stop", "Invoke", "Rename", "Restart", "Write",
]);

/**
 * Commands whose verb suggests the wrong tier. Export-* is not in either verb
 * list, so it defaults to "change" (it writes files); the ones here are worse.
 */
const RISK_OVERRIDES: Record<string, "change" | "destructive"> = {
  // Restores backups to a server, runs CHECKDB, then drops the restored databases.
  "Test-DbaLastBackup": "destructive",
  // Write decrypted passwords, password hashes or both to files.
  "Export-DbaCredential": "destructive",
  "Export-DbaLinkedServer": "destructive",
  "Export-DbaLogin": "destructive",
  "Export-DbaInstance": "destructive",
  // Post tracer tokens into replication publications.
  "Test-DbaReplLatency": "change",
  "Test-DbaRepLatency": "change", // alias
  // Creates the Extended Events session on the server (unless -OutputScriptOnly).
  "ConvertTo-DbaXESession": "change",
  // Writes the connections it finds into a table.
  "Watch-DbaDbLogin": "change",
};

/** Shared regex for validating PowerShell property names (single source of truth). */
export const PROPERTY_NAME_REGEX = /^[A-Za-z][A-Za-z0-9]*$/;

/**
 * Escape text for use inside a PowerShell single-quoted string literal.
 *
 * PowerShell treats U+2018, U+2019, U+201A and U+201B as single quotes too,
 * not just the ASCII apostrophe, so each of them must be doubled as well or a
 * value containing one terminates the literal early and the rest is parsed as
 * code. Mirrors CodeGeneration.EscapeSingleQuotedStringContent.
 */
export function escapePsSingleQuoted(value: string): string {
  return value.replace(/['‘’‚‛]/g, (q) => q + q);
}

/**
 * Classify a dbatools command into a risk tier based on its verb, with
 * per-command overrides for commands whose verb is misleading.
 * readonly  — safe to run without confirmation
 * change    — modifies state but is reversible
 * destructive — data loss risk; blocked by safe mode until confirm:true
 */
export function classifyCommand(
  name: string
): "readonly" | "change" | "destructive" {
  const override = RISK_OVERRIDES[name];
  if (override) return override;
  const verb = name.split("-")[0] ?? "";
  if (READONLY_VERBS.has(verb)) return "readonly";
  if (DESTRUCTIVE_VERBS.has(verb)) return "destructive";
  return "change";
}

/**
 * Map a risk tier (or the generic dispatcher's worst-case tier) onto MCP
 * `ToolAnnotations` hints. `openWorldHint` is true by default because every
 * dbatools call reaches out to an external SQL Server instance; pass
 * `openWorld: false` for tools that never touch a live instance (e.g. the
 * static help/listing tools, which only read the local help index).
 */
export function annotationsForRisk(
  tier: "readonly" | "change" | "destructive",
  opts: { title: string; openWorld?: boolean }
): ToolAnnotations {
  const openWorldHint = opts.openWorld ?? true;
  switch (tier) {
    case "readonly":
      return {
        title: opts.title,
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint,
      };
    case "change":
      return {
        title: opts.title,
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint,
      };
    case "destructive":
      return {
        title: opts.title,
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: false,
        openWorldHint,
      };
  }
}

/**
 * Credential descriptor accepted in the `parameters` map under the key `SqlCredential`.
 * Pass as: { "SqlCredential": { "username": "sa", "password": "secret" } }
 */
export interface SqlCredentialDescriptor {
  username: string;
  password: string;
}

function isSqlCredentialDescriptor(v: unknown): v is SqlCredentialDescriptor {
  return (
    typeof v === "object" &&
    v !== null &&
    typeof (v as Record<string, unknown>)["username"] === "string" &&
    typeof (v as Record<string, unknown>)["password"] === "string"
  );
}

/**
 * Build a self-contained PowerShell script that imports dbatools, invokes the
 * requested command with the supplied parameters, and emits JSON via
 * ConvertTo-Json so the MCP server gets structured output.
 *
 * String values are single-quoted and internal single-quotes are escaped.
 * Switch parameters are passed as bare flags when value is true.
 *
 * Special parameter: SqlCredential — accepts { username, password } and is
 * converted into a PSCredential object so SQL authentication works.
 */
export function buildPowerShellScript(
  commandName: string,
  args: Record<string, unknown>,
  maxRows: number,
  selectProperties?: string[],
  opts?: { skipImport?: boolean }
): string {
  // Validate command name against an allowlist pattern (letters, digits, hyphens only)
  if (!/^[A-Za-z]+-[A-Za-z][A-Za-z0-9]*$/.test(commandName)) {
    throw new Error(`Invalid command name: ${commandName}`);
  }

  // Validate selectProperties names (letters, digits only)
  if (selectProperties) {
    for (const prop of selectProperties) {
      if (!PROPERTY_NAME_REGEX.test(prop)) {
        throw new Error(`Invalid property name: ${prop}`);
      }
    }
  }

  const preambleLines: string[] = [];
  const splatEntries: string[] = [];

  for (const [key, value] of Object.entries(args)) {
    // Validate parameter key (letters, digits only)
    if (!PROPERTY_NAME_REGEX.test(key)) {
      throw new Error(`Invalid parameter name: ${key}`);
    }
    if (value === null || value === undefined) continue;

    // Special case: SqlCredential object → build a PSCredential in the script
    if (key === "SqlCredential" && isSqlCredentialDescriptor(value)) {
      const escapedUser = escapePsSingleQuoted(value.username);
      const escapedPass = escapePsSingleQuoted(value.password);
      preambleLines.push(
        `$__securePass = ConvertTo-SecureString '${escapedPass}' -AsPlainText -Force`,
        `$__cred = New-Object System.Management.Automation.PSCredential('${escapedUser}', $__securePass)`
      );
      splatEntries.push(`    SqlCredential = $__cred`);
      continue;
    }

    if (typeof value === "boolean") {
      if (value) splatEntries.push(`    ${key} = $true`);
    } else if (typeof value === "number") {
      if (!Number.isFinite(value)) throw new Error(`Non-finite number for -${key}`);
      splatEntries.push(`    ${key} = ${value}`);
    } else {
      // Sanitize string: escape embedded single-quotes (ASCII and Unicode)
      const escaped = escapePsSingleQuoted(String(value));
      splatEntries.push(`    ${key} = '${escaped}'`);
    }
  }

  const splatBlock =
    splatEntries.length > 0
      ? [`$params = @{`, ...splatEntries, `}`].join("\n")
      : `$params = @{}`;

  return [
    `Set-StrictMode -Off`,
    `$ErrorActionPreference = 'Stop'`,
    ...(opts?.skipImport ? [] : [`Import-Module dbatools -ErrorAction Stop`]),
    ...preambleLines,
    splatBlock,
    ...(selectProperties?.length
      ? [`$result = ${commandName} @params | Select-Object -First ${maxRows} -Property ${selectProperties.join(', ')}`]
      : [`$result = ${commandName} @params | Select-Object -First ${maxRows}`]),
    `if ($null -eq $result) { Write-Output '[]'; exit 0 }`,
    `$result | ConvertTo-Json -Depth 5 -Compress`,
  ].join("\n");
}

/**
 * Format a DbatoolsCommandHelp record into a concise MCP tool description
 * (≤ 1024 chars, which is the MCP spec recommendation).
 */
export function buildToolDescription(cmd: DbatoolsCommandHelp): string {
  const base = cmd.synopsis || cmd.description || cmd.name;
  const risk =
    cmd.riskLevel === "readonly"
      ? ""
      : ` [${cmd.riskLevel.toUpperCase()} — requires confirm:true]`;
  const full = `${base}${risk}`;
  return full.length > 1024 ? full.substring(0, 1021) + "..." : full;
}
