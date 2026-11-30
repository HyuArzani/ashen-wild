# 07 --- Wiki Content Baseline

**Version:** 2.0 (2026-11-30). This document is the authored half of
the in-app wiki (02 §22, 04 §17). The numbers below are copied from the
catalogue and from 05_GAME_DATA; in the product they are rendered from
`@ashen/game-data` at build time, so this file is the *source for lore
text* and a *reading reference*, not a second copy of the balance.
When a number here and the catalogue disagree, the catalogue wins and
this file is corrected.

Writing rules: - Two or three sentences of description in the game's
voice (mysterious, warm at camp, dangerous beyond the light). - One or
two practical tips a new player would want. - No real-world brand or
other game's names. - Every entry has: id, name, type, stats table,
sources, used-in, description, tips.

## 1. Sections and page template

Sections: Bosses · Enemies · Items · Resources · Weapons & Tools ·
Armor & Consumables · Skills & Characters · Structures & Recipes ·
Islands & POIs · Objectives & Checkpoints.

Page template:

``` text
[icon]  NAME                          type pill · rarity pill
Stats table (from data)
Found in / Dropped by / Crafted at   (computed cross-links)
Used in                              (computed cross-links)
Description                          (lore)
Tips                                 (lore)
Seen marker                          (account, optional)
```

## 2. Bosses

### Thornback Matriarch --- guardian of Hearth Isle
HP 520 · 2 phases · relic: Thorn Relic · always drops Matriarch Tusk

The oldest boar of the isle, her back a hedge of living thorn. She
charges the way the young ones do, but the thorns she sheds stay in the
ground behind her, and the herd answers her bellow.

Tips: dodge sideways, never backwards; her charge is the longest in the
game. The thorn rows fade after eight seconds; fight on the side of the
arena she has not crossed yet. Kill the summoned boars before she
stomps.

### Verdant Stalker --- guardian of Greenveil Isle
HP 460 · 2 phases · relic: Verdant Relic · 50% Stalker Fang

A tall, many-jointed hunter the colour of wet leaves. It fades into the
foliage mid-fight and comes back behind whoever is furthest from the
group.

Tips: stay close together so there is no "furthest" player to ambush.
The spore burst slows; keep a tonic on the hotbar. The rake is two hits,
dodge after the first.

### Mire Hulk --- guardian of Murkmire Isle
HP 700 · 2 phases · relic: Mire Relic

A mound of bog and bone that wakes when the swamp is disturbed. Slow,
heavy, and patient: every slam leaves a pool that keeps hurting long
after the fight has moved on.

Tips: the arena shrinks as pools accumulate; make it move toward the
edges so the centre stays clean. The wade pull is a cue to dodge away,
not toward.

### Rime Colossus --- guardian of Frostglass Isle
HP 800 · 3 phases · relic: Rime Relic · Rime Shard

Glass and old ice in the shape of a sentinel, four times the size. Its
shard walls close off escape routes, and its breath slows everything it
touches.

Tips: shard walls block the Colossus too; use them to break line of
sight during Avalanche. Fight under campfire light if you can place one
near the entrance: cold drains hunger faster everywhere else.

### Ember Wyrm --- guardian of Cinder Isle
HP 760 · 3 phases · relic: Ember Relic · Wyrm Scale

A long, low serpent of cooled lava with a furnace for a chest. It
circles, dives, and leaves burning trails; in its last phase the vents
in the floor join in.

Tips: trails burn for eight seconds; cross them only through a dodge.
Dive lands where you were when the telegraph started, so keep moving.
An Ember Vest makes the fight far more forgiving.

### Gloam Mother --- roaming, night only
HP 380

The queen of the mites, never seen by day. She surfaces beneath the
unwary and calls her brood in waves.

Tips: fight near a campfire so the mites come at you through the light.
When she burrows, keep moving; she surfaces under a standing target.

### Drowned Marauder --- roaming, shoreline
HP 440 · 20% Tide Cleaver

Something that was once a sailor, dragging an anchor and a harpoon along
the tide line. It pulls victims toward the water.

Tips: fight inland of it, never between it and the sea. The tidal sweep
runs along the shore; step up the beach to avoid it.

