# 06 --- Development Tasks and Acceptance Criteria

**Version:** 2.0 (direction update 2026-11-30). M0--M8 are the
implemented 1.0 baseline (verified 2026-11-30: `npm run check` passes,
238 tests). M9--M17 are the new direction. The old M9--M13 backlog is
folded into these or moved to §3b "Deferred".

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
-   2.0 additions: the account service is the only minter of identity;
    the room is the only writer of a world save; the account service is
    the only writer of the satchel. Never let two writers touch one
    table.
-   Any new catalogue entry (boss, item, POI, objective) ships with its
    lore entry so the wiki stays complete (a test enforces this from
    M16 on).
-   Team: milestones are built by an orchestrator, a backend engineer,
    a frontend engineer, a game artist and QA. `docs/team.md` defines file ownership,
    the milestone loop, the git workflow and the report formats. Each
    milestone has its own branch; agents commit directly to it; it is
    finished when QA's verdict in `docs/qa/M<n>.md` is PASS and the
    branch is opened as a pull request to `main`.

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

  M9                      Accounts and sign-in    Login, guest, upgrade;
                                                  server-issued identity
                                                  on the WebSocket

  M10                     World directory         Create / list / join
                                                  persistent worlds with
                                                  a player cap

  M11                     Checkpoints and rejoin  Waystones; leave and
                                                  return at checkpoint

  M12                     Satchel                 4 stacks move between
                                                  worlds without
                                                  duplication

  M13                     Archipelago generation  3--5 random islands,
                                                  all five templates,
                                                  new resources and
                                                  hazards

  M14                     Bosses                  Boss schema and AI,
                                                  guardians, roaming
                                                  director, final boss

  M15                     Objectives and          Shared discovery, map
                          completion              %, objective panel,
                                                  Completed status

  M16                     Wiki                    Generated pages for
                                                  every catalogue entry

  M17                     Public-server hardening Abuse controls,
                                                  metrics, load test,
                                                  co-op feel fixes

  M18                     Characters II           Bram, Tessa, Kael,
                                                  Ysolde with new effect
                                                  kinds and skills

  M19                     Bosses II               Guardian pool B, 4 more
                                                  roaming bosses, Glass
                                                  Sovereign, affixes

  M20                     Characters III and      Nell, Garrick, Sunniva,
                          Paths                   Piet; 20 Paths; companion
                                                  and projectile basics

  M21                     Crafting ladder         12 nodes, ~20 resources,
                                                  ranged weapons, shields,
                                                  armor, consumables,
                                                  stations

  M22                     Defence and refuge      Structure health, Refuge
                                                  Hut, palisades, Signal
                                                  Beacon, watchtower

  M23                     Encounter calendar      Scheduled spawns on game
                                                  and real clocks; ETA in
                                                  panel, directory, wiki

  M24                     Gems and blacksmith     Per-item enhancement
                                                  levels, 4 gems, smithy
                                                  POI and NPC with rolled
                                                  price and bonus

  M25                     Gold                    Account gold, boss purses
                                                  split by damage share,
                                                  ledger
  -----------------------------------------------------------------------

Dependencies: M9 → M10 → M11 → M12 (account and world track). M13 → M14
→ M15 (content track; M13 can start in parallel with M9). M16 needs the
M14 data schema but not its AI, so it can run in parallel with M15. M18
(characters) depends only on M7 and can run at any point on the content
track; M19 (bosses II) needs M14. Recommended order after M16: M18, M19,
M21 (ladder; needs M13's islands), M22 (defence; needs M21's stations),
M20 (needs M21's sling and M22's structures for Piet), M23 (needs M14
and M22, because spawns avoid huts and beacons), M25 (gold; needs M14),
M24 (needs M14 for gem drops, M21 for the arsenal worth enhancing and
M25 for fees), then M17 last so the
load test covers the full roster and calendar. The two tracks can run
at once: the account track lives in `apps/web/src/app/api`,
`apps/game-server` and `protocol`; the content track in `game-data`,
`game-core` and `worldgen`. Within either track, who edits a file is
decided by the ownership table in `docs/team.md`, not by the track.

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

-   [x] Replace placeholders with cohesive vector assets.
-   [x] Add required animation states and VFX.
-   [x] Add sound and music feedback.
-   [x] Complete inventory/crafting/map/lobby UI.
-   [x] Test mobile landscape and portrait policy.
-   [x] Add accessibility settings.
-   [x] Profile low/mid-range mobile devices and desktop.
-   [x] Run full E2E flow and save migration tests.
-   [x] Fix critical/high severity defects.
-   Acceptance: complete 20--30 minute MVP loop is playable by a small
    external test group.

### M9 --- Accounts and sign-in

Replaces ADR 0002; see ADR 0005. Nothing in the client may mint
identity after this milestone.

