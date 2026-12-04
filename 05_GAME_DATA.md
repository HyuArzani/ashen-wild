# 05 --- Initial Game Data Catalogue

**Purpose:** Data-driven starting balance. All numbers are provisional
and must be tuned through playtests. Keep data separate from scene
logic.

**Version 2.0 (2026-11-30):** sections 1--12 are the implemented
baseline with the 1.0 open questions resolved inline; sections 13--18
add bosses, boss loot, checkpoint and gate POIs, objectives, world
settings and the satchel.

## 1. Item schema

Recommended fields: - `id`: stable unique key. - `name`, `description`,
`category`. - `icon`, `stackSize`. - `rarity`. - `tags`. - `usable`,
`consumable`. - Optional `toolPower`, `durability`, `weaponDamage`,
`armor`. - Optional `food`: hunger/health restore. - `sourceTags`: valid
sources.

## 2. MVP items

  ID                Name                      Category   Stack Source / purpose
  ----------------- ---------------- ----------------- ------- --------------------------
  `branch`          Branch                    Resource      40 Ground pickup, trees
  `wood_log`        Wood Log                  Resource      30 Trees
  `flint`           Flint                     Resource      30 Rock nodes
  `stone`           Stone                     Resource      30 Rock nodes
  `plant_fiber`     Plant Fiber               Resource      40 Grass and plants
  `berry`           Wild Berry                    Food      20 Berry bushes
  `mushroom`        Field Mushroom                Food      20 Shaded ground
  `herb`            Bitter Herb             Ingredient      30 Herb patches
  `raw_meat`        Raw Meat           Food ingredient      20 Wildlife
  `cooked_meat`     Cooked Meat                   Food      10 Campfire
  `rope`            Rope                      Crafting      20 Fiber recipe
  `iron_ore`        Iron Ore                  Resource      20 Secondary island
  `iron_ingot`      Iron Ingot                Crafting      20 Workbench/furnace future
  `ancient_shard`   Ancient Shard                 Rare      10 POI reward

## 3. Tools and equipment

  ID                 Name               Tier Main effect                     Durability
  ------------------ ---------------- ------ ----------------------------- ------------
  `primitive_axe`    Primitive Axe         1 Harvest trees                           60
  `stone_pickaxe`    Stone Pickaxe         1 Harvest stone                           60
  `field_knife`      Field Knife           1 Harvest plants; weak weapon             50
  `wooden_club`      Wooden Club           1 Melee damage 18                         70
  `reinforced_axe`   Reinforced Axe        2 Faster wood harvest                    120
  `reinforced_pickaxe` Reinforced Pickaxe  2 Mines iron veins (2.0)                 120
  `padded_vest`      Padded Vest           1 10% damage reduction                   100

## 4. Recipes

Ingredient quantities are initial balance targets.

  -------------------------------------------------------------------------------
  Recipe ID           Output         Ingredients    Station        Unlock
  ------------------- -------------- -------------- -------------- --------------
  `rope_basic`        1 Rope         3 Plant Fiber  Hand           Default

  `axe_primitive`     1 Primitive    2 Branch, 2    Hand           Default
                      Axe            Flint, 2 Plant                
                                     Fiber                         

  `pickaxe_stone`     1 Stone        2 Branch, 3    Hand           Default
                      Pickaxe        Flint, 2 Plant                
                                     Fiber                         

  `knife_field`       1 Field Knife  1 Branch, 2    Hand           Default
                                     Flint, 1 Rope                 

  `club_wood`         1 Wooden Club  4 Branch, 1    Hand           Default
                                     Rope                          

  `campfire`          1 Campfire Kit 4 Branch, 2    Hand           Default
                                     Stone                         

  `workbench`         1 Workbench    8 Wood Log, 4  Hand           Gather
                      Kit            Stone, 2 Rope                 milestone

  `storage_box`       1 Storage Box  6 Wood Log, 2  Workbench      Workbench
                                     Rope                          built

  `raft`              1 Raft Kit     12 Wood Log, 6 Workbench      Discover
                                     Plant Fiber, 4                shoreline POI
                                     Rope                          

  `padded_vest`       1 Padded Vest  6 Plant Fiber, Workbench      Default
                                     2 Rope, 2 Raw                 
                                     Meat (hide                    
                                     substitute for                
                                     prototype)                    

  `reinforced_axe`    1 Reinforced   2 Iron Ingot,  Workbench      Discover iron
                      Axe            1 Primitive                   
                                     Axe, 3 Rope                   

  `cooked_meat`       1 Cooked Meat  1 Raw Meat     Campfire       Default

  `herbal_tonic`      1 Herbal Tonic 2 Herb, 1      Workbench      Discover
                                     Berry                         shrine

  `reinforced_club`   1 Reinforced   2 Wood Log, 2  Workbench      Workbench
                      Club           Flint, 1 Rope                 built

  `boat_repair_kit`   1 Repair Kit   3 Wood Log, 2  Workbench      Build raft
                                     Rope                          

  `pickaxe_reinforced` 1 Reinforced  4 Wood Log, 4  Workbench      Workbench
  (2.0)               Pickaxe        Stone, 2 Rope,                built
                                     1 Stone Pickaxe

  `iron_ingot` (2.0)  1 Iron Ingot   2 Iron Ore, 1  Campfire       Discover iron
                                     Branch (fuel)                 ore
  -------------------------------------------------------------------------------

2.0 resolutions of the 1.0 open questions (docs/assumptions.md): the
reinforced pickaxe is a workbench recipe that needs no iron, so iron
veins are reachable; the iron ingot is smelted at the campfire for the
prototype (a furnace can replace it later); mushrooms get a
`mushroom_cluster` node on Greenveil and Murkmire (§5).

M13 additions (as built): `iron_ingot_bog` (1 Iron Ingot from 2 Bog
Iron + 1 Branch, campfire, unlocked by the first bog iron), `rope_reed`
(1 Rope from 3 Reed, hand, unlocked by the first reed) and
`warming_stew` (1 Warming Stew from 3 Frost Lichen + 1 Branch,
campfire, unlocked by the first frost lichen). Bog iron and reed are
substitutes through these recipes, not through ingredient alternatives.

Recipes should validate ingredients and output capacity atomically. Do
not consume ingredients if output cannot be granted.

