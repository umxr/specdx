---
"specdx": patch
---

The plugin's session-start hook is about five times faster from a marketplace
install

A marketplace install has no built CLI, so the hook starts specdx with `npx`.
It made two `npx` calls, one after the other, and each one asked the registry
for the latest version: 2.6 to 4.6 seconds before a session could start. The
hook now pins `npx` to the plugin's own version, which lets `npx` answer from
its cache, and runs `validate` and `graph` at the same time: about 0.9 seconds.
The pin also means the CLI the hook runs matches the skills installed with it.
