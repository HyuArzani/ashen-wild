# 06 --- Development Tasks and Acceptance Criteria

## 1. Working agreement for the coding AI

-   Implement only the current milestone unless asked to continue.
-   Before coding, inspect the existing repository and report its
    structure.
-   Do not overwrite working project configuration without explaining
    why.
-   Keep TypeScript strict; avoid `any`.
-   Keep game rules out of React components and Phaser scene files.
-   Use data-driven definitions for items, recipes, enemies, characters,
    and island templates.
-   Add tests with each gameplay system.
-   After each milestone, report changed files, commands run, tests,
    known issues, and next milestone.
-   Do not claim multiplayer works until verified with two independent
    browser clients.

## 2. Milestone overview

  -----------------------------------------------------------------------
  Milestone               Goal                    Exit condition
  ----------------------- ----------------------- -----------------------
  M0                      Documentation and       Decisions and schemas
                          architecture            accepted

  M1                      App/game foundation     Phaser scene runs
                                                  responsively; movement
                                                  works

  M2                      Island world            Seeded island,
                                                  collision, camera, fog
                                                  of war

  M3                      Interaction and         Gather nodes and manage
                          inventory               stacks

  M4                      Survival and crafting   Hunger, clock,
                                                  campfire, recipes, save

  M5                      Combat and enemies      Telegraphs, damage,
                                                  drops, death

  M6                      Co-op networking        Two clients share
                                                  authoritative world

  M7                      Progression and travel  Skills, respawn cache,
                                                  second island

  M8                      Polish and QA           Responsive UX,
                                                  performance, complete
                                                  MVP loop
  -----------------------------------------------------------------------

## 3. Detailed tasks

### M0 --- Project setup and contracts

-   [x] Confirm repository state and package manager.
-   [x] Create monorepo or clear package boundaries.
-   [x] Define shared TypeScript types and Zod schemas.
-   [x] Add game data catalogue and stable IDs.
-   [x] Define protocol versioning.
-   [x] Define save schema versioning.
-   [x] Create an architecture decision record for realtime transport.
-   Acceptance: no game logic depends on React or Phaser; shared package
    imports cleanly in client and server.

### M1 --- Browser and Phaser foundation

-   [x] Create Next.js shell and route structure.
-   [x] Mount Phaser client-only (avoid SSR canvas issues).
-   [x] Implement responsive canvas scaling.
-   [x] Implement angled top-down test map.
-   [x] Implement player placeholder sprite and animation states.
-   [x] Implement keyboard movement with normalized diagonal speed.
-   [x] Implement touch joystick and action buttons.
-   [x] Implement camera follow and world bounds.
-   [x] Add basic audio settings shell.
-   Acceptance: desktop and mobile users can move; no canvas hydration
    errors; UI overlays remain usable at tested breakpoints.

### M2 --- World and exploration

-   [x] Implement deterministic PRNG and independent seed streams.
-   [x] Generate starter island mask, terrain, shoreline, and collision.
-   [x] Add chunk coordinate model and activation radius.
-   [x] Add biome/resource zone placement.
-   [x] Add authored POI template placement.
-   [x] Add three-state fog of war.
-   [x] Add island map UI and player/camp markers.
-   [x] Add generation validation tests.
-   Acceptance: same seed and generator version produce identical island
    layout; required starter resources and safe spawn always exist.

### M3 --- Interaction, resources, inventory

-   [x] Implement interaction target selection/highlight.
-   [x] Add resource node data and harvest command.
-   [x] Add tool requirement and durability.
-   [x] Add inventory stacks and stack limits.
-   [x] Add hotbar and item tooltip.
-   [x] Add pickup feedback and full-inventory handling.
-   [x] Add resource depletion state.
-   Acceptance: player gathers valid resources; invalid tool/range/full
    inventory is handled clearly; no item duplication in repeated
    commands.

### M4 --- Survival and crafting

-   [x] Implement health, hunger, stamina.
-   [x] Implement day/night clock and dusk warning.
-   [x] Implement campfire light and cooking.
-   [x] Implement recipe validation and atomic crafting.
-   [x] Implement workbench and storage structures.
-   [x] Implement placement preview and collision validation.
-   [x] Implement autosave for world mutations.
-   Acceptance: player can gather, craft axe, build campfire/workbench,
    cook food, and survive one day/night cycle.

### M5 --- Combat and enemies