## 5. Resource nodes

  -----------------------------------------------------------------------
  Node ID           Yield             Required tool     Respawn
  ----------------- ----------------- ----------------- -----------------
  `young_tree`      2--4 Branch, 1--2 Axe improves      Long regrowth or
                    Wood Log          yield             persistent stump

  `fallen_branch`   1--2 Branch       None              Slow

  `flint_rock`      2--3 Flint        Pickaxe           Persistent
                                                        depleted node

  `stone_rock`      2--4 Stone        Pickaxe           Persistent
                                                        depleted node

  `fiber_patch`     2--3 Plant Fiber  None / knife      Medium
                                      bonus             

  `berry_bush`      2--4 Berry        None              Medium

  `herb_patch`      1--2 Herb         Knife bonus       Long

  `iron_vein`       1--3 Iron Ore     Pickaxe tier 2    Persistent

  `mushroom_cluster` 1--3 Mushroom    None              Medium (2.0)
  -----------------------------------------------------------------------

## 6. Characters

  ------------------------------------------------------------------------
  Character        Passive          Active                        Cooldown
  ---------------- ---------------- ---------------- ---------------------
  Rowan            +15% common wood Quick Harvest:                     45s
                   harvest speed    boost next       
                                    harvest and      
                                    modest bonus     
                                    yield            

  Mira             Basic healing    Herbal Ward:                       60s
                   items restore    small ally       
                   +15% health      healing zone     

  Bram (2.0)       Bulwark: -10%    Brace: 4 s, 50%                    40s
                   damage from      damage reduction,
                   bosses and       immune to pull /
                   elites           push / slow, taunts
                                    enemies within 160
                                    units

  Tessa (2.0)      Sea Legs: +25%   Lantern Flare:                     50s
                   move speed on    reveal 8 map cells
                   sand and shallow around her, mark
                   water            enemies and bosses
                                    on the map 10 s

  Kael (2.0)       Hunter's Mark:   Snare: 200-unit                    35s
                   +10% melee vs    line; first enemy
                   telegraphing or  rooted 3 s, boss
                   recovering       slowed 40% 3 s
                   enemies

  Ysolde (2.0)     Hearthkeeper:    Kindle: 20 s ember                 60s
                   1 health/s in    at her feet, 120-
                   campfire light;  unit light that
                   hazards at half  counts as campfire
                   strength         light
  ------------------------------------------------------------------------

  Character   Weakness                   Starting kit               Melee mult.
  ----------- -------------------------- -------------------------- -----------
  Rowan       No combat bonus            Field knife, 4 berry       1.00
  Mira        Lower melee                Herb x3, 4 berry           0.95
  Bram        Gathers 10% slower         Wooden club, 4 stone       1.00
  Tessa       Lower melee                Boat repair kit, 4 berry   0.95
  Kael        Hunger drains 15% faster   Wooden club, 2 rope        1.00
  Ysolde      Max health 90              Campfire kit, 2 raw meat   1.00
  Nell        Armor 25% less effective   Field knife, 3 mushroom    1.00
  Garrick     Lower melee                Raw meat x2, 1 rope        0.95
  Sunniva     Max hunger 80              Sling, 10 stone            1.00
  Piet        Lower melee                4 branch, 2 flint, 1 rope  0.90

Wave 3 passives and actives (02 §5): Nell --- Soft Step (detect range
x0.6) / Veil (5 s untargetable, 45 s). Garrick --- Kinship (boars
neutral) / Call Hound (30 s companion, 120-unit taunt, 90 s). Sunniva
--- Static (10% chain 6 dmg within 96 units) / Thunderclap (ring r=2.5,
18 dmg, 1 s stagger on non-boss, 40 s). Piet --- Handy (structures
+25% health, 2x placement speed) / Spike Trap (60 s trap, root 2 s + 12
dmg, 45 s).

No character ability should create an item from nothing or bypass
server-side resource rules.

## 7. Enemies

  -------------------------------------------------------------------------------
  Enemy ID                          HP           Damage Behavior     Drop
  ------------------- ---------------- ---------------- ------------ ------------
  `bramble_boar`                    65               16 Telegraph    1--2 Raw
                                                        charge,      Meat, chance
                                                        recover      fiber
                                                        after miss   

  `gloam_mite`                      28                8 Short lunge, 1--2 Plant
                                                        group        Fiber, rare
                                                        pressure,    shard chance
                                                        retreats at  disabled in
                                                        low HP       MVP

  `hollow_sentinel`                180               22 Landmark     Ancient
                                                        guard,       Shard, stone
                                                        ground slam  
                                                        and sweep    
  -------------------------------------------------------------------------------

Enemy values must be balanced around two players and tested with one
player as well. Do not make solo play impossible. Bosses are in §13.

## 8. Structures

  Structure ID    Footprint   Function
  --------------- ----------- ----------------------------------------
  `campfire`      2×2 tiles   Cooking, light, safe camp anchor
  `workbench`     2×2 tiles   Tools, equipment, storage/boat recipes
  `storage_box`   2×1 tiles   Shared container, persistent contents
  `raft_dock`     3×2 tiles   Island travel point

2.0 adds structure health, the Refuge Hut hideout, palisades, the
Signal Beacon and four stations (§22).

## 9. Island templates

  -------------------------------------------------------------------------
  Island ID           Theme             Resources         Threat   Guardian
  ------------------- ----------------- ----------------- -------- --------------------
  `hearth_isle`       Temperate starter Branch, wood,     Low      Thornback Matriarch
                      forest            flint, stone,     
                                        berries, fiber    

  `greenveil_isle`    Dense woodland    More wood, herbs, Low--    Verdant Stalker
                                        mushrooms,        medium
                                        wildlife, limited 
                                        iron              

  `murkmire_isle`     Swamp (2.0: in    Herbs, reeds,     Medium   Mire Hulk
                      scope)            mushrooms, bog    
                                        iron, poison      
                                        hazards           

  `frostglass_isle`   Cold island (2.0: Iron, frost       Medium-- Rime Colossus
                      in scope; final   lichen, ice       high
                      candidate)        crystal           

  `cinder_isle`       Volcanic (2.0: in Iron, ember ore,  High     Ember Wyrm
                      scope; final      obsidian          
                      candidate)        
  ---------------------------------------------------------------------------------------

New 2.0 resources per island (all `resource` category, stack 20--30):
`reed` (Murkmire, fiber substitute), `bog_iron` (Murkmire, counts as
iron ore), `frost_lichen` (Frostglass, ingredient: warming stew),
`ice_crystal` (Frostglass, rare crafting), `ember_ore` (Cinder, tier-3
weapon material), `obsidian` (Cinder, rare crafting). Hazards: poison
pools (Murkmire, 2 damage/s while inside), cold (Frostglass, hunger
drains 1.5x outside campfire light), heat vents (Cinder, telegraphed
burst 12 damage). Each hazard has a cheap counter: tonic, stew, timing.

