# CMS editor validation and operational limits

For a content-editor summary of the main tests, required checks, and the wait
before and after merging, see [Website tests and when to merge](../TESTING_AND_MERGING.md).

## Required publication checks

Pull requests into `main` need one required check, **`build`**, from
`.github/workflows/validate.yml`. Branch protection doesn't require branches to
be up to date, and trusted maintainers may bypass the pull request requirement
for small direct commits. Force pushes and deletion of `main` stay disabled.

The CMS doesn't read or enforce branch protection. Before publishing it checks
only the repository settings it depends on (`editor/publicationPolicy.mjs`):
squash merging enabled, auto-merge enabled, and automatic head-branch deletion
off. GitHub's own protection decides when a publication PR can merge.

This policy was simplified in 2026. It replaced a trusted-base source checker
(`cms-publication-scope`), strict up-to-date checks and a runtime branch-policy
verifier. Those defended against a hostile repository writer, which doesn't
match this site's small team of trusted editors. Content safety is still
enforced at save time by the editor and by the unit and render tests in `build`.
See [AGENTS.md](../../AGENTS.md).

### Legacy compatibility and intentional removals

The legacy-review release recognizes supported callout directives, contained
LinkCards, ordinary Markdown tables, legacy ChipLists, and compatible CardGrids
and standalone Cards. It preserves the original renderer and untouched source.
Unsupported descendants and ambiguous indentation remain protected. See the
[user guide](../CMS_USER_GUIDE.md) and [implementation decisions](decisions.md).