### Hollow Colossus --- roaming, ruins
HP 600 · 30% Colossus Core

A sentinel that kept growing. Walks forward through three slams in a
row, then sweeps whatever is left standing.

Tips: the slam chain always moves forward; circle rather than retreat.
Hurl Rubble targets the farthest player.

### The Ashen Warden --- final boss
HP 1400 · 3 phases · Warden's Heart · one unique weapon

The Ashen Heart's keeper, awake at last. It calls down ember rain, fills
the arena with ash, and in its last breath summons echoes of every
guardian the party has already beaten.

Tips: during Ash Storm, the three safe circles are shown during the
telegraph; split up so each is reachable. Echoes only use first-phase
attacks; the player who learned that guardian should take its echo.

### Oakmaw --- guardian of Hearth Isle (pool B)
HP 540 · 2 phases · relic: Thorn Relic · Oak Heartwood

An oak so old it forgot it was a tree. It drags itself on roots, flings
seed like sling-stones, and when wounded it weeps sap that knits it
back together.

Tips: carry an axe into the lair. The sap nodes in phase 2 take three
seconds to chop; two players chopping while one dodges is the whole
fight. Root Grasp lands where you stand at the start of the telegraph.

### Antlered King --- guardian of Greenveil Isle (pool B)
HP 500 · 2 phases · relic: Verdant Relic · 40% King's Antler

The stag the forest crowned. It raises walls of bramble to pen you in,
then charges. The walls stop it as surely as they stop you.

Tips: stand with a thicket wall between you and the King and let him
charge into it; the stagger is your best damage window. Stampede lines
are telegraphed as parallel paths; stand between them, not on them.

### Marshlight Choir --- guardian of Murkmire Isle (pool B)
HP 620 · 2 phases · relic: Mire Relic · 35% Marsh Light

Not one creature but a congregation of swamp lights singing in a shape.
Follow one and you drown. At half strength the choir scatters.

Tips: when it splits, kill wisplets; every one you drop is a tenth of
the choir it never recovers. Drowning Mist halves your vision; fight
near the arena wall so you always know where the edge is.

### Glasswing Harrow --- guardian of Frostglass Isle (pool B)
HP 680 · 3 phases · relic: Rime Relic · Harrow Feather

A bird of blown glass and hoarfrost, too large to be a bird. It stays
in the air where nothing you carry can reach it, and comes down only to
breathe a gale.

Tips: this fight is a rhythm. Survive Icicle Rain and the Dive, let
Frozen Gale push you, then sprint in: six seconds on the ground is all
you get. Kael's Snare on landing stretches the window. A Gale Cloak
removes the push entirely.

### Forgelord --- guardian of Cinder Isle (pool B)
HP 820 · 3 phases · relic: Ember Relic · Forge Plate

A smith's idea of a god: a furnace on legs in three plates of slag
armour. It chains you to its anvil and heats the floor.

Tips: hit it right after Hammer Slam to knock off a plate; three plates
down and it takes half again as much damage until its next phase. During
Forge Heat the four obsidian plates on the floor are the only safe
ground. Ysolde halves the heat.

### Carrion Kite --- roaming, day
HP 320

A scavenger bird with a thief's eye. It swoops, grabs whatever is in
your hands, and keeps it until you take it back.

Tips: it steals from the hotbar only; keep your best weapon equipped and
your spare stacks in the bag. Kill it before dusk or watch your things
leave with it.

### Castaway Revenants --- roaming, dusk at abandoned camps
HP 3 × 180 (shared)

Three who did not make it: a brute with a club, a cutter with a knife,
a torchbearer with a flame that will not go out. They pick each other
up.

Tips: bring them all low before finishing any one of them; a revenant
left alone for eight seconds pulls its friends back up. Their journal
tells you who they were.

### Rootcrawler --- roaming, night on Greenveil and Murkmire
HP 420

A blind thing that moves under the ground from root to root, eating as
it goes. Every minute it lives, the island has a little less.

Tips: it surfaces at the node it is eating; follow the shaking bushes.
It returns everything it swallowed when it dies, so the hunt pays for
itself.

### Mirror Shade --- roaming, dusk near shrines
HP 400