As built in M13 (catalogue `HAZARDS`, first-pass tuning):

-   `poison_pool` (Murkmire): 2 damage per second inside, ignoring
    armor; discs of radius 2--4 tiles, 5--8 per island (never fewer
    than 3). Counter: Herbal Tonic grants a poison ward for 120 s.
-   `cold` (Frostglass): island-wide; hunger drains 1.5x outside any
    structure light. Counter: Warming Stew grants warmth for 240 s, or
    stand by a fire.
-   `heat_vent` (Cinder): 12 damage once at the start of each burst;
    6 s cycle, 1.2 s telegraph (never under 0.8 s), 0.5 s burst; radius
    1--2 tiles, 6--10 per island. Counter: step out during the
    telegraph, or dodge through the burst.

Hazards never sit inside the spawn safe radius, on docks, POIs,
waystones or a lair arena, and an island must stay fully walkable
(spawn to every dock and POI) with every hazard treated as a wall. Dead
and offline players take no hazard damage. Resource nodes added in M13:
`reed_bed`, `bog_iron_deposit`, `frost_lichen_patch`, `ice_crystal_node`,
`ember_ore_vein`, `obsidian_outcrop` and `mushroom_cluster` (Greenveil
and Murkmire); the ore-like ones need a tier-2 pickaxe. Enemy pressure
(roaming zone count multiplier) rises 1 / 1.25 / 1.5 / 1.75 / 2 from
Hearth to Cinder; M13 adds no new enemies.

## 10. POI templates

  -----------------------------------------------------------------------
  POI ID                  Content                 Reward
  ----------------------- ----------------------- -----------------------
  `abandoned_camp`        Tent, fire ring, small  Basic supplies
                          cache                   

  `overgrown_shrine`      Ancient marker, herb    Herbal recipe clue
                          garden                  

  `broken_watchtower`     Elevated landmark       Reveals nearby map area

  `shipwreck`             Broken boat props,      Raft/boat unlock
                          salvage                 materials

  `ancient_root`          Guarded special         Ancient Shard
                          resource                

  `waystone` (2.0)        Standing stone on a     Checkpoint activation;
                          cleared circle          2+ per island, 1 near
                                                  the dock

  `boss_lair` (2.0)       Biome-themed arena,     Guardian boss; relic on
                          radius 14 tiles, one    first kill
                          entrance                

  `final_gate` (2.0)      Sealed ash monolith on  Opens with all relics;
                          the final island        leads to the Ashen
                                                  Warden arena
  -----------------------------------------------------------------------

## 11. Skill tree starter nodes

Each character starts with three possible nodes. Values are provisional.

**Rowan** - Efficient Chopper: +5% tree harvest speed. - Careful Hands:
+10% chance to preserve one durability point on harvest tool
(server-calculated). - Trail Sense: reveal nearby resource nodes for a
short radius.

**Mira** - Prepared Remedies: +5% healing item effectiveness. - Gentle
Recovery: Herbal Ward lasts longer. - Forager's Eye: reveal nearby herb
patches.

**Bram (2.0)** - Steadfast: Brace lasts 6 s instead of 4. - Mason's
Eye: +1 yield on every flint and stone harvest. - Shield Wall: while
Brace is active, allies within 96 units take 25% less damage.

**Tessa (2.0)** - Cartographer: Lantern Flare radius 12 cells. -
Beachcomber: +1 yield on fallen branches and fiber patches on sand
tiles. - Harbor Light: Lantern Flare also marks POIs in its radius as
discovered.

**Kael (2.0)** - Keen Edge: +5% melee damage. - Trapper: Snare root
4.5 s (boss slow 4.5 s). - Scavenger: 10% chance an enemy's drop table
rolls twice.

**Ysolde (2.0)** - Slow Burn: Kindle lasts 30 s. - Thrifty Hands: 10%
chance a craft refunds one ingredient stack unit (server-rolled after
the craft succeeds). - Warm Meals: food eaten inside campfire light
restores 25% more hunger.

**Nell (2.0)** - Long Shadow: Veil lasts 7 s. - Quiet Hands: harvesting
never wakes enemies within 200 units. - Backstab: first hit within 2 s
after Veil ends deals +25%.

**Garrick (2.0)** - Loyal: hound lasts 45 s. - Fetch: the hound picks up
nearby drops and brings them to Garrick. - Pack Sense: enemies within
200 units show on the map.

**Sunniva (2.0)** - Overcharge: Static chain deals 10. - Rolling
Thunder: Thunderclap radius 3.5 tiles. - Storm Eye: ranged weapons +10%
damage.

