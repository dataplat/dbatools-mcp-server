# Security Policy

## Supported versions

Security fixes are released for the latest minor version only. Please upgrade before reporting, and check whether the issue still exists.

| Version | Supported |
| ------- | --------- |
| 0.7.x   | Yes       |
| < 0.7   | No        |

## Reporting a vulnerability

**Please do not report security issues in public issues, pull requests or discussions.**

Report them privately through GitHub: go to the [Security tab](https://github.com/dataplat/dbatools-mcp-server/security) and select **Report a vulnerability**, or use [this direct link](https://github.com/dataplat/dbatools-mcp-server/security/advisories/new).

Include as much of this as you can:

- The affected version (for example from `npm ls -g dbatools-mcp-server`, or the version in your MCP client configuration)
- Your operating system and PowerShell version
- Whether `DBATOOLS_SAFE_MODE` and the persistent PowerShell session were on
- The tool call that triggers the issue (tool name and arguments), or a proof of concept
- What an attacker gains, and what they need to control to get it (for example: a tool argument, content the AI model reads, or a database object name)

## What to expect

This project is maintained by volunteers, so these are targets, not guarantees:

- **Acknowledgement** within 5 working days
- **First assessment** (accepted, needs more information, or out of scope) within 14 days
- **Fix and release** depending on severity; we will keep you updated in the advisory

Fixes are published as a new npm release and a [GitHub security advisory](https://github.com/dataplat/dbatools-mcp-server/security/advisories). We request a CVE where appropriate, and credit reporters in the advisory unless they ask us not to. Please give us a reasonable chance to release a fix before disclosing the issue publicly.

## Scope

dbatools-mcp-server turns MCP tool calls from an AI assistant into PowerShell that runs dbatools commands as the account running the server. Tool arguments are chosen by the AI model, so anything that can influence the model (including prompt injection in content it reads) should be treated as able to control them.

**In scope**, for example:

- Code injection: a tool argument that runs PowerShell other than the intended dbatools command
- Bypassing safe mode: a command that changes or deletes data running without `confirm: true` while `DBATOOLS_SAFE_MODE` is on, including commands classified with the wrong risk level
- Leaking credentials, for example `SqlCredential` passwords appearing in output, logs or error messages
- Problems in how the package is built or published to npm or the MCP Registry

**Out of scope**:

- Vulnerabilities in dbatools itself: report them to [dataplat/dbatools](https://github.com/dataplat/dbatools)
- Vulnerabilities in SQL Server, PowerShell, Node.js or the MCP client
- Actions that the configuration allows by design, such as the model running a destructive command when safe mode is off or after `confirm: true` was given
- Issues that require an attacker to already control the machine or account running the server
- Vulnerabilities in development-only dependencies that are not shipped in the npm package
