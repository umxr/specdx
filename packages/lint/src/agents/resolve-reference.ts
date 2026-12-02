import { execFileSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { join, sep } from "node:path";

/**
 * Directories never worth indexing. Vendored trees contain other people's
 * files, and a reference resolving against `node_modules` would be a false
 * *negative* — the worse direction for a rule whose job is finding rot.
 */
const SKIP_DIRECTORIES = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  "coverage",
  ".next",
  ".turbo",
  ".cache",
  "out",
]);

/** Bail out rather than walk a pathological tree. */
const MAX_INDEXED_FILES = 20_000;

/**
 * Every file path in the project, relative to the config directory, with `/`
 * separators regardless of platform.
 */
export function indexProjectFiles(configDir: string): string[] {
  const found: string[] = [];

  const walk = (dir: string, prefix: string) => {
    if (found.length >= MAX_INDEXED_FILES) return;
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return; // unreadable directory is not a reason to fail a lint run
    }
    for (const entry of entries) {
      if (found.length >= MAX_INDEXED_FILES) return;
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (SKIP_DIRECTORIES.has(entry.name)) continue;
        // Directories are indexed too: an agent file can legitimately point at
        // one ("skills live in `packages/skills/skills/core`").
        found.push(relative);
        walk(join(dir, entry.name), relative);
      } else {
        found.push(relative);
      }
    }
  };

  walk(configDir, "");
  return found;
}

/**
 * Stems that are universally placeholders rather than claims about this repo.
 *
 * Documentation says "tests live alongside source — `src/foo.test.ts` next to
 * `src/foo.ts`" and means the *pattern*, not those files. Flagging them is the
 * kind of false positive that teaches people to ignore the rule, and the ADR
 * is explicit that a miss is cheaper than that.
 */
const PLACEHOLDER_STEMS = new Set([
  "foo",
  "bar",
  "baz",
  "qux",
  "example",
  "your-app",
  "my-app",
  "some-file",
  "path",
]);

export function isPlaceholder(reference: string): boolean {
  const base = reference.split("/").pop() ?? reference;
  // `foo.test.ts` -> `foo`; `foo` -> `foo`
  const stem = base.split(".")[0] ?? base;
  return PLACEHOLDER_STEMS.has(stem.toLowerCase());
}

/** `main.ts`, `.env`, `Dockerfile.dev` — a last segment that names a file type. */
const HAS_EXTENSION = /\.[A-Za-z][A-Za-z0-9]{0,9}$/;

/**
 * Ask git whether it ignores a path. False when git is absent, the directory
 * is not a repository, or the path leaves it — "cannot tell" must not excuse a
 * reference.
 */
export function createGitIgnoreCheck(configDir: string): (reference: string) => boolean {
  return (reference: string): boolean => {
    try {
      execFileSync("git", ["check-ignore", "-q", "--", reference], {
        cwd: configDir,
        stdio: "ignore",
      });
      return true; // exit 0: ignored
    } catch {
      return false; // exit 1: not ignored; anything else: cannot tell
    }
  };
}

export interface ReferenceResolverOptions {
  /** Is this path one the repo deliberately does not track? */
  isIgnored?: (reference: string) => boolean;
}

/**
 * Does a reference in an agent file point at something real?
 *
 * Exact match first, then **suffix** match against the project index. Suffix
 * matching is what makes shorthand work: prose says "`resolver.ts` scores spec
 * relevance" having already named the package, and `core/specdx-router` means
 * the one under `packages/skills/skills/`. Requiring full paths would flag
 * almost every real instruction file, which is a rule nobody would keep on.
 *
 * A path that was renamed or deleted still matches nothing, which is the case
 * the rule exists for.
 *
 * A reference also resolves when it is not a claim this index can judge. Run
 * against twelve public repositories, 53 of the rule's 58 findings were of
 * three kinds, and none of them is rot:
 *
 * - **Not a path.** `origin/main`, `next/font`, `bg-black/50`,
 *   `ghcr.io/owner/image`, `tools/list` are a git ref, an import specifier, a
 *   CSS class, a container image and an RPC method. A slash does not make a
 *   path. An extensionless reference is a claim only when its first segment
 *   names something in this repo.
 * - **Under a directory the index skips.** `dist/extension.js` can never be
 *   found, because `dist` is never walked.
 * - **Ignored by git.** `.env` and `.local/state.json` are absent from a clean
 *   checkout by design.
 */
export function createReferenceResolver(
  files: string[],
  options: ReferenceResolverOptions = {},
): (reference: string) => boolean {
  const exact = new Set(files);
  // Bucket by basename so a lookup is not a scan of the whole index per
  // reference. Directory references are keyed by their own last segment.
  const byLastSegment = new Map<string, string[]>();
  for (const file of files) {
    const last = file.split("/").pop()!;
    const bucket = byLastSegment.get(last);
    if (bucket) bucket.push(file);
    else byLastSegment.set(last, [file]);
  }

  return (reference: string): boolean => {
    const normalised = reference.split(sep).join("/");
    if (exact.has(normalised)) return true;
    if (isPlaceholder(normalised)) return true;

    const segments = normalised.split("/");
    const last = segments[segments.length - 1];
    if (!last) return false;

    // Suffix must land on a path boundary: `b.ts` must not satisfy `sub/b.ts`
    // by matching `other/sub-thing/b.ts`.
    const candidates = byLastSegment.get(last) ?? [];
    if (candidates.some((c) => c === normalised || c.endsWith(`/${normalised}`))) return true;

    if (segments.some((segment) => SKIP_DIRECTORIES.has(segment))) return true;
    if (
      segments.length > 1 &&
      !HAS_EXTENSION.test(last) &&
      segments[0] !== ".." &&
      !byLastSegment.has(segments[0]!)
    ) {
      return true;
    }
    return options.isIgnored?.(normalised) ?? false;
  };
}
