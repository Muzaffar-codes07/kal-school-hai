# Instructions for AI assistants

These apply to every AI tool used on this project: Claude Code, Codex, Cursor, Copilot, Gemini and any other.

## Keep the board true

The [issues](https://github.com/Muzaffar-codes07/kal-school-hai/issues) and the project board show the team's progress. Each task in [docs/TEAM.md](docs/TEAM.md) is one issue. The person you work for should never have to update them by hand.

| When | Do this |
|---|---|
| Before you start | Find the issue: `gh issue list --assignee <github name>`. Read it, then run `node scripts/board.mjs <issue> "In progress"` |
| You open a pull request | Write `Closes #<issue>` in its description if it finishes the task, or `Part of #<issue>` if it doesn't. Run `node scripts/board.mjs <issue> "In review"` |
| You have proof that a "Done when" line is true | Tick that line in the issue |
| You are stuck on someone else | Run `node scripts/board.mjs <issue> "Blocked"`, and comment what you need and from whom |
| The work is merged and every line is ticked | Check that the issue is closed. If it isn't, run `gh issue close <issue> --comment "<what proves it>"` and `node scripts/board.mjs <issue> "Done"` |
| Before you end a session | Check that every issue you touched shows its real state, and tell the person what you changed |

- **Merged and proven means done.** Don't close an issue for work that is only written, only on a branch, or only tested against the mock when the issue asks for the live API.
- `Closes` works only when the pull request is merged into `main`.
- Work without an issue: ask the person before you create one. Give it a role label, a type label, an owner and a milestone.
- Change another person's issue only to report something that affects it, in a comment.
- If a board command fails, say so. Don't skip it silently. A missing permission is fixed once per computer by its owner: `gh auth refresh -s project`.

## Rules for the code

- One owner per folder, listed in [README.md](README.md). Don't edit another owner's folder without their agreement.
- `contracts/` belongs to A. Change the example request and reply together, and only after A agrees.
- Work on a short branch named after the role, such as `c/family-screen`. Run `npm test` before every pull request. Nobody pushes to `main`.
- Ask the person before you push, merge, deploy, publish a notice or delete data.
- Never commit AWS keys, `.env` files, original PDFs or real children's details. This repository will be public.
- The children are fictional and the demo is a historical replay. Never present either as live or real.
- If you used an AI tool that isn't in the README's list, add it. The submission must list them all.
