# 05 --- Initial Game Data Catalogue

**Purpose:** Data-driven starting balance. All numbers are provisional
and must be tuned through playtests. Keep data separate from scene
logic.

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
  -------------------------------------------------------------------------------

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
  ------------------------------------------------------------------------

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
player as well. Do not make solo play impossible.

## 8. Structures

  Structure ID    Footprint   Function
  --------------- ----------- ----------------------------------------
  `campfire`      2×2 tiles   Cooking, light, safe camp anchor
  `workbench`     2×2 tiles   Tools, equipment, storage/boat recipes
  `storage_box`   2×1 tiles   Shared container, persistent contents
  `raft_dock`     3×2 tiles   Island travel point

## 9. Island templates

  -------------------------------------------------------------------------
  Island ID           Theme             Resources         Threat
  ------------------- ----------------- ----------------- -----------------
  `hearth_isle`       Temperate starter Branch, wood,     Low
                      forest            flint, stone,     
                                        berries, fiber    

  `greenveil_isle`    Dense woodland    More wood, herbs, Low--medium
                                        mushrooms,        
                                        wildlife, limited 
                                        iron              

  `murkmire_isle`     Future swamp      Herbs, reeds,     Medium
                                        rare fungi        

  `frostglass_isle`   Future cold       Iron, cold-region Medium--high
                      island            ingredients       

  `cinder_isle`       Future volcanic   High-tier ore,    High
                      island            ember materials   
  -------------------------------------------------------------------------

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