-   [x] `users` and `sessions` tables (04 §13) in a new SQL migration;
    the game server's boot migration runner applies it (file store
    gains an in-memory users table for tests).
-   [x] Auth route handlers in `apps/web/src/app/api/auth/*`: register,
    login, guest, upgrade, logout, me, ticket. argon2id hashing,
    httpOnly session cookie, rate limits from 04 §13.
-   [x] Sign-in page as the root route; unauthenticated visitors are
    redirected there; `/play` and the directory require a session.
-   [x] Guest flow: one tap creates a guest user with a generated name;
    "Create account" from settings upgrades it in place.
-   [x] Profile: display name and preferred character move from
    localStorage (`apps/web/src/lib/identity.ts`) to the account.
-   [x] Signed ticket in `client:hello` (`JoinRequest` gains `ticket`;
    `userId` and `displayName` are derived server-side); shared secret
    from env; protocol version bump.
-   [x] Reconnect token bound to the account id.
-   [x] Tests: register/login/guest/upgrade; ticket expiry and bad
    signature rejected; same account cannot occupy two slots.
-   Status: done 2026-12-02; QA PASS in `docs/qa/M9.md` (round 4, no
    open findings). Deferred to M17: rate-limit hardening (M9-05).
-   Acceptance: a new visitor sees only the sign-in screen; guest and
    account users can host and join as before; the server never trusts
    a client-sent userId.

### M10 --- World directory

-   [x] `worlds`, `world_members`, `world_objectives` (empty until M15)
    and `room_presence` tables; the existing `ashen_worlds` save table
    becomes `world_saves` keyed by world id.
-   [x] `POST /api/worlds` (name, maxPlayers 1--4, visibility, seed;
    403 for guest accounts) and `GET /api/worlds?tab=all|mine`; cursor
    pagination; name filter; open-with-free-slots first.
-   [x] `POST /api/worlds/:id/join` with cap, ban and private-code
    checks; records membership and character.
-   [x] Game server: `RoomManager.load(worldId)` replaces
    create-by-seed; hello carries world id; cap enforced again at hello;
    presence rows updated every 10 s and cleared on unload.
-   [x] Directory UI: tabs All / My worlds / Create; row layout per 03
    §10a; refresh button and auto-refresh every 15 s while visible;
    empty, loading and error states; full-world reason.
-   [x] Private worlds keep the 6-character code; "Join with code" lives
    under the All tab.
-   [x] Retire the IndexedDB solo path from the UI (keep `LocalSession`
    for tests and the perf probe until M17 decides its fate).
-   [x] Tests: cap enforcement under concurrent joins; private world not
    listed; a guest's create is refused and the Create tab explains;
    My worlds shows checkpoint island and last played; two browsers join
    the same listed world (Playwright).
-   Status: done 2026-12-03; QA PASS in `docs/qa/M10.md`. As built:
    join with code is `POST /api/worlds/lookup` then `:id/join`; the
    JSON file store has the full directory; the cap counts online
    seats. M10-01 (grace-held seat) was closed in M11. Deferred: rate
    limit on join-with-code
    and cursor validation (M10-06, M17). Postgres paths are untested
    on the dev machine.
-   Acceptance: after sign-in a player sees other players' worlds, joins
    one with a free slot, creates their own with a cap, and a fifth
    player is refused with a clear message.

### M11 --- Checkpoints and rejoin

-   [x] `waystone` POI template placed by worldgen: at least two per
    island, one within 12 tiles of the dock; added to every template's
    `poiIds`.
-   [x] Checkpoint field on player state and save (`spawn` | `waystone`
    | `campfire` + entity id); `checkpoint:activate` command with range
    check; campfire placement sets the owner's checkpoint.
-   [x] Death respawn and join both resolve from the checkpoint; fallback
    to island spawn when the entity is missing.
-   [x] Leave world: menu action and grace-period expiry both park the
    player (existing parked-slot path) and free the slot; rejoin spawns
    at the checkpoint, not the saved position.
-   [x] Map shows the active checkpoint marker; toast on activation;
    waystone glow state for activated stones (per player).
-   [x] Tests: respawn at waystone; rejoin after server restart at
    checkpoint with identical inventory; slot freed on leave.
-   Status: done 2026-12-03; QA PASS in `docs/qa/M11.md` (round 3).
    As built: 2 waystones per island (3 from 128 tiles), activation by
    interact only, campfire checkpoint from the campfire panel, "online"
    means connected and a grace-held seat yields to a newcomer (closes
    M10-01), respawn and rejoin go to the checkpoint's island. Protocol
    5, save schema 2, generator 2. Open: party card overlaps touch
    buttons on small landscape phones and at larger UI or control
    scales (M11-10, minor, M17). Not tested: a world saved by the M10
    build, the live spawn fallback (nothing can destroy a checkpoint
    yet), Postgres.
