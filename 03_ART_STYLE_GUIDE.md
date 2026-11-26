# 03 --- Art Style Guide

## 1. Art direction statement

ASHEN WILDS uses **expressive illustrated vector art**: clean shapes,
slightly irregular silhouettes, restrained outlines, layered flat
colors, and selective soft shading. The result should feel handcrafted,
atmospheric, readable, and friendly enough for a broad audience while
retaining mystery.

This is not pixel art, not photorealism, and not a generic mobile-game
glossy style. It must be an original visual identity.

## 2. Visual pillars

1.  Silhouette first: characters, creatures, trees, and interactables
    are recognizable at gameplay scale.
2.  Shape language: organic curves for nature, angular shapes for
    ancient/hostile structures, rounded forms for friendly objects.
3.  Controlled detail: large shapes read at a glance; small decorative
    details must not obscure interaction.
4.  Consistent line language: similar outline weight and corner
    treatment across all assets.
5.  Warm safe spaces / cool dangerous spaces: campfire warmth contrasts
    with dusk/night blues and muted greens.
6.  Vector scalability: assets should remain crisp across desktop and
    mobile resolutions.

## 3. Camera and composition

-   Angled top-down 2D perspective, approximately 3/4 overhead.
-   Character top surfaces and front-facing sides both visible.
-   World objects use a consistent implied light direction from
    upper-left.
-   Gameplay camera follows the player smoothly with a small look-ahead.
-   Depth sorting is based primarily on world Y position; large objects
    may require separate ground, body, and canopy layers.
-   Keep important interactable silhouettes visible and avoid heavy
    foliage overlap.

## 4. Palette

Suggested palette (tune during visual prototype):

  Role           Hex         Usage
  -------------- ----------- ----------------------------
  Deep pine      `#28372D`   Deep foliage, dark UI
  Forest green   `#52634A`   Main vegetation
  Sage           `#89916A`   Secondary vegetation
  Dry grass      `#B6A477`   Ground accents
  Bark           `#80614C`   Wood, soil, leather
  Dusk plum      `#453D48`   Shadows, night atmosphere
  Charcoal       `#20232B`   UI, deepest shadow
  Ember gold     `#D9B96C`   Firelight, rare highlights
  Mist blue      `#8299A3`   Fog, water, cold regions
  Bone           `#E7DDC5`   UI text, pale materials

Do not use every color in every asset. Each biome should have a
restrained sub-palette.

## 5. Shape and outline rules

-   Use organic asymmetry; avoid perfect circles and mechanically
    uniform trees.
-   Prefer 2--3 major silhouette masses per small prop.
-   Outlines should be dark, colored variants of the fill, not pure
    black everywhere.
-   Outline thickness should scale consistently with the asset's
    intended display size.
-   Use highlights sparingly; avoid excessive gradients.
-   Avoid noisy textures that compete with map readability.
-   Important pickups and resource nodes need a clear silhouette and
    optional subtle highlight.

## 6. Asset scale and export standards

These are production starting points, not immutable pixel dimensions.
Validate in Phaser at the chosen camera zoom.

  Asset                 Working source canvas
  --------------------- -----------------------------
  Player character      128×160 logical px
  Small creature        96×96
  Large creature        160×160
  Small resource node   96×96
  Tree / large prop     192×256
  Ground tile / decal   128×128
  Item icon             96×96
  UI icon               48×48
  POI composition       Modular, typically 512×512+

Author vector masters in SVG or an equivalent vector source. Export
raster atlases at 1x and 2x (and 3x only if needed). Keep transparent
padding consistent. Use texture atlases to reduce draw calls.

## 7. Character design

-   Readable silhouette at normal gameplay zoom.
-   Head/body proportions slightly exaggerated, but avoid chibi
    proportions unless consistently applied.
-   Distinct color accent per character.
-   Clothing and equipment should communicate role without class
    stereotypes.
-   Animation should preserve body volume and avoid line-weight flicker.
-   Required MVP animations: idle, walk/run, gather, attack, dodge, hit,
    death, respawn, ability.
-   Each animation should have a consistent pivot/foot anchor.

