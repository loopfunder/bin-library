# Bin format

Take a drawer slot from the desk and add the one file its brief names, for example
`bins/b004.json`. Read `desk/items/b004.json` for the exact limits, including
the footprint, height range and volume target. The three seed designs have
their limits in `desk/seeds.json`. Slots b034–b135 also carry stock and retrieval requirements in the commissioned brief. A slot becomes eligible when its valid brief is present in the trusted base.

Read the [quality floor and worked designs](QUALITY.md) for opening area, corners, depth spread, size contrast and comparison with other layouts.

## Reading the file format

This original b004 illustration shows every required field. Its 3.8 mm corner falls short of the 6 mm starter floor. See the accepted [Finch Shim Canoe](../bins/b004.json) for a complete starter design.

```json
{
  "id": "b004",
  "title": "Small washers bin",
  "holds": "Small washers of several sizes",
  "grid": [1, 1],
  "height": 2,
  "pockets": [
    { "x": 29, "y": 28, "width": 352, "length": 356, "radius": 38, "depth": 70 }
  ]
}
```

## Fields

| Field | Rule |
| --- | --- |
| `id` | Exact slot ID from the filename, in `b001` to `b135` |
| `title` | 1 to 64 plain characters, including at least one letter |
| `holds` | 1 to 100 plain characters, including at least one letter |
| `grid` | Two integers `[columns, rows]`, exactly as listed in the brief |
| `height` | Overall height including the feet, in 7 mm units, within the brief's inclusive range |
| `pockets` | Array of top-open cuts, with the inclusive count range from the brief |
| `x`, `y` | Minimum X and Y of the pocket's bounding rectangle, in tenths of a millimetre from the minimum-X, minimum-Y corner of the body footprint. Both must be between zero and the corresponding body dimension. |
| `width`, `length` | Bounding rectangle size in X and Y, in tenths of a millimetre, at least `minWidth` and at most the corresponding body dimension |
| `radius` | Corner radius in tenths of a millimetre, from zero to half the shorter side rounded down. Zero makes a rectangle. |
| `depth` | Distance straight down from the top in tenths of a millimetre, at least `minDepth`, at most 560, and limited by the floor rule below |

Every field shown is required. There are no other keys. Title and contents
allow ASCII letters, digits, spaces, commas, apostrophes, hyphens and
parentheses. They have no leading or trailing spaces. Use unsigned JSON integer
literals of at most four digits for every number. Signs, decimal points,
exponents, numeric strings, and leading zeroes are rejected. Provide plain
UTF-8 JSON with no BOM or NUL and at most 4,096 bytes including whitespace.
Duplicate keys, prototype keys and nesting beyond the three levels shown are
rejected.

## Exact geometry

- The fixed outer footprint is `42 × columns − 0.5` mm by `42 × rows − 0.5`
  mm, with 3.75 mm corner radii. Placement centres are 42 mm apart. Every cell
  has a stepped locating foot. From the bottom, its four cross sections are
  at 0, 0.8, 2.6 and 4.75 mm, with widths 35.4, 37.0, 37.0 and 41.3 mm
  and radii 0.7, 1.5, 1.5 and 3.65 mm. This project uses 0.1 mm additional
  clearance per side on the feet. The continuous outer body starts at the
  4.75 mm platform. The export omits stacking lips, magnet pockets and screw
  holes. [Gridfinity design reference](https://gridfinity.xyz/specification/)
- Rounded corners are defined as three straight chords per quarter. The
  normalized radius offsets in each quadrant are `(5,0)`, `(4,3)`, `(3,4)`
  and `(0,5)`, each divided by five and rotated for the other quadrants.
  They are the actual profile in the check, viewer and STL.
- The shortest horizontal distance between any pocket and the outer outline,
  and between every pair of pockets, must be at least `minWall` tenths of a
  millimetre. Overlap, touching and nesting fail. Rounded corners are
  measured along the actual chords, so bounding rectangles can overlap if
  the pocket outlines remain sufficiently far apart.
- A pocket has vertical sides and always opens from the top. Its floor must
  be at least `minFloor` tenths of a millimetre **above the 4.75 mm platform**,
  even over a foot. This leaves a continuous floor above any gap between feet.
- The sum of pocket volumes must be at least `minVolumePercent` percent of
  the uncut solid, including its feet. The checker uses polygon area, actual
  depth and exact integration of the stepped base. The displayed share is
  truncated to one decimal place. Equality at every minimum passes.
- Copies are compared against merged bins. A whole-bin quarter turn or mirror
  across either footprint axis leaves it equivalent, including rotations of a
  rectangle which swap grid dimensions. The eight planar symmetries compare
  absolute positions relative to the bin body, footprint, height and each
  pocket's dimensions, depth and radius. ID, wording and pocket order do not
  affect equivalence. Moving a pocket within the body is a geometry change.
- CI reads limits and merged designs from the trusted base checkout. A
  malformed or unreadable merged design, invalid base brief, or exceeded
  verification budget causes rejection.

## Check and refine

From the project root with Node 22 or later, run:

```sh
node tools/desk-check/local.mjs bins/b004.json
```

Look for an `ACCEPTED:` line showing the dimensions, number of pockets and
volume share. The local check skips the candidate itself in your checkout.
CI additionally checks the pull request's title, file mode, path and one-file
diff, and compares against the actual base branch.

Measure the contents at their widest and deepest points. Allow for printer
tolerances and a finger or tweezers beside small parts. Keep a little margin
above the wall and floor minimums while adjusting pocket sizes to meet the
volume target. Preview before submitting. Physical fit, ease of retrieval
and material strength still need a test print.