-   Acceptance: a player activates a waystone on island 1, leaves, the
    server restarts, they rejoin and stand at that waystone with the
    same bag.

### M12 --- Satchel

-   [x] `satchels` and `satchel_transfers` tables; `GET /api/me`
    returns the satchel.
-   [x] `satchel:pack` (on Leave world) and `satchel:unpack` (at a
    checkpoint) commands with idempotency keys; packability rules from
    05 §18; the room commits the sim mutation, the transfer row and the
    satchel rows in one Postgres transaction.
-   [x] Recovery on load: reconcile the last transfer row against the
    saved inventory (04 §15).
-   [x] Leave-world dialog with inventory and 4 satchel slots; satchel
    panel at checkpoints; satchel shown in the directory header.
-   [x] Tests: pack then unpack in another world yields exactly one
    copy; replayed key is a no-op; crash between mutation and commit
    leaves no duplicate; bound items and kits refused.
-   Status: done 2026-12-03; QA PASS in `docs/qa/M12.md` (round 3):
    310 real SIGKILLs mid-transfer with item totals conserved. As
    built: a write-ahead transfer record with recovery replaces the
    single Postgres transaction (04 §15); whole stacks only; unpack
    near any waystone, own campfire or the island spawn; protocol 6,
    save schema 3. The acceptance line used `reinforced_axe` (there is
    no iron axe). Not tested: Postgres, a `bound` item end to end
    (none exists yet), a world save that keeps failing.
-   Acceptance: a player carries an iron axe and 3 stacks from world A
    into world B; world A's save no longer has them; running the
    transfer twice changes nothing.

### M13 --- Archipelago generation and the three new islands

Can start in parallel with M9. Content only; no boss AI yet.

-   [x] Island plan rolled from the seed (02 §19): count 3--5, Hearth
    first, final island Cinder or Frostglass, no repeats, rising threat;
    stored in the save and in `worlds.island_count`.
-   [x] Murkmire, Frostglass and Cinder templates become generatable:
    guaranteed nodes, enemy zones, POIs, biome sub-palette (03 §4), new
    ground and node SVGs.
-   [x] New resources and items: reed, bog iron, frost lichen, ice
    crystal, ember ore, obsidian, mushroom node (05 §9, §5).
-   [x] Hazards: poison pool, cold, heat vent, each with its counter
    recipe (tonic, warming stew, timing).
-   [x] Close the 1.0 open questions: reinforced pickaxe recipe, campfire
    iron ingot recipe (05 §4).
-   [x] `boss_lair` and `final_gate` POIs placed (empty arenas until
    M14); discoverable-cell totals in island metadata.
-   [x] Travel: final island dock hidden until two guardians are
    defeated (flag only until M14; default visible in tests).
-   [x] Tests: same seed gives the same plan; every plan satisfies 02
    §19 constraints; each template passes the generation validator.
-   Acceptance: `npm run island -- <seed>` renders every template; a
    world of 5 islands can be sailed end to end in a 1-player world.

### M14 --- Bosses

-   [x] Boss definition schema in `game-data` (04 §16) and the roster
    from 05 §13 with lore stubs; boss loot and relics from 05 §14.
-   [x] Boss AI in `game-core`: attack selection by range and cooldown,
    telegraph shapes (line, cone, ring, zone, pull), phases with
    stagger, summons, arena reset, 4-player health scaling.
-   [x] Guardian placement in lairs; relic on first kill per world;
    2-day respawn; defeated flags in the save.
-   [x] Roaming director in `stepWorld`: schedule rolled at creation,
    spawn when due and populated, world-wide `boss:announced`, despawn
    at dawn or death, keep-out radius around checkpoints.
-   [x] Final Gate: relic delivery interaction, open state, Warden arena
    and the three phases including guardian echoes.
-   [x] Client: boss bar with phase pips, telegraph rendering per shape,
    announcement toast and map marker, boss SVGs and phase costumes per
    03 §9a, boss music state.
-   [x] Tests: every attack is telegraphed ≥ 0.8 s; phase transitions at
    thresholds; arena reset; relic granted once; echo pool only contains
    defeated guardians; two clients see the same boss health.
-   Acceptance: a party defeats a guardian, receives a relic, is
    surprised by a roaming boss at night, delivers all relics, and
    defeats the Warden in a 3-island world.

### M15 --- Objectives and world completion

-   [ ] Shared discovery: `map:reveal` command validated against recent
    positions; server-merged bitset in the save; deltas to all members.
-   [ ] `objectives.ts` in `game-core` deriving the five objectives from
    world state; `objective:progress` and `world:completed` events;
    completion milestones (05 §16).
