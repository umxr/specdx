---
"specdx": patch
---

`agents/stale-references` no longer flags things that are not stale paths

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
