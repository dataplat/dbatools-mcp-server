import { spawnSync } from "child_process";
import { buildPowerShellScript, escapePsSingleQuoted } from "../src/tool-registry.js";

// Every character PowerShell accepts as a single quote.
const QUOTES = ["'", "‘", "’", "‚", "‛"];

// A value that breaks out of the literal and adds a hashtable entry whose
// value is evaluated as code, if the quote is not escaped.
const payload = (q: string) => `localhost${q}; Pwn = (Get-Date); Z = ${q}x`;

describe("escapePsSingleQuoted", () => {
  it.each(QUOTES)("doubles quote character U+%s", (q) => {
    expect(escapePsSingleQuoted(`a${q}b`)).toBe(`a${q}${q}b`);
  });

  it("leaves other text untouched", () => {
    expect(escapePsSingleQuoted('plain "double" `tick` $var')).toBe('plain "double" `tick` $var');
  });
});

const pwsh = spawnSync("pwsh", ["-NoProfile", "-Command", "exit 0"]).status === 0;

/**
 * Parse (never execute) a script with PowerShell's own parser and return the
 * hashtable keys and the values of all single-quoted string literals.
 */
function parseWithPowerShell(script: string): { errors: number; keys: string[]; strings: string[] } {
  const ps = `
$src = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${Buffer.from(script, "utf8").toString("base64")}'))
$tokens = $null; $errs = $null
$ast = [System.Management.Automation.Language.Parser]::ParseInput($src, [ref]$tokens, [ref]$errs)
$keys = @($ast.FindAll({ $args[0] -is [System.Management.Automation.Language.HashtableAst] }, $true) |
  ForEach-Object { $_.KeyValuePairs | ForEach-Object { $_.Item1.Value } })
$strings = @($ast.FindAll({ $args[0] -is [System.Management.Automation.Language.StringConstantExpressionAst] -and
  $args[0].StringConstantType -eq 'SingleQuoted' }, $true) | ForEach-Object { $_.Value })
@{ errors = $errs.Count; keys = $keys; strings = $strings } | ConvertTo-Json -Compress`;
  const encoded = Buffer.from(ps, "utf16le").toString("base64");
  const r = spawnSync("pwsh", ["-NoProfile", "-NonInteractive", "-EncodedCommand", encoded], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(r.stderr);
  return JSON.parse(r.stdout);
}

(pwsh ? describe : describe.skip)("buildPowerShellScript output parsed by PowerShell", () => {
  it.each(QUOTES)("keeps a string value containing U+%s as one literal", (q) => {
    const script = buildPowerShellScript("Get-DbaDatabase", { SqlInstance: payload(q) }, 10, undefined, { skipImport: true });
    const parsed = parseWithPowerShell(script);
    expect(parsed.errors).toBe(0);
    expect(parsed.keys).toEqual(["SqlInstance"]);
    expect(parsed.strings).toContain(payload(q));
  });

  it.each(QUOTES)("keeps SqlCredential username and password containing U+%s as literals", (q) => {
    const script = buildPowerShellScript(
      "Get-DbaDatabase",
      { SqlInstance: "localhost", SqlCredential: { username: payload(q), password: payload(q) + "pw" } },
      10,
      undefined,
      { skipImport: true }
    );
    const parsed = parseWithPowerShell(script);
    expect(parsed.errors).toBe(0);
    expect(parsed.keys.sort()).toEqual(["SqlCredential", "SqlInstance"]);
    expect(parsed.strings).toContain(payload(q));
    expect(parsed.strings).toContain(payload(q) + "pw");
  });
});