-   [ ] World status `open` → `aftermath` in `worlds`;
    `world_objectives` denormalised on save; directory rows show
    progress pills and the Aftermath countdown; joins refused during
    Aftermath.
-   [ ] Objectives panel (key O, touch button) and victory banner with
    the 10-minute countdown and nags at 5, 2 and 1 minutes; Leave
    dialog with satchel stays available throughout.
-   [ ] Final boss drop scatter: separate ground-item entities spread
    across the arena, claimable only by players in the boss's damage
    map, first pickup wins; `NOT_ELIGIBLE` rejection for others.
-   [ ] World destruction at zero (04 §16): `world:ended`, directory
    redirect on every client, transactional delete of save,
    memberships, objectives, presence and world row, tombstone row;
    timer resumes after restart; nothing packed for parked members.
-   [ ] Tests: 100% map on a seeded 3-island world starts the
    Aftermath; Warden kill starts it; no join during Aftermath; a
    player who never hit the boss cannot pick up its drops; two players
    racing for one stack yields exactly one owner; at zero the world is
    gone and a parked member's satchel is unchanged; a restart
    mid-Aftermath keeps the deadline; nothing world-related is written
    to the profile.
-   Acceptance: both completion routes work; a party collects the
    Warden's drops, packs satchels, is returned to the directory at
    zero, and the world no longer exists.

### M16 --- Wiki

Can run in parallel with M15 once the M14 schema exists.

-   [ ] `lore/*.ts` in `game-data` keyed by catalogue id: description,
    tips, trivia; test that every id has lore and vice versa.
-   [ ] Statically generated `/wiki` routes: section indexes and one
    page per boss, enemy, item, resource node, weapon/tool, armor and
    consumable, skill and character, structure and recipe, island and
    POI, objective and checkpoint.
-   [ ] Computed cross-links (04 §17); stat rendering shared with the
    in-game tooltip component.
-   [ ] Entry points: directory header, settings overlay, item tooltip
    "Open in wiki", boss bar; "seen" marker from the account's
    discovered ids (P1 if time is short).
-   [ ] Boundary test: wiki pages import only from `game-data`.
-   Acceptance: every catalogue id resolves to a page; the numbers on a
    boss page equal the numbers the sim uses.

### M17 --- Public-server hardening and co-op feel

-   [ ] Abuse controls: display-name filter, owner kick/ban, per-account
    world creation limits, idle-room eviction tuning.
-   [ ] Observability: structured logs, per-room tick-time and
    snapshot-size metrics, `/metrics`, client error reporting with
    protocol version and build id.
-   [ ] Load test: 10 worlds × 4 bots driving the command protocol with
    bosses active; publish tick budget results; fix misses.
-   [ ] Save compaction and backup job for Postgres; per-player rows if a
    save outgrows one document.
-   [ ] Orphaned satchel files of deleted guests (`satchels/<userId>.json`)
    are cleaned up; toolbar panels move focus into the panel on open.
-   [ ] Touch HUD at scale: the party card must clear the touch buttons
    on small landscape phones (667x375) and at UI scale 120--140% or
    control size 1.5x (M11-10).
-   [ ] Co-op feel (from the old backlog): input replay for prediction;
    `inventory:equip` command online; ping markers.
-   [ ] Decide and remove or keep `LocalSession` (offline mode).
-   Acceptance: a small public server with mixed guests and accounts
    runs for a week without manual intervention.

### M18 --- Characters II

Four new characters (02 §5, 05 §6, §11, 07 §7, art in 03 §7). Can run
in parallel with the account track; touches `game-data`, `game-core`,
`protocol` events and the client ability/HUD code only.

-   [ ] Schema: new passive, active and skill effect kinds listed in
    docs/assumptions.md ("New characters"); `maxHealth` and
    `hungerDrainMultiplier` on `CharacterDefinition`; catalogue version
    bump.
-   [ ] `game-core` rules, one module each and all server-side:
    -   damage-taken multiplier vs boss/elite (Bulwark) and ally damage
        reduction (Shield Wall);
    -   Brace: timed self reduction, pull/push/slow immunity, taunt that
        retargets enemies within radius (enemy AI gains a forced-target
        field with expiry);
    -   terrain move speed (Sea Legs) using the tile type under the
        player;
    -   Lantern Flare: discovery reveal plus timed enemy/boss markers
        event; Harbor Light marks POIs discovered;
    -   conditional melee multiplier keyed on target AI state (Hunter's
        Mark);
    -   Snare: line projectile, `root` status on enemies, slow on bosses,
        Trapper duration;
    -   hunger drain multiplier; drop reroll chance (Scavenger);
    -   Hearthkeeper regen while inside any campfire or Kindle light;
        hazard resistance multiplier;
    -   Kindle: temporary light entity that satisfies "campfire light"
        checks (mite deterrence, cold, Warm Meals) and expires;
    -   craft refund chance, applied after a successful craft; max
        health override.
