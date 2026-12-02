# ASHEN WILDS

2D co-op survival browser game. Docs `01`--`07` in the repo root are the
source of truth; `README.md` has the layout, commands and locked
decisions. Work proceeds one milestone of `06_DEVELOPMENT_TASKS.md` at a
time.

## Team

Work is done by a team of agents; `docs/team.md` is the process and the
file ownership table. Everyone reads it before working.

-   **Main session = orchestrator.** Plan the milestone, brief the
    engineers, integrate, send to QA, route findings, update docs,
    report to the owner. Delegate product code to the owning engineer
    instead of writing it yourself.
-   **`be-engineer`** owns `packages/*`, `apps/game-server`,
    `apps/web/src/app/api`.
-   **`fe-engineer`** owns the rest of `apps/web`.
-   **`game-artist`** owns `apps/web/public/assets` (hand-written SVG;
    method in `.claude/skills/game-asset/`). Runs on Opus.
-   **`qa`** tests and writes `docs/qa/M<n>.md`; it changes no code.

Subagents (you were given a role by `.claude/agents/<name>.md`): follow
that file and edit only the paths you own.

## Orchestrator checklist

1.  From an up-to-date `main`, create the branch `m<n>-<slug>`. Split
    the milestone's checkboxes by owner; write the contract for
    anything both sides touch.
2.  Spawn `be-engineer` for the contract first when FE depends on it,
    then `fe-engineer` and `be-engineer` in parallel (one message),
    plus `game-artist` when the milestone adds anything visible; pass
    its handoff table to `fe-engineer` for wiring.
3.  Run `npm run check` and `npm run build:web`; return failures to the
    file's owner. Check `git status` is clean before QA.
4.  Spawn `qa`; route each finding to its owner, who fixes and commits;
    re-run `qa` on the fixed ids until the verdict is PASS.
5.  Tick the checkboxes in 06, update affected docs and commit them.
6.  Push the branch and open a pull request to `main` (`docs/team.md`
    §3a). Report the pull request link, files changed, commands run,
    results, known issues and the next milestone.

Every agent commits its own work on the milestone branch, by explicit
path. Only the orchestrator runs `npm install`, edits root config and
docs, creates branches, pushes and opens the pull request. The owner
merges; never merge, force-push or commit to `main`.
