# 01 --- Product Requirements Document (PRD)

**Product:** ASHEN WILDS\
**Version:** 2.0\
**Status:** Direction update, 2026-11-30 (supersedes the 1.0 MVP baseline; M0--M8 of the baseline are implemented)

## 1. Executive summary

ASHEN WILDS is a responsive browser-based, 2D angled-top-down survival
adventure set across a mysterious archipelago. Players explore
procedurally assembled islands, reveal unknown terrain, gather
ingredients, craft tools and structures, fight hostile creatures,
develop character skills, and cooperate with up to three other players.

Version 2.0 changes the product shape from "host a private room for
friends" to **a server of persistent, shareable worlds**: players sign
in (or play as a guest), browse the worlds other players have created,
join one with a free slot or create their own, and work toward the same
world objectives: defeat the world's final boss, or reveal the whole
map. Each world is randomly generated with its own islands, bosses and
loot. Players keep a small satchel of items between worlds, and always
resume from their last checkpoint when they return.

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

-   **Entry:** on open, the player signs in with an account or continues
    as a guest. Guests get a server-issued temporary identity and can
    upgrade to an account later without losing progress.
-   **World directory:** after sign-in the player sees the list of
    worlds other players have created (public worlds), with name, owner,
    players online / max players, objective progress and status. The
    player can join any world with a free slot, or create a new one.
-   **Creating a world:** an account holder (not a guest) names it,
    sets the player cap (1--4) and visibility (public: listed; private:
    join by code only). The seed is random unless typed in.
-   **Persistent worlds:** a world lives on the server, keeps running
    while anyone is in it, and is saved when empty. It is not tied to a
    host's session; the creator is just the first member.
-   **Same objectives in every world:** every world is finished the same
    way: defeat the final boss, or reveal 100% of the map. Progress is
    shared by everyone in the world. When it is met, a 10-minute
    Aftermath lets everyone collect drops and pack the satchel; then
    the world is destroyed.
-   **No character level:** progress between worlds is the gear and gems
    in the satchel and the gold on the account.
-   **Random generation:** each world is an archipelago of 3--5 islands
    chosen from the island templates, with randomly selected guardian
    bosses, roaming boss events and loot. Geography is reproducible from
    the seed; boss and loot rolls are reproducible from the seed too.
-   **Checkpoints:** leaving and rejoining a world always puts the player
    at their last activated checkpoint with their inventory intact.
-   **Satchel:** when leaving a world a player may take up to 4 item
    stacks in an account-level satchel into another world. Everything
    else stays in that world's inventory for when they return.
-   **Wiki:** a built-in wiki documents bosses, enemies, items,
    resources, weapons and tools, skills, structures, islands and
    objectives, generated from the game data.
-   World consists of distinct islands, not one endless landmass.
    Players sail between discovered islands using a raft.

## 5. Core player loop

0.  Sign in or continue as guest; pick a world from the directory or
    create one; choose character and (optionally) unpack the satchel.
1.  Spawn at a safe starting shore (or the last checkpoint).
2.  Explore nearby terrain and reveal the map.
3.  Gather basic materials and food.
4.  Craft starter tools and a campfire.
5.  Survive the first night and defend against threats.
6.  Find a landmark, obtain a travel/crafting unlock, and prepare a
    boat.
7.  Travel to a second island for new materials and stronger threats.
8.  Improve tools, equipment, character skills, and camp.
9.  Find and defeat the island's guardian boss; claim its relic.
10. Repeat across islands until the final island opens; defeat the
    final boss, or push map discovery to 100%, to complete the world.
11. Leave with up to 4 items in the satchel and carry them into the
    next world.

## 6. Goals and non-goals

### Baseline MVP goals (1.0, implemented in M0--M8)

-   Deliver a fun 20--30 minute survival session.
-   Demonstrate island-based procedural generation and fog-of-war
    discovery.
-   Support 2-player co-op in a test environment, with architecture
    scaling to 4.
-   Make gathering, inventory, crafting, campfire, basic combat, death,
    and respawn work end-to-end.
-   Run acceptably on desktop and common mobile browsers.
-   Persist world changes and player progression.

### Direction 2.0 goals (M9--M17)

-   Accounts and guest sign-in; identity is issued by the server.
-   A public world directory where players create, browse and join
    persistent worlds with a player cap.
-   Checkpoint-based rejoin and a 4-slot cross-world satchel.
-   Worlds of 3--5 random islands with guardian bosses, roaming boss
    events, a final boss and random loot.
-   Shared world objectives and a completion state.
-   A built-in wiki generated from the game data.
-   Enough hardening (rate limits, moderation basics, metrics) to run a
    small public server.

### Non-goals (still out of scope)

-   MMO-scale worlds (hundreds of players in one world) or sharded
    regions; a world is at most 4 players.
-   PvP, trading economy, guilds, chat moderation beyond name filtering.
-   Large quest campaign, voiced narrative, complex NPC settlements.
-   Farming simulation, breeding, deep base-building, procedural
    dungeons.
-   Native mobile apps or controller certification.
-   Offline play. The IndexedDB solo mode from 1.0 is retired once the
    world directory supports 1-player private worlds (M10).

