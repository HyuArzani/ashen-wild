# 01 --- Product Requirements Document (PRD)

**Product:** ASHEN WILDS\
**Version:** 1.0\
**Status:** Approved concept baseline

## 1. Executive summary

ASHEN WILDS is a responsive browser-based, 2D angled-top-down survival
adventure set across a mysterious archipelago. Players explore
procedurally assembled islands, reveal unknown terrain, gather
ingredients, craft tools and structures, fight hostile creatures,
develop character skills, and cooperate with up to three friends.

The game takes inspiration from the broad survival-crafting genre:
exploration, preparation, environmental pressure, discovery, and
emergent stories. It must establish its own setting, characters, visual
identity, creatures, terminology, and progression.

## 2. Vision and pillars

**Vision:** Make every voyage into the Ashen Wilds feel like a small
expedition with discoveries, risks, teamwork, and a reason to return.

### Design pillars

1.  **Explore to understand:** the map is initially unknown; players
    reveal islands by travelling through them.
2.  **Prepare to survive:** tools, food, shelter, and equipment
    meaningfully affect expedition success.
3.  **Cooperate naturally:** each character contributes a useful
    specialty without mandatory class roles.
4.  **Discover through play:** recipes, landmarks, rare materials, and
    enemy behaviors reward curiosity.
5.  **Readable action:** combat is responsive, telegraphed, and fair on
    both mouse/keyboard and touch.
6.  **A cohesive illustrated world:** all environments, characters, UI,
    and items share one vector-art language.

## 3. Target audience and platform

-   Players who enjoy survival crafting, exploration, action combat, and
    co-op sessions.
-   Primary audience: casual-to-midcore PC browser players; secondary
    audience: tablet and mobile browser players.
-   Browser-first; no installation required.
-   Desktop: keyboard/mouse.
-   Mobile/tablet: touch movement and contextual action controls.
-   Initial supported browsers: current Chrome, Edge, Firefox, and
    Safari. Validate iOS Safari and Android Chrome separately.

## 4. Product format

-   Session-based co-op worlds, 2--4 players per world.
-   A host creates a world and invites friends using a short join
    code/link.
-   World consists of distinct islands, not one endless landmass.
-   Players can sail between discovered/accessible islands using a boat
    or raft.
-   Each world has a seed; generated geography is reproducible.
-   World state persists between sessions.
-   Initial MVP should support a small number of islands and one
    complete gameplay loop, not a huge content catalogue.

## 5. Core player loop

1.  Spawn at a safe starting shore.
2.  Explore nearby terrain and reveal the map.
3.  Gather basic materials and food.
4.  Craft starter tools and a campfire.
5.  Survive the first night and defend against threats.
6.  Find a landmark, obtain a travel/crafting unlock, and prepare a
    boat.
7.  Travel to a second island for new materials and stronger threats.
8.  Improve tools, equipment, character skills, and camp.
9.  Repeat with increasing discovery and challenge.

## 6. Goals and non-goals

### MVP goals

-   Deliver a fun 20--30 minute survival session.
-   Demonstrate island-based procedural generation and fog-of-war
    discovery.
-   Support 2-player co-op in a test environment, with architecture
    scaling to 4.
-   Make gathering, inventory, crafting, campfire, basic combat, death,
    and respawn work end-to-end.
-   Run acceptably on desktop and common mobile browsers.
-   Persist world changes and player progression.

### MVP non-goals

-   MMO-scale shared worlds or public servers.
-   PvP, trading economy, guilds, chat moderation systems.
-   Large quest campaign, voiced narrative, complex NPC settlements.
-   Farming simulation, breeding, deep base-building, procedural
    dungeons.
-   Hundreds of items, dozens of biomes, or endgame raid content.
-   Native mobile apps or controller certification.

## 7. Functional requirements

### Accounts, lobbies, and sessions

-   P0: Create a private co-op world and generate a unique join code.
-   P0: Join a world through a code/link.
-   P0: Show connected players and connection status.
-   P0: Handle disconnect and reconnect gracefully.
-   P1: Host controls world start, pause policy, and invite management.
-   P1: Optional guest play with temporary identity; account linking can
    follow later.

### World and exploration

-   P0: Generate a deterministic archipelago from a seed.
-   P0: Include a safe starter island and at least one
    resource/biome-variant island.
-   P0: Reveal map cells/chunks as players explore.
-   P0: Distinguish unexplored, discovered, and currently visible areas.
-   P0: Persist discovered map and world modifications.
-   P1: Add more island archetypes, landmarks, weather, and rare sites.

### Player and controls

