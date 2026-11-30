# Pineapple Social Café art

Art: Kenney.nl (CC0) + PineappleChat

The Kenney downloads were blocked by the workspace network proxy. All 40 avatar parts, eight furnishings, and three café fixtures shipped here are original PineappleChat SVGs. PineappleChat dedicates this artwork to the public domain under [CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/).

The following CC0 packs were requested as sources. This release contains no files from either pack, so there are no Kenney license files to redistribute.

- [Kenney Modular Characters](https://kenney.nl/assets/modular-characters)
- [Kenney Furniture Kit](https://kenney.nl/assets/furniture-kit)

## Sprite sheets

| Sheet | Size in pixels | Sprites |
| --- | --- | --- |
| `avatar-parts.png` | 768 × 640 | 40 avatar layers, including six skin tones |
| `furniture.png` | 640 × 336 | Eight furnishings plus the floor, café bar, and neon pineapple sign |

`atlas.json` maps each sprite ID to its PNG filename (`sheet`) and pixel rectangle (`x`, `y`, `w`, `h`). Coordinates start at the sheet's upper-left corner. Preserve the transparent padding when stacking avatar layers, since every layer shares the same 96 × 128 frame.

For a dressed avatar, draw the body first, then pants, shoes, top, face, hair, and any accessories. Draw a bag over the top and glasses over the face. A cap can replace the hair layer. The body layer contains the contact shadow.

The `svg/` directory contains the editable sheets and standalone copies of the repeatable floor tile, café bar counter, and neon pineapple sign. Export the two sheet SVGs at their intrinsic dimensions to recreate the PNGs.
