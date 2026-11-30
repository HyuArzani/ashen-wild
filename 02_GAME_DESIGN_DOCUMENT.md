# 02 --- Game Design Document (GDD)

**Version:** 2.0 (direction update 2026-11-30). Sections 1--15 are the
implemented baseline with inline amendments; sections 16--22 define the
new direction: accounts, world directory, checkpoints, satchel, bosses,
objectives and the wiki.

## 1. High concept

ASHEN WILDS is a cooperative survival expedition across a chain of
strange islands formed around a dormant, ancient force called the Ashen
Heart. The players are castaways who learn to survive, craft, travel,
and uncover the archipelago's secrets.

Each **world** is one such archipelago, created by a player and open to
others. Every world asks the same thing of its castaways: find the
guardians that keep the Ashen Heart dormant, take their relics, reach
the final island and defeat the Ashen Warden, or chart the whole
archipelago. Castaways move between worlds carrying only a small
satchel, and every return to a world starts at the last waystone they
touched.

**Tone:** mysterious, adventurous, slightly eerie, warm at camp,
dangerous beyond the light. Avoid grim horror; the world should remain
inviting and readable.

## 2. Core loop and session rhythm

### Minute-to-minute

Move → observe → interact → gather/fight → manage inventory → decide
whether to continue or return to camp.

### Day cycle

-   Dawn: visibility improves; players plan and explore.
-   Day: primary gathering, travel, discovery, and combat window.
-   Dusk: warning phase; return, light fires, cook, prepare.
-   Night: lower visibility and increased danger; camp defense and short
    expeditions.

Initial tuning: one full in-game day approximately 18 real minutes (12
day / 6 night). Make the value configurable for testing.

## 3. World structure: the archipelago

Worlds are composed of islands separated by water. Each island is a
bounded playable landmass with a shoreline, interior, resource zones,
and possible landmarks.

### Island classes

-   **Hearth Isle:** safe-ish starter island with basic wood, stone,
    berries, and a guaranteed camp site.
-   **Greenveil Isle:** dense woodland, common wildlife, herbs, and a
    ruin.
-   **Murkmire Isle:** swamp vegetation, poison hazards, and ambush
    creatures.
-   **Frostglass Isle:** cold exposure, rare ore, and frozen enemies.
-   **Cinder Isle:** volcanic terrain, heat hazards, and high-tier
    minerals.

Baseline 1.0 shipped Hearth Isle and Greenveil Isle. Direction 2.0
makes all five generatable: a world is 3--5 islands rolled from the
seed (see §19), always starting on Hearth Isle and always ending on a
**final island** (Cinder or Frostglass) that holds the final gate.

### Travel

-   Boat/raft is a craftable world object.
-   Travel begins at a shoreline interaction point.
-   For MVP, sailing can be represented as a short transition/loading
    scene between islands; later add navigable water.
-   Island destinations are discovered through exploration, map clues,
    or landmarks.
-   Co-op party travels together; host/server validates travel and
    destination.

### Procedural generation

Use a world seed to select island templates, dimensions, biome patches,
landmark slots, and resource distributions. Generate using deterministic
random streams per island and subsystem. Never let unrelated generation
changes alter every subsequent random result.

Generation constraints: - Starter island always contains a safe spawn,
basic wood, stone, food, and a buildable camp area. - No POI may spawn
inside impassable terrain. - Resource density must allow at least two
players to craft essential starter recipes. - Enemy spawn zones must not
overlap the initial spawn protection radius. - Every required
progression material must have at least one reachable source. - Island
shoreline must have enough valid docking points.

## 4. Exploration and map

Map has three states: 1. Unexplored: hidden. 2. Discovered: terrain and
landmarks known; dynamic creatures/resources are not shown. 3. Visible:
currently within vision radius; live entities may be displayed.

Use grid/cell discovery for the map, independent of chunk streaming.
Exploration is **shared by the whole world** and persisted: every member
sees what any member has revealed, online or not. The world's map
percentage (objective, §21) counts discoverable land cells across all
islands of the world, including islands not yet reached.

Landmarks should be visually distinct and marked after discovery. Map UI
supports island overview, player position, camp marker, recovery marker,
and discovered POIs.

## 5. Player characters

Characters are gameplay archetypes, not hard-locked MMO classes. Every
character can gather, craft, fight, and survive.

### Rowan --- Trail Forager

-   Passive: gather common wood 15% faster.
-   Active: **Quick Harvest** --- briefly increases gathering speed and
    grants a small bonus yield on the next successful harvest; cooldown
    45 seconds.
-   Weakness: no combat bonus.
-   Starting kit: basic hand tool and small food supply.

### Mira --- Field Medic

-   Passive: crafted basic healing items restore 15% more health.
-   Active: **Herbal Ward** --- creates a short-lived healing field for
    nearby allies; cooldown 60 seconds.
-   Weakness: lower base melee damage (suggested -5%).
-   Starting kit: herb bundle and basic food.

### Bram --- Stone Warden (2.0)

-   Passive: **Bulwark** --- takes 10% less damage from boss and elite
    attacks.
-   Active: **Brace** --- for 4 seconds takes 50% less damage, cannot be
    pulled, pushed or slowed, and every enemy within 160 units switches
    its target to Bram; cooldown 40 seconds.