-   [ ] Data: four `CharacterDefinition`s with kits and twelve skill
    nodes; lore entries for the wiki.
-   [ ] Client: four character cards in the directory join flow, idle
    and ability SVGs per 03 §7, ability animations (Brace stance, Flare
    lift, Snare throw, Kindle strike), status icons (root, taunt,
    braced), map markers for Flare, Kindle light rendering reusing the
    campfire glow.
-   [ ] Tests: each passive and active in isolation; Brace blocks a
    Marauder pull; Snare cannot root a boss; Kindle counts as campfire
    light for mites and cold; craft refund never creates a stack from
    nothing; balance check that no essential recipe or objective needs
    any character.
-   Acceptance: a four-player party of Bram, Tessa, Kael and Ysolde can
    complete a 3-island world; each ability has visible, readable
    feedback on desktop and touch.

### M19 --- Bosses II

Needs M14's boss schema and AI. Adds the roster expansion in 02 §20 and
05 §13.

-   [ ] Schema: `mechanics[]` on the boss definition with the kinds in
    docs/assumptions.md ("New mechanic kinds"); `affixes[]` catalogue;
    `guardianPool` per island template (A and B); `finalBossByTemplate`.
-   [ ] Generation: per island roll pool A or B; roll 3--4 roaming
    bosses of 7 with placement preconditions (camp POI for Revenants,
    shrine for Mirror Shade); final boss by final template; 30% affix
    roll per guardian. All from the world seed.
-   [ ] `game-core` mechanics, one each, with a test:
    -   `root` status and `push` attack shape;
    -   harvestable boss nodes (Oakmaw sap) that heal on a timer and are
        removed by a harvest command with an axe;
    -   split-and-merge (Choir) with per-wisplet health deduction;
    -   airborne flag with a landing window after a named attack
        (Harrow);
    -   strippable armour counter with recovery-window stripping and a
        damage-taken bonus at zero (Forgelord);
    -   item theft from the hotbar, carried stack shown in snapshots,
        returned on death, lost on despawn (Kite);
    -   shared health bar group with revive-unless-all-down (Revenants);
    -   node devouring with returned yields on death (Rootcrawler);
    -   player mirroring: copy weapon damage and a hostile echo of the
        nearest player's active (Mirror Shade);
    -   arena slow plus boss haste (Stilled Hour) and lance-splitting
        pillars (Sovereign).
-   [ ] Affix rules: Thorned, Hasty, Vampiric, Broodmother, Relentless,
    Shrouded; double drop roll; never below the 0.8 s telegraph floor.
-   [ ] Data and loot: ten boss definitions, twelve new items and their
    recipes (05 §14), lore for every entry.
-   [ ] Client: boss SVGs with phase costumes, new telegraph shape
    (push), airborne shadow, stolen-item badge, shared bar with three
    pips, mirror effect, affix badge on the boss bar and in the wiki.
-   [ ] Tests: same seed gives the same pools, roaming set and affixes;
    every new attack telegraphs ≥ 0.8 s even when Relentless or Hasty;
    the Kite's stolen stack exists in exactly one place; Revenants'
    revive window; Harrow is untargetable while airborne; two clients
    see the same mechanic state.
-   Acceptance: two worlds from different seeds field different
    guardians, roaming bosses and affixes; the Frostglass final ends in
    the Glass Sovereign and the Cinder final in the Ashen Warden; every
    new boss page in the wiki shows the mechanic it teaches.

### M20 --- Characters III and Paths

-   [ ] Schema: effect kinds for Nell, Garrick, Sunniva and Piet
    (`detect_range_multiplier`, `veil`, `armor_effectiveness`,
    `neutral_faction`, `companion`, `chain_damage`, `ring_stagger`,
    `max_hunger`, `structure_health_bonus`, `placement_speed`, `trap`)
    and the Path kinds in 05 §19; `PathDefinition`; `skill:choose_path`
    command; catalogue and protocol bumps.
-   [ ] `game-core`: Veil as an untargetable status honoured by enemy
    and boss target selection; companions as allied enemies (04 §18);
    Static chain; Thunderclap ring with non-boss stagger; traps as
    short-lived structures with a trigger; Path resolution for the
    active ability; respec at campfire.
-   [ ] Data: four characters, twelve skill nodes, twenty Paths with
    forty Path nodes, lore.
-   [ ] Client: character cards, Path picker in the Skills panel, hound
    and trap sprites, veil shader (desaturate + outline), ability
    animations, status icons.