**Piet (2.0)** - Reinforced: structures he places have +50% health
(replaces Handy's 25%). - Trapper's Craft: Spike Trap has 2 charges. -
Salvage: dismantling a structure refunds 75% instead of 50%.

**Path nodes (2.0, 02 §5 Paths):** each Path adds two nodes, cost 2
each, available only on that Path. Path A nodes deepen the variant
(longer, wider, one more charge); Path B nodes add a second use case.
The implementer lists them in `skills.ts` from the table in 02 §5; the
wiki renders them under the character's Path tab.

## 12. Economy and balance rules

-   Every essential recipe must be craftable from guaranteed
    starter-island resources.
-   No random drop should be the sole gate to basic survival.
-   Rare materials may gate advanced tiers, not basic progression.
-   Stack sizes should limit clutter without forcing constant inventory
    management.
-   Enemy drops should supplement gathering, not replace it.
-   Character bonuses should be modest and additive/multiplicative rules
    documented consistently.
-   Balance all survival drain and enemy damage in real minutes, not
    only in game ticks.


## 13. Bosses

All values are starting points for 2 players; health scales x1.6 with 4
players in the arena. `T` = telegraph seconds, `A` = active seconds,
`R` = recovery seconds. Every boss has an arena radius of 14 tiles and a
15 s empty-arena reset.

### Guardians (one per island, relic on first kill, respawn after 2 days)

  ---------------------------------------------------------------------------------------------------------
  Boss ID                HP    Phases Attacks (shape, dmg, T/A/R)                     Summons        Relic
  ---------------------- ----- ------ ------------------------------------------------ -------------- ------------------
  `thornback_matriarch`  520   2      Charge (line, 24, 1.0/0.6/1.8) leaves a thorn   P2: 2 Bramble  `relic_thorn`
  (Hearth)                            row for 8 s (6 dmg on touch); Gore (cone, 18,   Boars
                                      0.8/0.3/1.2); Stomp (ring r=3 tiles, 14,
                                      1.2/0.2/2.0)

  `verdant_stalker`      460   2      Lunge (line, 22, 0.8/0.3/1.0); Vanish (no dmg,   P2: 3 Gloam    `relic_verdant`
  (Greenveil)                         fades 2 s, reappears behind the farthest        Mites
                                      player); Rake (cone, 16 x2, 0.9/0.4/1.4);
                                      P2: Spore Burst (zone r=4, 10 + slow 40% 4 s,
                                      1.2/0.2/2.0)

  `mire_hulk`            700   2      Slam (ring r=2.5, 26, 1.4/0.2/2.4) leaves a      P2: 2 Gloam    `relic_mire`
  (Murkmire)                          poison pool r=2 for 12 s (3/s); Hurl (zone      Mites, 1 Boar
                                      at target r=2, 18, 1.1/0.3/1.6); Wade (slow
                                      pull, 0 dmg, drags players 3 tiles toward it,
                                      1.0/0.5/1.5)

  `rime_colossus`        800   3      Ring Slam (ring r=3, 28 + slow 50% 3 s,          P3: 1 Hollow   `relic_rime`
  (Frostglass)                        1.4/0.2/2.6); Shard Wall (line of 5 ice         Sentinel
                                      shards that block movement for 10 s, 0 dmg,
                                      1.2/0.3/1.5); Frost Breath (cone, 20,
                                      1.0/0.8/2.0); P2+: Avalanche (3 zones r=2,
                                      22, 1.5/0.2/2.5)

  `ember_wyrm`           760   3      Fire Trail (line, 20, 0.9/0.6/1.4, burning       P2: 2 vents    `relic_ember`
  (Cinder)                            trail 8 s, 4/s); Dive (zone at target r=2.5,    become active
                                      30, 1.6/0.2/2.2); Tail Sweep (cone 180°, 18,    hazards; P3: 2
                                      0.8/0.3/1.2); P3: Ember Rain (6 zones r=1.5,    Boars (charred)
                                      14 each, 1.5/0.2/3.0)
  ---------------------------------------------------------------------------------------------------------

Phase thresholds: 2-phase bosses switch at 50% health; 3-phase at 66%
and 33%. Each switch staggers the boss for 2 s. Guardian move speed is
80--100 units/s; they never leave the arena.

### Roaming bosses (rolled per island; appear 2--3 days in, then every 1.5--3 days)

  --------------------------------------------------------------------------------------------
  Boss ID              HP    Where / when        Attacks                           Drops
  -------------------- ----- ------------------- --------------------------------- ------------------
  `gloam_mother`       380   Any island, night   Burrow (vanishes 3 s, surfaces    `gloam_silk` x3--5,
                             only; leaves at     under a player: zone r=1.5, 20,   `night_lens` 25%
                             dawn                1.0/0.2/1.5); Swarm Call (spawns
                                                 4 Gloam Mites, 1.5/0/2.0); Bite
                                                 (cone, 14, 0.6/0.2/0.9)

  `drowned_marauder`   440   Shoreline tiles of  Harpoon (line pull, 16 + drags    `salt_iron` x2--4,
                             any island, day or  the player 4 tiles, 1.1/0.3/1.8); `tide_cleaver` 20%
                             night; leaves after Tidal Sweep (line along the       (weapon)
                             one night           shore, 24, 1.3/0.5/2.0); Anchor
                                                 Toss (zone r=2, 22, 1.2/0.2/1.6)

  `hollow_colossus`    600   Near ruins or a     Slam Chain (3 ring slams r=2.5    `ancient_shard` x2,
                             shrine; day only    walking forward, 20 each,         `colossus_core` 30%
                                                 1.2/0.2x3/2.4); Sweep (cone 180°,
                                                 22, 1.0/0.3/1.4); Hurl Rubble
                                                 (zone r=2, 18, 1.1/0.2/1.6)
  --------------------------------------------------------------------------------------------

Roaming bosses are announced world-wide on spawn, mark their zone on
the map, and never enter a 20-tile radius around a waystone or
campfire.

### Final boss

`ashen_warden` --- HP 1400, three phases, arena behind the Final Gate.

-   Phase 1 (100--66%): Ash Lash (line, 24, 0.9/0.4/1.4); Ember Rain (5
    zones r=1.5, 14, 1.5/0.2/2.6); Cinder Ring (ring r=3, 22,
    1.3/0.2/2.2).
-   Phase 2 (66--33%): adds Ash Storm (arena-wide, 6 dmg/s for 5 s
    unless standing in one of 3 safe zones r=2 shown during the 2 s
    telegraph); summons 2 Charred Boars.
-   Phase 3 (33--0%): adds Echo Call: summons an **echo** (40% health,
    phase-1 attacks only) of one random guardian defeated in this world;
    at most one echo alive at a time.
-   Drops: `warden_heart` (bound, world completion token), one weapon
    from the world's rolled `uniqueWeaponPool`, `ancient_shard` x3.

### Guardian pool B (M19; each island rolls pool A or B at 50/50)

  -------------------------------------------------------------------------------------------------------------
  Boss ID                HP    Phases Attacks (shape, dmg, T/A/R)                      Unique mechanic
  ---------------------- ----- ------ ------------------------------------------------- --------------------------
  `oakmaw`               540   2      Root Grasp (zone r=2 at target, 16 + root 2 s,    P2: sprouts 3 sap nodes
  (Hearth)                            1.2/0.2/1.8); Seed Volley (4 zones r=1.5, 12,     in the arena; every 10 s
                                      1.3/0.2/2.2); Canopy Crash (line, 26,             each living node heals it
                                      1.0/0.5/2.0)                                      5%; any axe harvests a
                                                                                        node in 3 s. Drops
                                                                                        `oak_heartwood` x2

  `antlered_king`        500   2      Antler Charge (line, 24, 1.0/0.5/1.6); Thicket    Thicket walls block him:
  (Greenveil)                         Wall (line of brambles blocks 8 s, 4 dmg on       a charge into a wall
                                      touch, 1.0/0.3/1.2); Stampede (3 parallel lines   staggers him 2 s. P2 Rut:
                                      of phantom boars, 18, 1.6/0.8/2.4)                +20% speed, Stampede is 5
                                                                                        lines. Drops `kings_antler`
                                                                                        40%

  `marshlight_choir`     620   2      Wisp Lure (pull 3 tiles, 0, 1.0/0.5/1.5); Will-o- At 50% splits into 3
  (Murkmire)                          Burst (ring r=2.5, 20, 1.1/0.2/1.8); Drowning     Wisplets (HP 60, lunge 12)
                                      Mist (arena-wide vision halved 8 s, 1.5/0/3.0)    for 12 s; each wisplet
                                                                                        killed removes 10% from
                                                                                        the re-merged Choir. Drops
                                                                                        `marsh_light` 35%

  `glasswing_harrow`     680   3      Dive (line, 26, 1.2/0.4/1.6); Icicle Rain (5      Airborne and immune to
  (Frostglass)                        zones r=1.5, 14 + slow 30%, 1.4/0.2/2.4); Frozen  melee except for 6 s after
                                      Gale (cone push 4 tiles, 10, 1.0/0.6/2.2)         it lands from Frozen Gale.
                                                                                        P3: two nests, 2 Gloam
                                                                                        Mites each. Drops
                                                                                        `harrow_feather` x2

  `forgelord`            820   3      Hammer Slam (ring r=3, 28, 1.4/0.2/2.6); Molten   3 armour plates; a hit
  (Cinder)                            Chain (line pull 4 tiles, 18, 1.2/0.3/1.8); Forge during Hammer Slam recovery
                                      Heat (arena-wide 5/s for 4 s except on 4 obsidian strips one; with none left
                                      plates r=1.5, 2.0/0/3.0)                          it takes +50% damage until
                                                                                        the next phase regrows
                                                                                        them. Drops `forge_plate`
                                                                                        x2
  -------------------------------------------------------------------------------------------------------------

Pool B guardians drop the same island relic as pool A. New attack and
mechanic kinds they need: `root` status, `push` shape, harvestable boss
nodes, split-and-merge, airborne flag with landing window, strippable
armour.

### Roaming pool expansion (M19; the world rolls 3--4 of the 7)

  ----------------------------------------------------------------------------------------------
  Boss ID               HP        Where / when           Attacks and mechanic                   Drops
  --------------------- --------- ---------------------- -------------------------------------- -----------------------
  `carrion_kite`        320       Day, any island;       Swoop (line, 18, 0.9/0.4/1.2); Snatch  Everything it stole, plus
                                  leaves at dusk         (zone r=1 at target, 10, 1.0/0.2/1.5): `kite_talon` x2
                                                         on hit steals one random unbound
                                                         hotbar stack and carries it visibly.
                                                         Flies off with the loot at dusk (lost)

  `castaway_revenants`  3 x 180   Abandoned Camp POIs,   Brute: club line 22 (1.0/0.3/1.4);     `castaway_journal`,
                        (shared   dusk                   Cutter: knife lunge 14 x2              rope x3,
                        bar)                             (0.8/0.3/1.0); Torchbearer: fire zone  `castaway_cutlass` 20%
                                                         r=2, 8/s for 6 s (1.2/0.2/2.0). A
                                                         downed revenant rises at 30% after 8 s
                                                         unless all three are down

  `rootcrawler`         420       Night, Greenveil and   Devour (eats the nearest resource node: `crawler_hide` x2, plus
                                  Murkmire               node depleted, +5% HP; one per 20 s);  every yield it devoured
                                                         Thrash (cone, 20, 0.9/0.3/1.3); Emerge
                                                         (ring r=2, 16, 1.1/0.2/1.4)

  `mirror_shade`        400       Dusk, within 30 tiles  Mirror Strike (cone, damage = nearest  `shade_glass` x2
                                  of an Overgrown Shrine player's equipped weapon, 0.8/0.3/1.2);
                                                         Shatter (ring r=2.5, 22, 1.2/0.2/2.0);
                                                         Echo: a hostile copy of the nearest
                                                         player's active ability (Ward heals it,
                                                         Snare roots, Flare reveals players,
                                                         Brace taunts, Kindle burns, Quick
                                                         Harvest depletes a node)
  ----------------------------------------------------------------------------------------------

### Final boss pool (M19; chosen by the final island's template)

-   Cinder Isle final → `ashen_warden` (above).
-   Frostglass Isle final → `glass_sovereign` --- HP 1400, three
    phases.
    -   Phase 1: Shard Lance (line, 26, 0.9/0.3/1.4); Crystal Cage (zone
        r=2, 14 + root 2 s, 1.2/0.2/2.0); Sovereign Ring (ring r=3, 22,
        1.3/0.2/2.2).
    -   Phase 2: adds Stilled Hour (arena-wide: players move at 50% for
        4 s while the Sovereign gains +30% speed; telegraph times are
        unchanged); raises 3 Mirror Pillars that split any Shard Lance
        that touches them into three lines.
    -   Phase 3: Echo Call as the Warden (echo of a defeated guardian,
        one at a time).
    -   Drops: `sovereign_crown` (bound completion token, equivalent of
        `warden_heart`), one weapon from `uniqueWeaponPool`,
        `frost_brand` (Sovereign only), `ancient_shard` x3.

### Guardian affixes (M19; 30% chance of one per guardian, from the seed)

  Affix          Effect                                             Counter
  -------------- -------------------------------------------------- -----------------------------
  Thorned        Melee hits on the boss deal 4 damage to the hitter Armour, Mira's ward
  Hasty          +15% move speed, -10% health                       Kael's Snare
  Vampiric       Heals 2% of max health on each hit on a player     Avoid hits; burst in recovery
  Broodmother    Phase summons doubled                              Clear adds; Bram's taunt
  Relentless     Recovery 30% shorter (telegraphs unchanged)        Fewer punish windows; patience
  Shrouded       Arena uses night visibility; no light inside       Ysolde's Kindle, Night Lens

An affixed guardian rolls its drop table twice and its wiki entry shows
the affix badge for that world.

## 14. Boss loot and relics

  ----------------------------------------------------------------------------------------
  Item ID            Name               Category    Notes
  ------------------ ------------------ ----------- ---------------------------------------
  `relic_thorn`      Thorn Relic        relic       Bound, 1 per world; delivered to Final
                                                    Gate
  `relic_verdant`    Verdant Relic      relic       Bound
  `relic_mire`       Mire Relic         relic       Bound
  `relic_rime`       Rime Relic         relic       Bound
  `relic_ember`      Ember Relic        relic       Bound
  `warden_heart`     Warden's Heart     relic       Bound; proof of completion
  `gloam_silk`       Gloam Silk         crafting    Rare fiber: Silk Vest recipe
  `night_lens`       Night Lens         accessory   +40% vision radius at night
  `salt_iron`        Salt Iron          crafting    Counts as 2 iron ingots in recipes
  `tide_cleaver`     Tide Cleaver       weapon      Damage 34, durability 140, 10% knockback
  `colossus_core`    Colossus Core      crafting    Stoneplate Vest recipe (25% reduction)
  `matriarch_tusk`   Matriarch Tusk     weapon      Damage 28, durability 110; always drops
                                                    from Thornback Matriarch
  `stalker_fang`     Stalker Fang       weapon      Damage 26, durability 100, +15% attack
                                                    speed; Verdant Stalker 50%
  `wyrm_scale`       Wyrm Scale         crafting    Ember Vest recipe (burn immunity)
  `rime_shard`       Rime Shard         crafting    Frost Club recipe (slow on hit)
  ----------------------------------------------------------------------------------------

2.0 roster expansion drops (M19):

  ----------------------------------------------------------------------------------------
  Item ID             Name               Category    Notes
  ------------------- ------------------ ----------- --------------------------------------
  `oak_heartwood`     Oak Heartwood      crafting    Heartwood Club recipe (damage 27,
                                                     durability 130)
  `kings_antler`      King's Antler      accessory   +10% move speed
  `marsh_light`       Marsh Light        accessory   Vision unaffected by fog and mist
  `harrow_feather`    Harrow Feather     crafting    Gale Cloak recipe (armor: immune to
                                                     push and pull, 5% reduction)
  `forge_plate`       Forge Plate        crafting    Forgeplate Vest recipe (30% reduction,
                                                     -15% move speed)
  `kite_talon`        Kite Talon         crafting    Talon Knife recipe (knife tier 2,
                                                     damage 14)
  `castaway_journal`  Castaway's Journal lore        Unlocks the Revenants' wiki lore page
  `castaway_cutlass`  Castaway Cutlass   weapon      Damage 25, durability 100, +10% attack
                                                     speed
  `crawler_hide`      Crawler Hide       crafting    Burrow Boots recipe (accessory: no
                                                     poison pool damage)
  `shade_glass`       Shade Glass        crafting    Mirror Charm recipe (accessory: reflects
                                                     10% of melee damage taken)
  `sovereign_crown`   Sovereign's Crown  relic       Bound; proof of completion (Frostglass
                                                     final)
  `frost_brand`       Frost Brand        weapon      Damage 38, durability 160, slow on hit;
                                                     Glass Sovereign only
  ----------------------------------------------------------------------------------------