-   Weakness: gathers 10% slower.
-   Starting kit: wooden club and 4 stone.
-   Role in a party: the one who stands in the arena entrance while the
    others handle sap nodes, wisplets or armour plates.

### Tessa --- Tidecaller (2.0)

-   Passive: **Sea Legs** --- moves 25% faster on sand and shallow
    water.
-   Active: **Lantern Flare** --- reveals the map within 8 cells and
    marks every enemy and boss in that radius on the map for 10
    seconds; cooldown 50 seconds.
-   Weakness: -5% melee damage.
-   Starting kit: boat repair kit and 4 berries.
-   Role in a party: the explorer; the fastest route to the Chart the
    archipelago objective and to finding roaming bosses.

### Kael --- Ash Hunter (2.0)

-   Passive: **Hunter's Mark** --- +10% melee damage against enemies
    that are telegraphing or recovering (the punish windows).
-   Active: **Snare** --- throws a rope snare 200 units in a line; the
    first enemy hit is rooted for 3 seconds, a boss is slowed 40% for 3
    seconds instead; cooldown 35 seconds.
-   Weakness: hunger drains 15% faster.
-   Starting kit: wooden club and 2 rope.
-   Role in a party: the boss fighter; Snare opens the Harrow's landing
    window and stops a Marauder's pull.

### Ysolde --- Emberwright (2.0)

-   Passive: **Hearthkeeper** --- regenerates 1 health per second while
    standing in campfire light; cold and heat hazards affect her at
    half strength.
-   Active: **Kindle** --- drops a temporary ember at her feet: a
    120-unit light that counts as campfire light (warmth, mite
    deterrence, Hearthkeeper regen) for 20 seconds, no fuel, no cooking;
    cooldown 60 seconds.
-   Weakness: maximum health 90.
-   Starting kit: campfire kit and 2 raw meat.
-   Role in a party: the camp maker; a safe pocket of light inside a
    Frostglass or Cinder arena.

### Nell --- Shadewalker (2.0, wave 3)

-   Passive: **Soft Step** --- enemies detect her at 60% of their normal
    range.
-   Active: **Veil** --- for 5 seconds enemies and bosses lose her as a
    target and cannot acquire her; attacking or harvesting ends it
    early; cooldown 45 seconds.
-   Weakness: armor is 25% less effective on her.
-   Starting kit: field knife and 3 mushroom.
-   Role in a party: scout and reviver; walks past a boss to reach a
    downed teammate's cache or a sap node.

### Garrick --- Beastbinder (2.0, wave 3)

-   Passive: **Kinship** --- boars are neutral to him until he attacks
    them.
-   Active: **Call Hound** --- summons a hound companion for 30 seconds
    that attacks his target and draws enemies within 120 units onto
    itself; cooldown 90 seconds.
-   Weakness: -5% melee damage.
-   Starting kit: 2 raw meat and 1 rope.
-   Role in a party: a second body in solo play; a decoy in boss arenas.

### Sunniva --- Stormcaller (2.0, wave 3)

-   Passive: **Static** --- 10% of melee hits chain 6 damage to the
    nearest other enemy within 96 units.
-   Active: **Thunderclap** --- a ring of radius 2.5 tiles around her:
    18 damage and a 1 second stagger to ordinary enemies, damage only
    to bosses; cooldown 40 seconds.
-   Weakness: maximum hunger 80.
-   Starting kit: sling and 10 stone.
-   Role in a party: ranged and crowd control; the first character
    built around the ranged weapons in 05 §21.

### Piet --- Tinker (2.0, wave 3)

-   Passive: **Handy** --- structures he places have 25% more health
    and he places them twice as fast.
-   Active: **Spike Trap** --- places a trap at his feet that lasts 60
    seconds; the first enemy to step on it is rooted 2 seconds and takes
    12 damage; cooldown 45 seconds.
-   Weakness: -10% melee damage.
-   Starting kit: 4 branch, 2 flint, 1 rope.
-   Role in a party: the builder of the defensive structures in §23.

### Paths (ability variants, 2.0)

After spending 3 skill points, every character chooses one of two
**Paths**. A Path replaces the active ability with a variant and opens
two Path-only skill nodes. Paths are the "variant" layer: ten characters
become twenty builds without new art beyond an icon and an ability
effect. Respec at a campfire resets the Path for 1 skill point.

  Character   Path A (active becomes)                       Path B (active becomes)
  ----------- --------------------------------------------- ---------------------------------------------
  Rowan       Lumberjack: **Fell** --- harvest a whole tree Scout: **Sprint** --- +40% move speed 6 s,
              in one 2 s action (45 s)                      no stamina cost for dodges (45 s)
  Mira        Surgeon: **Mend** --- instantly heal one ally Alchemist: **Bitter Cloud** --- 6 s zone that
              30 health at touch range (40 s)               poisons enemies 4/s and heals allies 2/s (60 s)
  Bram        Bastion: **Brace** also reflects 20% damage   Vanguard: **Shield Charge** --- 3-tile dash
              to attackers                                  that knocks ordinary enemies back (35 s)
  Tessa       Navigator: **Flare** also shows the final     Beachmaster: **Undertow** --- pulls enemies
              dock and boss lairs on the island             on shoreline tiles 3 tiles toward the sea (50 s)
  Kael        Trapper: **Snare** holds two targets          Marksman: thrown weapons +30% damage; **Snare**
                                                            becomes a 300-unit shot
  Ysolde      Hearthmother: **Kindle** cooks (one meal      Pyre: **Kindle** becomes a 6 s burning ring,
              per ember)                                    8/s to enemies (60 s)
  Nell        Ghost: **Veil** 8 s and the first hit after   Cutpurse: **Veil** 4 s; harvesting while
              it deals +50%                                 veiled is instant
  Garrick     Packmaster: two hounds, 20 s each             Warden: hound lasts 60 s and can be told to
                                                            guard a structure
  Sunniva     Tempest: **Thunderclap** radius 4 tiles       Conduit: Static chains on every hit, 3 damage
  Piet        Engineer: trap has 3 charges                  Sapper: **Demolish** --- repairs or dismantles
                                                            a structure instantly (30 s)

