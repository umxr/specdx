# specdx

## 0.6.2

### Patch Changes

- 840f592: The plugin's session-start hook is about five times faster from a marketplace
  install

  A marketplace install has no built CLI, so the hook starts specdx with `npx`.
  It made two `npx` calls, one after the other, and each one asked the registry
  for the latest version: 2.6 to 4.6 seconds before a session could start. The
  hook now pins `npx` to the plugin's own version, which lets `npx` answer from
  its cache, and runs `validate` and `graph` at the same time: about 0.9 seconds.
  The pin also means the CLI the hook runs matches the skills installed with it.

- 840f592: Move to zod 4 so consumers can clear GHSA-mrhx-c7xc-m3w5

  specdx declared `zod: ^3.23.0`. The advisory covers every zod version below
  4.6.6 and has no 3.x fix, so `npm audit` in a project that installs specdx
  showed a high finding that nothing could remove. specdx now declares
  `zod: ^4.6.6` and `@modelcontextprotocol/sdk: ^1.32.0`. zod is used only for the
  MCP tool input schemas, and the seven tools list and run as before.

## 0.6.1

### Patch Changes

- fc3cc5a: The npm description and keywords now say what specdx does first: it lints
  `CLAUDE.md`, `AGENTS.md` and specs, with no LLM calls and no config.

## 0.6.0

### Minor Changes

- 8b7077c: Lint AGENTS.md and CLAUDE.md with no spec suite

  `specdx lint` in a project with no `spec.config.yaml` now lints its `AGENTS.md`
  and `CLAUDE.md` instead of erroring. This is the on-ramp 0.5.0 promised and did
  not deliver: agent linting existed but was reachable only from inside a spec
  suite, so the users it was built for — anyone with a CLAUDE.md and no specs —
  could not run it at all.

  ```bash
  cd any-project-with-a-claude-md
  npx specdx lint
  ```

  A clean agent-only run says what it did and did not check:

  ```
  ✓ 1 agent file checked, no problems found.
    No spec.config.yaml here, so no specs were checked. Run `specdx init` to add a spec suite.
  ```

  Four things it deliberately does not do:
  - **A missing config degrades; an unusable one does not.** A malformed config,
    a schema-invalid one, one that cannot be read, and one that is not a regular
    file are all errors. Only genuine absence takes this path — `findConfig` is
    now exported from `@specdx/core` so the two can be told apart before loading,
    and it distinguishes `ENOENT`/`ENOTDIR` from every other errno rather than
    reporting them all as "not there". A root-owned checkout read by a non-root
    CI job is present-but-unreadable, and silently linting a narrower set there
    would be reported as a pass.
  - **Neither a config nor an agent file is still an error**, with the same
    "Run 'specdx init'" guidance as before. The on-ramp must not turn "you are in
    the wrong directory" into a pass.
  - **`specdx lint <path>` is an error here, not a fallback.** You named a spec
    file; linting `CLAUDE.md` instead and exiting 0 would report a pass for a file
    nothing opened. Same on `sdx_lint({ specPath })`.
  - **`assessed` keeps meaning "specs were assessed"**, so the vacuous-pass guard
    it exists for is unweakened. A new `specSuite` flag is what tells a caller
    that `specFiles: 0` is expected here rather than a suite that resolved to
    nothing.

  Agent-only mode is visible in **every** output format, not just the clean
  pretty message: `json` and `github` carry an `agents/no-spec-suite` info
  diagnostic. A CI job running `--format json` in a tree whose `spec.config.yaml`
  was never checked out would otherwise read `[]` and exit 0 — byte-identical to
  a clean suite, with the suite never opened. Info severity, so a supported
  outcome cannot fail a build.

  Behaviour inside a project that _has_ a `spec.config.yaml` is unchanged: the
  `agents` key is still what turns agent linting on there.

  `sdx_lint` over MCP behaves identically and reports `specSuite`. Both surfaces
  call one shared `lintAgentFilesWithoutConfig` in `@specdx/lint` rather than
  each implementing the degrade — the cli/mcp duplication has shipped a
  divergence three times, and this is a case where the shared code can sit below
  both instead of being pinned by a test after the fact.

- adce1bd: Make `check` adoptable: a baseline, and a first run that does not lie

  `specdx check` could not be turned on in a repo that already exists. It reported
  every pre-existing finding at once, so the CI step got deleted the same day it
  was added. It also failed maximally on stacks it could not read, and reported
  "I could not look" as "I found nothing wrong". Four changes, all aimed at a gate
  a team would keep switched on.

  **A baseline, so the gate ratchets.**

  ```bash
  specdx check --update-baseline   # record what is accepted today
  specdx check --baseline          # gate only on what is new
  ```

  The baseline narrows what _gates_, never what is _scored_. Coverage is computed
  over every finding, baselined or not — a baseline that moved the number would
  report an existing project as complete on the day it was adopted, which is issue
  #6's vacuous 100% wearing a different hat. Entries are stored as fields rather
  than a joined key, because the file is committed and whoever approves the diff
  has to be able to read what is being accepted:

  ```json
  {
    "type": "missing",
    "category": "route",
    "specId": "api-001",
    "expected": "POST /invoices",
    "count": 1
  }
  ```

  Fingerprints exclude line numbers, because a baseline invalidated by an added
  import is a baseline nobody keeps. They include `actual`, because an `extra`
  finding's `expected` is the literal string "(not in spec)" and without `actual`
  every extra finding in a spec would share one key and suppress its neighbours.
  Counts are recorded so a second occurrence of the same drift cannot hide behind
  the first. An unreadable baseline is refused loudly: degrading to "no entries"
  would gate everything at once, and degrading to "suppress everything" would hide
  real drift.

  **An unrecognised stack is skipped, not failed.**

  Route extraction falls back to running all three extractors and merging. On
  NestJS, tRPC, or anything not JS, all three read nothing, so every spec'd
  endpoint became a `missing` finding at severity error — a first run that looked
  like total drift on a project that might be complete, for most of the market.
  When no framework is detected _and_ the fallback read nothing, routes are now
  skipped with a note, the pattern the ts-morph path already used. An explicit
  `--framework` or `check.framework` still assesses, because there the user has
  asserted the stack.

  **A declared surface that could not be read exits 4.**

  Notes had no exit-code consequence, so a type block with no readable fields
  was green _and_ raised the percentage, because unparsed content leaves the
  denominator. A Data Model written as prose declares nothing and is not
  unassessed. `CheckResult` now carries `unassessed`, the subset of notes naming
  a surface the author declared that could not be read, and `check` exits 4 for
  it. `--allow-unassessed` accepts it deliberately.

  Exit codes are now `0` ok, `1` errors, `3` nothing checkable, `4` a declared
  surface could not be read — and the code is decided once, before anything is
  printed, so the report cannot name an exit the process does not use.

  **Test cases are reported but no longer scored.**

  They are matched by Jaccard similarity over prose at a 0.4 threshold. Measured
  against the real function:

  ```
  0.167  "rejects a request with an expired token"
         vs `returns 401 when the token has expired`        -> MISSING
  0.750  "creates an invoice"  vs `creates an invoice draft` -> COVERED
  ```

  Both correct implementations are called missing; both wrong ones pass. It
  rewards shared vocabulary rather than shared meaning, and it is worst exactly
  when the test plan is written before the tests by someone other than their
  author — the workflow specdx advocates. Findings still surface at `warn`, where
  a human can judge them, and the category is labelled "advisory, not scored" so
  the arithmetic above it stays explicable.

