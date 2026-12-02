# Team workflow

How ASHEN WILDS is built by a team of agents. The main Claude Code
session is the **orchestrator**; it spawns four subagents defined in
`.claude/agents/`: `fe-engineer`, `be-engineer`, `game-artist` and `qa`. Docs 01--07
stay the source of truth for what to build; this file only says who
builds it and how work moves between agents.

## 1. Roles

| Role | Does | Never does |
| --- | --- | --- |
| Orchestrator (main session) | Splits a milestone into FE and BE tasks, writes the briefs, runs the full checks, routes QA findings, updates the docs, reports to the owner | Writes product code while an engineer owns that path |
| `be-engineer` | Game rules, content data, wire contract, world generation, game server, HTTP API, database | Touches client UI or Phaser code |
| `fe-engineer` | Next.js pages, React HUD and panels, Phaser scenes, client sessions, audio, responsive and touch UX | Touches shared packages, the server or API routes |
| `game-artist` | Draws every visual asset as a hand-written SVG master, following the `game-asset` skill, and reviews it on a rendered contact sheet | Writes code, edits the asset manifest, uses image generators or outside art |
| `qa` | Runs the checks, plays the game, verifies acceptance lines, writes a findings report | Changes any file except its report |

## 2. File ownership

Every path has exactly one owner. An agent edits only what it owns.

| Path | Owner |
| --- | --- |
| `packages/game-core`, `packages/game-data`, `packages/protocol`, `packages/worldgen` | BE |
| `apps/game-server/**` | BE |
| `apps/web/src/app/api/**` (route handlers) | BE |
| `docker/`, `compose*.yaml`, `.env.example` | BE |
| `tools/sim-scenarios.test.ts`, `tools/sim-stress.test.ts`, `tools/boundaries.test.ts`, `tools/render-island.ts` | BE |
| `apps/web/public/assets/**` (SVG masters) | Artist |
| `apps/web/**` except `src/app/api/**` and `public/assets/**` | FE |
| `tools/browser-smoke.ts`, `tools/perf-probe.ts` | FE |
| `docs/qa/**` | QA |
| `.claude/skills/game-asset/**` (art method and contact-sheet script) | Orchestrator |
| `01`--`07` docs, `README.md`, `CLAUDE.md`, `docs/**` except `docs/qa`, `.claude/**` | Orchestrator |
| Root `package.json`, `package-lock.json`, `tsconfig*.json`, `vitest.config.ts` | Orchestrator |

Rules that follow from the table:

-   **Needing a change in a file you do not own:** stop and say so in
    your report (what, where, why). The orchestrator passes it to the
    owner. Do not edit it yourself, even for a one-line fix.
-   **Dependencies:** add the dependency to your own workspace
    `package.json`, do not run `npm install`, and list it in your
    report. The orchestrator installs so the lockfile has one writer.
    An agent cannot wait mid-run for an install, so declare
    dependencies in the contract phase (§4 step 2); the orchestrator
    installs between that phase and the build phase.
-   **Docs:** engineers and QA do not edit the docs. If behaviour or a
    contract differs from 01--07, or a value had to be assumed, report
    it; the orchestrator updates the doc, `docs/assumptions.md` or
    `docs/open-questions.md`.

## 3. Shared working tree

All agents work in the same checkout, sometimes at the same time.

-   Everyone works on the milestone branch the orchestrator created
    (§3a) and commits its own work there. Never run `git stash`,
    `git checkout`, `git switch`, `git restore`, `git reset`,
    `git clean`, `git rebase`, `git commit --amend` or `git push`:
    another agent's unfinished work is in the same tree. Only the
    orchestrator creates branches, pushes and opens the pull request.
-   A typecheck or test failure in a file you do not own may be the
    other engineer's work in progress. Report it; do not fix it.
-   Ports, so parallel agents never collide: QA and the orchestrator
    use web `3100` and game server `8787`; FE uses web `3110` and game
    server `8797`; BE uses web `3120` and game server `8807`; perf is
    `3101`. Stop what you started before you finish, by pid, never by
    killing every node process.
-   A production web server (`next start`) needs `ASHEN_TICKET_SECRET`
    (32+ characters), and the smoke script needs the same value. Point
    `ASHEN_DATA_DIR` at a fresh directory under `tmp-shots/` for every
    test run.