Character balance rule: no essential task should require a specific
character. Bonuses should be useful, not mandatory. The 2.0
characters follow the same shape as Rowan and Mira: one passive, one
active with a cooldown, one weakness, a starting kit and three skill
nodes (05 §6, §11). Their effects need new effect kinds in the data
schema (docs/assumptions.md lists them).

## 6. Attributes and survival

### MVP attributes

-   Health: damage/death.
-   Hunger: decreases over time; at zero, apply gradual health loss
    after a grace period.
-   Stamina: consumed by dodge and selected abilities; regenerates
    quickly outside actions.
-   Temperature: deferred to later milestone unless required by an
    island hazard.
-   Sanity: not in MVP; avoid adding a second hidden punishment meter
    before core survival is proven.

Suggested initial values: - Health: 100. - Hunger: 100. - Stamina:
100. - Hunger drain: 1 point per 90 seconds (tune in playtest). - Dodge
cost: 25 stamina. - Basic enemy hit: 10--18 damage based on enemy.

Food restores hunger. Some cooked meals also restore health or provide a
short buff. Hunger should create preparation pressure, not constant
micromanagement.

## 7. Gathering and interaction

Interaction uses proximity plus a clear target highlight. On desktop,
press E or click a contextual prompt. On touch, show a contextual action
button when in range.

Harvest flow: 1. Player approaches resource. 2. Client highlights valid
target and previews required tool. 3. Player issues interact/harvest
command. 4. Server validates distance, tool, cooldown, resource
availability, and inventory capacity. 5. Server grants items and updates
resource state. 6. All clients receive the confirmed state.

Resources have health/durability or harvest count. When depleted, they
enter a regrowth/respawn timer or remain depleted, depending on resource
type.

## 8. Inventory and equipment

-   Grid or slot-based inventory with clear item stacks.
-   Each item has stack size, category, icon, weight optional (weight
    disabled in MVP).
-   Hotbar contains 5 quick slots on desktop; mobile uses compact action
    slots.
-   Equipment slots: main hand, off-hand, body, accessory (MVP can
    implement main hand/body only).
-   Item transfers and crafting are server-authoritative.
-   Full inventory must never silently delete gathered items; show a
    clear rejection or drop behavior.

## 9. Crafting and structures

Recipes are data-driven. A recipe defines ingredients, output, crafting
station, unlock condition, and craft time.

Crafting categories: - Survival: campfire, basic food. - Tools: axe,
pickaxe, harvesting knife. - Combat: simple club, bow (bow can be
deferred). - Building: storage, workbench, basic shelter. - Equipment:
basic armor and backpack upgrade.

MVP stations: - Hand crafting: starter items. - Campfire: cooked food. -
Workbench: tools, storage, raft/boat components.

Structure placement: - Ghost preview shows valid/invalid placement. -
Server checks collision, distance, terrain, material cost, and ownership
policy. - Structures persist and are visible to all party members. - MVP
building uses fixed footprints and rotation in 90-degree increments.

## 10. Combat

Combat is real-time action combat with readable hitboxes and telegraphs.

Player actions: - Move. - Basic attack with equipped weapon. - Dodge
with short invulnerability window only if tuning supports it. - Active
character ability. - Use quick-slot consumable.

Combat principles: - Telegraph attacks before impact. - Avoid
unavoidable damage where possible. - Distinguish enemy wind-up, active
attack, recovery, and stagger. - Avoid excessive crowd sizes, especially
on touch devices. - Server validates attack range, cooldown, target,
damage, and status effects. - Client predicts local movement and may
animate attack immediately; confirmed outcomes come from server.

### Enemy archetypes

-   **Bramble Boar:** charges in a straight line after a wind-up;
    vulnerable after missing.
-   **Gloam Mite:** small pack creature that approaches and performs
    short lunge attacks; retreats at low health.
-   **Hollow Sentinel:** slow guardian protecting a landmark;
    telegraphed ground slam and short-range sweep. MVP can ship one
    sentinel variant only if schedule allows.

Enemy AI state machine: Idle/Patrol → Detect → Telegraph → Attack →
Recovery → Return/Leash → Dead. Use deterministic server simulation for
authoritative enemy state.

## 11. Death and respawn

Death is a setback, not a run-ending reset.