- a77fa19: `check` reads Data Models people actually write, and defers a draft's types

  Three defects, one section. Between them, the type half of `specdx check` was
  inert on real suites while reporting full coverage from artifacts alone.

  **A description after a field's type no longer drops the field** (#51). The
  house style for endpoints has always been `- GET /path — description`, and the
  same em-dash after a field's type made it unreadable, so a Data Model written
  in exactly the form the warning asked for was rejected by it:

  ```markdown
  ### TagEntry

  - tag: string — the raw frontmatter token, kebab-case, also the URL segment
  - posts: Post[] — published posts carrying the tag, newest first
  ```

  `—`, `–`, `-` and a trailing parenthetical are now all read as
  descriptions, and only outside brackets and quotes, so a hyphen inside the type
  still belongs to the type. The type itself may be any ordinary TypeScript
  annotation: `"light" | "dark"`, `Record<string, number>`, `Map<string,
Set<number>>`, `{ id: string }`, `() => void`. The previous shape allowed a
  bare identifier and its `.<>[]` suffixes, so a string-literal union and a
  two-parameter generic were both read as prose. A sentence is still a sentence —
  `- Note: this table is partitioned by tenant` is not a field.

  **A prose Data Model is no longer a permanent warning** (#38). Prose declares
  no fields and is not trying to; warning once per spec on every run, with no
  edit short of restructuring valid prose to clear it, taught people to ignore
  every warning `check` prints. What replaced it is narrower and actionable: a
  field line that no `### TypeName` heading claims is named, because that is a
  declaration expecting to be checked with nothing checking it.

  **A draft spec's types are planned, not missing** (#52). `status` deferred
  declared artifacts and not Data Model types, so one spec's four planned files
  were held back with a clear message while its two planned types were hard
  errors and coverage fell. Types now follow the same table as artifacts:

  | Spec status                     | Missing file, export or type                               | Exit code |
  | ------------------------------- | ---------------------------------------------------------- | --------- |
  | `draft`, `review`, `superseded` | **pending** — planned, not built. Excluded from the score. | 0         |
  | `approved`                      | **missing** error                                          | 1         |

  A type that _does_ exist is still checked field by field whatever the status —
  the artifacts rule, unchanged: only absence is deferred. Both surfaces now read
  the rule and the wording from one place, so they cannot drift into two policies
  for one question again.

  `--verbose` reports pending types beside pending artifacts, and `check --format
json` carries `scanned.typesPending`.

- adce1bd: Give the Claude Code plugin an install path

  specdx is a Claude Code plugin, and the only documented way to get it was
  `npm install -D specdx`. There was no `.claude-plugin/marketplace.json`, so the
  command people actually use did not work, and the tool was invisible in the one
  channel built for its audience:

  ```bash
  /plugin marketplace add umxr/specdx
  /plugin install specdx@specdx
  ```

  Adding the manifest surfaced a defect that had already shipped. `plugin.json`
  pointed skills at `./dist/skills/core`, and `dist/` is gitignored — so a
  marketplace install, which clones source, would have installed a plugin with
  **zero skills**. Confirmed against a clean clone:

  ```
  ✘ skills[0]: Path not found: ./dist/skills/core.
    The runtime loader will report this as a load failure.
  ```

  The npm channel was always healthy; only the git channel was broken, which is
  the mirror image of #24 and #29 — both of which existed only in the packaged
  artifact. Every distribution channel has to be verified from its own artifact.

  The manifest cannot name a path outside the plugin root (`../skills/skills/core`
  is rejected as path traversal), and the root has to stay `packages/cli` because
  `hooks.json` resolves `${CLAUDE_PLUGIN_ROOT}/hooks`. So `packages/cli/skills` is
  now a committed copy, generated from the authored tree by
  `scripts/sync-plugin-skills.mjs` and regenerated on every build.

  A second copy that nothing checks is how two sources of truth silently disagree,
  so `@specdx/skills` conformance fails when the trees differ by one file or one
  byte, and packaging asserts the manifest never again names a path under `dist/`.
  Each new guard was confirmed to fail on a planted violation before being
  trusted.

  The marketplace entry carries no version: `plugin.json` already holds the
  authoritative one and `sync-plugin-version.mjs` stamps it, so duplicating it
  here would be one more thing to drift.

### Patch Changes

- 26d9079: `agents/stale-references` no longer flags things that are not stale paths

  The rule was run against the `CLAUDE.md` and `AGENTS.md` of twelve public
  repositories. It reported 58 findings, and about 5 were real. The rest were of
  kinds the rule now leaves alone:
  - **Not a path.** `origin/main`, `next/font`, `bg-black/50`,
    `ghcr.io/owner/image` and `owner/repo` have a slash and are not files. A
    reference with no file extension is now checked only when its first segment
    names something in the repo.
  - **Under a directory the index skips.** `dist/extension.js` could never
    resolve, because `dist` is never walked.
  - **Ignored by git.** `.env` and `.local/state.json` are absent from a clean
    checkout by design. The rule asks `git check-ignore`; outside a git
    repository nothing changes.
  - **Reported as removed.** A line that says a path was removed, deleted,
    renamed, moved or replaced is a note about a file that is correctly absent.
  - **Offered as an example.** Paths after "e.g.", "for example" or "such as" on
    a line are illustrations.

  On the same twelve repositories the rule now reports 22 findings. No finding
  that was real was lost. About 8 of the 22 are real; most of the others name
  files that exist only at run time or in another repository, which a static
  check cannot tell from rot.

## 0.5.0

### Minor Changes

- 1b3f22c: Lint AGENTS.md and CLAUDE.md

  specdx now validates the agent instruction files you already have, not only the
  specs it defines. Opt in with a new `agents` key:

  ```yaml
  agents:
    paths: ["AGENTS.md", "CLAUDE.md"]
    max_tokens: 8000
    rules:
      agents/stale-references: "error"
  ```

  Three rules, in their own `agents/` namespace:
  - **`agents/structure`** — the file has content, and is organised under headings
    rather than being one undifferentiated block.
  - **`agents/stale-references`** — every path the file names still exists. This
    is the one that earns its keep: a CLAUDE.md pointing at a file that moved
    sends every agent session to the wrong place, confidently.
  - **`agents/size-budget`** — the file fits a token budget, counted with the same
    tokenizer `pack` uses, so the numbers agree.

  These files are **not specs**. They carry no frontmatter, are absent from the
  `specs` map, and never enter the dependency graph — `pack`, `diff`, `status` and
  `check` are unchanged and cannot see them. specdx reads them and never rewrites
  them.

  The `agents` key is what turns this on, so upgrading adds no diagnostics to a
  suite that did not ask for them. The rules are not part of the `minimal`,
  `recommended` or `strict` presets either: `lint.extends: strict` will not
  promote a finding about your CLAUDE.md into a build failure. Only `agents.rules`
  sets their severity, and an unknown rule id there is an error — including when
  switching one `off`, since a typo that silently configures nothing is how
  `lint.rules` stayed inert through six audits.

  Reference extraction is deliberately conservative, because a false positive
  teaches people to switch a rule off. Only inline code spans that look like paths
  and relative Markdown link targets count; fenced code blocks are skipped
  entirely. References resolve by **suffix** against the real file tree, so the
  shorthand these files actually use keeps working — `` `resolver.ts` `` resolves
  against `packages/pack/src/resolver.ts`. Common placeholder stems (`foo`, `bar`,
  `example`) are never reported. A file naming no paths reports an `info` notice
  saying nothing was checked, rather than passing silently.

  `agents.paths` matching no file is an error, not a quiet pass.

  A clean `specdx lint` now says what it checked — `✓ 18 specs and 1 agent file
checked, no problems found.` — because "All specs pass lint checks" was silent
  about whether the agent files were looked at, and a run that skipped them read
  identically to one that checked them.

  `sdx_lint` over MCP gains the same behaviour and reports `agentFilesChecked`.

### Patch Changes

- de0f61e: Fix `specdx lint <path>` reporting a clean pass when the path matched no spec

  `specdx lint specs/typo.md` printed "✓ All specs pass lint checks" and exited
  `0`. In `--format json` it printed `[]`; in `--format github` it printed
  nothing at all. All three exited `0`. A mistyped or renamed path was
  indistinguishable from a healthy suite, so a CI job linting only the files a
  pull request touched would go green forever once a spec was renamed.

  The vacuous-pass guard added in 0.4.0 for `lint.ignore` computed its count over
  the whole suite, and the path argument filtered _diagnostics_ rather than the
  count — so narrowing to zero specs still reported the suite as assessed. Both
  now share one predicate, so the count and the filter cannot disagree again.

  A path matching no spec now exits `3` and says which path missed. Exit `3`
  already meant "nothing was assessed" for an empty suite; it now covers this
  case too, and is documented in `docs/ci.md` with the rest of the lint exit
  codes. Linting a path that does match is unchanged.

  The same defect was present in the MCP `sdx_lint` tool, which reports a new
  `assessed` field alongside `specsChecked`. `sdx_lint` also filtered the spec
  list _before_ linting, so a single-file lint could not see the rest of the
  suite and cross-reference rules produced false positives against specs that
  exist. It now lints the full suite and filters the diagnostics, matching the
  CLI. A parity test holds the two implementations to each other.

## 0.4.0

### Minor Changes

- a6cb2f1: feat(skills): conform to the Agent Skills specification

  Skills shipped as flat markdown files installed to `.claude/commands/`, which made them slash commands rather than skills. They now follow [agentskills.io/specification](https://agentskills.io/specification):
  - Each skill is a directory containing `SKILL.md`, with `name` matching the directory.
  - Bundled resources move to `references/` — the `specdx-author-spec` step files and the shared spec-type reference.
  - `allowed-tools` is a space-separated string, not comma-separated, and uses Claude Code prefix syntax (`Bash(npx specdx:*)`).
  - `specdx skills install` writes to `.claude/skills/<name>/SKILL.md` and copies bundled resources.
  - The Claude Code plugin manifest declares `skills` instead of `commands`, and drops a hand-maintained `version` that had drifted 13 releases behind.

  **Breaking:** skills previously installed under `.claude/commands/` are not removed. Delete the old `specdx-*.md` files there after upgrading.

- 90a10a8: fix: repair every defect found by the pre-stable audit

  A full audit of the published tarball across five sandbox projects found
  fourteen defects. Three shipped broken to users and none could fail a unit test.

  **The GitHub Action could not run at all.** Its entrypoint was gitignored, so it
  existed in no commit GitHub could check out; the build was `tsc` output that
  kept bare specifiers a runner cannot resolve; the README pointed at
  `umxr/specdx-action`, a repository that does not exist; and it documented a
  `preset` input the action never declared. The action is now bundled to a single
  committed CJS file, `preset` is implemented, the README points at the real path,
  and a workflow runs the action in a container on every push.

  **The plugin's SessionStart hook exited 126.** npm normalises non-`bin` files to
  644 when packing, so a manifest that executed the script directly failed for
  every plugin user. It is now invoked through an interpreter.

  **The published package had no README**, so the npm page was blank. It is now
  copied into the package at build time.

  Also fixed: frontmatter errors that named neither field nor allowed values;
  `story-coverage`, which warned on every real suite and passed silently on
  non-conforming ones; `check` silently ignoring a Data Model whose fields were
  not backticked, and `update` then telling authors to add fields already present;
  `generate test-plan` writing an empty spec and calling it success;
  `generate story` re-stubbing features that already had stories; `diff` leaking a
  raw git error outside a repository; `ts-morph` undeclared as an optional peer;
  ambiguous `specCount` across two MCP tools; and a README that documented three
  spec types as freeform when the linter hard-fails them.

  Each fix carries a regression test, and the packaging and documentation defects
  are now covered by assertions against the packed artifact and the README itself.

- 9d70a5a: fix: repair every defect found by the third pre-stable audit

  Six defects, found by driving the published `0.4.0-alpha.19` tarball through seven sandbox projects, an MCP stdio client and the GitHub Action under `act`. The first had never worked in any release.

  **`lint --preset strict` was a complete no-op.** `getPreset("strict")` rewrote each rule's `severity`, and the engine never read it — it collected whatever diagnostic objects the rules returned, and ten of the thirteen rules hardcoded `severity: "warn"` in the diagnostic they emitted. `strict` therefore produced output byte-identical to `recommended` on the CLI, in `extends:`, in the Action's `preset` input and in `runLint({ preset })`, so a CI gate written against it never failed. The engine now stamps the rule's declared severity onto the diagnostics that rule returned. The preset test asserted on `rule.severity` — the field nothing consumed — and now asserts on emitted diagnostics and on `hasErrors`.

  **`check` threw a stack trace when a test plan met a missing `ts-morph`.** Route and type extraction degraded to a note; test extraction was called unguarded, so one test-plan spec turned the intended skip into an unhandled error — on exactly the ephemeral-runner path the note describes, and through MCP's `sdx_check`, where the bare exception became the tool's only output. All three categories are guarded now, and the note names all three.

  **The Prisma extractor could not see a Prisma project's schema.** It read `<root>/schema.prisma` only, and `prisma init` writes `prisma/schema.prisma`. Every model was reported unimplemented and the coverage score dropped to match, with nothing said. It now reads `prisma/schema.prisma`, the project root, and the multi-file `prisma/schema/` directory, and `check` notes when a Prisma dependency is declared but no schema was found. The same shape is fixed for Next.js: `extractNextjsRoutes` defaulted to `app` alone, so `src/app` projects scanned an absent directory and reported no routes.

  **Story coverage reported a green check over a feature with no story.** A feature counted as covered at 34 % word overlap, so "Export the payroll report as PDF" was satisfied by a story about the invoice report. `lint` said nothing, `ready` asserted "All PRD features have corresponding stories", and `generate story` refused to stub the missing one — one loose threshold, three wrong answers. A story must now also pick up more than half of the words that set a feature apart from its siblings; where nothing distinguishes them, or nothing is shared, the threshold decides alone as before.

  **A type declared as a markdown table was dropped in silence.** The "no fields recognised" note fires per spec, so one readable type hid every unreadable one beside it. Tables are now read as fields when the header names a field column and a type column, and a type whose table still cannot be read is named in its own note. A heading with no field declarations at all remains prose, deliberately.

  **A test suggestion carried the spec's own markup.** An unmatched case was reported as `Add a test matching: "**TC5**: …"`. The case ID is now lifted into `SpecTestCase.id`, kept on the finding's `expected` so it stays traceable to a line in the test plan, and left out of the test name a user is asked to write.

- 8f153a3: fix: repair every defect found by the fifth audit run

  Audit run 5 confirmed all five run-4 fixes hold on every surface. It found one blocker and eight lesser defects, all fixed here.

  **F1 (blocker) — the GitHub Action passed green when it checked zero specs.** The job's verdict read only the diagnostics array, so a config whose spec paths resolved to no files produced no diagnostics and a successful job that enforced nothing. Every CLI command already guarded this; the one surface that gates CI did not. This is the vacuous-pass class re-opening: the 2026-07-30 pass fixed the Action's PR-comment renderer and declared the class closed, and the comment renderer turned out to be unreachable code.

  **F2 (medium) — `--format`, `--quiet` and `--verbose` were advertised on every command and honoured by few.** One blanket `sharedArgs` object gave nine commands a `--format` help text listing `github` while two implemented it; `validate` and `graph` ignored `--format` entirely; an unknown value fell through to pretty output with exit 0; and `--quiet` only lowered a log level while every line went out through `console.log`. Commands now declare the formats they render, an unsupported value is an error naming the supported set, `validate` and `graph` gained real JSON, `check` gained GitHub annotations, `graph --format dot` is documented, and `--quiet` suppresses success and summary output while problems still print.

  **F3 (medium) — the published `index.d.ts` exported five functions and none of their types.** `import type { PackResult } from "specdx"` failed with TS2459, so a consumer could call the API and then not annotate what it returned.

  **F4 (medium) — the `specCount` → `specFiles` rename had landed on MCP only.** CLI `status` reported `specCount` meaning spec files while `runValidate` used the same name for config entries. Renamed to `specFiles` and `specEntries` across the CLI and the library, matching MCP.

  **F5–F8 (low).** Info diagnostics render as `::notice` rather than `::warning`, so an advisory no longer reports as a warning on a clean suite. `check --verbose` says artifacts were "assessed" rather than "verified", which contradicted the failure printed two lines below. `check --ai` without a key prints a formatted error instead of an uncaught stack trace. `runStatus` and `runDiff` accept a `configDir` like `runLint` and `runPack`.

  **F9 — `completeness/edge-case-coverage` could never fire on a test plan.** It substring-matched "edge case" over the whole document while the type requires an `## Edge Cases` heading, so the required scaffolding satisfied the rule. It now judges the section's content. User-story behaviour is unchanged.

- bd51b19: Framework-agnostic checkable artifacts (#15): any spec can now declare the implementation artifacts it requires in an optional `artifacts:` frontmatter field — file paths that must exist and names they must export. `specdx check` verifies them as a new `artifact` finding category, counts them toward the implementation score, and reports them in the scan summary, so projects without a supported framework (Astro, static sites, CLIs, libraries) get real drift checking instead of "coverage not assessed". Export checks use ts-morph and are skipped with a note — never silently passed — when unavailable. Also fixes single-file `lint <path>`, which previously false-errored on cross-references because it hid the rest of the suite from the reference rule; it now lints against the full suite and reports only the target file's diagnostics.
- d246c79: Focus specdx on its core identity: the context engine for spec-driven development.
  - `check`, `check --ai`, `update --from-code`, `generate test-plan`, and `migrate` are now flagged `[experimental]` in CLI help — they remain fully functional but are not part of the stable surface
  - README rewritten around the core loop: validate → lint → pack → keep fresh
  - `status`, `ready`, `explain`, `diff`, and `changelog` now print a friendly error instead of a stack trace when no `spec.config.yaml` exists
  - MCP server: per-tool test coverage for all 7 tools and corrected server version

- b16e0e0: feat(diff): add `--working` and stop reporting a false all-clear on uncommitted specs

  `diff` compares committed refs, so uncommitted spec edits were invisible — and reported as "✓ No spec changes detected". `specdx-pre-commit` turned that into "safe to commit" at the one moment the check exists to prevent drift.

  Two changes:
  - `diff` now lists spec files changed in the working tree that the compared refs do not cover, so the green is never unqualified. Exit code is unchanged.
  - New `--working` flag (and `working` on the MCP `sdx_diff` tool) compares the base ref against the working tree, including staged, unstaged, and untracked spec files.

  The `specdx-pre-commit` and `specdx-check-drift` skills now use `--working`.

- 3daa5b5: Fix six issues found dogfooding specdx on a real project (umar.codes):
  - `--version` now reports the actual published version instead of 0.0.0 (#5)
  - `check` reports "coverage not assessed" with a distinct exit code 3 when nothing is checkable, instead of a vacuous 100% pass; `--verbose` lists what was scanned (#6)
  - `check` degrades gracefully when ts-morph is unavailable (e.g. under `pnpm dlx`): route/type extraction is skipped with an actionable note instead of a raw stack trace (#7)
  - `graph` now surfaces frontmatter `references` as labeled edges (dashed in dot output) and warns when a dependency-implying reference is not reflected in config `requires` (#8)
  - `pack` relevance: a task that names a spec's id verbatim always ranks it at 1.0, and high-relevance specs are trimmed into the remaining budget (with omission markers) instead of silently excluded (#9)
  - `ready` reports vacuous checks as "skipped" (e.g. story coverage with no PRD) rather than showing them as passes (#10)

- c6920d6: refactor: drop the `explain` command

  **Breaking:** `specdx explain` is removed, along with the programmatic `runExplain` export.

  It summarised each spec by its first non-empty line, which on a freshly scaffolded suite is the template's `<!-- placeholder -->` comment — so the one command meant to orient a new developer described every spec as a placeholder. Everything it reported is already available and correct elsewhere: `status --format json` for the project name, counts, statuses and health, `graph` for how specs relate, and `pack --full` for the content itself. The `specdx-onboard` skill now drives that sequence.

  0.x is the last cheap moment to remove a command; after a stable release it breaks users.

- 22a94b0: refactor: narrow the core command surface to the focus decision

  **Breaking:** the `specdx changelog` command is removed. It ran the same comparison as `diff` and differed only in presentation, so it is now a format: `specdx diff --format changelog`. `--from`/`--to` become `--base`/`--head`, and the programmatic `runChangelog` export is gone. The changelog output now also carries the uncommitted-specs warning, which matters most at release time.

  This narrows the core surface, so every core command traces back to the context-engine focus decision rather than to drift.

- ea70003: feat: make `lint.rules` and `lint.ignore` do what they have always claimed to do

  Both keys were declared in the config JSON Schema, documented in the README and
  CONTRIBUTING, and accepted by `validate` — and read by nothing. Only
  `lint.extends` was ever consumed. `consistency/naming-conventions: off` left the
  rule firing, `ignore` excluded no file, and a custom rule never loaded:
  `loadCustomRule` was implemented, exported, tested, and called from nowhere.

  A team that writes a rule override into CI believes it has configured a gate.
  The belief is the damage — this is the same silent-no-op shape as the `strict`
  preset that rewrote a severity nothing read.

  **What now works**
  - `rules: { <id>: off | false }` removes a rule. `off` and `false` both parse,
    since YAML 1.2 keeps `off` a string while `false` is a boolean.
  - `rules: { <id>: "error" | "warn" | "info" }` overrides severity, and beats the
    preset it extends. It can also re-enable a rule the preset left out, which is
    the other half of being able to turn one off.
  - `rules: { <id>: ["error", { path: "./rules/my-rule.js" }] }` loads a custom
    rule, resolved against the config directory rather than the cwd. The severity
    in the config wins over the one the rule file declares.
  - `ignore: ["specs/generated/**"]` excludes files from linting. Ignored specs
    are still passed to rules as `allSpecs`, so a reference to one still resolves —
    ignoring a file means "do not report on it", not "pretend it left the suite".

  **Nothing fails silently**
  - An unknown rule id is an error, whether it is being configured or turned off.
    A typo'd `off` used to delete nothing and look configured.
  - A value that is not a severity is an error naming what was given.
  - `lint.ignore` excluding every spec now exits 3 as "no specs were linted"
    rather than reporting a pass. Zero diagnostics because nothing was looked at
    reads identically to zero diagnostics because nothing was wrong.

  **Fixed as a class.** Six surfaces resolve lint rules — CLI `lint`, `status` and
  `ready`, the GitHub Action, and MCP `sdx_lint` and `sdx_status`. All six now go
  through one `resolveLintConfig` in `@specdx/lint`, so a change here cannot reach
  the CLI and miss the Action, which is exactly how the `lintHealth.passing` repair
  shipped half-done. Verified on all six from the built artifact.

- b657e67: feat(lint): flag placeholder sections, and stop declaring a scaffold READY

  `specdx init` produced specs whose every section was `<!-- placeholder -->`, and `lint`, `status` and `ready` all passed them — `structure/required-sections` checks that a heading exists, never that anything was written under it.

  New rule `completeness/no-placeholder-sections` (severity `warn`) flags sections whose body is empty or only a placeholder marker, matched against the whole body so prose mentioning a TODO is untouched. `ready` gains a "Specs have content" check that fails on them, since `ready` gates on errors and a warning alone would not block the verdict.

- f65daf9: feat(skills): promote by folder, add a router, and state what success looks like

  Skills now live in bucket folders where the bucket _is_ the promotion: `core/` is what the Claude Code plugin ships and what `specdx skills install` writes; `experimental/` holds the two skills built on `sdx check` and installs only with `--experimental`. Promotion was previously an `[experimental]` string in a description — the same mechanism that let `explain` and `changelog` drift into the core CLI surface.

  New `specdx-router` skill (user-invoked) maps the workflows and the distinctions that are easy to get wrong. Every skill now ends with an **"It's working if"** section — a falsifiable success signal, so a skill can be judged to have failed.

  **Fixed:** `turbo.json` did not list skill markdown as a build input, so editing a skill did not invalidate the CLI build cache and could ship stale (#30).

  `scripts/link-skills.sh` symlinks source skills into `~/.claude/skills` for dogfooding without a rebuild.

### Patch Changes

- 4928107: Repair every defect found by the audit re-run against the published alpha.18.

  **`check` now reads a bulleted Endpoints section.** `parseEndpoints` accepted
  only `### METHOD /path` headings, so an api-contract written as a list parsed to
  zero endpoints: routes left the coverage denominator, every implemented route
  was reported as unspecified, and a genuinely absent endpoint was never
  mentioned — while the score _rose_, because understanding less removed the
  category. A populated section that still yields nothing now produces a note, the
  way an unreadable Data Model already did. Both micro-formats are documented in
  the README and the author-spec skill for the first time.

  **The plugin's SessionStart hook runs the CLI it ships with.** It resolved
  `specdx` from `PATH` (else `npx --yes specdx`), so a stale global install
  answered and its "config invalid" was injected into the session as fact. It now
  prefers `${CLAUDE_PLUGIN_ROOT}/dist/main.js`, then the project's own
  devDependency, and caps the graph it injects rather than growing with the suite.

  **`generate test-plan` no longer destroys hand-written specs.** It overwrote an
  approved, registered test plan with a draft stub, silently, with exit 0. It now
  refuses unless given `--force`, and only suggests a config key when the file is
  not already registered.

  **`generate story` and the lint rule agree about what a feature is.** The
  generator kept its own regex requiring `**F<N>**:`, so the same PRD produced
  three features in `lint` and `ready` and none in the generator. Both now call
  `parseFeatureEntries`.

  Also fixed:
  - A `###` sub-heading inside a Data Model no longer becomes a phantom type: a
    block earns its place by declaring at least one field and naming a single
    identifier, so `### Notes on the model` is prose again rather than a type
    called `Notes` that `check` demanded code implement.
  - The published package ships `dist/index.d.ts`, with the bundled `@specdx/*`
    types inlined so no declaration imports a package that was never published.
  - Every package lists `types` first in its `exports` map — after `import`, the
    condition was never reached, so declarations could be present and still not
    be found.
  - New `structure/id-matches-config-key` rule: a spec whose frontmatter `id`
    differs from its config key is named directly, instead of surfacing as
    dangling-reference errors against the specs that referenced it.
  - `completeness/edge-case-coverage` recognises any 4xx/5xx status code and
    words like "conflict" and "denied". It knew only `404` and `500`, so a story
    whose error path was a 409 read as having no error handling at all.
  - The MCP server reports the real package version instead of a hardcoded
    `0.4.0`, and `sdx_status` drops the ambiguous `specCount` alongside
    `specFiles`.
  - Shipped skills name the `specdx` binary, not the `sdx` one that does not
    exist.
  - Nested sub-command help no longer repeats its parent (`generate generate
story`).
  - `migrate` reports a config `version` it does not support instead of printing
    it and declaring no migration needed.
  - `specdx init` defaults the project name to the target directory, so the first
    command a new user runs no longer fails on a missing flag.

- de09f31: Repair every defect found by the fourth audit run (against 0.4.0-alpha.20).
  - **N1 (regression from the strict-preset fix):** `--preset strict` no longer fails every suite in an environment that carries `ANTHROPIC_API_KEY`. Strict promotes warn rules to error and leaves info-class advisories (`clarity/ambiguity-score-ai`) at info — an advisory a spec edit cannot satisfy must never fail the build.
  - **N2:** `check`'s coverage score no longer barely moves when a whole type is missing. The types denominator counts fields, so the single finding for a wholly-missing type now carries its field count as `weight` and the score subtracts it. A project implementing nothing of a 5-field model scores 0 for types, not 80%.
  - **N3:** no shipped string names a bare `sdx` binary. The first-run error now says `Run 'specdx init'`, the ambiguity advisory says `specdx check --ai`, the `check`/`update` headlines and the `--ai` failure message name `specdx`, and the config schema `$id` is `specdx-config`. A packaging test greps every packed `.js`/`.md` file so the class stays closed.
  - **N4:** `runLint`, `runPack` and `scaffoldProject` now fail with a message naming the missing required option (`configDir` / `targetDir`) instead of an `ERR_INVALID_ARG_TYPE` stack trace from inside `path.join`.
  - **N5 (found re-verifying N2):** without ts-morph, type matching now skips like test matching does — unless a Prisma schema keeps types assessable. Previously every spec'd type was matched against an empty extraction and reported unimplemented when it was never looked at.

- 74de109: fix: repair both defects found by the sixth audit run

  Audit run 6 verified all ten run-5 findings fixed with no regressions, and
  surfaced two further defects in `status`. Both predate the run-5 fixes — they
  reproduce identically against `0.4.0-alpha.21` — and both are fixed here
  because the second changes the meaning of a published field, which is free now
  and breaking after `0.4.0`.
  - **G1: `status --format github` could emit nothing at all.** The formatter
    rendered stale specs and integrity issues and nothing else, so a suite whose
    only problem was lint errors produced zero bytes and exited 0 while the same
    run's JSON reported `verdict: "errors"`. A workflow step using the documented
    format showed a silent green. It now always prints a headline annotation
    carrying the project, the verdict and the counts, at the level the verdict
    reports — `::error` for `errors`, `::notice` for `healthy`, `::warning`
    otherwise — so the github and pretty renderers of one command cannot disagree.
    An `unassessed` run additionally says that nothing was assessed. Lint
    diagnostics are deliberately not re-annotated here: `lint --format github`
    owns those, and a workflow running both should not receive each twice.
  - **G2: `lintHealth.passing` subtracted a diagnostic count from a spec count.**
    `passing: specs.length - errors` reported `-6` for one spec carrying seven
    error-severity diagnostics. It now counts the specs that emitted no
    error-severity diagnostic. The mismatch survived six audits because every
    fixture exercising `status` is error-free, where `specs.length - 0` happens
    to be the right answer.

    **Fixed in two places, because there are two.** `sdx_status` duplicates the
    CLI's `runStatus` rather than calling it — the dependency runs cli → mcp, so
    it cannot be the other way round — and the first attempt at this fix repaired
    only the CLI. Re-verifying the published alpha found MCP still returning
    `-6`; a unit test on either side alone passed throughout. The duplication
    stands, but no longer silently: a new parity test in the CLI package holds
    the two implementations to the same `specFiles`, `verdict` and `lintHealth`
    on a fixture with more errors than specs, and asserts the value absolutely as
    well as relatively, since two implementations agreeing on a wrong number is
    not parity.

  Both carry regression tests that fail against the code they replace: a
  process-level pair in `cli-behaviour.test.ts` asserting `status --format github`
  is never zero bytes and annotates at its own verdict's level, and unit tests in
  `status.test.ts` covering a suite with more errors than specs and a suite whose
  only diagnostics are warnings.

- 13ec1c1: fix: carry the G2 repair into `sdx_status`, and pin the two implementations to each other

  Re-verifying `0.4.0-alpha.23` from the published tarball found `sdx_status`
  still reporting `lintHealth.passing: -6`. The G2 fix repaired the CLI's
  `runStatus` and stopped there.

  `sdx_status` duplicates `runStatus` rather than calling it — the dependency runs
  cli → mcp, so it cannot be the other way round — and nothing held the copies to
  each other. A unit test on either side alone passed throughout. The divergence
  was visible only by driving the shipped artifact, which is the whole argument
  for auditing the tarball rather than the build.

  The duplication stands: unifying it means moving `runStatus` into a package
  below the CLI, which is not a refactor to make on the eve of a stable cut. It no
  longer stands silently. `handleStatus` is now exported from `@specdx/mcp` so the
  CLI package can hold both implementations to the same `specFiles`, `verdict` and
  `lintHealth`, on fixtures covering a suite with more errors than specs, a
  healthy suite, and a suite resolving to no files. The test asserts `passing`
  absolutely as well as relatively, because two implementations agreeing on a
  wrong number is not parity. It was confirmed to fail against the pre-fix MCP
  computation before being relied on.

  The `audit-run-6-fixes` changeset is corrected in the same commit: it claimed
  the `passing` repair reached MCP, which was not true when it was written.

- d58623d: refactor: promote CLI commands by folder

  Command modules now live in `core/` or `experimental/` buckets, and the
  `[experimental]` caveat is derived from the bucket at render time rather than
  typed into each description. No file under `commands/` spells the marker any
  more, so the folder and the label cannot disagree.

  Sub-commands carry their own bucket: `generate` is promoted, `generate
test-plan` is not, and the caveat now reaches it from its own folder instead of
  a hand-written string.

  Nothing changes for a user — `--help` renders the same labels — but the
  conformance test now fails when a command's promotion drifts from how it
  describes itself, including in the README's CLI reference. This is the drift
  that quietly moved `explain` and `changelog` into the core surface.

- ea70003: docs: restructure the README around a quick start, and fix what was wrong

  The README was ~3,500 words of narrative walkthrough with the first runnable
  command buried past a five-template comparison table. It is now ~1,250 words:
  what specdx is, a working quick start inside the first screenful, the loop,
  the essentials of config and spec format, and links out to reference docs —
  the shape common to well-regarded tool READMEs, and what the research on
  scannability recommends.

  Reference material moved out of the README rather than being deleted:
  `docs/spec-format.md` (all nine types, cross-references, declared artifacts,
  the three sections `check` parses), `docs/configuration.md` (every config key,
  including the newly working `lint.rules` and `lint.ignore`) and `docs/ci.md`.

  **Corrections, each verified against the published CLI:**
  - The README claimed **9 skills** and its table omitted `specdx-router`. Ten
    ship.
  - The CI snippet pinned `umxr/specdx/packages/github-action@v0.4.0`, **a tag
    nothing ever created**. changesets tags releases `specdx@0.4.0`, and GitHub
    parses `owner/repo/path@ref` by splitting on the last `@`, so that tag can
    never be a `uses:` ref. The release workflow now pushes `v<version>` and a
    moving `v<major>` after a stable publish, and the docs pin `@v0`.
  - "Global flags: `--quiet` and `--verbose`" was false. `init`, `skills`,
    `generate` and `mcp` have neither; `migrate` has no `--verbose`.
  - `init --help` advertised three templates while accepting five. The help text
    is now derived from the same list the validator uses, so they cannot disagree.
  - `docs/other-platforms.md` said specdx "ships two skills", pointed every copy
    command at `node_modules/specdx/skills/*.md` — a path that does not exist,
    since skills live at `dist/skills/<bucket>/<name>/SKILL.md` — and told users
    to run `specdx skills --list`, which is not a command.
  - CONTRIBUTING told contributors to run `pnpm lint` (the script is `lint:code`;
    `pnpm lint` exits 254) and `sdx lint` after `npm link` (the binary is
    `specdx`), listed four rule namespaces where six exist, claimed
    `moduleResolution: "bundler"` where it is `NodeNext`, and omitted `epic`,
    `quick-spec` and `project-context` from its `SpecType` examples.

  **New guards**, because prose drifts faster than code: the spec-type table is
  checked against `REQUIRED_SECTIONS` at its new location, every `uses:` ref must
  match a tag pattern the release workflow demonstrably creates, every documented
  config section must exist in the schema and every schema `lint` key must be
  documented, and every relative link in the README must resolve. The link guard
  was confirmed to fail on a broken link before being relied on.

- 51aa872: fix(diff): resolve spec entries declared by a glob path

  `diff` matched changed files against config `path` values by string equality, so a glob entry (`specs/stories/*.md`) matched nothing and every spec behind it was invisible — reported as "no spec changes detected" and omitted from downstream impact. Paths are now matched as patterns, and globs expand against the compared ref rather than the working tree. Spec ids for added and removed files come from their frontmatter instead of the config entry key. Affects CLI `diff`, CLI `changelog`, the MCP `diff` tool, and the GitHub Action.

- 7f14d95: Fix two issues from umar.codes dogfooding round 3:
  - `pack` no longer silently truncates trimmed specs: omission markers are now guaranteed — their token cost is reserved before sections are kept, so a trimmed spec can never read as complete. Each cut gets one marker naming the omitted sections (e.g. `[2 sections omitted to fit token budget: Data Model, API Design]`), and a new `Sections omitted` counter surfaces in dry-run output, the token report, and the XML/JSON formats (#12)
  - `decomposed-into` is no longer treated as dependency-implying, so `graph` stops suggesting inverted `requires` edges for parent→child decomposition; suggestions are now cycle-checked before printing (cycle-creating ones become an explicit conflict warning instead), and `validate` now builds the dependency graph, failing on circular or dangling `requires` chains instead of accepting them (#13)

- aa06215: fix(mcp): ship the MCP server's runtime dependencies

  `specdx mcp` failed with `ERR_MODULE_NOT_FOUND` for every npm install. `@modelcontextprotocol/sdk` and `zod` were marked external in the bundle and declared only on the unpublished `@specdx/mcp` package, so nothing supplied them at runtime. They are now dependencies of `specdx`, the import failure reports an actionable message instead of a raw stack trace on the stdio transport, and a packaging test asserts every external is either declared or an allowlisted optional dependency.

- 40d0fd5: fix(pack): stop collapsing stale specs when the budget has room for them

  `pack` compressed every spec untouched for `stable_days` (7 by default) before
  it ever consulted the budget, so a suite that fitted comfortably still came back
  as `[Unchanged since … — N tokens omitted]` stubs. On specdx's own specs that
  meant 1,457 of 12,000 tokens used and 20 sections stubbed, when the whole suite
  fits in 8,056. Specs that have not changed in a week are the normal case, so the
  default configuration degraded almost every real suite — silently, since
  `used=1457 budget=12000 omitted=0` reads like a healthy pack.

  The staleness collapse is now a response to budget pressure: full content is
  used when it fits, and stale specs collapse from least relevant upward only
  until the suite fits. Boilerplate stripping and superseded-ADR collapse are
  unchanged — those are hygiene at any budget.

  Fixes #33.

- 95ff07d: fix(pack): report when nothing was packed instead of emitting an empty context

  `pack` wrote an empty `<context>` to stdout and exited 0 when no spec was selected, which reads as a successful pack to whatever consumes it. It now explains why — config resolved nothing, everything scored below the relevance threshold, or all candidates were excluded — and exits 3, matching `lint` and `check`. The dry run reports the same, and both now count against the number of specs actually resolved rather than the post-threshold candidates.

- 0a78530: Declared `exports` now follow the same spec-status rule as declared file paths (#19). The #17 fix gated only file existence, so a `draft` spec that planned a new export on an already-existing file still failed with an error and exit 1 — the same friction #17 removed, reached by a different path, and it made the workaround worse because the `artifacts:` block could be only half-declared. A missing export is now `pending` (info, excluded from the score, exit 0) while the spec is `draft`, `review`, or `superseded`, and an enforced error once it is `approved`, with suggestion wording that reads as a plan rather than a defect. Exports that already exist are verified regardless of status.
- 77484e0: Declared artifacts are enforced by spec status, so spec-first authoring no longer breaks the check gate (#17). A spec that is `draft`, `review`, or `superseded` reports declared-but-absent files as **pending** — an info finding, excluded from the score, exit 0 — because a spec written before its implementation is a plan, not a defect. Once the spec is `approved` the same absence is a missing-artifact error that exits 1, which gives `check` a signal it could not express before: "this spec is approved but its artifacts do not exist" is drift, and is different from "this spec is a draft and nothing is built yet". Artifacts that do exist are verified regardless of status. Pending counts appear in the verbose scan summary and in the notes.
- 55eb27b: fix(plugin): repair the hooks manifest and keep plugin versions in sync

  `claude plugin validate --strict` failed: `hooks.json` used an array where the schema expects a record keyed by event name, and `plugin.json` never referenced it — so the `SessionStart` hook never loaded for plugin users. The hook path now uses `${CLAUDE_PLUGIN_ROOT}`.

  Plugin manifest versions were hand-maintained and had drifted: the Claude manifest carried none and the Cursor manifest was 13 releases behind. `scripts/sync-plugin-version.mjs` now stamps them during `changeset version`, and `pnpm check-plugin-version` guards it in CI.

- 72d0d82: Reconcile config `requires` and frontmatter `references` (ADR: references/requires unification, Option B). The two declaration styles now give the same answer to "what is upstream/downstream of this spec?", which fixes two silent failures:
  - `freshness/staleness-check` read only frontmatter references, so a suite declaring dependencies through config `requires` alone got **no** relative-staleness warnings. It now reads both.
  - Downstream impact analysis ran a graph walk keyed by config entry name using a spec id, so `diff` reported no downstream impact whenever entry keys differed from spec ids — which is most suites. Impact now works in spec id space.

  The dependency-implying relationship taxonomy moved from a constant in `@specdx/core` into `@specdx/schema` as `SPEC_RELATIONSHIPS` and `DEPENDENCY_RELATIONSHIPS`, drift-tested against `base-spec.json` the same way spec types already are, so a relationship kind can no longer be added without declaring its dependency semantics. A new `buildRelationResolver` export unions both sources and tags each edge `requires`, `references`, or `both`.

  One behaviour change to expect: `implemented-by` is now read in the documented direction throughout ("A is implemented-by B" means B depends on A); the staleness rule previously inverted it. Suites that declare dependencies only in config `requires` may see staleness warnings they have not seen before — that is the fix working.

  No change to `spec.config.yaml` or the frontmatter schema.

- 7591c43: `generate story` now truncates long filenames on a word boundary instead of cutting mid-word (`...-rules-across.md` rather than `...-rules-across-st.md`).
- 7374dbd: Close out the vacuous-pass bug class (follow-up to #6, #10, #12): a suite whose spec paths resolve to no files no longer reports success from any command.
  - `validate` now resolves every declared spec path: a `required` entry matching no files is invalid, an optional entry matching nothing warns, and an entirely empty suite warns that downstream checks would pass vacuously. Output distinguishes spec _entries_ from resolved spec _files_.
  - `lint` reports "no specs found — nothing was linted" and exits 3 (matching `check`'s not-assessed convention) instead of "✓ All specs pass lint checks".
  - `status` gains an `unassessed` verdict for an empty suite instead of reporting "healthy" (CLI and MCP).
  - `ready` gains a "Spec suite non-empty" check, and its lint-health and staleness checks now report as skipped rather than ticking over an empty set.
  - The GitHub Action PR comment no longer renders a green check for "0 specs checked", so a misconfigured glob cannot show green in CI.

## 0.4.0-alpha.24

### Patch Changes

- 13ec1c1: fix: carry the G2 repair into `sdx_status`, and pin the two implementations to each other

  Re-verifying `0.4.0-alpha.23` from the published tarball found `sdx_status`
  still reporting `lintHealth.passing: -6`. The G2 fix repaired the CLI's
  `runStatus` and stopped there.

  `sdx_status` duplicates `runStatus` rather than calling it — the dependency runs
  cli → mcp, so it cannot be the other way round — and nothing held the copies to
  each other. A unit test on either side alone passed throughout. The divergence
  was visible only by driving the shipped artifact, which is the whole argument
  for auditing the tarball rather than the build.

  The duplication stands: unifying it means moving `runStatus` into a package
  below the CLI, which is not a refactor to make on the eve of a stable cut. It no
  longer stands silently. `handleStatus` is now exported from `@specdx/mcp` so the
  CLI package can hold both implementations to the same `specFiles`, `verdict` and
  `lintHealth`, on fixtures covering a suite with more errors than specs, a
  healthy suite, and a suite resolving to no files. The test asserts `passing`
  absolutely as well as relatively, because two implementations agreeing on a
  wrong number is not parity. It was confirmed to fail against the pre-fix MCP
  computation before being relied on.

  The `audit-run-6-fixes` changeset is corrected in the same commit: it claimed
  the `passing` repair reached MCP, which was not true when it was written.

## 0.4.0-alpha.23

### Patch Changes

- 74de109: fix: repair both defects found by the sixth audit run

  Audit run 6 verified all ten run-5 findings fixed with no regressions, and
  surfaced two further defects in `status`. Both predate the run-5 fixes — they
  reproduce identically against `0.4.0-alpha.21` — and both are fixed here
  because the second changes the meaning of a published field, which is free now
  and breaking after `0.4.0`.
  - **G1: `status --format github` could emit nothing at all.** The formatter
    rendered stale specs and integrity issues and nothing else, so a suite whose
    only problem was lint errors produced zero bytes and exited 0 while the same
    run's JSON reported `verdict: "errors"`. A workflow step using the documented
    format showed a silent green. It now always prints a headline annotation
    carrying the project, the verdict and the counts, at the level the verdict
    reports — `::error` for `errors`, `::notice` for `healthy`, `::warning`
    otherwise — so the github and pretty renderers of one command cannot disagree.
    An `unassessed` run additionally says that nothing was assessed. Lint
    diagnostics are deliberately not re-annotated here: `lint --format github`
    owns those, and a workflow running both should not receive each twice.
  - **G2: `lintHealth.passing` subtracted a diagnostic count from a spec count.**
    `passing: specs.length - errors` reported `-6` for one spec carrying seven
    error-severity diagnostics. It now counts the specs that emitted no
    error-severity diagnostic. The field is part of the published `StatusResult`,
    so this reaches the library and `sdx_status` over MCP as well as
    `status --format json`. The mismatch survived six audits because every
    fixture exercising `status` is error-free, where `specs.length - 0` happens
    to be the right answer.

  Both carry regression tests that fail against the code they replace: a
  process-level pair in `cli-behaviour.test.ts` asserting `status --format github`
  is never zero bytes and annotates at its own verdict's level, and unit tests in
  `status.test.ts` covering a suite with more errors than specs and a suite whose
  only diagnostics are warnings.

## 0.4.0-alpha.22

### Minor Changes

- 8f153a3: fix: repair every defect found by the fifth audit run

  Audit run 5 confirmed all five run-4 fixes hold on every surface. It found one blocker and eight lesser defects, all fixed here.

  **F1 (blocker) — the GitHub Action passed green when it checked zero specs.** The job's verdict read only the diagnostics array, so a config whose spec paths resolved to no files produced no diagnostics and a successful job that enforced nothing. Every CLI command already guarded this; the one surface that gates CI did not. This is the vacuous-pass class re-opening: the 2026-07-30 pass fixed the Action's PR-comment renderer and declared the class closed, and the comment renderer turned out to be unreachable code.

  **F2 (medium) — `--format`, `--quiet` and `--verbose` were advertised on every command and honoured by few.** One blanket `sharedArgs` object gave nine commands a `--format` help text listing `github` while two implemented it; `validate` and `graph` ignored `--format` entirely; an unknown value fell through to pretty output with exit 0; and `--quiet` only lowered a log level while every line went out through `console.log`. Commands now declare the formats they render, an unsupported value is an error naming the supported set, `validate` and `graph` gained real JSON, `check` gained GitHub annotations, `graph --format dot` is documented, and `--quiet` suppresses success and summary output while problems still print.

  **F3 (medium) — the published `index.d.ts` exported five functions and none of their types.** `import type { PackResult } from "specdx"` failed with TS2459, so a consumer could call the API and then not annotate what it returned.

  **F4 (medium) — the `specCount` → `specFiles` rename had landed on MCP only.** CLI `status` reported `specCount` meaning spec files while `runValidate` used the same name for config entries. Renamed to `specFiles` and `specEntries` across the CLI and the library, matching MCP.

  **F5–F8 (low).** Info diagnostics render as `::notice` rather than `::warning`, so an advisory no longer reports as a warning on a clean suite. `check --verbose` says artifacts were "assessed" rather than "verified", which contradicted the failure printed two lines below. `check --ai` without a key prints a formatted error instead of an uncaught stack trace. `runStatus` and `runDiff` accept a `configDir` like `runLint` and `runPack`.

  **F9 — `completeness/edge-case-coverage` could never fire on a test plan.** It substring-matched "edge case" over the whole document while the type requires an `## Edge Cases` heading, so the required scaffolding satisfied the rule. It now judges the section's content. User-story behaviour is unchanged.

## 0.4.0-alpha.21

### Patch Changes

- de09f31: Repair every defect found by the fourth audit run (against 0.4.0-alpha.20).
  - **N1 (regression from the strict-preset fix):** `--preset strict` no longer fails every suite in an environment that carries `ANTHROPIC_API_KEY`. Strict promotes warn rules to error and leaves info-class advisories (`clarity/ambiguity-score-ai`) at info — an advisory a spec edit cannot satisfy must never fail the build.
  - **N2:** `check`'s coverage score no longer barely moves when a whole type is missing. The types denominator counts fields, so the single finding for a wholly-missing type now carries its field count as `weight` and the score subtracts it. A project implementing nothing of a 5-field model scores 0 for types, not 80%.
  - **N3:** no shipped string names a bare `sdx` binary. The first-run error now says `Run 'specdx init'`, the ambiguity advisory says `specdx check --ai`, the `check`/`update` headlines and the `--ai` failure message name `specdx`, and the config schema `$id` is `specdx-config`. A packaging test greps every packed `.js`/`.md` file so the class stays closed.
  - **N4:** `runLint`, `runPack` and `scaffoldProject` now fail with a message naming the missing required option (`configDir` / `targetDir`) instead of an `ERR_INVALID_ARG_TYPE` stack trace from inside `path.join`.
  - **N5 (found re-verifying N2):** without ts-morph, type matching now skips like test matching does — unless a Prisma schema keeps types assessable. Previously every spec'd type was matched against an empty extraction and reported unimplemented when it was never looked at.

## 0.4.0-alpha.20

### Minor Changes

- 9d70a5a: fix: repair every defect found by the third pre-stable audit

  Six defects, found by driving the published `0.4.0-alpha.19` tarball through seven sandbox projects, an MCP stdio client and the GitHub Action under `act`. The first had never worked in any release.

  **`lint --preset strict` was a complete no-op.** `getPreset("strict")` rewrote each rule's `severity`, and the engine never read it — it collected whatever diagnostic objects the rules returned, and ten of the thirteen rules hardcoded `severity: "warn"` in the diagnostic they emitted. `strict` therefore produced output byte-identical to `recommended` on the CLI, in `extends:`, in the Action's `preset` input and in `runLint({ preset })`, so a CI gate written against it never failed. The engine now stamps the rule's declared severity onto the diagnostics that rule returned. The preset test asserted on `rule.severity` — the field nothing consumed — and now asserts on emitted diagnostics and on `hasErrors`.

  **`check` threw a stack trace when a test plan met a missing `ts-morph`.** Route and type extraction degraded to a note; test extraction was called unguarded, so one test-plan spec turned the intended skip into an unhandled error — on exactly the ephemeral-runner path the note describes, and through MCP's `sdx_check`, where the bare exception became the tool's only output. All three categories are guarded now, and the note names all three.

  **The Prisma extractor could not see a Prisma project's schema.** It read `<root>/schema.prisma` only, and `prisma init` writes `prisma/schema.prisma`. Every model was reported unimplemented and the coverage score dropped to match, with nothing said. It now reads `prisma/schema.prisma`, the project root, and the multi-file `prisma/schema/` directory, and `check` notes when a Prisma dependency is declared but no schema was found. The same shape is fixed for Next.js: `extractNextjsRoutes` defaulted to `app` alone, so `src/app` projects scanned an absent directory and reported no routes.

  **Story coverage reported a green check over a feature with no story.** A feature counted as covered at 34 % word overlap, so "Export the payroll report as PDF" was satisfied by a story about the invoice report. `lint` said nothing, `ready` asserted "All PRD features have corresponding stories", and `generate story` refused to stub the missing one — one loose threshold, three wrong answers. A story must now also pick up more than half of the words that set a feature apart from its siblings; where nothing distinguishes them, or nothing is shared, the threshold decides alone as before.

  **A type declared as a markdown table was dropped in silence.** The "no fields recognised" note fires per spec, so one readable type hid every unreadable one beside it. Tables are now read as fields when the header names a field column and a type column, and a type whose table still cannot be read is named in its own note. A heading with no field declarations at all remains prose, deliberately.

  **A test suggestion carried the spec's own markup.** An unmatched case was reported as `Add a test matching: "**TC5**: …"`. The case ID is now lifted into `SpecTestCase.id`, kept on the finding's `expected` so it stays traceable to a line in the test plan, and left out of the test name a user is asked to write.

## 0.4.0-alpha.19

### Patch Changes

- 4928107: Repair every defect found by the audit re-run against the published alpha.18.

  **`check` now reads a bulleted Endpoints section.** `parseEndpoints` accepted
  only `### METHOD /path` headings, so an api-contract written as a list parsed to
  zero endpoints: routes left the coverage denominator, every implemented route
  was reported as unspecified, and a genuinely absent endpoint was never
  mentioned — while the score _rose_, because understanding less removed the
  category. A populated section that still yields nothing now produces a note, the
  way an unreadable Data Model already did. Both micro-formats are documented in
  the README and the author-spec skill for the first time.

  **The plugin's SessionStart hook runs the CLI it ships with.** It resolved
  `specdx` from `PATH` (else `npx --yes specdx`), so a stale global install
  answered and its "config invalid" was injected into the session as fact. It now
  prefers `${CLAUDE_PLUGIN_ROOT}/dist/main.js`, then the project's own
  devDependency, and caps the graph it injects rather than growing with the suite.

  **`generate test-plan` no longer destroys hand-written specs.** It overwrote an
  approved, registered test plan with a draft stub, silently, with exit 0. It now
  refuses unless given `--force`, and only suggests a config key when the file is
  not already registered.

  **`generate story` and the lint rule agree about what a feature is.** The
  generator kept its own regex requiring `**F<N>**:`, so the same PRD produced
  three features in `lint` and `ready` and none in the generator. Both now call
  `parseFeatureEntries`.

  Also fixed:
  - A `###` sub-heading inside a Data Model no longer becomes a phantom type: a
    block earns its place by declaring at least one field and naming a single
    identifier, so `### Notes on the model` is prose again rather than a type
    called `Notes` that `check` demanded code implement.
  - The published package ships `dist/index.d.ts`, with the bundled `@specdx/*`
    types inlined so no declaration imports a package that was never published.
  - Every package lists `types` first in its `exports` map — after `import`, the
    condition was never reached, so declarations could be present and still not
    be found.
  - New `structure/id-matches-config-key` rule: a spec whose frontmatter `id`
    differs from its config key is named directly, instead of surfacing as
    dangling-reference errors against the specs that referenced it.
  - `completeness/edge-case-coverage` recognises any 4xx/5xx status code and
    words like "conflict" and "denied". It knew only `404` and `500`, so a story
    whose error path was a 409 read as having no error handling at all.
  - The MCP server reports the real package version instead of a hardcoded
    `0.4.0`, and `sdx_status` drops the ambiguous `specCount` alongside
    `specFiles`.
  - Shipped skills name the `specdx` binary, not the `sdx` one that does not
    exist.
  - Nested sub-command help no longer repeats its parent (`generate generate
story`).
  - `migrate` reports a config `version` it does not support instead of printing
    it and declaring no migration needed.
  - `specdx init` defaults the project name to the target directory, so the first
    command a new user runs no longer fails on a missing flag.

## 0.4.0-alpha.18

### Minor Changes

- 90a10a8: fix: repair every defect found by the pre-stable audit

  A full audit of the published tarball across five sandbox projects found
  fourteen defects. Three shipped broken to users and none could fail a unit test.

  **The GitHub Action could not run at all.** Its entrypoint was gitignored, so it
  existed in no commit GitHub could check out; the build was `tsc` output that
  kept bare specifiers a runner cannot resolve; the README pointed at
  `umxr/specdx-action`, a repository that does not exist; and it documented a
  `preset` input the action never declared. The action is now bundled to a single
  committed CJS file, `preset` is implemented, the README points at the real path,
  and a workflow runs the action in a container on every push.

  **The plugin's SessionStart hook exited 126.** npm normalises non-`bin` files to
  644 when packing, so a manifest that executed the script directly failed for
  every plugin user. It is now invoked through an interpreter.

  **The published package had no README**, so the npm page was blank. It is now
  copied into the package at build time.

  Also fixed: frontmatter errors that named neither field nor allowed values;
  `story-coverage`, which warned on every real suite and passed silently on
  non-conforming ones; `check` silently ignoring a Data Model whose fields were
  not backticked, and `update` then telling authors to add fields already present;
  `generate test-plan` writing an empty spec and calling it success;
  `generate story` re-stubbing features that already had stories; `diff` leaking a
  raw git error outside a repository; `ts-morph` undeclared as an optional peer;
  ambiguous `specCount` across two MCP tools; and a README that documented three
  spec types as freeform when the linter hard-fails them.

  Each fix carries a regression test, and the packaging and documentation defects
  are now covered by assertions against the packed artifact and the README itself.

## 0.4.0-alpha.17

### Minor Changes

- c6920d6: refactor: drop the `explain` command

  **Breaking:** `specdx explain` is removed, along with the programmatic `runExplain` export.

  It summarised each spec by its first non-empty line, which on a freshly scaffolded suite is the template's `<!-- placeholder -->` comment — so the one command meant to orient a new developer described every spec as a placeholder. Everything it reported is already available and correct elsewhere: `status --format json` for the project name, counts, statuses and health, `graph` for how specs relate, and `pack --full` for the content itself. The `specdx-onboard` skill now drives that sequence.

  0.x is the last cheap moment to remove a command; after a stable release it breaks users.

### Patch Changes

- d58623d: refactor: promote CLI commands by folder

  Command modules now live in `core/` or `experimental/` buckets, and the
  `[experimental]` caveat is derived from the bucket at render time rather than
  typed into each description. No file under `commands/` spells the marker any
  more, so the folder and the label cannot disagree.

  Sub-commands carry their own bucket: `generate` is promoted, `generate
test-plan` is not, and the caveat now reaches it from its own folder instead of
  a hand-written string.

  Nothing changes for a user — `--help` renders the same labels — but the
  conformance test now fails when a command's promotion drifts from how it
  describes itself, including in the README's CLI reference. This is the drift
  that quietly moved `explain` and `changelog` into the core surface.

- 40d0fd5: fix(pack): stop collapsing stale specs when the budget has room for them

  `pack` compressed every spec untouched for `stable_days` (7 by default) before
  it ever consulted the budget, so a suite that fitted comfortably still came back
  as `[Unchanged since … — N tokens omitted]` stubs. On specdx's own specs that
  meant 1,457 of 12,000 tokens used and 20 sections stubbed, when the whole suite
  fits in 8,056. Specs that have not changed in a week are the normal case, so the
  default configuration degraded almost every real suite — silently, since
  `used=1457 budget=12000 omitted=0` reads like a healthy pack.

  The staleness collapse is now a response to budget pressure: full content is
  used when it fits, and stale specs collapse from least relevant upward only
  until the suite fits. Boilerplate stripping and superseded-ADR collapse are
  unchanged — those are hygiene at any budget.

  Fixes #33.

## 0.4.0-alpha.16

### Minor Changes

- f65daf9: feat(skills): promote by folder, add a router, and state what success looks like

  Skills now live in bucket folders where the bucket _is_ the promotion: `core/` is what the Claude Code plugin ships and what `specdx skills install` writes; `experimental/` holds the two skills built on `sdx check` and installs only with `--experimental`. Promotion was previously an `[experimental]` string in a description — the same mechanism that let `explain` and `changelog` drift into the core CLI surface.

  New `specdx-router` skill (user-invoked) maps the workflows and the distinctions that are easy to get wrong. Every skill now ends with an **"It's working if"** section — a falsifiable success signal, so a skill can be judged to have failed.

  **Fixed:** `turbo.json` did not list skill markdown as a build input, so editing a skill did not invalidate the CLI build cache and could ship stale (#30).

  `scripts/link-skills.sh` symlinks source skills into `~/.claude/skills` for dogfooding without a rebuild.

## 0.4.0-alpha.15

### Minor Changes

- a6cb2f1: feat(skills): conform to the Agent Skills specification

  Skills shipped as flat markdown files installed to `.claude/commands/`, which made them slash commands rather than skills. They now follow [agentskills.io/specification](https://agentskills.io/specification):
  - Each skill is a directory containing `SKILL.md`, with `name` matching the directory.
  - Bundled resources move to `references/` — the `specdx-author-spec` step files and the shared spec-type reference.
  - `allowed-tools` is a space-separated string, not comma-separated, and uses Claude Code prefix syntax (`Bash(npx specdx:*)`).
  - `specdx skills install` writes to `.claude/skills/<name>/SKILL.md` and copies bundled resources.
  - The Claude Code plugin manifest declares `skills` instead of `commands`, and drops a hand-maintained `version` that had drifted 13 releases behind.

  **Breaking:** skills previously installed under `.claude/commands/` are not removed. Delete the old `specdx-*.md` files there after upgrading.

### Patch Changes

- 55eb27b: fix(plugin): repair the hooks manifest and keep plugin versions in sync

  `claude plugin validate --strict` failed: `hooks.json` used an array where the schema expects a record keyed by event name, and `plugin.json` never referenced it — so the `SessionStart` hook never loaded for plugin users. The hook path now uses `${CLAUDE_PLUGIN_ROOT}`.

  Plugin manifest versions were hand-maintained and had drifted: the Claude manifest carried none and the Cursor manifest was 13 releases behind. `scripts/sync-plugin-version.mjs` now stamps them during `changeset version`, and `pnpm check-plugin-version` guards it in CI.

## 0.4.0-alpha.14

### Minor Changes

- 22a94b0: refactor: narrow the core command surface to the focus decision

  **Breaking:** the `specdx changelog` command is removed. It ran the same comparison as `diff` and differed only in presentation, so it is now a format: `specdx diff --format changelog`. `--from`/`--to` become `--base`/`--head`, and the programmatic `runChangelog` export is gone. The changelog output now also carries the uncommitted-specs warning, which matters most at release time.

  `specdx explain` is flagged `[experimental]` until its output earns a core slot.

  This takes the core surface from 13 commands to 11, so every core command traces back to the context-engine focus decision rather than to drift.

## 0.4.0-alpha.13

### Minor Changes

- b657e67: feat(lint): flag placeholder sections, and stop declaring a scaffold READY

  `specdx init` produced specs whose every section was `<!-- placeholder -->`, and `lint`, `status` and `ready` all passed them — `structure/required-sections` checks that a heading exists, never that anything was written under it.

  New rule `completeness/no-placeholder-sections` (severity `warn`) flags sections whose body is empty or only a placeholder marker, matched against the whole body so prose mentioning a TODO is untouched. `ready` gains a "Specs have content" check that fails on them, since `ready` gates on errors and a warning alone would not block the verdict.

### Patch Changes

- aa06215: fix(mcp): ship the MCP server's runtime dependencies

  `specdx mcp` failed with `ERR_MODULE_NOT_FOUND` for every npm install. `@modelcontextprotocol/sdk` and `zod` were marked external in the bundle and declared only on the unpublished `@specdx/mcp` package, so nothing supplied them at runtime. They are now dependencies of `specdx`, the import failure reports an actionable message instead of a raw stack trace on the stdio transport, and a packaging test asserts every external is either declared or an allowlisted optional dependency.

- 95ff07d: fix(pack): report when nothing was packed instead of emitting an empty context

  `pack` wrote an empty `<context>` to stdout and exited 0 when no spec was selected, which reads as a successful pack to whatever consumes it. It now explains why — config resolved nothing, everything scored below the relevance threshold, or all candidates were excluded — and exits 3, matching `lint` and `check`. The dry run reports the same, and both now count against the number of specs actually resolved rather than the post-threshold candidates.

## 0.4.0-alpha.12

### Minor Changes

- b16e0e0: feat(diff): add `--working` and stop reporting a false all-clear on uncommitted specs

  `diff` compares committed refs, so uncommitted spec edits were invisible — and reported as "✓ No spec changes detected". `specdx-pre-commit` turned that into "safe to commit" at the one moment the check exists to prevent drift.

  Two changes:
  - `diff` now lists spec files changed in the working tree that the compared refs do not cover, so the green is never unqualified. Exit code is unchanged.
  - New `--working` flag (and `working` on the MCP `sdx_diff` tool) compares the base ref against the working tree, including staged, unstaged, and untracked spec files.

  The `specdx-pre-commit` and `specdx-check-drift` skills now use `--working`.

### Patch Changes

- 51aa872: fix(diff): resolve spec entries declared by a glob path

  `diff` matched changed files against config `path` values by string equality, so a glob entry (`specs/stories/*.md`) matched nothing and every spec behind it was invisible — reported as "no spec changes detected" and omitted from downstream impact. Paths are now matched as patterns, and globs expand against the compared ref rather than the working tree. Spec ids for added and removed files come from their frontmatter instead of the config entry key. Affects CLI `diff`, CLI `changelog`, the MCP `diff` tool, and the GitHub Action.

## 0.4.0-alpha.11

### Patch Changes

- 0a78530: Declared `exports` now follow the same spec-status rule as declared file paths (#19). The #17 fix gated only file existence, so a `draft` spec that planned a new export on an already-existing file still failed with an error and exit 1 — the same friction #17 removed, reached by a different path, and it made the workaround worse because the `artifacts:` block could be only half-declared. A missing export is now `pending` (info, excluded from the score, exit 0) while the spec is `draft`, `review`, or `superseded`, and an enforced error once it is `approved`, with suggestion wording that reads as a plan rather than a defect. Exports that already exist are verified regardless of status.

## 0.4.0-alpha.10

### Patch Changes

- 72d0d82: Reconcile config `requires` and frontmatter `references` (ADR: references/requires unification, Option B). The two declaration styles now give the same answer to "what is upstream/downstream of this spec?", which fixes two silent failures:
  - `freshness/staleness-check` read only frontmatter references, so a suite declaring dependencies through config `requires` alone got **no** relative-staleness warnings. It now reads both.
  - Downstream impact analysis ran a graph walk keyed by config entry name using a spec id, so `diff` reported no downstream impact whenever entry keys differed from spec ids — which is most suites. Impact now works in spec id space.

  The dependency-implying relationship taxonomy moved from a constant in `@specdx/core` into `@specdx/schema` as `SPEC_RELATIONSHIPS` and `DEPENDENCY_RELATIONSHIPS`, drift-tested against `base-spec.json` the same way spec types already are, so a relationship kind can no longer be added without declaring its dependency semantics. A new `buildRelationResolver` export unions both sources and tags each edge `requires`, `references`, or `both`.

  One behaviour change to expect: `implemented-by` is now read in the documented direction throughout ("A is implemented-by B" means B depends on A); the staleness rule previously inverted it. Suites that declare dependencies only in config `requires` may see staleness warnings they have not seen before — that is the fix working.

  No change to `spec.config.yaml` or the frontmatter schema.

## 0.4.0-alpha.9

### Patch Changes

- 77484e0: Declared artifacts are enforced by spec status, so spec-first authoring no longer breaks the check gate (#17). A spec that is `draft`, `review`, or `superseded` reports declared-but-absent files as **pending** — an info finding, excluded from the score, exit 0 — because a spec written before its implementation is a plan, not a defect. Once the spec is `approved` the same absence is a missing-artifact error that exits 1, which gives `check` a signal it could not express before: "this spec is approved but its artifacts do not exist" is drift, and is different from "this spec is a draft and nothing is built yet". Artifacts that do exist are verified regardless of status. Pending counts appear in the verbose scan summary and in the notes.
- 7374dbd: Close out the vacuous-pass bug class (follow-up to #6, #10, #12): a suite whose spec paths resolve to no files no longer reports success from any command.
  - `validate` now resolves every declared spec path: a `required` entry matching no files is invalid, an optional entry matching nothing warns, and an entirely empty suite warns that downstream checks would pass vacuously. Output distinguishes spec _entries_ from resolved spec _files_.
  - `lint` reports "no specs found — nothing was linted" and exits 3 (matching `check`'s not-assessed convention) instead of "✓ All specs pass lint checks".
  - `status` gains an `unassessed` verdict for an empty suite instead of reporting "healthy" (CLI and MCP).
  - `ready` gains a "Spec suite non-empty" check, and its lint-health and staleness checks now report as skipped rather than ticking over an empty set.
  - The GitHub Action PR comment no longer renders a green check for "0 specs checked", so a misconfigured glob cannot show green in CI.

## 0.4.0-alpha.8

### Minor Changes

- bd51b19: Framework-agnostic checkable artifacts (#15): any spec can now declare the implementation artifacts it requires in an optional `artifacts:` frontmatter field — file paths that must exist and names they must export. `specdx check` verifies them as a new `artifact` finding category, counts them toward the implementation score, and reports them in the scan summary, so projects without a supported framework (Astro, static sites, CLIs, libraries) get real drift checking instead of "coverage not assessed". Export checks use ts-morph and are skipped with a note — never silently passed — when unavailable. Also fixes single-file `lint <path>`, which previously false-errored on cross-references because it hid the rest of the suite from the reference rule; it now lints against the full suite and reports only the target file's diagnostics.

## 0.4.0-alpha.7

### Patch Changes

- 7f14d95: Fix two issues from umar.codes dogfooding round 3:
  - `pack` no longer silently truncates trimmed specs: omission markers are now guaranteed — their token cost is reserved before sections are kept, so a trimmed spec can never read as complete. Each cut gets one marker naming the omitted sections (e.g. `[2 sections omitted to fit token budget: Data Model, API Design]`), and a new `Sections omitted` counter surfaces in dry-run output, the token report, and the XML/JSON formats (#12)
  - `decomposed-into` is no longer treated as dependency-implying, so `graph` stops suggesting inverted `requires` edges for parent→child decomposition; suggestions are now cycle-checked before printing (cycle-creating ones become an explicit conflict warning instead), and `validate` now builds the dependency graph, failing on circular or dangling `requires` chains instead of accepting them (#13)

## 0.4.0-alpha.6

### Minor Changes

- 3daa5b5: Fix six issues found dogfooding specdx on a real project (umar.codes):
  - `--version` now reports the actual published version instead of 0.0.0 (#5)
  - `check` reports "coverage not assessed" with a distinct exit code 3 when nothing is checkable, instead of a vacuous 100% pass; `--verbose` lists what was scanned (#6)
  - `check` degrades gracefully when ts-morph is unavailable (e.g. under `pnpm dlx`): route/type extraction is skipped with an actionable note instead of a raw stack trace (#7)
  - `graph` now surfaces frontmatter `references` as labeled edges (dashed in dot output) and warns when a dependency-implying reference is not reflected in config `requires` (#8)
  - `pack` relevance: a task that names a spec's id verbatim always ranks it at 1.0, and high-relevance specs are trimmed into the remaining budget (with omission markers) instead of silently excluded (#9)
  - `ready` reports vacuous checks as "skipped" (e.g. story coverage with no PRD) rather than showing them as passes (#10)

## 0.4.0-alpha.5

### Patch Changes

- 7591c43: `generate story` now truncates long filenames on a word boundary instead of cutting mid-word (`...-rules-across.md` rather than `...-rules-across-st.md`).

## 0.4.0-alpha.4

### Minor Changes

- d246c79: Focus specdx on its core identity: the context engine for spec-driven development.
  - `check`, `check --ai`, `update --from-code`, `generate test-plan`, and `migrate` are now flagged `[experimental]` in CLI help — they remain fully functional but are not part of the stable surface
  - README rewritten around the core loop: validate → lint → pack → keep fresh
  - `status`, `ready`, `explain`, `diff`, and `changelog` now print a friendly error instead of a stack trace when no `spec.config.yaml` exists
  - MCP server: per-tool test coverage for all 7 tools and corrected server version