`uniqueWeaponPool` for the final boss: `tide_cleaver`, `matriarch_tusk`,
`stalker_fang`, plus `ash_brand` (damage 38, durability 160, burning
hits) which only the Warden drops. Relics cannot be packed into the
satchel; boss weapons and crafting drops can.

## 15. Checkpoint and gate structures

  Structure / POI    Footprint   Function
  ------------------ ----------- -------------------------------------------
  `waystone`         2×2 tiles   Checkpoint; activation range 48 units
  `boss_lair`        28×28 tiles Arena with one 4-tile entrance; guardian
                                 spawn at centre
  `final_gate`       6×4 tiles   Accepts relics (interact with relic in
                                 hotbar); opens the Warden arena behind it

Campfires keep `camp_anchor` and now set the owner's checkpoint when
placed or lit.

## 16. Objectives

  ------------------------------------------------------------------------------------
  Objective ID            Kind      Progress source                       Completes world
  ----------------------- --------- ------------------------------------- ---------------
  `defeat_warden`         primary   `ashen_warden` defeated flag          yes
  `chart_archipelago`     primary   discovered land cells / discoverable  yes (at 100%)
                                    land cells over all islands
  `guardians_defeated`    tracked   count of guardian defeated flags      no
  `islands_reached`       tracked   islands any member has landed on      no
  `relics_delivered`      tracked   relics at the Final Gate / required   no
  ------------------------------------------------------------------------------------

