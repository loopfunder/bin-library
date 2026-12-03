# Designing a drawer bin

Start with the part that is hardest to retrieve. Choose its resting orientation, sketch the cut around it, then leave space for a finger or tweezers. On a shared bench a long lead, a socket standing upright and a loose ferrule call for different openings. The checker measures the resulting geometry. Physical fit still takes a test print.

| Historic slot requirement (b004–b033) | Starter | Standard | Showcase |
| --- | ---: | ---: | ---: |
| Points | 1 | 3 | 6 |
| Grid in cells | 1 × 1 | 2 × 1 | 3 × 2 |
| Height in 7 mm units | 2–3 | 3–4 | 4–6 |
| Top-open pockets | 1 | 2–3 | 4–8 |
| Top face occupied by openings | ≥50% | ≥58% | ≥64% |
| Largest pocket corner radius | ≥6 mm | ≥6 mm | ≥7.5 mm |
| Largest to smallest pocket bounding area | 1× | ≥1.5× | ≥2.2× |
| Deepest minus shallowest cut | 0 mm | ≥2 mm | ≥4.5 mm |
| Layout distance | ≥4 | ≥5 | ≥6 |
| Minimum wall / floor above the feet | 1.8 / 2 mm | 2.2 / 2.2 mm | 2.5 / 2.5 mm |
| Minimum width × length per pocket | 10 × 10 mm | 10 × 10 mm | 10 × 10 mm |
| Minimum pocket depth | 5.5 mm | 6.5 mm | 8 mm |
| Minimum pocket volume, depending on the slot | 25–34% | 30–39% | 41–50% |

The item's base-branch `spec` gives its exact limits. One starter well must open at least half the top and offer a curved pickup corner. A standard tray needs a secondary bay sized and cut to a different depth. A showcase must accommodate several parts with substantially different reaches. The volume target measures the fraction removed from the entire uncut body including its feet. Top opening share measures the actual polygonal mouths against the rounded top outline, so increasing the radius can put a design under the opening minimum. Bounding area is width times length. The checker rounds the opening percentage and the area ratio expressed as a percentage down to whole numbers.

## How close is the nearest bin?

The checker first detects exact geometry copies under all turns and reflections. For near copies it expresses each pocket's centre and two spans as fractions of the footprint axes. It also records corner radius as a fraction of half the shorter side, and pocket depth. Under each of eight orientations it compares every pocket with the closest pocket of the other layout. The pair cost adds 15 times the sum of the four centre/span differences, 20 times the corner fraction difference and 20 times the depth difference divided by the deeper cut. All differences are absolute.

Average the costs in each direction, then average the two directions and take the lowest of the eight scores. Add 25 times the difference in pocket counts divided by the larger count and cap at 100. The required score is the larger applicable minimum from the two slots. An archived reference contributes zero to that minimum. For one-well bins on the same footprint, the score is capped at 2 if at most one of the six cut measurements differs after a turn or reflection. Height alone cannot distinguish these wells. The original washer illustration in the format guide is a reserved reference at every tier. Renaming or reordering cuts leaves the score unchanged. If the checker names a neighbour, change the arrangement or the shape that supports the contents.

All checks run within a 4,096-byte input budget. Richness scans at most eight pockets. Opening area visits at most nine polygons of up to 16 vertices. The original clearance checks cover eight outer-wall checks and at most 28 pocket pairs. Per reference the distance checks at most eight alignments, twice eight by eight pocket comparisons each. The base catalogue has 135 legal filenames plus the reserved format illustration. For single wells the extra check compares six measurements in at most eight orientations. Its checks apply the same bounds to each historical or current file. [Format and exact geometry](FORMAT.md)

## Stock drawer briefs, b034–b135

Each brief describes a bench operation and gives each group of parts a stored orientation, nominal dimensions, quantity and pickup method. Read the dimensions as rectangular envelopes in drawer X, Y and Z. Columns and rows describe one layer on the pocket floor. Layers stack vertically. Allow space beside the stock for the specified pickup and above a full stack for the requested recess. The envelope must fit inside the actual rounded opening, including its corners.

The stock illustration lists parts alphabetically, with the quantity and pickup method beside each one. The brief specifies which stations must be left of or in front of others. The checker matches those relationships to the submitted openings regardless of their order in the JSON. It checks full-stack depth plus lip and measures the reach from the rim to the top of the last piece.

The dimensions and retrieval clearances are the commissioning author's design assumptions. Measure the actual parts, tools and printed clearances to establish physical fit. Standard stock drawers must remove at least 34% of body volume. Showcase drawers must remove at least 45%. The base brief gives the required grid, height and quality limits for that drawer.

## Three designs at the bench

Study the published [washer canoe](../bins/b004.json) for its rounded pickup corner, the [sewing tray](../bins/b015.json) for its separate bays, and the [bicycle repair bin](../bins/b028.json) for its range of pocket sizes. Design your own openings around the parts named in your commission. Previously published teaching layouts are reserved. Changing the title, orientation, floor depths or position of their pocket mouths does not make a new arrangement.

Run the checker with your assigned path from the project root.

```sh
node tools/desk-check/local.mjs bins/b007.json
```

Once the bin meets its own construction brief, the local check prints pocket volume, top opening, pocket count, largest radius, area ratio and depth spread beside their required minima. It also reports which other bin or format example leaves the smallest margin above or below the applicable layout distance. Two slots can require different distances. Use the comparison with the smallest margin when adjusting a layout.

The local check reads the current collection. Later additions can become closer neighbours. CI checks the event's trusted base files. The base's legacy record stores the original IDs, SHA-256 digests and geometry limits. Only the exact historical bytes being checked as catalogue data use those old limits. A fresh submission to a reopened slot faces the current floor, including comparison with every remaining historical layout. [Historical records](../desk/legacy.json)

**Your name beside a printable workshop bin**  
Your public name appears beside the bin you designed and on your contributor page. Makers can inspect your design before printing.
