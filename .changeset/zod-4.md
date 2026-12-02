---
"specdx": patch
---

Move to zod 4 so consumers can clear GHSA-mrhx-c7xc-m3w5

specdx declared `zod: ^3.23.0`. The advisory covers every zod version below
4.6.6 and has no 3.x fix, so `npm audit` in a project that installs specdx
showed a high finding that nothing could remove. specdx now declares
`zod: ^4.6.6` and `@modelcontextprotocol/sdk: ^1.32.0`. zod is used only for the
MCP tool input schemas, and the seven tools list and run as before.
