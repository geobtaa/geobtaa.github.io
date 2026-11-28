# CMS editor design decisions

## Separate application hosting from content storage

Cloudflare Pages hosts the editor and its same-origin API. GitHub Pages hosts the public website. The editor reads the content baseline from `main`, regardless of the branch used to deploy the application. Application releases must not import legacy staging content or staging ancestry as code.

The editor covers the areas in `editor/contentAreas.mjs`. The React/Tiptap interface edits metadata and supported body content. Text blocks are the default writing tool; specialized components are optional. Existing Markdown files retain their format and cannot acquire MDX-only components through the editor. Program Updates can be converted individually to editable articles; unsupported content remains protected. There is no bulk conversion.

## One working branch per page

Each page has at most one working branch, named after the page: `cms/drafts/<area>/<filename>`, for example `cms/drafts/library/report.mdx`. It is shared by all editors and is not tied to an account or browser.

- **Save Draft** commits the page, plus any images it references that were uploaded in the editor, to that branch. The first save starts the branch from current `main`. `main` never changes.
- Each save checks the revision the editor loaded. The branch update uses `force: false`, so a stale tab or a second editor saving at the same moment gets a conflict instead of overwriting newer work.
- New pages must be saved with `draft: true`. A save can't change a page's draft flag or URL.
- If someone changes the same page on `main` while a draft is open, saving and publishing are blocked. The editor tells the user to save a backup file, choose **Discard saved draft** (which deletes the page's branch), reopen the page and restore the backup. Unrelated changes on `main` never block anything.
- A new page's URL is checked against `main` and the other working branches when it is first saved. **Known limitation:** if two editors create pages with the same URL at almost the same moment, the second one gets a plain GitHub error instead of a friendly message, or the site build fails on the second PR. Rename one of the pages.

**Discard saved draft** (Recovery options) deletes the page's branch after a confirmation, returning the page to its website version. It's refused if someone saved since the editor loaded the page, or while a publish request is waiting to merge.

Implementation: `draftIdentity.mjs` and `draftStorage.mjs` under `editor/`.

## Keep uploads associated with a document

Upload preparation validates the file and returns its bytes to the browser without writing to GitHub. **Save Draft** commits a page's referenced pending uploads together with the page. A new page must be saved once before images can be uploaded. Image paths include the page's path hash and the image's content digest under `src/assets/images/cms-<hash>/`, so an existing image is never overwritten with different bytes. A page can't reference another page's unpublished upload. Unreferenced pending uploads are never committed.

## Publish with a pull request and GitHub auto-merge

**Publish** opens a pull request from the page's working branch into `main` and turns on GitHub auto-merge with squash. GitHub merges it when the required `build` check passes, then deletes the branch ("Automatically delete head branches" must be on; the CMS checks this before publishing). The next edit starts a fresh branch from `main`.

- If the page needs its `draft` flag changed (for example, a new page going live), Publish adds one small commit to the branch, titled `[CF-Pages-Skip] Publish: <title>`. An editor that still has the previous revision open can keep saving on top of it.
- The PR is the only publication record. Status comes from the newest PR for the page's branch: open, merged or closed.
- Saving while a request is open adds the change to the same PR. The editor pauses **Save Draft** while auto-merge is pending, so a change made in those couple of minutes isn't published by surprise. If the build check fails, saving a fix updates the PR and GitHub retries.
- If the last PR merged and its content is now on `main`, opening the page reports which saved revision it was (`resumeHead`), so an open editor and its browser backup keep working after the merge.
- If a merged branch wasn't deleted, the CMS ignores it and the next save resets it from `main`.
- If a publish fails, the user can download a backup of their edits from **Recovery options** and restore it later.

Implementation: `publicationPR.mjs`, `publicationAction.mjs` and `PublicationStatus.tsx`.

## Preserve unsupported content and recover unsaved work

Retained unsupported Markdown, MDX, Astro components, imports, and layouts stay read-only and retain their source and order. Eligible opaque content can be removed only through the explicit operation described below. Edits around them are supported. New arbitrary executable syntax and changes inside protected source require technical review and must satisfy the independent source policy; a human approval does not override that policy.

Protected-source classification changes presentation only. Imports, ESM exports/declarations, standalone expressions/comments, and identifiable script/style blocks appear in a collapsed, locked Page code imports inspector; ordinary Preview and conversion preview omit them. Their original bytes and source positions are retained. Protected top-level syntax nodes always stay separate, even when adjacent; wrappers and nested content remain whole. Other protected content uses component/syntax labels, and unparseable source stays visible as one uncertain locked block. These categories alone do not authorize source edits, movement, or deletion; API/publication preservation checks still apply to all retained source.

Save endpoints validate generated Markdown/MDX before committing, without evaluating it. Required builds still check repository imports, assets, and rendering. Plain-text component fields are escaped rather than interpreted as executable source.

Recognized legacy callout directives use the existing Callout block with a restricted rich message editor. Their original source is retained until the callout changes; edits keep directive syntax and consolidate `info` to `note` and `warning`/`Caution` to `caution`. This provides compatibility without a content migration or new imports. Unsupported titles, attributes, descendants, and enclosing layouts remain protected, and server validation uses the same recognition rules.

Literal LinkCards on known layout paths can expose their existing property editor while the containing source stays protected and anchored. Preservation compares the ordered source fragments outside each editable card span; all wrapper attributes, sibling content, and executable source remain immutable. The API rejects new layouts and added/removed cards. This enables field edits without unwrapping or migrating existing layouts, and keeps URL validation shared with standalone cards.

Plain legacy ChipLists use the existing item controls without migrating their component or CSS classes. Only the list body is editable; imports, component tags/attributes, and any recognized enclosing `div` source stay immutable and anchored. The API compares typed preservation fragments so collection edits cannot alter surrounding executable or layout source. Unsupported item syntax remains protected, including reference-like labels whose meaning could depend on definitions outside the block. Literal edits are escaped as Markdown text, and unchanged blocks retain their original bytes.

Legacy CardGrid compatibility covers attribute-free root grids whose Cards have literal titles or a leading plain-text `####` heading and supported bodies with equivalent MDX/Markdown structure. Common space indentation may be removed in memory only when the normalized Markdown matches the original MDX structure. Untouched body source remains byte-exact, including during title-only or metadata edits; a body edit serializes its normalized content. Only title values and body spans are editable; the API preserves typed wrapper fragments, card count, tags, and imports. Reordering edits contents in the existing card frames. Keeping the original MDX renderer avoids introducing a separate Markdown rendering path or changing the grid DOM. Loose-list metadata is retained in this editor. An untitled card’s heading label is editable independently of its body; its level and missing title attribute remain immutable, and untouched heading source stays exact. Standalone Cards with a literal title or this same leading-heading pattern reuse a one-card editor. Heading renames can change generated public anchors and are identified as such in the editing view. Additional body headings use the existing rich-text schema restricted to level four. Their depth is included in the MDX/Markdown structural-equivalence comparison. The editor labels the first heading as a section heading, preserves subsequent headings in the body, and exposes a level-four Section heading toggle. Other heading levels, rich leading labels, higher-risk grids and unresolved indentation remain protected.

Inside Markdown tables, the shared syntax parser restores bare inline directive tokens as literal text, matching Starlight's public rendering. This lets ordinary ratios, times, and scale values use the existing table schema without a source migration. The restoration excludes labels and attributes, and leaves other unsupported cell content and enclosing layouts protected. It does not broaden directive handling in ordinary prose or replace HTML/CSV tables.

Ordinary Preview shows the current form, including unsaved content, without writing or deploying. It approximates the page; protected content is shown as placeholders. Program Update conversion preview is a separate explicit workflow and is saved only through Save Draft.

Browser recovery is account/workspace scoped (`<owner>/<repo>#cms-drafts-v1`) and separate from GitHub saves. It includes pending images and safe creation-retry identity. Older staging backups are not silently migrated. Restoring checks the current saved revision; incompatible copies remain downloadable instead of overwriting newer work. Multiple copies are never combined automatically. Downloads are JSON; there is no backup import UI.

Session expiry keeps the editor mounted. Reauthentication occurs in another tab, followed by Check sign-in with the same account/workspace. Save failures retain form contents. New article creation persists a fixed filename and creation identifier before sending its request; safe retries recover the original creation rather than duplicate it. Browser storage failure can block creation until retry identity can be preserved.

## Keep list discovery fast without treating it as authorization

Area lists are provisional inventories of main files and saved-work candidates. They don't verify every draft's images or publication state. Opening, saving, and submitting still require authoritative checks.

One in-memory catalog per area is scoped to origin, API, workspace, and account. Returning to a list shows prior rows while a fresh request runs; failures label it out of date. Sign-out/authentication loss clears it. It is not persisted or used to initialize an editable document. Opening a document does not wait for a separate list refresh. Saving refreshes the list; a failed refresh cannot undo a confirmed save.

Reads of immutable objects (commits, trees, blobs) are cached for the life of one request.

## Reject redirects without forwarding credentials

Cloudflare workerd rejects `redirect: 'error'` before making the request. Both GitHub adapters and OAuth token exchange therefore use `redirect: 'manual'` and explicitly reject 3xx responses. They never forward credentials to a redirect target. An uncertain write still requires readback because a redirect response does not prove that no write occurred. Real-runtime regression coverage lives in `cloudflare-runtime.test.mjs`.

## Unpublish and deployment status

`CMS_UNPUBLISH_ENABLED` is disabled unless explicitly set to `true`, and it also requires the version-2 capability file on `main`.

Unpublish uses the same branch and PR as Publish. After confirmation, `initialize: true` creates the page's working branch from `main` if it doesn't exist. Publish with the unpublish action then commits `draft: true` and opens the PR. If the page has saved draft edits, Unpublish hides that saved version: the edits are kept, hidden, and appear when the page is published again. Explicit sidebar entries also block unpublishing rather than silently changing navigation.

The primary editor status describes the verified deployment. Read-only verification checks the deployment marker written by `astro.yml`: its repository, workflow, source SHA/run/attempt, a successful active Pages deployment, and the page at that source revision. Website reads send no GitHub credentials, reject redirects, and have a bounded marker size and timeout.

Links to draft pages produce visible build warnings; other broken links remain fatal.

## Publication confirmation and normal-editor language

Publish and Unpublish are the normal actions. Both open a confirmation dialog (Cancel has initial focus; Escape dismisses it) that identifies the saved version being published. A local change while the dialog is open dismisses it. Technical request state, GitHub links and diagnostics live under View details; normal notices describe validation, deployment and cancellation without PR terminology. Cancellation can't undo an update GitHub has already merged.


Whole-block removal is an explicit operation for opaque protected content on MDX pages. Setup, uncertain source and partially editable compatibility wrappers remain immutable. The client retains each removed source identity in account-scoped recovery and submits it with the existing revision SHA. Save validation consumes each eligible exact-source record once and preserves all retained protected fragments in order; arbitrary source additions, edits, context changes and technical removals remain rejected. Each save validates the new content against the saved draft, so removed blocks stay removed in later saves. Removal records never enter public page source.