-   `apps/web/next-env.d.ts` is rewritten by `next dev` and
    `next build`. Never commit that change; it does not count as an
    uncommitted product change.
-   This machine has no Docker and no Postgres. Use the JSON file store
    (leave `DATABASE_URL` unset).

## 3a. Branch, commits and pull request

One branch and one pull request per milestone.

-   **Branch.** The orchestrator starts every milestone from an
    up-to-date `main`: `git switch -c m<n>-<slug>` (for example
    `m9-accounts`). Nobody commits to `main`.
-   **Who commits.** Each agent commits its own work directly, as soon
    as a piece is finished and its targeted checks pass. Small commits
    are fine; a commit that breaks its own tests is not.
-   **How.** Stage and commit by explicit path, only paths you own:

    ``` bash
    git add <new or changed paths you own>
    git commit -m "M9 be: users and sessions tables" -- <the same paths>
    ```

    Never `git add -A`, `git add .` or `git commit -a`: they sweep in
    another agent's half-finished files. If git reports `index.lock`,
    another agent is committing; wait a few seconds and retry.
-   **Message.** `M<n> <role>: <what changed>`, role one of `be`, `fe`,
    `art`, `qa`, `orch`. A fix names the finding:
    `M9 fe: fix M9-03 sign-in error state on phones`.
-   **What each role commits.** BE and FE: code and tests in owned
    paths. Artist: SVGs under `apps/web/public/assets`. QA: only
    `docs/qa/M<n>.md`, once per round
    (`M9 qa: round 1 FAIL, 2 major`). Orchestrator: docs, root config
    and the lockfile after an install.
-   **Before QA.** The branch must hold everything: `git status` shows
    no uncommitted product changes. QA tests the committed state and
    records the commit hash in its report.
-   **Pull request.** Only after QA's verdict is PASS and the
    orchestrator's doc updates are committed: the orchestrator runs
    `npm run check` once more, pushes the branch
    (`git push -u origin m<n>-<slug>`) and opens a pull request to
    `main` with `gh pr create`. Without the `gh` CLI it gives the owner
    the compare link
    (`https://github.com/HyuArzani/ashen-wild/compare/main...m<n>-<slug>?expand=1`)
    together with the title and body. Title: `M<n> <milestone title>`.
    Body: checkboxes delivered, contract and version changes, checks
    run with results, QA verdict with a link to `docs/qa/M<n>.md`,
    open minor findings and anything unverified.
-   **Merge.** The owner reviews and merges. The orchestrator never
    merges, force-pushes or deletes a branch. Review comments on the
    pull request go through the same fix round (§4 step 6) and are
    pushed to the same branch.

## 4. Milestone loop

One milestone of `06_DEVELOPMENT_TASKS.md` at a time.

1.  **Plan (orchestrator).** Create the milestone branch (§3a). Read
    the milestone in 06 §3 and the sections of 02, 04 and 05 it cites. Sort each checkbox into BE, FE
    or both by the ownership table. For "both" items, write down the
    contract: message, command and event shapes, HTTP routes with
    request and response bodies, new catalogue ids.
2.  **Contract first (BE).** When FE depends on a new or changed
    contract, BE lands the types first (`packages/protocol`, route
    signatures, `game-data` ids), commits them and reports them. FE does
    not start on the dependent tasks before that commit exists.
3.  **Build (FE, BE and artist in parallel).** Each engineer gets a
    brief (§5), works only in owned paths, runs its own targeted checks,
    commits (§3a) and returns a handoff report (§6). When the milestone adds or
    changes anything visible, the artist gets an art brief (§5a) as
    soon as the catalogue ids exist. FE builds against the fallback
    shapes meanwhile and wires the real files into
    `apps/web/src/game/assets.ts` from the art handoff.
4.  **Integrate (orchestrator).** Run `npm run check` and
    `npm run build:web`. Send failures back to the owner of the file,
    who fixes and commits. Confirm the tree is clean before QA.
5.  **Verify (QA).** QA gets the milestone id and the handoff reports,
    runs the checks in §7 against the committed branch, then writes
    and commits `docs/qa/M<n>.md`.
