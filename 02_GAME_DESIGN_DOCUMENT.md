# 02 --- Game Design Document (GDD)

## 1. High concept

ASHEN WILDS is a cooperative survival expedition across a chain of
strange islands formed around a dormant, ancient force called the Ashen
Heart. The players are castaways who learn to survive, craft, travel,
and uncover the archipelago's secrets.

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

MVP: Hearth Isle plus one Greenveil-like secondary island. Other island
classes are future content.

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

Use grid/cell discovery for the map, independent of chunk streaming. In
co-op, exploration is shared by default. Consider a world setting for
shared vs personal discovery later.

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

Character balance rule: no essential task should require a specific
character. Bonuses should be useful, not mandatory.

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

MVP flow: 1. Health reaches zero. 2. Player enters a short death/respawn
screen. 3. Drop a recoverable cache containing a configured portion of
carried non-bound materials (suggested 25% of eligible stacks, rounded
down; never drop equipped/bound items). 4. Respawn at the last active
camp or world spawn after a short delay. 5. Cache marker appears on map.
6. Player can retrieve cache; cache persists for a generous duration or
until recovered.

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

MVP should use 3 templates with variations in rotation, prop placement,
loot table, and enemy guard.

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