Your reflection, stepped out of the shrine's water, carrying your
weapon and your tricks.

Tips: it copies the nearest player's weapon and ability. Walk up to it
holding a field knife and it fights with a field knife. Mira's Ward
heals it; stand back from it when it echoes.

### The Glass Sovereign --- final boss (Frostglass final island)
HP 1400 · 3 phases · Sovereign's Crown · one unique weapon

Where the Ashen Heart's keeper burns, this one freezes. It stops the
hour, splits its lance through pillars of mirror, and in the end calls
up the guardians you already beat.

Tips: Stilled Hour slows you, not the telegraphs; dodge on the same
rhythm. Break line of sight with the pillars rather than standing near
them, because they split the lance. Echoes only know their first-phase
attacks.

### Hollow Sentinel --- mini-boss (landmark guard)
HP 180 · damage 22 · drops Ancient Shard, Stone

A stone guardian bound to an ancient root. Slow, with a telegraphed slam
and a short sweep. Tips: it never leaves its landmark; retreat to reset.

## 3. Enemies

  ID                 Name            HP   Damage  Behaviour                       Drops
  ------------------ --------------- ---- ------- ------------------------------- -----------------------------
  `bramble_boar`     Bramble Boar    65   16      Wind-up charge; open after miss Raw Meat 1--2, fiber 35%
  `gloam_mite`       Gloam Mite      28   8       Pack lunges; retreats under 30% Plant Fiber 1--2
  `hollow_sentinel`  Hollow Sentinel 180  22      Landmark guard; slam and sweep  Ancient Shard, Stone 2--4

Lore: Bramble Boar: "Thorn-backed and short-tempered; the isles' most
reliable meat." Gloam Mite: "Harmless alone, which is never how you meet
them." Hollow Sentinel: "Whatever built it is gone; it is still on
duty."

## 4. Items and resources

  ID               Name            Category    Stack  Source                      Used in
  ---------------- --------------- ----------- ------ --------------------------- ----------------------------------
  `branch`         Branch          Resource    40     Ground, young trees         Axe, pickaxe, knife, club, campfire
  `wood_log`       Wood Log        Resource    30     Young trees                 Workbench, storage, raft, repair kit
  `flint`          Flint           Resource    30     Flint rock                  Axe, pickaxe, knife, reinforced club
  `stone`          Stone           Resource    30     Stone rock                  Campfire, workbench, reinforced pickaxe
  `plant_fiber`    Plant Fiber     Resource    40     Fiber patch                 Rope, axe, pickaxe, raft, vest
  `berry`          Wild Berry      Food        20     Berry bush                  Hunger +10; herbal tonic
  `mushroom`       Field Mushroom  Food        20     Mushroom cluster (2.0)      Hunger +8
  `herb`           Bitter Herb     Ingredient  30     Herb patch                  Herbal tonic
  `raw_meat`       Raw Meat        Ingredient  20     Bramble Boar                Cooked meat, padded vest
  `cooked_meat`    Cooked Meat     Food        10     Campfire                    Hunger +30, health +10
  `rope`           Rope            Crafting    20     Hand (3 fiber)              Nearly every build
  `iron_ore`       Iron Ore        Resource    20     Iron vein (tier-2 pickaxe)  Iron ingot
  `iron_ingot`     Iron Ingot      Crafting    20     Campfire (2.0)              Reinforced axe
  `ancient_shard`  Ancient Shard   Rare        10     Sentinel, Ancient Root      Future recipes
  `reed`           Reed            Resource    40     Murkmire reed bed (2.0)     Rope substitute
  `bog_iron`       Bog Iron        Resource    20     Murkmire (2.0)              Counts as iron ore
  `frost_lichen`   Frost Lichen    Ingredient  30     Frostglass (2.0)            Warming stew
  `ice_crystal`    Ice Crystal     Rare        10     Frostglass (2.0)            Frost club
  `ember_ore`      Ember Ore       Resource    20     Cinder (2.0)                Tier-3 weapons
  `obsidian`       Obsidian        Rare        10     Cinder (2.0)                Ash-edged tools
  `gloam_silk`     Gloam Silk      Crafting    10     Gloam Mother                Silk vest
  `salt_iron`      Salt Iron       Crafting    10     Drowned Marauder            Counts as 2 ingots
  `colossus_core`  Colossus Core   Crafting    5      Hollow Colossus             Stoneplate vest
  `wyrm_scale`     Wyrm Scale      Crafting    5      Ember Wyrm                  Ember vest
  `rime_shard`     Rime Shard      Crafting    5      Rime Colossus               Frost club