Completion milestones for skill points: `guardian_defeated` (2 points,
once per guardian), `relic_delivered` (1), `gate_opened` (2),
`warden_defeated` (3), `archipelago_charted` (3). Meeting either
primary objective starts the 10-minute Aftermath (02 §21), after which
the world is destroyed; `aftermathSeconds` = 600 is a world constant.

## 17. World settings

  Field          Values                      Default
  -------------- --------------------------- -------------------
  `name`         1--40 chars, filtered       required
  `maxPlayers`   1--4                        4
  `visibility`   `public` / `private`        public
  `seed`         uint32                      random
  `islandCount`  rolled 3--5 (40/40/20)      from seed

Not configurable in 2.0: difficulty, PvP, objective list, island
templates. Keeping every world's rules identical is what makes the
directory comparable.

## 18. Satchel

-   4 slots per account; each holds one stack up to the item's stack
    size.
-   Packable: resources, ingredients, food, crafting materials,
    consumables, tools, weapons, armor, accessories.
-   Not packable: kits, relics, `warden_heart`, anything `bound`.
-   Pack only on Leave world; unpack only within 48 units of a
    checkpoint.
## 19. Paths (ability variants)

Data shape: `PathDefinition { id, characterId, name, replacesActive:
AbilityDefinition, nodeIds: [2] }`. Chosen with the `skill:choose_path`
command once 3 points are spent; reset at a campfire for 1 point. The
twenty Paths are in 02 §5. Ability variants that need new effect kinds:
`instant_harvest`, `sprint`, `touch_heal`, `poison_heal_zone`,
`reflect`, `dash_knockback`, `reveal_fixed_pois`, `shore_pull`,
`multi_snare`, `thrown_bonus`, `cook_on_ember`, `burning_ring`,
`veil_backstab`, `veil_instant_harvest`, `multi_companion`,
`guard_companion`, `chain_every_hit`, `trap_charges`,
`instant_repair_or_dismantle`.

## 20. Resources and collecting (crafting ladder)

New nodes (M21). Yields and respawn are first-pass values.

  -------------------------------------------------------------------------------
  Node ID             Yield                      Tool            Where / respawn
  ------------------- -------------------------- --------------- -----------------
  `clay_bank`         2--4 Clay                  None            Riverbank and
                                                                 shore mud; medium
  `bone_pile`         1--3 Bone                  None            Near boar zones
                                                                 and lairs; slow
  `tar_pit`           1--2 Tar                   Knife           Murkmire; slow
  `salt_flat`         2--3 Salt                  Pickaxe         Shoreline rock;
                                                                 medium
  `driftwood`         1--2 Wood Log              None            Sand tiles; slow
  `kelp_bed`          2--3 Kelp                  Knife           Shallow water;
                                                                 medium
  `beehive`           1--2 Honey (10 dmg if no   None            Trees, Greenveil
                      smoke: stand in campfire                   and Hearth; long
                      light or hold a torch)
  `fishing_spot`      1 Raw Fish per 4 s cast    Fishing Rod     Shallows and
                                                                 docks; never
                                                                 depletes, 30 s
                                                                 cooldown per spot
  `hardwood_tree`     3--5 Wood Log, 1           Axe tier 2      Greenveil,
                      Hardwood                                   Frostglass; long
  `cotton_shrub`      2--3 Cotton                None            Hearth, Greenveil;
                                                                 medium
  `ember_moss`        1--2 Ember Moss            Knife           Cinder; medium
  `crystal_bloom`     1 Ice Crystal, 1--2        Pickaxe tier 2  Frostglass; long
                      Frost Lichen
  -------------------------------------------------------------------------------

