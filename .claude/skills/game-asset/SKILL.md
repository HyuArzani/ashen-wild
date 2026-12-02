---
name: game-asset
description: Create or revise ASHEN WILDS game art as hand-written SVG masters (characters, enemies, bosses, resource nodes, trees, ground tiles, structures, props, POIs, item icons, UI and map icons). Use whenever an asset under apps/web/public/assets is added, redrawn or reviewed.
---

# ASHEN WILDS asset production

Assets are SVG files written by hand as code, in
`apps/web/public/assets/`. Phaser rasterises them at load
(`apps/web/src/game/assets.ts`), React uses them as images. There is no
image generator, no raster art and no build step. `03_ART_STYLE_GUIDE.md`
is the art direction; this skill is how to execute it so a new asset
sits next to the existing 42 without standing out.

## 1. Before drawing

1.  Read the subject's catalogue entry in `packages/game-data/src/content/`
    (size, footprint, role, tier) and its lore in `07_WIKI.md`, plus the
    matching section of 03 (§7 characters, §8 environment, §9 creatures,
    §9a bosses, §10 UI).
2.  Open two or three existing assets of the same family and read their
    SVG source. Match their construction, not just their look.
3.  Decide the display size in world units (one tile is 32) and from it
    the master canvas (§2). Write down the foot anchor before the first
    path.

## 2. Canvas, scale and anchor

Master size = display size × 4 for everything in the world; × 2 for
item, UI and map icons.

