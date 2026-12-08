# Agent Guidelines

Rules for any AI agent (Claude Code, Codex, etc.) working in this repo. Read this before making changes. If a rule here conflicts with a request in chat, the explicit request in chat wins for that task only.

## 1. Git: read-only

- Allowed: `git status`, `git diff`, `git log`, `git show`, `git blame`.
- **Not allowed** unless the owner asks in that same message: `add`, `commit`, `push`, `branch`, `checkout`, `switch`, `stash`, `reset`, `restore`, `rebase`, `merge`, `tag`, or opening PRs.
- Approval to commit once does not carry over to later tasks.

## 2. Scope: one thing at a time

- Do exactly the one feature or fix that was asked for. Touch only the files it needs.
- Stop and report when that task is done. Don't roll straight into the next idea.
- Noticed something else worth fixing? List it under "Suggestions" in your report. Don't do it.
- No unrelated refactors, reformatting, renames, or "cleanup" outside the task.

## 3. Ask before building

- If the requirement is unclear (how something should look, behave, or feel), ask the owner a question before writing code. Don't guess.
- Always get approval before:
  - **Adding dependencies**: any new CDN library, framework, npm package, or build step. The project is intentionally no-build plain JS (three.js 0.170.0 via import map). The dev machine has no Node or Python.
  - **Deleting, moving, or renaming files.**
  - **Changing save data or map data**: the save format/versioning in `js/save.js`, or anything in `data/*.json`.

## 4. Sub-agents

- Sub-agents and parallel work are allowed.
- The same rules apply to every sub-agent: read-only git, stay in scope, ask before the actions in section 3.
- The main agent is responsible for reviewing sub-agent changes and including them in its final report.

## 5. Code style

- Match the existing style in `js/`: ES modules, current naming conventions, current folder layout (`game/`, `map/`, `ui/`, `world/`).
- Add short comments where logic isn't obvious, especially math, geometry, projections, and collision.
- Don't add comments that just restate the code.

## 6. Definition of done

A task is not done until:

1. **Smoke tests pass.** Start the server (`powershell -ExecutionPolicy Bypass -File serve.ps1`, port 8080) and run `tests/smoke.html` in headless Edge with `--dump-dom` and a large `--virtual-time-budget`. Report the PASS/FAIL lines and SUMMARY. If anything fails, say so plainly. Don't claim success.
2. **README is updated** if features, controls, layout, or milestone status changed.
3. **You report back** with: files changed and why, test results, anything left undone, and suggestions (see section 2).

## 7. Quick reference

| Need | Where |
|---|---|
| Project plan | [PROPOSAL.md](PROPOSAL.md) |
| Design notes | [DESIGN.md](DESIGN.md) |
| Constants and tuning | [js/config.js](js/config.js) |
| Building names and heights | [data/campus-meta.json](data/campus-meta.json) (ask first, see section 3) |
| Run locally | `serve.ps1` → http://localhost:8080/ |
| Tests | [tests/smoke.html](tests/smoke.html) |