-   [ ] Tests: Veil drops boss targeting and ends on attack; hound
    expires and never holds items; Thunderclap never staggers a boss;
    Path swap changes the active and refunds nothing else; every Path
    ability obeys the "no item from nothing" rule.
-   Acceptance: ten characters selectable, each with two Paths; a
    party of the four new characters completes a 3-island world.

### M21 --- Crafting ladder: resources, weapons, armor, consumables

Needs M13 (islands) and should land before M20 and M22.

-   [ ] Nodes from 05 §20 placed by worldgen per island with guaranteed
    minimums; fishing spots as non-depleting nodes with a per-spot
    cooldown; beehive smoke rule (campfire light or torch).
-   [ ] Items from 05 §20--21: resources, foods, ammo, 12 weapons, 4
    tools, 4 armors, 4 accessories, 7 consumables; recipes in
    `recipes.ts` following 05 §12 (tier 1 from starter resources).
-   [ ] Ranged combat: projectile entities (04 §18), ammo consumption,
    sling and bow attack commands, airborne-only-ranged rule for the
    Harrow; thrown consumables (smoke pot, firebomb).
-   [ ] Off-hand slot and blocking: hold-to-block command, frontal
    cone check, block cooldown; `inventory:equip` online (moved up from
    M17).
-   [ ] Reach weapons (1.5x range), fast weapons (attack speed), slow
    weapons (stagger non-boss), burning and slow on-hit statuses.
-   [ ] Stations: furnace, tanning rack, drying rack recipes and
    placement; charcoal and glass; hide as the boar drop replacing raw
    meat in the vest recipe.
-   [ ] Client: item icons (SVG) for every new item, projectile and
    block animations, ammo counter on the hotbar, station panels.
-   [ ] Tests: every tier-1 recipe craftable from Hearth Isle
    guaranteed nodes; ammo is consumed exactly once per shot; block
    reduces only frontal damage; fishing spot cooldown; no recipe
    without a reachable ingredient source (graph test over nodes, drops
    and recipes).
-   Acceptance: a player can go club → spear → iron sword → ember
    blade in one world without a boss drop, and a sling user can kill
    the Harrow.

### M22 --- Defence and refuge

Needs M21's stations and materials.

-   [ ] Structure health, damage from enemies in their path, cracks at
    50/25%, collapse to debris with 50% refund, repair interaction
    (04 §18).
-   [ ] Refuge Hut: door open/close command (members only), enemy
    pathing respects closed doors, lose-target rule, regen beside a lit
    campfire, halved hunger, builder checkpoint, 4-slot shelf.
-   [ ] Palisade, gate, spike barrier with the placement exclusion
    zones (lairs, docks, waystones, caches) and the 300 per island cap.
-   [ ] Signal Beacon: fuel, burn timer, world-wide `beacon:lit` event
    with marker on every member's map and island overview, light that
    satisfies campfire-light rules, spawn-at-beacon option in the join
    flow (M11).
-   [ ] Watchtower (reveal, ranged range bonus, boss alert) and cot
    (sleep vote to dawn, +20 hunger).
-   [ ] Players cannot damage structures; dismantle by builder or
    owner; Piet and Sapper interactions.
-   [ ] Client: hut interior rendering (roof fades when a player is
    inside), door and gate states, crack overlays, beacon pulse marker,
    structure health bars on hover, "Spawn at beacon" button.
-   [ ] Tests: a mite cannot path into a closed hut and drops its
    target after 5 s; a boss breaks a hut in 5 hits; beacon ping reaches
    a member on another island; a wall cannot seal a lair entrance;
    collapse refund is never more than half.
-   Acceptance: a player at 10 health closes a hut door beside a
    campfire, lights a beacon, and a teammate on another island sees
    the ping, joins at the beacon, and the two hold the position
    through a night.

### M23 --- Encounter calendar

Needs M14 (bosses) and M22 (spawns avoid huts and beacons).

-   [ ] Calendar data from 05 §23; scheduler in `stepWorld` (04 §18)
    with game-clock and real-clock entries; loaded-time accounting in
    the save; one pending High Tide max on load.
-   [ ] Island choice by player count; pool roll by
    `hash(seed, encounterId, day)`; keep-out radius around waystones,
    campfires, huts and burning beacons.
-   [ ] Blood Moon modifiers (double drops, double mite rate, two
    bosses); Guardian Return; Gate Watch no-reset window.
-   [ ] Events: `encounter:announced` with ETA, `encounter:started`,
    `encounter:ended`; "Next encounters" in the Objectives panel; next
    encounter in the directory row (`world_next_encounter`).
-   [ ] Wiki calendar tab and per-world "next seven nights" page.
-   [ ] Replace the M14 roaming director's rolled timers with the
    calendar (keep its spawn and despawn code).
