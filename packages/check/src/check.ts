import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { CheckResult, CheckConfig, ExtractedRoute, Finding } from "./types.js";
import type { ParsedSpec } from "@specdx/core";
import {
  parseEndpoints,
  parseTypeDefinitions,
  parseTestCases,
  hasEndpointsSection,
  unreadableTypeBlocks,
  unattachedFieldLines,
} from "./spec-parsers.js";
import { extractExpressRoutes } from "./extractors/express.js";
import { extractHonoRoutes } from "./extractors/hono.js";
import { extractNextjsRoutes } from "./extractors/nextjs.js";
import { extractTypeScriptTypes } from "./extractors/typescript.js";
import { extractZodSchemas } from "./extractors/zod.js";
import { extractPrismaModels, findPrismaSchemas } from "./extractors/prisma.js";
import { extractTestDescriptions } from "./extractors/test-extractor.js";
import { matchRoutes } from "./matchers/routes.js";
import { matchTypes } from "./matchers/types.js";
import { matchTests } from "./matchers/tests.js";
import { checkArtifacts } from "./artifacts.js";
import { computeScore } from "./score.js";
import { detectFramework } from "./detect-framework.js";

/** True when the project declares a Prisma dependency, so a schema is expected. */
async function usesPrisma(projectDir: string): Promise<boolean> {
  try {
    const pkg = JSON.parse(await readFile(join(projectDir, "package.json"), "utf-8")) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    return "prisma" in deps || "@prisma/client" in deps;
  } catch {
    return false;
  }
}

/**
 * Run implementation checks across all specs and return findings, score, and summary.
 *
 * - `api-contract` specs → route extraction + matching
 * - `technical-design` specs → type extraction + matching
 * - `test-plan` specs → test extraction + matching
 */
