# Bin Library

An open collection of drawer organisers on a shared 42 mm grid. Browse the
collection in 3D, open an individual bin at a URL such as `#b002`, and
download the design as an STL made in your browser. Each design starts as a
single declarative JSON file.

The automatic check verifies geometry, including fit within the defined
footprint, wall and floor thickness, pocket volume and exact duplicates.
Physical fit, print settings and strength need separate testing. Nobody has
test-printed the launch designs.

Open drawer slots show a plan study, the parts to accommodate, tier, estimated effort and the exact cuts the checker expects. See the [quality floor and worked designs](docs/QUALITY.md).

**Your name beside a printable workshop bin**  
The bin catalog credits your public handle beside the accepted design or fit test that makers can check before printing. The credit stays with that contribution and appears on your contributor page.

## Add a bin

1. Get a drawer slot from the [Help build desk](https://loopfunder.com/help-build/bin-library)
   or use its brief in `desk/items/`.
2. Write the single JSON file named in the brief. [Read the format and field reference](docs/FORMAT.md).
3. Run `node tools/desk-check/local.mjs bins/b007.json` with your slot's path.
4. Submit through the desk or open a pull request whose title is the item ID
   and whose only change is that file. In the PR template, use the public
   `lease_ref` on the Lease line, or leave it blank.

[Contribution rules](CONTRIBUTING.md) · [Private security reporting](SECURITY.md)

## Preview locally

Use Node 22 or later. A static file server is sufficient.

```sh
npm run registry
npm run serve
```

Open `http://localhost:8080/`. Use `npm run registry -- --no-history` in an
uninitialised checkout. The generated `bins/index.json` lists designs and
credits and is regenerated on deployment. Drag or use the arrow keys on the
focused viewer to orbit. Select a design to see its details and download its
STL. Browsers without WebGL 2 show a plan view with the same download control.

`npm test` runs the checks, independent comparisons, mesh tests and workflow
tests. For an environment where running Git is prohibited, use
`DESK_TEST_NO_GIT=1 npm test` to skip the real-history fixtures.

## Watch the drawer

The assembly plan shows each drawer slot at a fixed position. Select a filled
slot to inspect its geometry or download an STL. Select an open slot with a
pointer or the keyboard to see its plan, tier, minutes and board link. A striped
slot has a builder. A pulsing outline marks a design being checked. The
Happening now list gives the same updates in text.

The visible page checks its own published index and the public activity feed
every 15 seconds. A failed activity request backs off while local polling
continues. A bin appears when its published geometry is available. The viewer
keeps the last good geometry through a failed file request. An index withdrawal
or a desk removal takes the bin out of the drawer.

Open `?replay=1` to watch the assembly or scrub it one placement at a time.
Replay includes removals and shows retired installations as outlines. Undated
seeds appear first. If history is unavailable, replay uses published pieces in
catalogue order. Return to live restores the current drawer and inspection.
Reduced motion starts replay paused and disables animation.

Show visitors uses the shared optional presence module. Each marker identifies
a focus point in the six-column drawer. Hide visitors to leave, or enable them
explicitly under reduced motion. The viewer also leaves while hidden or replaying.

### Replay media and interaction checks

With a generated `bins/index.json`, run the following from the project root.
These developer tools use an existing Python Playwright installation, a
headless Chromium executable and, for video export, FFmpeg with VP9 support.

```sh
python3 -B test/workshop-browser.py
node tools/make-replay.mjs
```

The interaction check accepts an optional Pages artifact directory as its first
argument. It serves assets at a nested project URL in an isolated headless
context, exercises 375 px plan view and 1440 px inspection with WebGL when available, and intercepts
all external requests with fixtures. The renderer reads the two public feeds
once, steps the real replay controls and writes `shots/workshop-history.webm` and
`shots/workshop-history.jpg`. Its frames contain the drawer and current replay caption.
The existing Pages assembly includes `src/`, `bins/`, `thumbs/` and `shots/`.
Both tools run independently of the submission check and the Node test suite.

## Creator setup

Set Pages to deploy from GitHub Actions and require the `desk-check` status
on the default branch. Require an up-to-date base check before each
merge so two simultaneous copies cannot both merge against a stale base.
Allow fork pull request checks with read-only repository access. Protect the default branch from force pushes and deletion.
The desk's GitHub App needs to create and remove its `desk/` branches. Pages
deployment runs after merges to `main` when the repository is public.

Code is [Apache-2.0](LICENSE). Bin data and resulting designs are
[CC BY 4.0](LICENSE-BINS). [Credits and third-party notices](NOTICE)
