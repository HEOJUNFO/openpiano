# Security Policy

## Reporting a Vulnerability

Please do not open a public GitHub issue for security vulnerabilities.

Instead, report it privately via [GitHub Security Advisories](https://github.com/qiao/openpiano/security/advisories/new) or message **@xueqiaoxu** on [X](https://x.com/xueqiaoxu) with:

- A description of the vulnerability and its potential impact.
- Clear steps to reproduce (or a proof-of-concept payload / MIDI file / API request).
- Affected component (browser app, MIDI/ABC parser, WebMCP/MCP bridge, or hosted API).

You will receive an acknowledgment within 48 hours and regular updates until the issue is resolved.

## Architecture and Scope

OpenPiano is designed with a local-first security model:

- **Browser player (`apps/web`, `packages/*`):** User MIDI files and exported videos are processed entirely on the user's device and are never uploaded to a server.
- **Local MCP bridge (`packages/mcp`):** Binds strictly to loopback (`127.0.0.1`) so external network hosts cannot reach the local WebSocket or HTTP MCP bridge.
- **Hosted Vercel endpoints (`api/v1.js`, `api/mcp.js`):** Strictly read-only public catalog metadata and stateless MCP JSON-RPC endpoints with no user authentication, database writes, or user-submitted file storage.

## Supported Versions

Security fixes are applied to the `main` branch and deployed continuously to `https://openpiano.net`.
