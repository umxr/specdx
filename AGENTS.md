# AGENTS.md

Instructions for coding agents that work in this repository.

## What this is

specdx is a deterministic linter for the documents a coding agent reads:
`CLAUDE.md`, `AGENTS.md`, and a suite of specs. No command calls an LLM. Keep it
that way.

## Layout

A pnpm and Turborepo monorepo. One package is published to npm: `specdx`, built
from `packages/cli`. It bundles the others.

| Package | Purpose |
|---|---|
| `packages/cli` | The `specdx` binary, the Claude Code plugin manifests and hooks |
| `packages/core` | Config loading, spec parsing, the dependency graph |
| `packages/schema` | JSON schemas for the config and each spec type |
| `packages/lint` | Spec rules, and the agent-file rules under `packages/lint/src/agents` |
| `packages/pack` | Relevance scoring and the token budget |
| `packages/diff` | Spec changes and their downstream impact |
| `packages/check` | Experimental: compares code with specs |
| `packages/mcp` | The MCP server |
| `packages/skills` | The source of the Claude Code skills |
| `packages/github-action` | The GitHub Action |

## Before you say the work is done

Run all of these. CI runs the same set.

```bash
pnpm build
pnpm typecheck
pnpm lint:code
pnpm format:check
pnpm test
pnpm check-plugin-version
node packages/cli/dist/main.js lint
```

The last command lints this file with specdx. A path named here must exist.

## Rules that are easy to break

- **Do not edit `packages/cli/skills`.** It is a generated copy. Edit
  `packages/skills/skills` and build; `scripts/sync-plugin-skills.mjs` makes the
  copy, and a test fails when the two trees differ.
- **The CLI and the MCP server must give the same answer.** Put shared logic in
  a package below both, not in `packages/cli/src/commands` and again in
  `packages/mcp/src/tools`.
- **A command is core or experimental by its directory**, and
  `packages/cli/src/commands/registry.ts` lists both sets. Do not write
  "experimental" into a description by hand.
- **"Could not check" is not a pass.** A run that assessed nothing must say so
  and must not exit 0 as if it found no problems.
- **A change a user can see needs a changeset** in `.changeset`, for the
  `specdx` package. Docs-only changes do not.
- **Do not publish.** A release is a manual run of
  `.github/workflows/release.yml` by the maintainer.

## Measure a rule on real repositories

A rule that passes its tests can still be wrong on real files. Before you add or
tune a rule, run it on public repositories that are not this one, read the
findings, and put the counts in the pull request. A false finding costs more
than a missed one.

## More

- `CONTRIBUTING.md`: setup, custom lint rules, new spec types.
- `docs/configuration.md` and `docs/spec-format.md`: the user-facing reference.