-   P0: Move in eight directions with normalized diagonal speed.
-   P0: Interact with nearby objects.
-   P0: Gather resources with correct tools or character bonuses.
-   P0: Attack, dodge, take damage, and use a quick item.
-   P0: Responsive touch controls with adjustable UI scale.
-   P1: Remappable desktop keys and accessibility options.

### Survival and crafting

-   P0: Health and hunger.
-   P0: Day/night cycle and night visibility/threat changes.
-   P0: Inventory with stack limits.
-   P0: Data-driven recipes and craftable workbench/campfire.
-   P0: Food restores hunger; selected foods can restore health.
-   P1: Temperature, status effects, and additional survival pressures.

### Combat and enemies

-   P0: Three enemy archetypes with distinct telegraphed attacks.
-   P0: Enemy detection, chase, attack, cooldown, hit reaction,
    retreat/leash, and drops.
-   P0: Server validates damage, cooldowns, and enemy state in
    multiplayer.
-   P1: Elite variants, boss encounters, status effects.

### Characters and progression

-   P0: Two playable characters with one passive and one active ability
    each.
-   P0: Character-specific starting kit or recipe modifier.
-   P0: Skill points earned through milestones/experience.
-   P0: Small skill tree with meaningful choices.
-   P0: Tool/equipment tiers unlocked through ingredients and
    workstations.
-   P1: Expand roster and skill branches.

### Death and respawn

-   P0: At zero health, enter downed/death state and respawn at a valid
    camp/spawn point.
-   P0: Apply limited penalty, such as dropping a recoverable portion of
    carried materials.
-   P0: Keep character unlocks and skill progression.
-   P0: Provide a recovery marker and clear feedback.
-   P1: Team revive interaction as an optional enhancement.

### Save and persistence

-   P0: Save seed, world clock, island state, resource depletion, built
    structures, opened containers, map discovery, player inventory,
    equipment, skills, and respawn point.
-   P0: Autosave at safe checkpoints and on important mutations.
-   P0: Prevent duplicate item grants on reconnect/retry.

## 8. Quality requirements

-   Target 60 FPS on mid-range desktop; mobile target 30--60 FPS
    depending on device.
-   Keep initial asset and code payloads small; lazy-load island assets
    where possible.
-   Use chunk activation and entity limits to control simulation cost.
-   Network state must be authoritative on the server.
-   Support reconnect without duplicating inventory or world mutations.
-   Avoid flashing effects and provide reduced-screen-shake option.
-   Touch targets should be comfortably sized; UI must adapt to portrait
    and landscape.
-   Never rely on color alone to communicate critical state.
-   Provide clear loading, reconnecting, error, and save feedback.

## 9. MVP content targets

-   2 playable characters.
-   2 island archetypes / biome themes.
-   10--14 resource/item types.
-   15--20 recipes.
-   3 enemy archetypes.
-   3--5 landmark/POI templates.
-   3 structures: campfire, workbench, storage.
-   2 tool tiers plus a starter weapon.
-   1 complete voyage/unlock loop.

## 10. Success criteria

The MVP is successful when: - A new player can start a world and
understand movement/interactions without external instructions. - Two
players can join, see one another, gather, fight, and craft in the same
world. - Both clients agree on player health, inventory mutations, enemy
state, world changes, and map discovery. - A player can survive at least
one night and reach a second island. - A player can disconnect,
reconnect, and continue without item duplication or lost world
changes. - At least 80% of playtesters can craft a basic tool and
campfire without developer assistance. - Mobile users can move,
interact, attack, and navigate inventory without overlapping controls.

## 11. Risks and mitigations

  -----------------------------------------------------------------------
  Risk                                Mitigation
  ----------------------------------- -----------------------------------
  Multiplayer complexity              Server-authoritative architecture
                                      and early two-client prototype

  Procedural maps feel incoherent     Use authored island templates and
                                      placement constraints

  Touch controls feel poor            Prototype mobile controls in M1,
                                      not at the end

  Vector asset workload               Define reusable modular asset kit
                                      and strict style guide

  Scope expansion                     Lock MVP content and defer P1/P2
                                      features

  Save corruption/duplication         Versioned saves, transactions,
                                      idempotent commands

  Performance on phones               Chunk activation, atlas packing,
                                      entity budgets
  -----------------------------------------------------------------------

## 12. Monetization and ethical design

MVP should be free of monetization complexity. If monetization is later
introduced, prefer a transparent purchase or cosmetic model. Do not sell
survival power, resource advantages, or paid revives that undermine
co-op fairness. No loot boxes.