## 7. Functional requirements

### Accounts and sign-in

-   P0: On open, an unauthenticated visitor sees the sign-in screen and
    nothing else.
-   P0: Register and sign in with email and password; session persists
    across reloads; sign out.
-   P0: Continue as guest: the server issues a guest account and
    session; guests are labelled in lists and can join but not create
    worlds.
-   P0: A guest can upgrade to a full account (set email and password)
    and keep all world membership, satchel and progress.
-   P0: Display name and preferred character are stored on the account.
-   P1: OAuth providers; password reset by email.

### World directory

-   P0: List public worlds with name, owner, players online / cap,
    members, objective progress, status (open, full, aftermath), smith
    price once found, and created time; refresh without reload; open
    worlds with free slots first.
-   P0: Create a world (accounts only) with name, player cap 1--4,
    visibility (public or private) and optional seed. No delete; a
    fixed world lifetime is a later feature.
-   P0: Join a public world from the list when a slot is free; join a
    private world by its code.
-   P0: Membership is remembered: "My worlds" lists worlds the player has
    joined, with their checkpoint island and last played time.
-   P0: A world rejects joins beyond its cap and shows a clear reason.
-   P0: Show connected players and connection status in-world.
-   P0: Handle disconnect and reconnect gracefully.
-   P1: Owner can rename, change visibility, set the cap (never below
    current members), and kick or ban.
-   P1: Sorting and filters (open slots, friends, progress, newest).

### Checkpoints and rejoin

-   P0: Checkpoints are world objects: the starting shore, activated
    waystones (generated POIs) and the player's own campfires.
-   P0: Each player has one active checkpoint per world; activating a
    new one replaces it.
-   P0: Leaving (or disconnecting beyond the grace period) and rejoining
    spawns the player at their checkpoint with inventory, equipment and
    skills intact.
-   P0: Death respawns at the checkpoint (replaces the 1.0 camp respawn).

### Satchel (items between worlds)

-   P0: An account-level satchel with 4 slots.
-   P0: On leaving a world, the player may move up to 4 stacks from their
    inventory into the satchel; bound items and kits are excluded.
-   P0: In any world, satchel contents can be unpacked into inventory at
    a checkpoint; a stack moved out of the satchel frees the slot.
-   P0: Every transfer is server-validated and idempotent.
-   P1: Satchel visible in the world directory and the wiki.

### Bosses

-   P0: Each island has one guardian boss in a lair POI, chosen from the
    boss pool that fits the island's biome; defeating it drops a relic.
-   P0: Roaming bosses appear at random times and places as announced
    world events, and leave if not defeated.
-   P0: A final boss on the final island, gated by the relics of the
    other islands' guardians.
-   P0: Boss health bar, phase telegraphs and a world-wide announcement
    on spawn and defeat.
-   P1: Boss variants (elite affixes) rolled per world.

### Defence and refuge

-   P0: Structures have health; enemies damage structures in their
    path; repair by interaction; collapse refunds half.
-   P0: Refuge Hut: closable door, enemies lose target, regen beside a
    campfire, checkpoint and shelf.
-   P0: Palisade, gate and spike barrier.
-   P0: Signal Beacon: world-wide ping and map marker, light, and
    spawn-at-beacon for joining members.
-   P1: Watchtower, cot, and the three crafting stations.
-   P0: Players cannot damage structures; builder and owner can
    dismantle.

### Encounter calendar

-   P0: Fixed world calendar: nightly hunt at 23:00 game time, high
    tide every 6 real hours of loaded time, blood moon every seventh
    night, guardian return after 2 days, plus the day-cycle encounters
    in 05 §23.
-   P0: Announcement with countdown, map marker, "Next encounters" in
    the Objectives panel, next encounter shown in the directory row.
-   P0: Encounters fire only on islands with players; unloaded worlds
    never accumulate overdue events.
-   P1: Wiki calendar tab listing a world's next seven nights.

### Gems and enhancement

-   P0: Four gems drop from bosses only: crystal (+1 to +3, always
    succeeds), ruby (+4 to +6 at 80/60/40%), diamond (+7 to +9 at
    20/10/5%), emerald (+10 points on one attempt). A failed attempt
    loses the gem and nothing else; no level cap by item tier.
-   P0: One blacksmith NPC per world at a random island; enhances,
    repairs and appraises; server rolls every attempt. Each world rolls
    the smith's gold price and success bonus (0 to +10 points).

### Gold

-   P0: Account-level gold earned only from boss kills, split by damage
    share; random purse per boss.
-   P0: Spent on smith fees and repairs; shown on HUD, directory, boss
    banner, smithy panel.
-   P1: Market for buying and selling with gold.
-   P0: Enhancement level is stored on the item instance and survives
    satchel, cache and storage.
-   P1: Blacksmith dialogue pool and appraisal history.

### World objectives and completion

-   P0: Every world carries the same objective list: Defeat the final
    boss; Reveal 100% of the map; plus tracked sub-objectives (guardians
    defeated, islands reached).
-   P0: Map discovery is shared across the world and persisted; the map
    percentage counts discoverable land cells on all islands.