Flow: 1. Health reaches zero. 2. Player enters a short death/respawn
screen. 3. Drop a recoverable cache containing a configured portion of
carried non-bound materials (suggested 25% of eligible stacks, rounded
down; never drop equipped/bound items). 4. Respawn at the player's
**checkpoint** (§18; replaces the 1.0 "active camp" rule) after a short
delay. 5. Cache marker appears on map. 6. Player can retrieve cache;
cache persists for a generous duration or until recovered.

Dying inside a boss arena respawns at the checkpoint outside it; the
boss resets to full health only when no living player remains in the
arena (§20).

Co-op: teammates continue playing. Do not pause the world when one
player dies. Later feature: revive a downed teammate before the respawn
timer expires.

## 12. Progression

Two parallel tracks:

### A. Gear and crafting progression

-   Primitive → reinforced → iron/advanced tiers.
-   Higher tiers require materials, stations, and discovered recipes.
-   Upgrades improve durability, speed, damage, defense, or utility.
-   Avoid linear upgrades that make earlier gear instantly irrelevant;
    sidegrades are desirable.

### B. Character skill progression

-   Earn skill points from first-time discoveries, crafting milestones,
    enemy encounters, and expedition milestones.
-   Avoid unlimited grinding as the main source of skill points.
-   Each character starts with a small branch of 3--5 nodes.
-   Skills should provide tradeoffs or new options, not only flat damage
    increases.
-   Respec policy: allow a low-cost respec at a special station or camp
    to encourage experimentation.

MVP progression: 3 skill nodes per character and two equipment tiers.

## 13. Locations and discovery

POI templates are authored, then placed procedurally: - Abandoned Camp:
small loot cache and camp props. - Overgrown Shrine: lore clue and
herb/rare ingredient. - Broken Watchtower: map reveal reward. - Ancient
Root: guarded resource node. - Shipwreck: boat-related materials.

Direction 2.0 adds three POI kinds that every island or world
guarantees: - **Waystone:** a checkpoint (§18); at least two per island,
one near the dock. - **Boss Lair:** the guardian boss arena (§20); one
per island, far from the spawn shore. - **Final Gate:** on the final
island only; opens when the party presents the relics of the other
islands' guardians.

Baseline used 3 templates with variations in rotation, prop placement,
loot table, and enemy guard; the full set is now in scope.

## 14. Audio and feedback

-   Ambient island loops vary by biome and time.
-   Clear UI sounds for gather, craft, invalid action, damage, low
    hunger, and discovery.
-   Combat sound should communicate wind-up and hit confirmation.
-   Music should be adaptive: calm exploration, dusk warning, night
    danger, discovery stinger.
-   Audio controls include master, music, ambience, and effects.

## 15. Accessibility and UX

-   Scalable UI and text.
-   Remappable desktop controls.
-   Adjustable touch control size and opacity.
-   Reduced camera shake and reduced screen flash.
-   Visual and audio cues for danger.
-   Hold/tap interaction option where feasible.
-   Avoid relying only on red/green color distinctions.
-   Pause/settings overlay must not imply pausing the shared world; show
    that the online world continues unless host ends the session.


## 16. Entry flow: accounts and guests

The first screen is sign-in. Nothing else is reachable without an
identity, because every world, checkpoint and satchel belongs to an
account.

-   **Sign in / register:** email and password. A session persists
    across reloads until sign-out.
-   **Continue as guest:** one tap. The server mints a guest account
    with a generated display name ("Castaway 4831") and a session bound
    to this browser. Guests are shown with a small "guest" tag in lists.
-   **Upgrade:** a guest can set an email and password at any time from
    the directory or in-game settings; everything they own carries over.
-   **Profile:** display name (24 chars, filtered), preferred character,
    satchel (§18), gold (§26), list of joined worlds.
-   **Guests join, accounts create.** A guest can join any open world
    but cannot create one; the Create tab shows "Create an account to
    open your own world".

Guests exist so that a link to the game is playable in seconds; the
upgrade path exists so that nobody loses a satchel they care about to a
cleared browser.

There is no character level. What a player carries between worlds is
the measure of their progress: the weapons, armor and gems in the
satchel and the gold on the account. Skill points and Paths belong to
one world and end with it (§21).

## 17. World directory

After sign-in the player lands in the **directory**: the list of worlds
other players have created.

Each row shows: world name, owner, players online / cap, member count,
objective progress (guardians defeated, map %), status (Open, Full,
Aftermath), and age. Open worlds with free slots sort first: joining a
world that is already charted and fought over is the better deal, and
the directory says so. Tabs: **All worlds** (public, open first), **My
worlds** (joined, with checkpoint island and last played), **Create**.

Creating a world (accounts only, not guests): name (required), player
cap 1--4, visibility (public: listed for everyone; private: join by
6-character code only), optional seed. Worlds are never deleted by
hand; they end when their objectives are met (§21). A fixed lifetime
(for example one week or one month) is planned later, not in 2.0. Starting island is always Hearth Isle; the rest of the archipelago
is rolled from the seed (§19). The creator becomes the owner and first
member but holds no special power over the simulation; the world keeps
running without them.

Joining: pick a row with a free slot, choose a character (fixed for that
world on first join), optionally unpack the satchel, and spawn at the
starting shore. Returning members spawn at their checkpoint. A full
world shows why the join was refused and offers "Notify me when a slot
opens" as a later nicety, not a P0.

