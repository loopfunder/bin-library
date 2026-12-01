# Designing a drawer bin

Start with the part that is hardest to retrieve. Choose its resting orientation, sketch the cut around it, then leave space for a finger or tweezers. On a shared bench a long lead, a socket standing upright and a loose ferrule call for different openings. The checker measures the resulting geometry. Physical fit still takes a test print.

| Slot requirement | Starter | Standard | Showcase |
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

All checks run within a 4,096-byte input budget. Richness scans at most eight pockets. Opening area visits at most nine polygons of up to 16 vertices. The original clearance checks cover eight outer-wall checks and at most 28 pocket pairs. Per reference the distance checks at most eight alignments, twice eight by eight pocket comparisons each. The base catalogue has 33 legal filenames plus the reserved format illustration. For single wells the extra check compares six measurements in at most eight orientations. Its checks apply the same bounds to each historical or current file. [Format and exact geometry](FORMAT.md)

## Three designs at the bench

| Tier | Passing study | Rejected shortcut |
| --- | --- | --- |
| Starter | The earplug cradle has a 28 × 37.3 mm mouth and 12.8 mm corners. Its opening occupies 51% of the face. [Design](../test/fixtures/studies/b007.json) | Tightening the radius to 1.2 mm leaves the pickup corner 4.8 mm short. [Design](../test/fixtures/studies/lazy/b007.json) |
| Standard | The bit register pairs a broad socket bay with a narrower bit bay. Their bounding areas differ by 2.5× and their floors by 2.9 mm. [Design](../test/fixtures/studies/b014.json) | Both floors are at the same level. The slot needs another 2 mm of separation. [Design](../test/fixtures/studies/lazy/b014.json) |
| Showcase | The electronics bench has a 94.1 mm lead bay and four smaller cuts. The deepest and shallowest differ by 5.4 mm. [Design](../test/fixtures/studies/b024.json) | Four equal cups meet the volume and depth-spread targets. Their area ratio is 1× against the required 2.2×. [Design](../test/fixtures/studies/lazy/b024.json) |

Run the local check from the project root with your assigned path. To try a study without adding it to the library, use the second command.

```sh
node tools/desk-check/local.mjs bins/b007.json
node tools/desk-check/bin.mjs test/fixtures/studies/b007.json
```

The local check reads the current collection. Later additions can become closer neighbours. CI checks the event's trusted base files. The base's legacy record stores the original IDs, SHA-256 digests and geometry limits. Only the exact historical bytes being checked as catalogue data use those old limits. A fresh submission to a reopened slot faces the current floor, including comparison with every remaining historical layout. [Historical records](../desk/legacy.json)

**Your name beside a printable workshop bin**  
The bin catalog credits your public handle beside the accepted design or fit test that makers can check before printing. The credit stays with that contribution and appears on your contributor page.
