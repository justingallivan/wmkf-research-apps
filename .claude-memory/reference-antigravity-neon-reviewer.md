---
name: reference-antigravity-neon-reviewer
description: How to run Antigravity's Gemini 4 Neon ("Neon") headless as a read-only adversarial reviewer via the agy CLI, and the permission trap that blanked its first review
metadata:
  type: reference
  status: active
  last_verified: 2026-12-08 on Justin's home Mac (agy smoke test answered "Gemini 4 Neon"); the office computer was not checked
---

## Recall Rule

Read this when: the owner asks for a "Neon" or "Antigravity" review, or a second
non-Claude adversarial reviewer alongside Codex.

"Neon" is Google's Gemini 4 Neon in Antigravity, run with the `agy` CLI
(`~/.local/bin/agy`). It is not an Agent-tool model and not the Neon Postgres host.

Run (read-only; the form that worked on 2026-12-07 and 2026-12-08):

```bash
P='{"permissions":{"allow":["command(git)","command(rg)","command(sed)","command(cat)","command(nl)","command(ls)","command(grep)","command(head)","command(wc)"]}}'
agy -p "$(cat <brief.md>)" --model gemini-4-neon-xhigh --sandbox --settings "$P" --output-format text > <out> 2>&1
```

`--mode plan --sandbox` alone failed again on 2026-12-08: the review wanted shell
commands, and headless mode auto-denied them ("jetski: no output produced"), even
with the persistent `read_file` rules below.

It may use the owner's Antigravity credits or quota: ask before the first run in a
session (CLAUDE.md Universal Operating Rule 12).

**Trap (Session 716, 2026-12-07):** in `--mode plan` headless runs, Neon could not
read the code until file-read permission was granted, and the first review came back
empty. Two fixes worked:
- inline `--settings '{"permissions":{"allow":["command(git)","command(rg)","command(sed)","command(cat)","command(nl)","command(ls)","command(grep)","command(head)","command(wc)"]}}'`
  with `--sandbox` and no plan mode; or
- persistent `read_file(<dir>)` rules in `~/.gemini/antigravity-cli/settings.json`
  (`permissions.allow`). Added 2026-12-08 00:28 for `/Users/gallivan/Code/WMKF_Apps`,
  a worktree and a scratchpad; they were still present on 2026-12-08. A new
  worktree or scratchpad path needs its own rule. Back up the file first.

The settings live per machine; the office computer may lack them. Related:
[[project-agent-worktree-base-is-main]].