Lore samples: Branch: "Dry enough to burn, bendy enough to bind." Iron
Ore: "Dull red rock found beyond the starter shores; the islands get
serious here." Ancient Shard: "It hums. Nobody knows at what."

## 5. Weapons and tools

  ID                   Name                Tier  Damage  Durability  Notes
  -------------------- ------------------- ----- ------- ----------- -------------------------------
  `field_knife`        Field Knife         1     8       50          Harvests plants; weak weapon
  `wooden_club`        Wooden Club         1     18      70          First real weapon
  `reinforced_club`    Reinforced Club     2     24      90          Flint-studded
  `primitive_axe`      Primitive Axe       1     --      60          Fells young trees
  `reinforced_axe`     Reinforced Axe      2     --      120         Faster chopping
  `stone_pickaxe`      Stone Pickaxe       1     --      60          Flint and stone
  `reinforced_pickaxe` Reinforced Pickaxe  2     --      120         Iron veins (2.0)
  `matriarch_tusk`     Matriarch Tusk      boss  28      110         Thornback Matriarch
  `stalker_fang`       Stalker Fang        boss  26      100         +15% attack speed
  `tide_cleaver`       Tide Cleaver        boss  34      140         10% knockback
  `ash_brand`          Ash Brand           final 38      160         Burning hits; Warden only

## 6. Armor and consumables

  ID               Name           Effect                           Source
  ---------------- -------------- -------------------------------- ----------------------
  `padded_vest`    Padded Vest    10% damage reduction             Workbench
  `silk_vest`      Silk Vest      15% reduction, quiet (mites      Workbench + Gloam Silk
                                  detect at half range)
  `stoneplate_vest` Stoneplate    25% reduction, -10% move speed   Workbench + Core
  `ember_vest`     Ember Vest     12% reduction, burn immunity     Workbench + Wyrm Scale
  `night_lens`     Night Lens     +40% night vision radius         Gloam Mother
  `herbal_tonic`   Herbal Tonic   Health +30                       Workbench
  `warming_stew`   Warming Stew   Hunger +25, cold immunity 6 min  Campfire (2.0)
  `boat_repair_kit` Repair Kit    Repairs a raft dock              Workbench

## 7. Skills and characters

**Rowan, Trail Forager.** Passive Woodwise: +15% wood gathering speed.
Active Quick Harvest (45 s): 10 s of 1.5x gathering speed and +1 yield
on the next harvest. Skills: Efficient Chopper (+5% tree speed), Careful
Hands (10% chance to save tool durability), Trail Sense (reveals nearby
nodes). Lore: "Knows which branch will snap and which will burn."

**Mira, Field Medic.** Passive Steady Hands: healing items +15%. Active
Herbal Ward (60 s): 6 s healing field, 4 health/s in a 96-unit radius.
Melee -5%. Skills: Prepared Remedies (+5% healing), Gentle Recovery
(ward lasts 1.5x), Forager's Eye (reveals herb patches). Lore: "Keeps
the party standing, and keeps count of who owes her."

**Bram, Stone Warden (2.0).** Passive Bulwark: 10% less damage from
bosses and elites. Active Brace (40 s): 4 s of 50% damage reduction,
immunity to pull, push and slow, and a taunt on enemies within 160
units. Gathers 10% slower. Skills: Steadfast (Brace 6 s), Mason's Eye
(+1 stone and flint per harvest), Shield Wall (allies near a bracing
Bram take 25% less). Lore: "Built the first wall on the isle and has
not stopped standing behind it."

**Tessa, Tidecaller (2.0).** Passive Sea Legs: +25% speed on sand and
shallows. Active Lantern Flare (50 s): reveals 8 map cells around her
and marks enemies and bosses for 10 s. Melee -5%. Skills: Cartographer
(12 cells), Beachcomber (+1 shoreline yield), Harbor Light (flare also
discovers POIs). Lore: "Reads a coastline the way others read a face."