6.  **Fix round.** The orchestrator routes each finding to its owner.
    The owner fixes it and commits directly, one commit per finding
    where practical, and reports by finding id with the commit hash.
    A fix that changes the contract goes to BE first and FE after, not
    in parallel. Every behaviour added during a fix round or relayed
    mid-run gets a test in the same commit.
    QA re-checks only those ids, plus a smoke run, and commits the
    updated report. Repeat until the verdict is PASS.
7.  **Done** when QA's verdict is PASS: no open blocker or major
    finding, and every acceptance line is verified or explicitly listed
    as unverified with the reason. The orchestrator then ticks the
    checkboxes in 06, updates any doc the milestone changed, commits,
    pushes the branch and opens the pull request to `main` (§3a), and
    reports to the owner: pull request link, files changed, commands
    run, test results, known issues, next milestone. The next milestone
    starts from `main` after the owner merges.

Parallel tracks from 06 §2 (account track and content track) both run
through this loop; the ownership table, not the track, decides who
edits a file.

## 5. Task brief (orchestrator → engineer)

Every brief contains:

-   Milestone and the exact checkboxes assigned, quoted from 06.
-   Doc sections to read (for example 04 §13, ADR 0005).
-   The contract for anything the other engineer consumes or provides.
-   What is out of scope and who is doing it.
-   The checks to run before reporting.

## 5a. Art brief and handoff (orchestrator ↔ artist)

The brief lists each subject with its catalogue id, what it is for
(world sprite, state, icon, map icon), the display size if the
catalogue fixes one, and the doc sections that describe it (03, 07,
05). For a fix round it lists the QA finding ids instead.

The artist returns the table from
`.claude/skills/game-asset/SKILL.md` §7: file, catalogue id, display
size, anchor, facing and notes, plus the contact sheet paths. The
orchestrator passes that table to FE unchanged. The artist never
edits the manifest and FE never edits an SVG; a size or anchor change
after wiring goes back through the orchestrator.

## 6. Handoff report (engineer → orchestrator)

1.  Tasks done, by checkbox; tasks not done and why.
2.  Files created or changed, and the commit hashes.
3.  Contract added or changed (types, routes, ids, version bumps).
4.  Commands run and their real results. Never say a check passed
    unless it was run.
5.  What was not verified.
6.  Requests for the other owner or the orchestrator (dependencies to
    install, doc updates, changes needed in files you do not own).

## 7. QA

Checks, in order; stop early only if the build is broken:

1.  `npm run check` (typecheck and all Vitest suites).
2.  `npm run build:web`, then `npx next start apps/web -p 3100` and
    `npm run dev:server` in the background.
3.  `npm run smoke` (Playwright; desktop, both phone orientations,
    two-client online).
4.  Each acceptance line and test line of the milestone in 06 §3, and
    the numbered scenarios in 06 §5 that the milestone covers. Drive the
    real game in a browser with Playwright; a multiplayer claim needs
    two independent browser clients.
5.  Exploratory play around the new feature: error, empty and loading
    states, reconnect, a phone viewport, and whether it matches 02 and
    03.
6.  Art, when the milestone added any: in the running game at normal
    zoom and on a phone viewport, is each new asset recognisable, the
    right size against the player, standing on its shadow, readable at
    night, and consistent with the older art? A missing or fallback
    texture is an FE finding; how an asset looks is an Art finding.

Throwaway scripts and screenshots go in `tmp-shots/` (gitignored).

Report file `docs/qa/M<n>.md`, one per milestone, updated in place on
each round:

``` text
# QA M<n> — <title>
Round: <n>   Date: <yyyy-mm-dd>   Commit: <short hash tested>   Verdict: PASS | FAIL

## Checks
| Check | Result | Notes |

## Acceptance
| Line from 06 | Verified / Failed / Not verified | How |

## Findings
### M<n>-01  <one-line title>
Severity: blocker | major | minor | suggestion
Owner: FE | BE | Art | unclear
Status: open | fixed | verified | wontfix   Fixed in: <commit>
Steps: ...
Expected: ... (cite the doc section)
Actual: ...
Evidence: command output, log line or tmp-shots/<file>

## Not tested
```

Severity: **blocker** stops the milestone's core flow or loses data;
**major** breaks an acceptance line or a documented rule; **minor** is
a defect with a workaround; **suggestion** is feel, balance or polish
feedback and never blocks a milestone. QA names the owner from the
ownership table by where the fault shows, and writes "unclear" rather
than guessing.