Owner tools (P1): rename, set visibility, raise or lower the cap (not
below current members), kick, ban. Bans are account-based. No delete.

Any number of members may play the same character. The goal of a world
is not a character build; it is the items, armor and gems a player
leaves with.

Solo play is a 1-player private world. The 1.0 offline IndexedDB mode is
retired once that exists.

## 18. Checkpoints and the satchel

### Checkpoints

A checkpoint is where a player appears when they join a world and where
they respawn after death. Checkpoint kinds:

-   The **starting shore** of Hearth Isle (default for new members).
-   **Waystones:** ancient standing stones generated as POIs, at least
    two per island with one near the dock. Touching a waystone
    activates it (short interaction, visible glow, toast).
-   **Campfires** the player placed: lighting one makes it the active
    checkpoint, which keeps the 1.0 camp feel.

Each player has exactly one active checkpoint per world. Activating any
checkpoint replaces the previous one. Checkpoints are per player, not
per party, so members can spread across islands. The checkpoint is
stored with the player's world state and survives server restarts.

Leaving a world (menu, tab close, or disconnect past the grace period)
parks the player: they are removed from the simulation, their inventory,
equipment, skills and checkpoint are saved, and their slot is released
so someone else can join. On return they stand at the checkpoint.

### Satchel

The satchel is a 4-slot container that belongs to the account, not to
any world. It is the only thing that moves between worlds.

-   On **Leave world**, the player is shown their inventory and may drag
    up to 4 stacks into free satchel slots. Bound items, structure kits
    and quest relics cannot be packed. A stack keeps its quantity up to
    its stack size.
-   On **join** (or at any checkpoint), the player may unpack satchel
    stacks into their inventory. Unpacking is all-or-nothing per stack.
-   Items are in exactly one place at any moment: world inventory or
    satchel. The server performs the move as one transaction with an
    idempotency key; the client never reports item counts.
-   Satchel contents are shown in the directory so a player can plan
    which world to bring their iron axe into.

The 4-slot limit is the whole design: it makes "what do I take?" a
decision, lets veterans give a new world a head start, and keeps a
fresh world from being flooded with endgame gear.

## 19. World generation (archipelago)

A world is rolled from its seed:

1.  Island count: 3, 4 or 5 (weights 40 / 40 / 20).
2.  Island 0 is always Hearth Isle. The last island is the **final
    island**, rolled from Cinder Isle or Frostglass Isle. Middle islands
    are rolled without repeats from Greenveil, Murkmire, Frostglass and
    Cinder, in rising threat order.
3.  Each island rolls its **guardian boss** from the pool tagged for its
    biome (§20) and places a Boss Lair POI far from the dock.
4.  Each island rolls its waystones, POIs, resources and enemy zones
    from independent seed streams as before (04 §5).
5.  The world rolls a **roaming boss schedule**: which roaming bosses
    can appear, and a timer window (first appearance 2--3 in-game days
    in, then every 1.5--3 days), per island.
6.  The world rolls its **loot**: which rare items appear in which POI
    caches, and which one "world-unique" boss weapon the final boss
    drops.

Travel between islands stays dock-to-dock by raft. The final island's
dock is visible on the map once two guardians are defeated; its Final
Gate opens when the party brings every other guardian's relic to it.

Generation constraints (added to the 1.0 list): - Every island has a
reachable Boss Lair and at least two waystones. - The final island is
never reachable before island 1. - Guardians never spawn within two
screens of a dock or waystone. - Relic count required by the Final Gate
equals the number of non-final islands.

## 20. Bosses

Bosses are the backbone of the objective loop. Three kinds:

-   **Guardians** (one per island): sit in a Boss Lair arena. Fixed
    position, reset when the arena is empty, drop a **relic** on first
    kill (one per world) and ordinary loot on every kill. They respawn
    after 2 in-game days so late joiners can fight them.