**Kael, Ash Hunter (2.0).** Passive Hunter's Mark: +10% melee damage
against enemies that are telegraphing or recovering. Active Snare (35
s): a 200-unit rope throw that roots the first enemy for 3 s or slows a
boss 40%. Hunger drains 15% faster. Skills: Keen Edge (+5% melee),
Trapper (4.5 s), Scavenger (10% double drops). Lore: "Counts a fight in
openings, and eats like it."

**Ysolde, Emberwright (2.0).** Passive Hearthkeeper: 1 health/s in
campfire light; cold and heat at half strength. Active Kindle (60 s): a
20 s ember that counts as campfire light. Max health 90. Skills: Slow
Burn (30 s), Thrifty Hands (10% ingredient refund), Warm Meals (+25%
hunger from food eaten in firelight). Lore: "Where she sits, there is a
camp."

**Nell, Shadewalker (2.0).** Passive Soft Step: enemies notice her at
60% range. Active Veil (45 s): 5 s of being nobody's target. Armor 25%
weaker on her. Skills: Long Shadow, Quiet Hands, Backstab. Lore: "If
you saw her, she wanted you to."

**Garrick, Beastbinder (2.0).** Passive Kinship: boars leave him be.
Active Call Hound (90 s): a hound for 30 s that fights and draws
enemies. Melee -5%. Skills: Loyal, Fetch, Pack Sense. Lore: "Never
alone on an island, by choice."

**Sunniva, Stormcaller (2.0).** Passive Static: a tenth of her hits
arc to the next enemy. Active Thunderclap (40 s): a ring that staggers
the small and stings the large. Max hunger 80. Skills: Overcharge,
Rolling Thunder, Storm Eye. Lore: "The sling was her first storm."

**Piet, Tinker (2.0).** Passive Handy: tougher, faster building. Active
Spike Trap (45 s). Melee -10%. Skills: Reinforced, Trapper's Craft,
Salvage. Lore: "Measures an island in walls."

**Paths.** After 3 skill points each character picks one of two Paths
that changes their active ability (02 §5). The wiki shows both Paths
on the character's page with the two Path nodes each.

Skill points: first craft, campfire, workbench, first night, raft,
second island, first kill, and the 2.0 completion milestones (05 §16).

## 8. Structures and recipes

Campfire (cooking, light, checkpoint), Workbench (tools, equipment,
storage and raft recipes), Storage Box (16 shared slots), Raft Dock
(travel), Waystone (checkpoint, generated), Boss Lair (generated),
Final Gate (generated). Recipes render from the catalogue with
ingredient links.

Defence and refuge (2.0, 05 §22): **Refuge Hut** --- "Shut the door and
the night forgets you. Not the bosses." Hideout with a door, regen
beside a campfire, a shelf and a checkpoint. **Palisade** and **Gate**
--- walls enemies must break. **Spike Barrier** --- a row of flint that
bites. **Watchtower** --- see ten cells and hear a boss coming.
**Signal Beacon** --- "Four logs and everyone on the island knows where
you are." Lights the map for every member of the world and offers them
a spawn beside you. Stations: Stone Furnace, Tanning Rack, Drying Rack,
Cot.

Collecting (2.0, 05 §20): clay banks, bone piles, tar pits, salt flats,
driftwood, kelp beds, beehives (bring fire), fishing spots (rod),
hardwood trees (tier-2 axe), cotton shrubs, ember moss, crystal blooms.

Arsenal (2.0, 05 §21): sling and short bow (ranged, the only way to hit
the Harrow in the air), bone and iron spears (reach), flint hatchet
(fast), torch (light and fire), wooden and iron shields (block), iron
sword, hardwood maul, ember blade, obsidian edge. Armor: leather
jerkin, bone mail, iron cuirass, fur cloak; accessories hide hood,
climbing boots, honey charm, beacon sigil. Consumables: bandage, honey
poultice, antidote, stamina draught, smoke pot, firebomb.

## 9. Islands and POIs