-   [x] Implement weapon attack and cooldown.
-   [x] Implement dodge and stamina cost.
-   [x] Implement enemy state machine.
-   [x] Add Bramble Boar, Gloam Mite, Hollow Sentinel (sentinel may be
    cut if schedule requires).
-   [x] Add telegraphs, hit reactions, drops, and death.
-   [x] Add damage validation and combat tests.
-   Acceptance: each enemy has distinguishable readable behavior;
    attacks can be avoided; server/client agree on health and drops.

### M6 --- Online co-op

-   [x] Implement world room creation and join code.
-   [x] Implement session/auth strategy for prototype.
-   [x] Implement authoritative room simulation.
-   [x] Implement player movement synchronization.
-   [x] Implement snapshots/deltas and interpolation.
-   [x] Implement shared resource nodes and enemy state.
-   [x] Implement inventory/crafting command validation.
-   [x] Implement reconnect grace period.
-   [x] Add two-client integration tests.
-   Acceptance: two independent clients can join, see each other, gather
    the same node without duplication, fight the same enemy, and
    reconnect safely.

### M7 --- Progression, respawn, island travel

-   [x] Implement character selection and abilities.
-   [x] Implement skill points and three starter nodes per character.
-   [x] Implement death cache and respawn.
-   [x] Implement active camp respawn point.
-   [x] Implement raft/dock and island transition.
-   [x] Implement second island and new resource gate.
-   [x] Persist all player/world state.
-   Acceptance: a party can craft a raft, travel to a second island,
    die, respawn, recover dropped items, and resume after reconnect.

### M8 --- Polish and release candidate

-   [ ] Replace placeholders with cohesive vector assets.
-   [ ] Add required animation states and VFX.
-   [ ] Add sound and music feedback.
-   [ ] Complete inventory/crafting/map/lobby UI.
-   [ ] Test mobile landscape and portrait policy.
-   [ ] Add accessibility settings.
-   [ ] Profile low/mid-range mobile devices and desktop.
-   [ ] Run full E2E flow and save migration tests.
-   [ ] Fix critical/high severity defects.
-   Acceptance: complete 20--30 minute MVP loop is playable by a small
    external test group.

## 4. Definition of done (for every task)

A task is done only when: - Code is typed and appropriately modular. -
Relevant tests exist and pass. - Error/edge cases are handled. - UI has
loading, empty, disabled, and failure states where relevant. - Data is
not duplicated in scene logic. - Multiplayer mutations are validated by
the server. - Documentation is updated if behavior or contracts
change. - The coding AI reports exactly what was tested and what remains
unverified.

## 5. Required test scenarios

1.  Same seed produces same island.
2.  Starter island always contains minimum resources.
3.  Diagonal movement is not faster.
4.  Harvest command spam cannot duplicate items.
5.  Full inventory prevents or safely handles harvest.
6.  Crafting with insufficient ingredients fails without consuming
    anything.
7.  Two players harvesting one node cannot both receive the final yield.
8.  Enemy attacks are validated by server range/cooldown.
9.  Reconnect does not duplicate dropped cache or crafted output.
10. Death cache contains only eligible items and can be recovered once.
11. World travel saves source island before destination load.
12. Mobile touch controls do not block inventory or map interaction.
13. Browser tab background/resume does not corrupt the world clock or
    client state.
14. Save schema migration preserves inventory, structures, and
    discovered map.

## 6. First coding-agent prompt

You are the lead gameplay engineer implementing ASHEN WILDS. Read all
files in this documentation pack before coding. Treat them as the source
of truth.

Start with M0 and M1 only. First inspect the repository, report the
existing stack and any conflicts with the technical design, then propose
the smallest safe implementation plan. Do not implement later milestones
yet.

Requirements: - Next.js + TypeScript + Phaser 3. - Responsive browser
support. - Angled top-down camera. - Vector-art placeholders are
acceptable for the first prototype. - Gameplay logic must be
framework-independent. - Keep the architecture compatible with 2--4
player server-authoritative co-op. - Use strict TypeScript and tests. -
Do not copy copyrighted assets or imitate specific protected characters.

At completion, provide: 1. Files created/changed. 2. Architecture
decisions. 3. Commands executed. 4. Tests and results. 5. Known
limitations. 6. Exact next tasks for M2.

Do not claim a feature works unless you ran or otherwise verified it.