New resource and food items: `clay`, `bone`, `tar`, `salt`, `kelp`
(food, hunger 6), `honey` (food, hunger 12, health 8), `raw_fish`
(ingredient), `cooked_fish` (hunger 25, health 5), `hardwood`,
`cotton`, `ember_moss`, `hide` (new boar drop, 1--2, replaces raw meat
as the vest ingredient), `leather` (tanning rack), `charcoal`
(campfire, 2 wood log), `glass` (furnace, 2 salt + 2 clay), `salted_meat`
(drying rack; hunger 30, never spoils --- items do not spoil in 2.0, so
its value is stack 20), `dried_kelp` (stamina draught ingredient).

## 21. Weapons, tools, armor, consumables (crafting ladder)

The ladder fills the gap between the wooden club and the boss drops.
Tier 1 is hand or workbench from starter resources; tier 2 needs the
furnace or tanning rack; tier 3 needs ember ore, hardwood or boss
materials.

### Weapons

  --------------------------------------------------------------------------------
  Item ID            Name             Tier  Damage  Durability  Type / effect
  ------------------ ---------------- ----- ------- ----------- ------------------
  `sling`            Sling            1     10      80          Ranged, stone ammo,
                                                                range 220
  `bone_spear`       Bone Spear       1     16      70          Reach: 1.5x melee
                                                                range
  `flint_hatchet`    Flint Hatchet    1     14      60          Fast: +25% attack
                                                                speed; harvests
                                                                branches
  `torch`            Torch            1     8       40          Light radius 96,
                                                                burning hits 2/s;
                                                                counts as light for
                                                                beehives and mites
  `short_bow`        Short Bow        2     18      100         Ranged, arrow ammo,
                                                                range 300
  `iron_sword`       Iron Sword       2     26      130         Balanced
  `iron_spear`       Iron Spear       2     22      120         Reach 1.5x
  `wooden_shield`    Wooden Shield    1     --      80          Off-hand: hold to
                                                                block 60% of one
                                                                frontal hit, 2 s
                                                                cooldown
  `iron_shield`      Iron Shield      2     --      150         Off-hand: block 80%
  `hardwood_maul`    Hardwood Maul    2     30      120         Slow (-25% speed),
                                                                staggers non-boss
  `ember_blade`      Ember Blade      3     34      150         Burning hits 4/s 3 s
  `obsidian_edge`    Obsidian Edge    3     32      110         +20% vs bosses
  --------------------------------------------------------------------------------

Ammo: `stone` for slings, `arrow` (1 branch + 1 flint + 1 cotton → 4
arrows, stack 40). Ranged attacks are server-validated projectiles with
a 0.3 s flight; bosses take ranged damage normally except airborne
targets (the Harrow), which only ranged weapons can hit while flying
(for 50% damage).

### Tools

  ----------------------------------------------------------------------------
  Item ID              Name                Tier  Use
  -------------------- ------------------- ----- -------------------------------
  `fishing_rod`        Fishing Rod         1     Fishing spots (2 branch, 2 rope,
                                                 1 flint)
  `ember_axe`          Ember Axe           3     Hardwood and every tree, 2x speed
  `ember_pickaxe`      Ember Pickaxe       3     Ember ore, obsidian, 2x speed
  `talon_knife`        Talon Knife         2     Kite Talon; plants 2x, damage 14
  ----------------------------------------------------------------------------