-   **Roaming bosses:** appear on the encounter calendar (§24: nightly
    hunts, high tide every 6 real hours, blood moons every seventh
    night), announced to the whole world ("A Gloam Mother stirs on
    Greenveil"), hunt players in their zone for one in-game night or
    until killed, then leave. Drop boss-only items.
-   **The final boss:** the Ashen Warden, behind the Final Gate on the
    final island. Three phases. Defeating it completes the world.

Boss rules: - Every attack is telegraphed for at least 0.8 s with a
distinct shape (line, cone, ring, zone). - A boss has 3--5 attacks and
picks by range and cooldown, never randomly from the full list. - Phase
changes at health thresholds add attacks or summons; the boss is
briefly staggered on each transition so the change reads. - Summons are
ordinary enemies from the catalogue. - Boss health and phase are shown
in a bar at the top of the screen for everyone in the arena. - A boss
with no living player within its arena for 15 s resets to full. - Boss
damage is tuned for 2 players; solo is possible with preparation; 4
players scale boss health by 1.6x (not damage).

The roster (data in 05 §13, lore in 07):

  Boss                   Kind       Biome        Signature
  ---------------------- ---------- ------------ -----------------------------------------
  Thornback Matriarch    Guardian   Hearth       Charges that leave thorn rows; calls boars
  Verdant Stalker        Guardian   Greenveil    Vanishes into foliage, lunges from behind
  Mire Hulk              Guardian   Murkmire     Slow slams; poison pools that linger
  Rime Colossus          Guardian   Frostglass   Ring slam; frost that slows; shard walls
  Ember Wyrm             Guardian   Cinder       Fire trails; dive-bomb; lava vents
  Gloam Mother           Roaming    Any, night   Mite swarms; burrows and resurfaces
  Drowned Marauder       Roaming    Shoreline    Harpoon pull; tidal sweep along the shore
  Hollow Colossus        Roaming    Ruins        Oversized Sentinel; slam chains
  The Ashen Warden       Final      Final isle   Ash storm, ember rain, summons all guardians'
                                                 echoes in phase 3

Hollow Sentinel stays a mini-boss (landmark guard), unchanged.

### Roster expansion (2.0, M19)

To keep worlds from feeling identical, each island rolls its guardian
from a **pool of two** per biome, the final boss depends on the final
island's template, roaming bosses are drawn from a pool of seven, and a
guardian has a 30% chance to carry one **affix**. Every new boss has one
mechanic that no other boss has, so the wiki page and the first fight
both teach something.

  Boss                   Kind       Biome / when         Unique mechanic
  ---------------------- ---------- -------------------- --------------------------------------------------
  Oakmaw                 Guardian   Hearth (pool B)      Sap nodes heal it; harvest them with any axe to stop it
  Antlered King          Guardian   Greenveil (pool B)   Thicket walls block him too; bait his charge into one
  Marshlight Choir       Guardian   Murkmire (pool B)    Splits into wisplets at 50%; each one killed is health
                                                         it never gets back
  Glasswing Harrow       Guardian   Frostglass (pool B)  Airborne; only hittable for 6 s after it lands from
                                                         Frozen Gale
  Forgelord              Guardian   Cinder (pool B)      Armour plates stripped during recovery; bare core
                                                         takes +50%
  Carrion Kite           Roaming    Day, any island      Steals a hotbar stack on hit and flies off with it at dusk
  Castaway Revenants     Roaming    Abandoned Camps,     Three share one bar and revive each other unless all
                                    dusk                 fall within 8 s
  Rootcrawler            Roaming    Night, Greenveil and Eats resource nodes while alive; returns what it ate
                                    Murkmire             on death
  Mirror Shade           Roaming    Dusk, shrines        Copies the nearest player's weapon and ability; swap
                                                         to a weak weapon to weaken it
  The Glass Sovereign    Final      Frostglass final     Stilled Hour slows players while it hastens; mirror
                                    island               pillars split its lance

Affixes (one per guardian, 30% chance, rolled from the seed): Thorned,
Hasty, Vampiric, Broodmother, Relentless, Shrouded. An affix adds one
extra drop roll and a wiki badge. Telegraph minimums are never reduced
by an affix.

## 21. Objectives and world completion

Every world has the same objective list, shared by all members and shown
in an **Objectives** panel (key O) and in the directory row:

Primary (either one completes the world):

1.  **Defeat the Ashen Warden.**
2.  **Chart the archipelago:** reveal 100% of discoverable land cells on
    every island.

Tracked sub-objectives (progress only, no completion on their own):

-   Guardians defeated: n / islands − 1.
-   Islands reached: n / islands.
-   Relics delivered to the Final Gate: n / required.

When a primary objective is met the world enters its **Aftermath**:

1.  A world-wide victory banner and a **10 real-minute** countdown
    shown on every member's HUD and in the directory row (status
    Aftermath; no new joins).
2.  The final boss's drops scatter randomly across the arena and are
    **free for all**: the first to pick a stack up owns it. Only
    players who **damaged the boss** can pick its drops up; everyone
    else walks over them. Death caches, storage boxes and hut shelves
    stay collectable by their usual rules. The Aftermath is meant to be
    a scramble.
3.  The Leave dialog with the satchel is open for the whole Aftermath,
    and the countdown nags at 5, 2 and 1 minutes: the satchel is the
    only thing that survives.
4.  At zero, every member is returned to the directory and the world is
    **destroyed**: its save, structures, memberships, skill points and
    Paths are deleted. Nothing about the world is recorded on the
    profile; the reward is what is in the satchel and the gold earned.
5.  Members who are **offline** during the Aftermath get nothing packed
    for them. Whatever they left in the world is lost with it. Being
    there, and having hit the boss, is the prerequisite.

There is no Full clear: the second primary objective cannot be reached
after the first ends the world.

Map discovery is shared and server-merged: each client reports revealed
cells as a command; the server validates them against the player's
position history and merges into the world's discovery bitset.

## 22. Wiki

The wiki is part of the app (`/wiki`) and is generated from the game
data catalogue so it can never disagree with the game. Authored lore
text and tips live alongside the data (07_WIKI.md is the content
baseline).

Sections: Bosses, Enemies, Items, Resources, Weapons & Tools, Armor &
Consumables, Skills & Characters, Structures & Recipes, Islands & POIs,
Objectives & Checkpoints.

Each entry page shows the icon, stats from data (health, damage, stack
size, durability, recipe, drops, sources), authored description and
tips, and cross-links (an item links to the recipes that use it and the
nodes or bosses that drop it; a boss links to its drops and island).

The wiki is reachable from the directory header, the in-game settings
overlay, item tooltips ("Open in wiki") and the boss bar. It is public:
nothing is hidden by discovery, though a signed-in player sees a small
"seen" marker on entries they have encountered.
## 23. Structures: defence and refuge (2.0)