-   P0: When either primary objective is met the world enters a
    10-minute Aftermath (collect drops, pack the satchel, no new joins),
    then every member is returned to the directory and the world is
    destroyed. Final boss drops scatter and are free for all among the
    players who damaged the boss; offline members get nothing.
-   P0: Objective panel in-game and progress in the directory.
-   P0: No completion reward beyond the satchel and gold; nothing is
    recorded on the profile.

### Wiki

-   P0: In-app wiki pages for bosses, enemies, items, resources, weapons
    and tools, skills and characters, structures, islands, POIs and
    objectives, generated from the game data catalogue plus authored
    lore text.
-   P0: Reachable from the directory and from in-game panels (item
    tooltip, boss bar).
-   P1: Search, and "discovered" badges per account.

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

-   P0: Three enemy archetypes with distinct telegraphed attacks
    (implemented).
-   P0: Enemy detection, chase, attack, cooldown, hit reaction,
    retreat/leash, and drops (implemented).
-   P0: Server validates damage, cooldowns, and enemy state in
    multiplayer (implemented).
-   P0: Multi-phase bosses with several attacks, summons and arenas (see
    Bosses above).
-   P1: Elite variants and status effects.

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
    equipment, skills, and checkpoint.
-   P0: Save boss state (alive, defeated, relic claimed), roaming event
    schedule, objective progress and world status.
-   P0: Account data: credentials, display name, character, satchel,
    world memberships.
-   P0: Autosave at safe checkpoints and on important mutations.
-   P0: Prevent duplicate item grants on reconnect/retry and on satchel
    transfers.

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

## 9. Content targets

Baseline (1.0, shipped): 2 characters, 2 island archetypes, 14 items,
15 recipes, 3 enemies, 5 POI templates, 4 structures, 2 tool tiers.

Direction 2.0 targets:

-   5 island archetypes, all generatable (Hearth, Greenveil, Murkmire,
    Frostglass, Cinder), 3--5 islands per world.
-   Characters: 6 (Rowan, Mira, plus Bram, Tessa, Kael, Ysolde), each
    with a unique passive, active, weakness and three skills.
-   Bosses: 19. Guardians in pools of two per biome (10), 7 roaming, 2
    final bosses chosen by the final island; 6 guardian affixes.
-   Characters wave 3: 10 characters total, each with two Paths
    (ability variants) for 20 builds.
-   Collecting: 20 resource nodes (8 today), about 45 raw and
    intermediate items, fishing and beekeeping.
-   Arsenal: 12 crafted weapons including ranged and shields, 4 tools,
    8 armor and accessory pieces, 7 consumables, on top of the boss
    drops.
-   Defence: 10 structures with health, including the Refuge Hut
    hideout and the Signal Beacon.
-   Encounter calendar: 8 scheduled encounter types.
-   Enhancement: 4 gems, 9 levels, 1 blacksmith NPC per world with a
    rolled price and bonus; gold purses on 19 bosses.
-   New POIs: waystone (checkpoint), boss lair, final gate.
-   Boss drops: 5 relics, 6--8 boss-only items, 2 boss weapons.
-   Tier-2 pickaxe, iron ingot recipe, mushroom node (closes the 1.0
    open questions).
-   Objective list of 2 primary and 3 tracked sub-objectives.
-   Wiki covering every catalogue entry.

## 10. Success criteria

The baseline criteria still apply: a new player understands movement
without instructions; two players share one authoritative world; a
player can survive a night and reach a second island; reconnect never
duplicates items; 80% of playtesters craft a tool and campfire unaided;
mobile controls never overlap panels.

Direction 2.0 is successful when:

-   A visitor can sign in or continue as guest, see other players'
    worlds and be playing inside one in under a minute.
-   A player who leaves a world and comes back the next day stands at
    their checkpoint with the same inventory.
-   A player can carry 4 items from one world into another and the items
    exist in exactly one place at any moment.
-   A party can find and defeat every guardian, open the final island,
    and defeat the final boss; the world then runs its Aftermath, the
    party leaves with packed satchels and gold, and the world is gone
    from the directory.
-   A world can also be completed by map discovery alone.
-   Every boss, item, resource, weapon and skill in the catalogue has a
    wiki page, and the wiki never disagrees with in-game numbers.
-   Ten public worlds with mixed membership run on one server without
    tick-budget misses.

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

  Public worlds attract griefers      Player cap, owner kick/ban, name
                                      filter, rate limits, no PvP, no
                                      structure damage by players

  Satchel item duplication across     Single transactional transfer
  worlds                              owned by the account service;
                                      idempotency keys; audit log

  Boss content balloons scope         Shared boss schema with composable
                                      attack patterns; ship guardians
                                      first, roaming second, final last

  Objectives feel arbitrary           Objective panel from the first
                                      minute; progress shown in the
                                      directory; relics make guardian
                                      kills legible
  -----------------------------------------------------------------------

## 12. Monetization and ethical design

MVP should be free of monetization complexity. If monetization is later
introduced, prefer a transparent purchase or cosmetic model. Do not sell
survival power, resource advantages, or paid revives that undermine
co-op fairness. No loot boxes.