| Family | Display (world units) | Master viewBox | Folder |
| --- | --- | --- | --- |
| Player character | 32×40 | 128×160 | `characters/<id>/` |
| Small enemy | about 26×24 to 48×32 | ×4 | `enemies/<id>/` |
| Tall enemy | 40×60 | 160×240 | `enemies/<id>/` |
| Boss (3--4× its biome's common enemy) | about 128×96 to 192×160 | ×4 | `enemies/<id>/` |
| Resource node | about 30×26 to 36×30 | ×4 | `environment/nodes/` |
| Tree, large prop | 48×64 | 192×256 | `environment/trees/`, `environment/props/` |
| Ground or water tile | 32×32 | 128×128 | `environment/ground/`, `environment/water/` |
| Structure | footprint tiles × 32, plus overhang | ×4 | `structures/` |
| POI landmark | modular, 64×64 and up | ×4 | `environment/props/` |
| Item icon | 48×48 | 96×96 | `items/<category>/` |
| UI icon, map icon | 24×24 | 48×48 | `ui/icons/`, `ui/map_icons/` |

-   Root element exactly:
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 W H" width="W" height="H">`.
-   Second line is a comment: subject, the read you are going for,
    facing, and the anchor, for example
    `<!-- Bramble boar: low, heavy, thorny back. Faces right; flipped at runtime. Feet at y=118. -->`.
-   Anchor: standing things rest on a foot line 8--12 master px above
    the bottom edge, centred horizontally. Every state of one subject
    (full, depleted, phases, poses) uses the same canvas and the same
    foot line, so swapping textures never makes it jump.
-   Keep at least 4 master px clear of every edge, strokes included.
-   Creatures face right (east); the game flips them. Characters face
    the camera.

## 3. Style rules

-   **View:** 3/4 overhead. Show the top surface and the front side.
    Light comes from the upper left.
-   **Silhouette first:** 2--3 large masses, slightly irregular. No
    perfect circles for natural things, no mirror symmetry in organic
    shapes. The subject must be recognisable at 1× display size on the
    contact sheet; if it is not, simplify, do not add detail.
-   **Construction order, back to front:** ground shadow, far limbs,
    body mass with outline, lighter top-left plane, darker lower-right
    plane, features, small highlight accents. Most assets are 8--20
    elements. If you need more than about 30, the design is too busy.
-   **Outline:** a dark shade of the fill it surrounds, never black.
    `stroke-width` 4--5 on main masses, 3 on small parts, on a ×4
    master (2--3 on a ×2 icon). Always `stroke-linejoin="round"`, and
    `stroke-linecap="round"` on open strokes.
-   **Shading:** flat fills only. One lighter plane and one darker
    plane per mass; the dark plane may be the deep colour at
    `opacity="0.55"`. No gradients on sprites, no blur, no texture
    noise.
-   **Ground shadow:** world objects and enemies carry a baked
    `<ellipse>` at the foot line, `fill="#20232b"`, opacity 0.24--0.26
    (0.18 for depleted states). Player characters do not: the game
    draws their shadow.
-   **Tiles:** a full-bleed base `<rect>` in the terrain colour plus a
    few low-contrast blobs and marks (shades within about 3% of the
    base). Nothing may touch or cross an edge, so seams stay invisible.
-   **Icons:** item icons fill 70--80% of the canvas, no ground shadow,
    readable on charcoal. Map icons sit on a `#20232b` disc with a
    `#e7ddc5` ring.
-   **States:** a depleted node keeps its silhouette family, loses its
    resource detail, and goes slightly greyer and flatter. A boss phase
    is a visible costume change (cracked shell, exposed core), not a
    recolour.
-   **Tone:** eerie adventure. No gore, no text, no logos, nothing that
    imitates another game's characters or style.

## 4. Palette

Core palette from 03 §4:

| Name | Hex | Name | Hex |
| --- | --- | --- | --- |
| Deep pine | `#28372d` | Dusk plum | `#453d48` |
| Forest green | `#52634a` | Charcoal | `#20232b` |
| Sage | `#89916a` | Ember gold | `#d9b96c` |
| Dry grass | `#b6a477` | Mist blue | `#8299a3` |
| Bark | `#80614c` | Bone | `#e7ddc5` |

Established extras: berry red `#9c3b4a`, herb green `#6f8a5c`, sand
`#d8c9a0`, rock `#7a746c`, pale stone `#a39e96`, rust `#c0714f`, skin
`#d9b99a`, dark leather `#5a4334`, flame core `#fbe9b4`.

-   Lowercase six-digit hex, written as attributes (`fill`, `stroke`).
-   Shades are allowed and expected: derive an outline or plane by
    darkening or lightening a palette colour, and reuse shades already
    present in sibling assets before inventing one.
-   One subject uses a restrained sub-palette: usually 5--9 colours,
    seldom more than 14. One accent colour per character and per boss;
    the six character accents must stay distinguishable at map-marker
    size.
-   Warm colours mean safe (fire, camp), cool colours mean danger
    (night, hostile). Ember gold is for firelight and rare things; do
    not spend it on common props.

## 5. Technical limits

-   Allowed elements: `svg`, `g`, `path`, `rect`, `circle`, `ellipse`,
    `line`, `polygon`, `polyline`. Presentation attributes only.
-   Not allowed: `<text>`, `<image>`, `<style>`, `<script>`, `<filter>`,
    `<mask>`, `<pattern>`, `<foreignObject>`, external references, pure
    black. Avoid gradients; the only accepted use is a soft glow on a
    light source, and prefer stacked translucent shapes even there.
-   Coordinates are whole numbers or one decimal. Prefer relative path
    commands (`q`, `l`, `h`, `v`) as the existing files do.
-   A master stays under 6000 bytes.
-   File names are lowercase snake_case: `<subject>.svg`,
    `<subject>_depleted.svg`, `<short>_<anim>_01.svg` for creatures and
    characters (`boar_idle_01.svg`). The texture key and the manifest
    entry are the frontend engineer's; you supply the path and sizes.

## 6. Review loop (required)

Never hand over an SVG you have not looked at.

``` bash
node .claude/skills/game-asset/contact-sheet.mjs tmp-shots/art-<name>.png <new.svg>... <sibling.svg>...
node .claude/skills/game-asset/contact-sheet.mjs tmp-shots/art-icons.png --div=2 <icon.svg>...
```

The script lints each file (exit code 1 on a rule from §5) and renders
every asset at 1× and 2.5× display size on grass, sand, forest floor
and night backgrounds. Always include two or three existing assets of
the same family on the sheet. Then open the PNG with the Read tool and
check, in this order:

1.  At 1×: is the silhouette recognisable and distinct from its
    siblings? This is the size players see.
2.  Does it read on all four backgrounds? A green bush on forest floor
    and a dark creature at night are the usual failures; fix with the
    outline shade or a lighter top plane, not with a glow.
3.  Next to its siblings: same outline weight, same level of detail,
    same light direction, same relative size?
4.  Foot line and shadow where they should be; states aligned with each
    other.
5.  Nothing clipped at the canvas edge.

Fix and re-render until all five hold. Expect two to four rounds for a
character or boss. Delete nothing in `tmp-shots/` that is not yours.

## 7. Handoff

Report one row per file so the frontend engineer can wire it into
`apps/web/src/game/assets.ts` without opening the SVG:

| File (under `/assets`) | Catalogue id | Display W×H | Anchor | Facing | Notes |
| --- | --- | --- | --- | --- | --- |
| `enemies/thorn_matriarch/matriarch_idle_01.svg` | `thorn_matriarch` | 144×96 | foot y=372 of 384 | right | accent ember gold; phase 2 is `matriarch_phase2_01.svg` |

Also give: the contact sheet path, the debris or accent tint as hex
when the subject needs one (gather particles, telegraph colour), and
anything you could not make read at 1×.