Opaque protected MDX content may be removed only with explicit source records.
Tests cover eligibility, retained-source preservation, duplicate occurrence
counts, stale revisions, recovery, and repeated draft saves. Imports/page code, wrappers containing page code, uncertain
source, and partially editable compatibility wrappers remain locked. The API
[save contract](api-contract.md#save-request-fields-and-validation) documents the
request limits and lifecycle.

This release PR is ordinary source work, so run the complete sequence below.
Keep render fixtures isolated from the browser/unit corpus inventory and final
site build. Five existing FilterPanel TODO cases remain a separate known issue;
new unexpected failures or skipped required coverage are not acceptable.

## Local checks

### Prerequisites

Run all commands from the repository root with Node **24.13.1**, as pinned in
`.node-version` and Volta. Use npm and the committed `package-lock.json`.
`npm ci` installs reproducible dependencies and runs the required
`patch-package` postinstall hook. Use `npm install` when intentionally changing
dependencies, then review the lockfile changes.

Git is required by temporary-repository tests. Tests need permission to create
and remove temporary files, start child processes, and bind local loopback
listeners; the unit/API suite includes Miniflare/workerd runtime tests.
Automated tests use mocked GitHub operations and require no GitHub credentials
or running development servers.

Chrome/Chromium is required for both browser tests and the editor artifact's
hydration check. The harness checks common macOS/Linux executable locations;
set `CHROME_BIN` to an installed executable if necessary. Install and verify the
browser before treating a local run as full validation.

### Command reference

| Command | Purpose and scope | Prerequisites and intended use |
| --- | --- | --- |
| `npm run test:editor` | All `editor/*.test.mjs`: unit/API, draft/publication policy, workflow contracts, and workerd tests | Dependencies, Git, temporary-file and local runtime access. Primary editor regression suite; does not include browser or render suites. |
| `npm run test:editor:browser` | All `editor/*.browser.mjs`, sequentially; editor interactions and related site filtering | Chrome/Chromium and local server access. Uses isolated profiles and fixtures; no live GitHub operations. |
| `npm run test:config` | Fullview-mode dependency patch/configuration regression | Dependencies installed with the patch. Run for configuration/dependency changes and full validation. |
| `npm run test:editor:render` | Real Astro Link Card/Link Button, legacy ChipList/CardGrid/Card rendering and URL-safety tests, then production unpublish-build regressions | Builds temporary fixtures. Run alone in the checkout and before the final clean production build. |
| `npm run test:editor:publication` | Only `tests/unpublish-build.test.mjs`: draft-route exclusion, link warnings and validation | Focused unpublish-build shortcut. Already included in `test:editor:render`; not the complete publication test coverage. |
| `npm run astro -- sync` | Generate Astro content/types | Run before type checking; do not overlap with other Astro commands. |
| `npm run astro -- check` | Source/type diagnostics | Generated Astro types and installed dependencies. Not a substitute for tests or a production build. |
| `npm run build` | Public-site build to `dist`, including internal-link validation | Run after fixture tests finish; provides fresh output for navigation checks. Does not deploy. |
| `npm run test:navigation` | Built sidebar organization, date ordering and previous/next navigation | A successful, current public-site build. This command does not build first. |
| `npm run build:editor` | Dedicated editor artifact to `dist-editor` | Packaging only; no hydration assertions or deployment. Included in `test:editor:build`. |
| `npm run test:editor:build` | Dedicated editor build, artifact contents/dependency checks, and browser hydration | Chrome/Chromium and local server access. Run for packaging changes and full validation. |

### Routine development and targeted checks

Run `npm run dev` for the public-site development server. When manually exercising
the editor's local API, also run `npm run editor` in another terminal using the
[editor setup](../../editor/README.md#local-setup). That gateway uses the configured
repository; manual saves are real operations, unlike the automated mocks.

Run `npm run test:editor` when changing editor behavior. During a focused fix,
select relevant files directly; these examples cover API boundaries and image UI
behavior respectively:

```sh
node --test editor/api-parity.test.mjs editor/cloudflare-runtime.test.mjs
node --test --test-concurrency=1 editor/image-editing.browser.mjs
```

Use `npm run test:editor:render` for public rendering/publication changes,
`npm run test:config` for the patched configuration, and
`npm run test:editor:build` for editor packaging. Targeted checks shorten the
feedback loop but do not replace pre-release validation or required CI checks.

### Browser control selectors

Use the helpers in `editor/browserSelectors.mjs` for links, buttons, and form
fields that have a particular purpose. `namedLink` and `namedButton` select by
accessible name; `namedField` uses the field label, ignoring the editor's
Required marker and URL hint text. Pass the containing dialog, form, or panel
when the same name occurs elsewhere. Ambiguous matches fail rather than
silently choosing the first control.

For example, a publication test should find **Publication request #12 on
GitHub**, rather than the first link in Publication details. A Link Card test
should find the **URL** field, rather than the second input. The helpers return
expressions for the browser harness's `evaluate` and `waitFor` methods.

Keep positional assertions when order is the behavior being checked, such as
moving cards or preserving block order. Run the affected browser files while
editing, then the complete `npm run test:editor:browser` suite before handing
off a change that affects shared editor controls.

List publication status is checked only for visible entries, so scroll the
intended row into view before waiting for its status. Preview-link tests block
remote Google Fonts through the harness's `blockedUrls` option and wait for
font/image layout before native clicks. Tab discovery has a bounded wait and
still requires one tab at the expected destination; it never retries the click.

### Full pre-release validation

Run the following sequentially in one checkout, stopping on unexpected failures:

```sh
npm ci
npm run test:editor
npm run test:editor:browser
npm run test:config
npm run test:editor:render
npm run astro -- sync
npm run astro -- check
npm run build
npm run test:navigation
npm run test:editor:build
```

Do not additionally run `test:editor:publication` or `build:editor` in this
sequence: their work is already included in `test:editor:render` and
`test:editor:build` respectively. Tests at different layers intentionally overlap;
fixture builds do not replace the clean final build or its artifact checks.

### Fixture isolation and execution order

Within a single checkout, run browser, render, build, and Astro type-generation
commands sequentially, including sync/check. Do not overlap them with a development
server watching the same source tree. Browser test-file execution is also
sequential to limit Chrome/Vite resource contention; it does not authorize running
other build commands alongside the suite.

Render tests temporarily write documents under `src/content/docs/`, including
examples that intentionally make a build fail. Another build can observe these
files and either fail or include test content. They are removed in `finally`
cleanup, but an interrupted process may leave fixtures behind; inspect the
working tree before using a build for release. Browser profiles and fixture names
are isolated, but Astro commands can still share generated `.astro/` files.
Different output/cache directories alone are insufficient isolation.

CI runs render fixtures in a separate checkout/runner. Preserve that separation.
Use separate checkouts for genuinely parallel validation, rather than running
commands concurrently in the same checkout.

### Interpreting results

Check the executed/pass/fail/skip/TODO summary as well as the exit status.
Skipped tests did not execute. Several browser tests and local artifact hydration
can skip when Chrome is absent; other tests may fail instead. An all-green exit
with missing browser coverage is not full validation.

TODO tests may execute and fail while the command still exits successfully.
Five FilterPanel TODO cases currently record unresolved search-state, sort-state,
and author-normalization defects. Review those known limitations separately from
unexpected failures. `FILTER_REVIEW_STRICT=1 node --test editor/filter-panel.browser.mjs`
runs those assertions as ordinary failures when reproducing them deliberately;
it is not an additional required passing step in the sequence above.

Local/mock success does not establish live OAuth, intended-account permissions,
Cloudflare capacity, or successful production deployment. Use the hosted
qualification procedure below for those separate claims.

## CI and deployment boundaries

- `validate.yml` (`build`, required): `astro check`, config, editor unit/API and
  navigation tests, a full site build, then the render tests (run after the
  build because they add temporary fixture pages).
- `editor-tests.yml` (`editor`, optional): the editor build artifact test and the
  full Chrome browser suite. Runs on PRs that change CMS code, or by hand. Run it
  before deploying a significant editor change.
- `astro.yml`: builds and deploys `main` to GitHub Pages, and writes the
  production deployment marker the CMS uses to confirm a page is live.

The dedicated editor is deployed separately by the Cloudflare Pages Git integration
using `npm run build:editor` and `dist-editor`, with project settings maintained in
its dashboard. See [hosting and deployment](deployment.md).

## Application bounds

| Operation | Bound |
| --- | --- |
| Individual image | PNG, JPEG, GIF, or WebP, up to 5 MB |
| Pending uploads in one save | 20 files and 20,000,000 base64 characters, approximately 15 MB of bytes |
| Working branches listed | 2,000 (20 pages of 100) |
| Lightweight content inventory | 10,000 objects |

Browser storage can be smaller than the upload limits.

## Publishing tests

`editor/publishing.test.mjs` covers the whole life of a page: Save draft, stale saves, Publish, auto-merge, the merge and branch deletion, editing again afterwards, new pages, Unpublish, and pages changed on the website during a draft. It runs against the in-memory GitHub in `editor/draftTestRepository.mjs`; `repo.merge(number)` does what GitHub does when a PR's check passes.

## Editor source directory

The implementation and tests live in `editor/`; React editor components live in `src/components/editor/`.