The 1.0 structures (campfire, workbench, storage box, raft dock) are
all utility. Direction 2.0 adds a reason to build: somewhere to hide
when health is low, somewhere to hold while a teammate comes, and a
way to call them.

### Structure health

Every structure has health and can be damaged by enemies (a boar charge
deals 20, a sentinel slam 40, bosses 60--100 per hit on anything in
their path). A damaged structure shows cracks at 50% and 25%; at 0 it
collapses into a debris pile that refunds half its kit cost when
cleared. Repair: interact with the structure holding the repair
material (wood for wooden, stone for stone); Piet and the Sapper Path
repair instantly.

### Refuge Hut (the hideout)

-   3×3 footprint, 400 health, a door on one side that members open
    and close; capacity 4.
-   With the door closed, ordinary enemies cannot path inside and lose
    their target after 5 seconds outside. Bosses can break the hut (it
    takes 5 boss hits), so it is a pause, not an exit.
-   Inside a hut adjacent to a lit campfire, players regenerate 2
    health per second and hunger drains at half rate. This is the
    "low health, wait for the others" loop.
-   A hut is a checkpoint for its builder, like a campfire, and holds a
    4-slot wall shelf (shared storage).
-   Recipe at the workbench: 10 wood log, 6 plant fiber, 4 rope, 4
    stone. Cheap enough to build on every island.

### Palisade and gate

-   Palisade segment: 1×1, 200 health, blocks players and enemies.
    Enemies attack walls that block their path to a target; boars
    charge them.
-   Palisade gate: 2×1, 250 health, opened by members, closed by
    anyone inside; enemies treat a closed gate as a wall.
-   Spike barrier: 1×1, 50 durability, 8 damage to every enemy that
    crosses it and loses 1 durability per hit. Does not block.

### Watchtower

-   2×2, 300 health. Climbing it reveals 10 map cells, gives ranged
    weapons +20% range while on it, and raises an alert toast to the
    whole party when a boss enters 40 tiles.

### Signal Beacon (calling for backup)

-   3×3 stone bowl, 350 health, burns 4 wood logs for one in-game hour.
-   Lighting it pings every member of the world: a "Beacon lit on
    Greenveil" toast and a pulsing marker on the map and the island
    overview, even for members on another island.
-   While it burns, its 320-unit light keeps Gloam Mites out and
    counts as campfire light for every warmth and regen rule, so the
    person waiting for backup can stay alive beside it.
-   Members joining the world while a beacon burns are offered "Spawn
    at the beacon" instead of their checkpoint, if it is on an island
    they have reached.

### Work stations (crafting ladder, 05 §21)

Stone Furnace (iron and salt-iron ingots, glass), Tanning Rack (hide
to leather), Drying Rack (salted meat, dried fish, dried kelp), Cot
(inside a hut; sleeping until dawn restores 20 hunger once per night
and skips the night only if every member present agrees).

### Building rules

Structures never decay and never leave the world: kits cannot be packed
into the satchel, and every structure is deleted with the world at the
end of its Aftermath (§21). Walls cannot be placed within 6 tiles of a
boss lair entrance, a dock, a waystone or a POI cache, so nothing can
be sealed off. Structures
cannot be damaged by players (no griefing in a shared world); the
builder and the world owner can dismantle. A world holds at most 300
structures per island.

## 24. Encounter calendar (when bosses appear, 2.0)

Roaming bosses no longer appear at "a rolled time". Every world runs
the same **encounter calendar**, so players can plan, the wiki can
print it, and the directory can say "Blood Moon in 40 minutes".

Clock reference: one in-game day is 18 real minutes (02 §2), so one
in-game hour is 45 real seconds; night runs 19:00--07:00 game time.
Some encounters use the **game clock** (they happen at a time of day),
others use the **real clock** (they happen every N real hours while the
world is loaded).

  Encounter                  Trigger                                          Who / where
  -------------------------- ------------------------------------------------ -------------------------------------------
  Night Hunt                 Game clock, every night at 23:00 from day 3      One roaming boss from the night pool (Gloam
                                                                              Mother, Rootcrawler, Mirror Shade) on the
                                                                              island with the most players; announced at
                                                                              22:00
  Morning Scavenger          Game clock, 09:00 every second day from day 2    Carrion Kite on any island with players
  High Tide                  Real clock, every 6 real hours of loaded time    Drowned Marauder on a shoreline near players;
                                                                              announced 10 real minutes before
  Colossus Walk              Game clock, 14:00 every third day from day 4     Hollow Colossus at a ruin or shrine
  Revenants' Dusk            Game clock, 19:00 every third day from day 5     Castaway Revenants at an Abandoned Camp
  Blood Moon                 Game clock, every seventh night (7, 14, 21...)   Two roaming bosses at 23:00, all drops doubled,
                                                                              mites spawn at double rate all night
  Guardian Return            2 in-game days after a guardian's defeat         Guardian respawns in its lair (relic not again)
  Gate Watch                 Real clock, 1 real hour after the Final Gate     The final boss will not reset below its current
                             opens                                            phase for 1 real hour (a party can retry)

