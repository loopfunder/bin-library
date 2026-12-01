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

## Creator setup

Set Pages to deploy from GitHub Actions and require the `desk-check` status
on the default branch. Require an up-to-date base check before each
merge so two simultaneous copies cannot both merge against a stale base.
Allow fork pull request checks with read-only repository access. Protect the default branch from force pushes and deletion.
The desk's GitHub App needs to create and remove its `desk/` branches. Pages
deployment runs after merges to `main` when the repository is public.

Code is [Apache-2.0](LICENSE). Bin data and resulting designs are
[CC BY 4.0](LICENSE-BINS). [Credits and third-party notices](NOTICE)