-   [ ] Tests: 23:00 fires once per night and never before day 3;
    6-hour real timer ignores unloaded time; same seed and day give the
    same boss; no spawn inside a keep-out radius; Blood Moon doubles
    drops exactly once.
-   Acceptance: a world's players can read tonight's boss in the
    Objectives panel an in-game hour early, and the directory shows
    "Blood Moon in 12 min".

### M25 --- Gold

Needs M14 (bosses). Lands before M24, which spends it.

-   [ ] `users.gold` and `gold_ledger` with idempotency keys; account
    service credit and debit functions used by the room through the
    store interface (same pattern as the satchel).
-   [ ] Boss purse rolled on spawn from 05 §25 ranges with Blood Moon,
    affix and Guardian Return modifiers; `damageByPlayer` on boss
    entities, companion damage credited to the owner.
-   [ ] Split on death by damage share, floored, remainder to the top
    damager; one ledger row per recipient keyed by the boss entity id;
    `boss:purse_paid` event with the shares.
-   [ ] Client: gold counter on the HUD and directory header, share
    breakdown on the boss death banner, "Gold earned in this world" in
    the Leave dialog.
-   [ ] Tests: shares sum to the purse; a replayed death event pays
    nobody twice; a player who never hit the boss gets nothing; gold
    survives world destruction; balance never goes negative.
-   Acceptance: four players kill a guardian with 75/15/10/0% of the
    damage and receive 75/15/10/0% of its purse, shown on the banner
    and in the directory header.

### M24 --- Gems and the blacksmith

Needs M14 (boss drops), M21 (weapons and armor worth enhancing) and M25
(gold).

-   [ ] Schema: `ItemStack.enhance`, save migration defaulting to 0,
    no-merge rule across levels; `EnhanceBand` definitions; four gem
    items; `smithy` POI; `smith_found` milestone; catalogue, save and
    protocol bumps.
-   [ ] Drops: add gem rows to every boss drop table per 05 §24 (roaming,
    guardian, affixed guardian, Blood Moon modifier, final).
-   [ ] `game-core`: `enhancedStats` helper used by damage, reduction,
    harvest speed, block and durability; `smith:enhance` with band
    validation, gold charge through the account service, server roll
    on the live random stream with smith bonus and emerald bonus capped
    at 95%, gem consumed on failure with the level kept, ledgered
    result; `smith:repair` with a gold fee.
-   [ ] Smith roll at world creation (base fee log-uniform 1,000 to
    1,000,000; bonus 0 to +10) stored on `worlds`, shown in the
    directory row and on the map marker after discovery.
-   [ ] Worldgen: one smithy per world on a random island (any) with
    spacing and keep-out rules; island metadata carries it; map marker
    on discovery for every member.
-   [ ] Client: smith NPC sprite and forge props, Smithy panel with odds
    and fee preview and a result animation, "+n" badge and glow tiers on
    icons everywhere items render (inventory, hotbar, storage, satchel,
    cache, tooltip), appraisal tooltip.
-   [ ] Wiki: gem pages with expected gem counts per level; smithy page.
-   [ ] Tests: band rules (a ruby cannot attempt +3 or +7); success
    rates within tolerance over 10 000 seeded rolls at +0 and +10
    smiths, with and without an emerald, never above 95%; a failure
    never changes the level; crystal never fails; a retried command
    returns the same result and charges and consumes nothing twice; an
    attempt without enough gold is refused before any roll; enhanced
    items keep their level through satchel, death cache, storage, save
    migration and the Aftermath scramble; exactly one smithy per world
    on any island; two seeds give different smith prices.
-   Acceptance: a party takes a weapon from +0 to +6 with crystals and
    rubies at the smith, fails a +7 (losing only the diamond), succeeds
    one with an emerald at a +10 smith, and sees the correct level and
    gold balance everywhere the item and the counter appear.

### 3b. Deferred (unchanged from the 1.0 backlog)

-   Chunk streaming and weather (old M10); shelter, drying rack, fences.
-   Spectate and revive (old M11).
-   Authored sprite sheets, texture atlas build step, authored music,
    localisation (old M12).
-   PWA install, gamepad, analytics funnel (old M13). Cloud sync of solo
    saves is obsolete: every world is already on the server.
-   World lifetime (a world ends after one week or one month even if
    unfinished) with the same Aftermath flow.
-   Market: buy and sell items for gold between accounts.

### 3c. Waiting on Postgres

The dev machine has no Docker and no Postgres, so M9 and M10 were
verified on the JSON file store only. Do these once a Postgres is
available (local container or a hosted database); none of them blocks
a milestone until then, and every later milestone that adds a table
adds a line here.

-   [ ] Run the boot migrations `001`--`003` on an empty database, and
    again on a database that still holds the 1.0 `ashen_worlds` save
    table (the `003` guard must drop it once and be safe to rerun).