### Armor and accessories

  -----------------------------------------------------------------------------
  Item ID              Name              Slot        Effect
  -------------------- ----------------- ----------- ---------------------------
  `leather_jerkin`     Leather Jerkin    body        15% reduction
  `bone_mail`          Bone Mail         body        20% reduction, -5% speed
  `iron_cuirass`       Iron Cuirass      body        25% reduction, -10% speed
  `fur_cloak`          Fur Cloak         body        10% reduction, cold immunity
  `hide_hood`          Hide Hood         accessory   Detect range x0.8 (stacks
                                                     with Nell's Soft Step)
  `climbing_boots`     Climbing Boots    accessory   +10% speed on rock tiles
  `honey_charm`        Honey Charm       accessory   Food +20% hunger
  `beacon_sigil`       Beacon Sigil      accessory   Shows every burning beacon
                                                     in the world on the map
  -----------------------------------------------------------------------------

### Consumables

  -------------------------------------------------------------------------
  Item ID              Name               Effect
  -------------------- ------------------ --------------------------------
  `bandage`            Bandage            Health +15 over 5 s (3 fiber)
  `honey_poultice`     Honey Poultice     Health +40 over 8 s
  `antidote`           Antidote           Clears poison, 60 s immunity
  `stamina_draught`    Stamina Draught    Stamina costs 0 for 10 s
  `smoke_pot`          Smoke Pot          Thrown: 4 s cloud, enemies inside
                                          lose target (escape tool)
  `warming_stew`       Warming Stew       (05 §14) cold immunity 6 min
  `firebomb`           Firebomb           Thrown: zone r=1.5, 20 + burn
  -------------------------------------------------------------------------

Recipes for all of the above follow the ingredient logic in 05 §4 and
§12 (every tier-1 item from guaranteed starter resources; tier 2 gated
by a station; tier 3 by island or boss materials). The implementer
writes the recipe rows in `recipes.ts` and the wiki renders them.

## 22. Defensive structures and stations

  ---------------------------------------------------------------------------------------
  Structure ID       Footprint  Health  Station  Recipe (workbench)                Function
  ------------------ ---------- ------- -------- --------------------------------- -------------------------
  `refuge_hut`       3×3        400     --       10 wood log, 6 fiber, 4 rope,     Hideout: door, 4 capacity,
                                                 4 stone                            enemies lose target,
                                                                                    regen 2/s with campfire,
                                                                                    checkpoint, 4-slot shelf
  `palisade`         1×1        200     --       2 wood log, 1 rope                 Blocks movement
  `palisade_gate`    2×1        250     --       4 wood log, 2 rope                 Member-operated door
  `spike_barrier`    1×1        50      --       3 branch, 2 flint                  8 dmg per crossing
  `watchtower`       2×2        300     --       8 wood log, 4 rope, 2 stone        Reveal 10 cells, ranged
                                                                                    +20% range, boss alert
  `signal_beacon`    3×3        350     --       8 stone, 2 clay, 4 wood log        World-wide ping, 320-unit
                                                                                    light 1 game hour per 4
                                                                                    logs, spawn-at-beacon
  `stone_furnace`    2×2        300     furnace  8 stone, 4 clay                    Ingots, glass, charcoal
  `tanning_rack`     2×1        120     tanning  4 branch, 2 rope                   Hide → leather
  `drying_rack`      2×1        120     drying   4 branch, 2 rope                   Salted meat, dried fish,
                                                                                    dried kelp
  `cot`              1×2        80      --       4 wood log, 4 cotton               Inside a hut: sleep to
                                                                                    dawn if all present agree
  ---------------------------------------------------------------------------------------

Enemy damage to structures: Gloam Mite 5, Bramble Boar 20 (charge),
Hollow Sentinel 40, guardians 60, finals 100. Boars and bosses only hit
structures in their path to a target; mites never attack structures.
Repair: 1 wood log or 1 stone per 50 health, 2 s interact.

## 23. Encounter calendar (data)

  ----------------------------------------------------------------------------------------
  Encounter ID          Clock   Rule                        Pool                      First
  --------------------- ------- --------------------------- ------------------------- -------
  `night_hunt`          game    23:00 nightly               gloam_mother,             day 3
                                                            rootcrawler, mirror_shade
  `morning_scavenger`   game    09:00 every 2nd day         carrion_kite              day 2
  `high_tide`           real    every 6 h loaded time       drowned_marauder          6 h
  `colossus_walk`       game    14:00 every 3rd day         hollow_colossus           day 4
  `revenants_dusk`      game    19:00 every 3rd day         castaway_revenants        day 5
  `blood_moon`          game    23:00 every 7th night       any two roaming           day 7
  `guardian_return`     game    2 days after defeat         that guardian             --
  `gate_watch`          real    1 h after gate opens        final boss no-reset       --
  ----------------------------------------------------------------------------------------

Announcement lead: 1 game hour (45 s) for game-clock encounters, 10
real minutes for real-clock ones. Pool choice: `hash(seed, encounterId,
dayNumber)` so the wiki can list it. Blood Moon: double drops, double
mite spawn rate, both bosses on the same island.

## 24. Gems, enhancement and the blacksmith

### Gem items

  Item ID     Name      Category  Stack  Band        Drops
  ----------- --------- --------- ------ ----------- ------------------------------------------
  `crystal`   Crystal   gem       20     +1 to +3    Roaming 1--2 (100%), guardian 2--3, final 3
  `ruby`      Ruby      gem       10     +4 to +6    Guardian 1 (60%), Blood Moon boss 1 (100%),
                                                     final 2
  `diamond`   Diamond   gem       5      +7 to +9    Final 1 (100%), affixed guardian 1 (15%),
                                                     Blood Moon boss 1 (10%)
  `emerald`   Emerald   gem       5      +10 points  Guardian pool B 1 (30%), Blood Moon boss 1
                                                     (50%), final 1

Gems are packable in the satchel and are boss-only: no node, recipe or
POI cache yields them.

### Enhancement table

  Target level   Gem        Base success   On failure              Gold fee (x smith base)
  -------------- ---------- -------------- ----------------------- -----------------------
  +1             Crystal    100%           --                      free
  +2             Crystal    100%           --                      free
  +3             Crystal    100%           --                      free
  +4             Ruby       80%            Gem gone, level kept    x1
  +5             Ruby       60%            Gem gone, level kept    x2
  +6             Ruby       40%            Gem gone, level kept    x3
  +7             Diamond    20%            Gem gone, level kept    x4
  +8             Diamond    10%            Gem gone, level kept    x5
  +9             Diamond    5%             Gem gone, level kept    x6

Effective success = base + smith bonus (0 to +10 points, per world) +
10 points if an emerald is spent, capped at 95%. Levels never drop;
items never break. No cap by item tier: every weapon, armor, tool and
shield can reach +9.

Expected gems from +0 at a +0 smith without emeralds (for the wiki):
+3 = 3 crystals; +6 = about 5.6 rubies more; +9 = about 39 diamonds
more. At a +10 smith with emeralds: +9 = about 11 diamonds. +9 is a
trophy, not a baseline.

### Smith roll (per world, at creation)

`smithBaseFee` is log-uniform between 1,000 and 1,000,000 gold;
`smithBonus = round(10 * log10(smithBaseFee / 1000) / 3)` points, so
1,000 → +0, 10,000 → +3, 100,000 → +7, 1,000,000 → +10. The attempt
fee is `smithBaseFee x` the multiplier above. Repair fee: `smithBaseFee
/ 20` per item (minimum 50 gold). Both are shown before paying.

### Data shape

-   `ItemStack` gains optional `enhance: 0--9`; stacks with a non-zero
    level never merge, and enhanced items always have stack size 1
    (weapons, armor, tools, shields already do).
-   `EnhanceBand { gemItemId, levels: [from, to], successRates: [..],
    feeMultipliers: [..] }` in `game-data`; the table above is three
    bands. Failure is always "gem gone, level kept".
-   Commands: `smith:enhance { itemSlot, gemItemId, useEmerald }`,
    `smith:repair { itemSlot }`; both require the player within 48 units
    of the smithy, the gold on the account, and are validated, charged
    and rolled on the server.
-   Events: `smith:result { success, fromLevel, toLevel, consumed,
    goldPaid }`.

### Smithy POI

  POI ID     Footprint   Placement                                    Reward
  ---------- ----------- -------------------------------------------- -----------------------------
  `smithy`   6×5 tiles   Exactly one per world on a random island     Milestone `smith_found`
                         (any, including the first and the final);    (1 skill point); map marker
                         ≥ 24 tiles from lairs, docks and waystones;  and smith price for all
                         roaming keep-out like a waystone             members

## 25. Gold (data)

Account field `gold` (integer, never negative). Boss purses, rolled on
spawn from the live random stream:

  Boss kind                  Purse (gold)        Notes
  -------------------------- ------------------- ---------------------------------
  Roaming boss               500 -- 2,000        Blood Moon x2
  Guardian (first kill)      2,000 -- 8,000      Guardian Return pays half
  Affixed guardian           x1.5                
  Final boss                 20,000 -- 50,000    
  Hollow Sentinel (mini)     100 -- 300          

Split by damage share among players who damaged the boss (companion
damage credited to the owner); shares floored, remainder to the top
damager. Ledger rows: `boss_purse`, `smith_fee`, `smith_repair`, each
with an idempotency key. No other gold source or sink exists in 2.0;
the market is deferred.