export async function runCheck(
  specs: ParsedSpec[],
  projectDir: string,
  config: CheckConfig = {},
): Promise<CheckResult> {
  const findings: Finding[] = [];
  const notes: string[] = [];
  // Surfaces the author declared that could not be read. Distinct from `notes`,
  // which also carries purely advisory lines: an unreadable surface silently
  // leaves the score's denominator, which *raises* the percentage, so a caller
  // gating a build has to be able to tell the two apart.
  const unassessed: string[] = [];

  /** Note a declared surface that could not be assessed. */
  const noteUnassessed = (message: string): void => {
    notes.push(message);
    unassessed.push(message);
  };
  let routeTotal = 0;
  let typeTotal = 0;
  let testTotal = 0;
  let typesPending = 0;
  let codeRouteCount: number | null = null;
  let codeTypeCount: number | null = null;
  let codeTestCount: number | null = null;

  // ts-morph is an optional peer dependency; without it (e.g. under pnpm dlx,
  // where installing into the ephemeral cache is impossible) route, TS/Zod type
  // and test extraction degrade to skipped-with-a-note instead of throwing
  // (issue #7).
  //
  // All three, not two. Test extraction was left unguarded, so a suite holding a
  // single test-plan spec turned the intended note into an unhandled throw and a
  // stack trace — on exactly the ephemeral-runner path this note describes, and
  // on MCP's `sdx_check`, where the bare exception became the tool's only output.
  const tsMorphAvailable = await import("ts-morph").then(
    () => true,
    () => false,
  );
  if (!tsMorphAvailable) {
    noteUnassessed(
      "route, type and test extraction skipped: ts-morph is not installed. " +
        "Install specdx and ts-morph as devDependencies (pnpm add -D specdx ts-morph) — " +
        "an ephemeral runner like pnpm dlx cannot provide it.",
    );
  }

  // Resolve the framework once so reporting can say what was scanned
  const framework =
    config.framework && config.framework !== "auto"
      ? config.framework
      : await detectFramework(projectDir);

  // 1. Route checking: find api-contract specs
  const apiContractSpecs = specs.filter((s) => s.frontmatter.type === "api-contract");
  if (apiContractSpecs.length > 0 && tsMorphAvailable) {
    const codeRoutes = await extractRoutes(projectDir, config, framework);
    codeRouteCount = codeRoutes.length;

    // No framework recognised *and* the fallback read nothing: we cannot tell an
    // unimplemented contract from a stack we cannot parse (NestJS, tRPC, Fastify
    // wrappers, anything not JS). Matching anyway reported every endpoint
    // missing at severity error — a maximally red first run for most of the
    // market, on a project that might be complete. Skip, like ts-morph does.
    const unreadableStack = framework === null && codeRoutes.length === 0;

    if (unreadableStack) {
      noteUnassessed(
        "no supported framework detected (express, hono, nextjs) and no routes were readable, " +
          "so routes were not assessed. Set check.framework in spec.config.yaml, or pass --framework, " +
          "if this project does use one of them.",
      );
    }

    for (const spec of unreadableStack ? [] : apiContractSpecs) {
      const specEndpoints = parseEndpoints(spec.content);
      routeTotal += specEndpoints.length;
      findings.push(...matchRoutes(specEndpoints, codeRoutes, spec.frontmatter.id as string));

      // An Endpoints section we cannot read drops routes out of the score
      // entirely, which *raises* the percentage. Saying nothing presents that
      // as full coverage of a category never assessed.
      if (specEndpoints.length === 0 && hasEndpointsSection(spec.content)) {
        noteUnassessed(
          `${spec.frontmatter.id as string}: no endpoints recognised in its Endpoints section, so routes were not assessed. ` +
            "Write each endpoint as `- GET /path — description` or as a `### GET /path` heading.",
        );
      }
    }
    // Only when the fallback actually read something; the unreadable case is
    // already noted above, and saying both would contradict itself.
    if (framework === null && !unreadableStack) {
      notes.push(
        "no supported framework detected (express, hono, nextjs) — route extraction ran in fallback mode across all extractors.",
      );
    }
  }

  // 2. Type checking: find technical-design specs with Data Model sections.
  // Prisma extraction reads the schema as text, so types stay assessable
  // without ts-morph when a schema exists — but with neither, matching every
  // spec type against an empty extraction would report the whole model
  // unimplemented when it was simply never looked at. Skip, like tests do;
  // the ts-morph note above already says so.
  const designSpecs = specs.filter((s) => s.frontmatter.type === "technical-design");
  const prismaSchemaFound = (await findPrismaSchemas(projectDir)).length > 0;
  if (designSpecs.length > 0 && (tsMorphAvailable || prismaSchemaFound)) {
    const codeTypes = [
      ...(tsMorphAvailable ? await extractTypeScriptTypes(projectDir, config.types_dir) : []),
      ...(tsMorphAvailable ? await extractZodSchemas(projectDir, config.types_dir) : []),
      ...(await extractPrismaModels(projectDir)),
    ];
    codeTypeCount = codeTypes.length;

    // A project that depends on Prisma but whose schema we could not find is
    // worth saying out loud. Silence here read as "these models are not
    // implemented", which is the opposite of what happened.
    if ((await usesPrisma(projectDir)) && !prismaSchemaFound) {
      noteUnassessed(
        "a prisma dependency is declared but no schema was found at prisma/schema.prisma, " +
          "schema.prisma or prisma/schema/*.prisma — Prisma models were not assessed.",
      );
    }

    for (const spec of designSpecs) {
      const specId = spec.frontmatter.id as string;
      const specTypes = parseTypeDefinitions(spec.content);
      const fieldCount = specTypes.reduce((sum, t) => sum + t.fields.length, 0);
      const typeFindings = matchTypes(specTypes, codeTypes, specId, {
        status: spec.frontmatter.status,
      });
      findings.push(...typeFindings);

      // A type planned by a spec that is not yet approved leaves the score the
      // way a planned artifact does — fields and all, or a draft design would
      // drag coverage down for describing work before doing it (issue #52).
      const pendingTypes = typeFindings.filter((f) => f.type === "pending");
      typeTotal += fieldCount - pendingTypes.reduce((sum, f) => sum + (f.weight ?? 1), 0);
      typesPending += pendingTypes.length;

      // Field lines that no `### TypeName` heading claims are declarations the
      // author expects to be checked, and they are not being. A Data Model
      // written as prose declares nothing and draws no note: warning about it
      // every run, unclearable short of rewriting valid prose, taught people to
      // ignore the warnings that matter (issue #38).
      const unattached = unattachedFieldLines(spec.content);
      if (unattached.length > 0) {
        noteUnassessed(
          `${specId}: ${unattached.length} field line(s) in its Data Model sit under no \`### TypeName\` heading, ` +
            `so they were not assessed — the first is \`${unattached[0]!}\`.`,
        );
      }

      // The per-spec note is per spec, so one readable type used to silence
      // every unreadable one beside it — a table-shaped type left the
      // denominator with nothing said, and the percentage did not move.
      for (const name of unreadableTypeBlocks(spec.content)) {
        noteUnassessed(
          `${specId}: no fields recognised under \`### ${name}\`, so that type was not assessed. ` +
            "A table needs a field column and a type column, or write fields as `- name: type`.",
        );
      }
    }

    if (typesPending > 0) {
      notes.push(
        `${typesPending} declared type(s) pending: types planned by specs that are not yet approved. ` +
          "They are excluded from the score and become enforceable when the spec status changes to approved.",
      );
    }
  }

  // 3. Test checking: find test-plan specs
  const testPlanSpecs = specs.filter((s) => s.frontmatter.type === "test-plan");
  if (testPlanSpecs.length > 0 && tsMorphAvailable) {
    const codeTests = await extractTestDescriptions(projectDir, config.tests_dir);
    codeTestCount = codeTests.length;

    for (const spec of testPlanSpecs) {
      const specCases = parseTestCases(spec.content);
      testTotal += specCases.length;
      findings.push(...matchTests(specCases, codeTests, spec.frontmatter.id as string));
    }
  }

  // 4. Declared artifacts: framework-agnostic checkable surfaces (issue #15)
  const artifactResult = await checkArtifacts(specs, projectDir, tsMorphAvailable);
  findings.push(...artifactResult.findings);
  notes.push(...artifactResult.notes);

  // 5. Score
  const score = computeScore(findings, {
    routes: routeTotal,
    types: typeTotal,
    tests: testTotal,
    artifacts: artifactResult.total,
  });

  // 6. Summary — never present "nothing was checkable" as coverage (issue #6)
  const errors = findings.filter((f) => f.severity === "error").length;
  const warnings = findings.filter((f) => f.severity === "warn").length;
  const summary = score.assessed
    ? `${score.overall}% implementation coverage — ${errors} errors, ${warnings} warnings`
    : "coverage not assessed — no checkable surfaces found (no spec'd routes, types, test cases, or declared artifacts)";

  const scanned = {
    framework: framework ?? null,
    codeRoutes: codeRouteCount,
    codeTypes: codeTypeCount,
    codeTests: codeTestCount,
    artifacts: artifactResult.total > 0 ? artifactResult.checked : null,
    artifactsPending: artifactResult.pending,
    typesPending,
  };

  return { findings, score, summary, scanned, notes, unassessed };
}

/**
 * Extract routes from the project based on framework config.
 *
 * In "auto" mode, reads package.json to detect the framework first.
 * If a framework is detected, only that extractor is used.
 * If no framework is detected, falls back to trying all extractors and merging results.
 */
async function extractRoutes(
  projectDir: string,
  config: CheckConfig,
  framework: string | null,
): Promise<ExtractedRoute[]> {
  if (framework === "express") {
    return extractExpressRoutes(projectDir, config.routes_dir);
  }
  if (framework === "hono") {
    return extractHonoRoutes(projectDir, config.routes_dir);
  }
  if (framework === "nextjs") {
    return extractNextjsRoutes(projectDir, config.app_dir);
  }

  // fallback: try all extractors and merge results
  const [express, hono, nextjs] = await Promise.all([
    extractExpressRoutes(projectDir, config.routes_dir),
    extractHonoRoutes(projectDir, config.routes_dir),
    extractNextjsRoutes(projectDir, config.app_dir),
  ]);

  return [...express, ...hono, ...nextjs];
}