-   [ ] Run the skipped live test (`TEST_DATABASE_URL`) and the
    accounts, directory and save stores against the real database
    (`pg-store`, `pg-directory`, `@ashen/accounts` pg store).
-   [ ] Repeat the M9 and M10 acceptance lines and `npm run smoke` with
    `DATABASE_URL` set for both the web app and the game server:
    register, guest, upgrade, create, list, join, join with code, cap
    at hello under concurrent joins, presence and last played, restart
    and reload from `ashen_world_saves`.
-   [ ] Check row-level security and the Supabase compose file still
    start cleanly with the new tables.
-   [ ] M11: run `004_checkpoints.sql` (adds
    `ashen_world_members.checkpoint_island_id`, written only by the
    game server) and the `recordCheckpoints` update against a real
    database; repeat the M11 acceptance line with `DATABASE_URL` set.
-   [ ] M12: run `005_satchel.sql` and the Postgres satchel store
    (`pg-satchel.ts`, no test of any kind yet) against a real database;
    repeat the M12 acceptance line and a kill batch with the item-count
    check with `DATABASE_URL` set.
-   [ ] QA records the result in `docs/qa/postgres.md`; findings go
    through the usual fix round.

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
15. A client-sent userId or display name is ignored; only the ticket
    identifies a player.
16. A fifth join to a 4-cap world is refused on both the HTTP join and
    the WebSocket hello.
17. Rejoin after leave, grace expiry, or server restart spawns at the
    checkpoint with the same inventory.
18. A satchel stack exists in exactly one place after pack, unpack,
    replay and crash-recovery.
19. Same seed produces the same island plan, guardian roster and roaming
    schedule.
20. Every boss attack telegraphs for at least 0.8 s; a boss resets when
    its arena is empty; a relic is granted once per world.
21. Map discovery merges from two clients and persists; 100% or a
    Warden kill starts the Aftermath; at zero the world is destroyed and
    only satchels and gold remain.
22. Every catalogue id has a wiki page and a lore entry.
23. No character passive, active or skill creates an item, bypasses a
    server rule, or is required by any recipe or objective.
24. Brace, Snare, Flare and Kindle are validated server-side (range,
    cooldown, stamina) and are rejected while dead or busy.
25. Guardian pool, roaming set, final boss and affixes are identical for
    the same seed and differ across seeds.
26. Stolen, devoured and split-off health or items are conserved: the
    Kite's stack, the Rootcrawler's yields and the Choir's health never
    duplicate or vanish.
27. Every recipe has a reachable ingredient source in every island plan
    (graph test over nodes, drops and recipes).
28. Ammo and thrown consumables are consumed exactly once per use and
    projectiles are validated server-side.
29. A closed Refuge Hut drops ordinary enemy targeting; a boss can still
    break it; a beacon ping reaches every member regardless of island.
30. Calendar encounters fire at the documented game or real time, never
    on an island without players, never while unloaded, and never
    inside a keep-out radius.
31. Enhancement rolls happen only on the server, honour the band and
    rate table, and a retried attempt neither re-rolls nor consumes a
    second gem.
32. An enhanced item's level is preserved through every container and
    transfer, and stacks of different levels never merge.
33. Boss purse shares equal damage shares, sum to the purse, and are
    paid exactly once per boss death.
34. A guest can join any open world and can never create one.

## 6. Coding-agent prompt (M9, done; kept as the template for later milestones)

This prompt is for the orchestrator, which splits it into a backend and
a frontend brief per `docs/team.md` §4--§5 and sends the result to QA.

You are the lead gameplay engineer continuing ASHEN WILDS. Read all
files in this documentation pack before coding; version 2.0 of 01, 02,
04, 05 and this file, 07_WIKI.md and ADR 0005 are the source of truth
for the new direction. M0--M8 are implemented and `npm run check`
passes; do not rewrite them.

Implement M9 only: accounts and sign-in. First inspect the repository
(identity in `apps/web/src/lib/identity.ts`, the hello handshake in
`apps/game-server/src/server.ts` and `connection.ts`, ADR 0002), report
conflicts with 04 §13, then propose the smallest safe plan.

Requirements: - Server-issued identity only; the client never mints a
userId again. - Email + password and guest, with in-place upgrade. -
Signed short-lived ticket on `client:hello`; protocol version bump with
a migration note. - Tables via the existing boot migration runner; the
file store keeps tests runnable without Postgres. - Strict TypeScript
and tests for every acceptance line in §3 M9. - Keep game rules out of
React and Phaser.

At completion, provide: 1. Files created/changed. 2. Architecture
decisions. 3. Commands executed. 4. Tests and results. 5. Known
limitations. 6. Exact next tasks for M10.

Do not claim a feature works unless you ran or otherwise verified it.