Hearth Isle (start, low threat, Thornback Matriarch), Greenveil Isle
(herbs, iron, Verdant Stalker), Murkmire Isle (poison pools, reeds, bog
iron, Mire Hulk), Frostglass Isle (cold, ice crystal, Rime Colossus;
final-island candidate), Cinder Isle (heat vents, ember ore, Ember Wyrm;
final-island candidate).

POIs: Abandoned Camp (supplies), Overgrown Shrine (tonic recipe), Broken
Watchtower (map reveal), Shipwreck (raft materials), Ancient Root
(shard, Sentinel), Waystone (checkpoint), Boss Lair (guardian), Final
Gate (Warden).

## 10. Objectives and checkpoints

**How a world ends.** Defeat the final boss, or chart 100% of the
archipelago. Either one starts the Aftermath: ten real minutes to pick
up the drops and pack your satchel, then everyone is sent back to the
directory and the world is gone. The final boss's loot scatters across
the arena and goes to whoever grabs it first, as long as they landed a
hit on the boss. Be there: nobody packs for you. What you packed and the gold you
earned are all that leaves with you; skill points and Paths stay with
the world.

**Guardians and relics.** Each island but the last has a guardian in a
lair. Its first death in a world drops a relic. The final island's dock
appears on the map after two guardians fall; its gate opens when every
relic is delivered.

**Checkpoints.** Touch a waystone or light your own campfire to set
where you return to: after death, after leaving, after a server
restart. One active checkpoint per player per world.

**Satchel.** Four stacks go with you between worlds. Pack when you
leave, unpack at any checkpoint. Relics and kits stay behind.

## 11. Encounter calendar

Every world keeps the same calendar (02 §24). The wiki's calendar tab
lists it, and a world's own page shows the next seven nights with the
rolled bosses.

-   **Night Hunt**, 23:00 every night from day 3: Gloam Mother,
    Rootcrawler or Mirror Shade on the busiest island. Announced at
    22:00.
-   **Morning Scavenger**, 09:00 every second day: the Carrion Kite.
-   **High Tide**, every 6 real hours the world is loaded: the Drowned
    Marauder on a shore near you. Ten minutes' warning.
-   **Colossus Walk**, 14:00 every third day from day 4.
-   **Revenants' Dusk**, 19:00 every third day from day 5, at an
    abandoned camp.
-   **Blood Moon**, every seventh night: two bosses, double drops,
    twice the mites.
-   **Guardian Return**: a beaten guardian is back two days later,
    without its relic.
-   **Gate Watch**: for one real hour after the Final Gate opens, the
    final boss keeps its phase between attempts.

Nothing on the calendar spawns within twenty tiles of a waystone,
campfire, hut or burning beacon.
## 12. Gems and the blacksmith

**Crystal.** "Cloudy, common, and never lets you down." +1 to +3, no
risk. Every boss carries a few.

**Ruby.** "Warm to the touch, and not always willing." +4 to +6 at 80,
60 and 40 percent. A miss costs the ruby, nothing else.

**Diamond.** "Found once, spent once." +7 to +9 at 20, 10 and 5
percent. A miss costs the diamond and nothing else; the item keeps its
level, and the next diamond has to be found again.

**Emerald.** "A thumb on the scale." Spent beside a ruby or diamond, it
adds ten points to that one roll.

**The Wandering Smith.** One per world, on any island. Finding the
smithy marks it for everyone, shows the smith's price, and earns a
skill point. Every smith sets their own price in gold and the dearer
ones are better at it: a thousand-gold smith adds nothing to your odds,
a million-gold smith adds ten points. The smith enhances, repairs for
gold, and tells you the odds before you pay. The smith cannot be
attacked, and roaming bosses give the forge a wide berth.

**Gold.** Bosses carry purses. When one dies the purse is split by who
did the damage: deal three quarters of it and three quarters is yours.
Gold stays on your account when a world ends and is spent at the smith;
a market comes later.

What a level does: weapons +4% damage per level, armor +1 point of
reduction, tools +5% speed, shields +3 points of block, and every kind
+5% durability. The gem page shows the expected number of gems for
each level so nobody is surprised that +9 is rare.

