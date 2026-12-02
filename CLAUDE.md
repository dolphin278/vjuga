# CLAUDE.md

This file is a Claude compatibility entrypoint for the vjuga repository.

## Start Here

- Repo-wide contributor rules live in
  [CONTRIBUTING-AGENTS.md](./CONTRIBUTING-AGENTS.md).
- Cross-agent repo orientation and module quick reference live in
  [AGENTS.md](./AGENTS.md).
- The full public module index lives in [llms.txt](./llms.txt).

## Claude-Specific Notes

- `.claude/settings.json` and `.claude/settings.local.json` are Claude tool
  settings only.
- Claude Code discovers the engineering skills in `.claude/skills/`. Start with
  `craft`; the restore command is in
  [CONTRIBUTING-AGENTS.md](./CONTRIBUTING-AGENTS.md).