Rules: - An encounter fires only on an island with at least one player;
if none qualifies it is skipped, not queued. - Real-clock timers count
only loaded time; an unloaded world never accumulates overdue events.
At most one High Tide is pending when a world loads. - Every encounter
is announced world-wide with a countdown toast and a map marker, and
appears in the Objectives panel under "Next encounters" with its
game-time and real-time ETA. - The directory row shows the world's next
encounter. - Nothing in the calendar spawns within 20 tiles of a
waystone, campfire, hut or burning beacon. - The calendar is identical
in every world (05 §23); which boss the pool yields is rolled from the
seed and the day number, so a world's wiki calendar tab can list the
next seven nights.

## 25. Gems, enhancement and the blacksmith (2.0)

Bosses drop **gems** alongside their other loot. Gems are spent at the
**blacksmith** to raise a weapon, armor piece or tool by one
enhancement level, from +0 up to +9. Higher levels need rarer gems and
succeed less often, so the last few levels are a gamble the party talks
about.

### Gems

  Gem        Levels it can attempt   Success per step             Dropped by
  ---------- ----------------------- ---------------------------- ---------------------------------------
  Crystal    +1, +2, +3              100%, 100%, 100%             Every boss (roaming 1--2, guardian 2--3,
                                                                  final 3)
  Ruby       +4, +5, +6              80%, 60%, 40%                Guardians 60%, every Blood Moon boss,
                                                                  final bosses 100%
  Diamond    +7, +8, +9              20%, 10%, 5%                 Final bosses 100%, affixed guardians 15%,
                                                                  Blood Moon bosses 10%
  Emerald    (bonus, see below)      +10 points on one attempt     Guardian pool B 30%, Blood Moon bosses
                                                                  50%, final bosses 100%

A gem is consumed on every attempt, success or failure. A gem can only
be used for its own band: a ruby cannot take an item from +2 to +3, and
a crystal cannot take it past +3.

### Failure

-   Crystal never fails.
-   Ruby or diamond failure: the gem is gone for good and must be found
    again; the item keeps its level. Items never lose a level and never
    break.
-   An **emerald** spent alongside a ruby or diamond adds 10 percentage
    points to that one attempt (a +9 at 5% becomes 15%; with a +10
    smith it becomes 25%). The emerald is consumed either way.

### What a level does

  Item kind   Per level                                    At +9
  ----------- -------------------------------------------- ------------------------------
  Weapon      +4% damage, +5% max durability               +36% damage
  Armor       +1 percentage point of damage reduction,     Padded Vest 10% → 19%
              +5% max durability
  Tool        +5% harvest speed, +5% max durability        Nearly double speed
  Shield      +3 percentage points of block                Wooden 60% → 87%

Accessories, consumables and ammo cannot be enhanced. The level is a
property of that one item, shows as "+n" on the icon with a glow from
+4 and a second colour from +7, survives the satchel, the death cache
and the storage box, and is shown on the wiki's gem page as the
expected cost in gems for each level.

### The blacksmith

Every world has exactly one **Wandering Smith**, the game's first NPC,
at a **Smithy** POI placed at random on any island of the world (02
§19 constraints apply: never near a lair, dock or waystone). Finding
it is a milestone and marks it on the world map for every member.

Each world rolls its smith's **price and skill** together at creation:
a cheap smith adds nothing to the odds, an expensive one adds up to
+10 percentage points to every ruby and diamond step. One world's
smith may ask 1,000 gold for a +4 and add nothing; another's may ask
1,000,000 and add +10. The price is shown on the directory row and the
map marker once the smithy is found, so a party with gold to spend can
pick its world. The smith:

-   Enhances: pick an item from inventory, a gem of the right band and
    optionally an emerald; pay the smith's fee in gold (§26); the
    server rolls the attempt with the world's live random stream (not
    the seed, so attempts cannot be predicted) and reports success or
    failure with a short animation. Fee table in 05 §24.
-   Repairs: any item to full durability for a gold fee scaled to the
    item's tier.
-   Appraises: shows an item's level, remaining durability and the
    odds of its next step at this smith, with and without an emerald.

## 26. Gold (2.0)

Gold is the account's currency. It is earned from bosses, spent at the
blacksmith, and later at a market (deferred). It carries between
worlds like the satchel and is never lost when a world is destroyed.

-   **Boss purses.** Every boss carries a purse rolled when it spawns
    (ranges in 05 §25; Blood Moon doubles it). When the boss dies the
    purse is split by **damage share**: a player who dealt 75% of the
    damage receives 75% of the purse. Companions' damage counts for
    their owner. Shares are rounded down and the remainder goes to the
    top damager. The split is shown on the boss death banner.
-   The purse is never shown before the boss dies.
-   **Only bosses** pay gold in 2.0. Ordinary enemies, nodes and POI
    caches do not, so gold stays a measure of boss fights.
-   **Spending.** Smith enhancement fees and repairs. Prices are per
    world (the smith's roll), so the same gold buys different odds in
    different worlds.
-   **Where it shows.** HUD counter, directory header, boss banner,
    smithy panel, and the Leave dialog ("Gold earned in this world").
-   Gold cannot be traded between players in 2.0; the market comes
    later and will be the first place it moves between accounts.

The smith has no health, cannot be attacked, and says one line per
visit from a small pool. Roaming bosses treat the smithy as a keep-out
zone like a waystone.

