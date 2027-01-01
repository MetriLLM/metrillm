# Security Policy

## Supported Versions

| Version | Supported |
|---------|-----------|
| latest  | Yes       |

## Reporting a Vulnerability

If you discover a security vulnerability in MetriLLM, please report it responsibly.

**Do NOT open a public GitHub issue for security vulnerabilities.**

Instead, open a [private security advisory](https://github.com/MetriLLM/metrillm/security/advisories/new) on GitHub with:

- A description of the vulnerability
- Steps to reproduce
- Potential impact
- Suggested fix (if any)

We will acknowledge receipt within 48 hours and aim to provide a fix or mitigation within 7 days for critical issues.

## Scope

The following are in scope:

- **CLI code** (`src/` directory) — command injection, arbitrary code execution, data exfiltration
- **Coding benchmark sandbox** (`src/benchmarks/coding.ts`) — VM escape, sandbox bypass
- **Upload mechanism** (`src/core/uploader.ts`) — data tampering, unauthorized access
- **Telemetry** (`src/core/telemetry.ts`) — unintended data collection

The following are out of scope:

- The public leaderboard website (separate repository)
- Supabase infrastructure (report to Supabase directly)
- Social engineering attacks

## Security Design

- **No secrets in source code**: All credentials are loaded from environment variables at runtime
- **Supabase anon key**: The anon key is intentionally public and relies on Row Level Security (RLS) for access control — public read + public insert, immutable rows
- **Coding sandbox**: LLM-generated code runs in a Node.js VM sandbox with `strings: false, wasm: false` and worker thread isolation
- **Telemetry**: Off until you agree. With a PostHog key, an interactive `bench` asks once and saves the answer in `~/.metrillm/config.json`; `--telemetry`, `--no-telemetry` and the settings menu change it. Once agreed, Ollama and LM Studio runs send benchmark events (model, OS, architecture, CPU cores, RAM, verdict, score, speed, duration) to PostHog EU under an ID hashed from CPU model, OS and architecture. llama.cpp, MLX-LM and vLLM runs send none
- **Sharing**: Publishes the full benchmark result, hardware included, only with `--share`, a "yes" at the share prompt, or auto-share that you turned on. When a benchmark profile exists, the interactive share flow (auto-share included) also sends the nickname and a SHA-256 hash of the email. The nickname is public. The official leaderboard moves the hash out of the public record into a private table before storing the result; any other destination (self-hosted or staging) keeps the hash public unless its database removes it. The [history migration](docs/hosted-history.sql) does so only on the June schema; check the [database requirements](docs/multi-backend.md#database-requirements-for-unranked-runs) first. The email itself is sent separately to a non-public contact table ([self-hosted RPC](docs/self-hosted-contact.sql))