Character concepts: - Rowan: practical forager, layered earth-tone
clothing, rope and tool details. - Mira: field medic/herbalist, pale
sage and muted gold accents, herb satchel. These are original concepts;
do not imitate existing copyrighted character designs.

## 8. Environment design

### Ground

-   Large readable terrain shapes; use decals for grass, stones, leaves,
    and paths.
-   Tile seams must be invisible at gameplay zoom.
-   Avoid overly busy repeated patterns.

### Trees and vegetation

-   Separate trunk/body and canopy when useful for player occlusion.
-   Use a consistent top-left light direction.
-   Canopy should cast a soft stylized shadow.
-   Provide damaged/depleted states for harvestable trees.

### Water and coast

-   Water uses broad color masses, subtle wave/foam accents, and clear
    shoreline boundaries.
-   Distinguish shallow water, deep water, and land collision.
-   Shoreline should read clearly on small mobile screens.

### POIs

-   Landmark silhouette must be recognizable from the map view.
-   Use a small number of large focal props rather than many tiny
    decorative objects.
-   Provide discovered-map icon art separate from in-world art.

## 9. Creature design

-   Each enemy needs a distinct silhouette, movement rhythm, and attack
    tell.
-   Threat level should be readable through size, posture, sound, and
    animation.
-   Attack telegraphs use ground shapes or motion cues; avoid relying on
    color alone.
-   Death/drop animation should be short and readable.
-   Do not use excessive gore; tone is eerie adventure, not graphic
    horror.

## 10. UI art direction

-   Panels: dark charcoal or deep forest, subtle paper/wood texture.
-   Borders: thin warm neutral strokes; avoid ornate framing that
    reduces usable space.
-   Buttons: large rounded/soft-corner vector shapes with clear
    pressed/disabled states.
-   Item slots: consistent square frames; item icon centered with
    quantity label.
-   Typography: readable sans-serif for gameplay; optional expressive
    display face for titles only.
-   Text contrast must meet practical accessibility expectations.
-   Mobile controls must remain clear of gameplay-critical areas.

UI components: - Main menu, world creation, lobby, character select. -
HUD: health, hunger, stamina, hotbar, active ability, day/time. -
Inventory, crafting, map, journal/discovery. - Interaction prompt, loot
cache marker, party status. - Death/respawn, reconnect, save/loading,
settings.

## 11. Animation and VFX

-   Prefer short, expressive loops with clean anticipation and
    follow-through.
-   Use squash/stretch sparingly and consistently.
-   Gather feedback: tool impact, resource wobble, small particles,
    pickup pop.
-   Combat: wind-up tell, attack arc/impact, hit flash (reduced-flash
    alternative), hit reaction.
-   Environment: leaves sway, water shimmer, fire flicker, dust motes.
-   Night: layered fog and controlled vignette; never obscure enemy
    telegraphs.
-   Use pooled particles; cap simultaneous effects on mobile.

## 12. Asset naming and organization

Suggested structure: - `characters/rowan/rowan_idle_01` -
`characters/mira/mira_walk_01` - `enemies/bramble_boar/boar_charge` -
`environment/trees/ash_tree_full` -
`environment/ground/forest_grass_a` - `items/resources/flint` -
`items/tools/primitive_axe` - `ui/icons/health`

Use lowercase snake_case or a consistent kebab-case policy; choose one
and enforce it. Include source vector, exported PNG/WebP, and metadata.

## 13. AI asset-generation prompt template

Use this template for original assets:

> Create an original ASHEN WILDS \[asset type\] in a cohesive expressive
> vector-illustration style. Angled top-down 3/4 view consistent with a
> 2D survival adventure. Use restrained forest-earth palette, organic
> asymmetrical shapes, dark colored outlines, clean readable silhouette,
> subtle upper-left lighting, limited shading, no text, no UI,
> transparent background for isolated sprites. Keep the full object
> inside the canvas with consistent scale and anchor. Do not imitate any
> existing game's characters, assets, or exact art style.

For a sprite sheet, specify exact frame count, equal cell dimensions,
consistent pivot, no labels, no borders, and one animation per sheet.
Always review assets together in an in-game scene to verify consistency.
