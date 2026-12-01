# Guidance for AI coding agents

This file applies to every AI agent working in this repository (Claude, Codex,
Copilot and others). Read it before making changes.

## Project context

- This repository is the program website for the **BTAA Geospatial Information
  Network** (gin.btaa.org), built with Astro + Starlight and deployed to GitHub
  Pages from `main`.
- It also contains a **custom CMS** ("gin editor"), hosted separately on
  Netlify (gin-editor.netlify.app). It replaced Decap CMS, which was unreliable and could not
  handle `.mdx` files.
- The site has **low traffic**. Content is edited by **two to five trusted
  people**, at least one of whom is non-technical. The maintainer is not a
  full-time developer.
- The repository is public. All content is public.

## Guiding principle: proportionate, not defensive

Much of the editor was built by an AI agent that answered each problem with more
defensive code, more tests and more CI checks. The result is too large to
maintain, slow to test and hard for editors to work with. **Don't continue that
pattern.**

When choosing an approach:

1. Prefer the **simplest change** that solves the problem the maintainer
   described. Small, readable code beats exhaustive handling of edge cases.
2. Design for **trusted editors**, not hostile repository writers. Don't add
   protections against a malicious collaborator, races between many concurrent
   editors, or high-traffic failure modes.
3. **Removing code is welcome.** If a feature, check or test exists only to
   defend other defensive machinery, say so and suggest removing it.
4. If a fix seems to need a large amount of new code, **stop and ask** before
   writing it.

## What reliability actually means here

Reliability is the reason this CMS exists. It means:

- **Editing a page must never corrupt it.** MDX and Markdown must round-trip
  safely. Content the editor doesn't understand stays locked and byte-for-byte
  unchanged.
- **Drafts never touch the live site** until someone publishes.
- **A broken build never reaches the live site.** GitHub Pages keeps the last
  good deployment, and any change can be reverted from Git history.

Protect these properties. Most other complexity is optional.

## Testing policy

- **Required checks must stay fast:** a target of about 2 minutes, at most about
  3. Required CI should mean "the site builds, and editing content is safe."
- **Content-safety tests** (parsing, serialization, protected source, rendering
  of CMS output) are the highest-value tests. Keep them and run them on every PR.
- **Browser tests** (`editor/*.browser.mjs`) are for editor UI work. Don't make
  them required for content-only changes.
- For a bug fix, add **at most one focused regression test**, and only when the
  bug could corrupt content or break publishing. Don't add tests for UI wording,
  timing, polling intervals or internal plumbing.
- Don't write tests that check the contents of CI workflow files, branch
  protection settings or other tests.
- Run only the tests relevant to your change, for example
  `node --test editor/content.test.mjs`. Don't run the full browser suite for a
  small change unless asked.

## Don't do these without explicit approval

- Add or change required status checks, GitHub workflows or branch protection.
- Add code that reads or enforces GitHub repository settings at runtime.
- Add new branch types, lock tags, coordinators or other publication state.
- Add new dependencies.
- Add retry, recovery or versioning layers beyond what already exists.
- Write long design documents or milestone reports. Update existing docs briefly
  when behavior changes.

## Working with the maintainer

- Explain changes in plain language. Note anything an editor will notice.
- Make changes on a branch unless the maintainer says otherwise.
- Never commit secrets. The editor's OAuth and hosting settings live in the
  Netlify dashboard, not in the repository.
- Do not perform commits or open PRs on behalf of the maintainer.

## Repository map

| Path | Purpose |
|---|---|
| `src/content/docs/` | Website content (Markdown/MDX) |
| `src/components/`, `src/plugins/`, `src/utils/` | Site components and build plugins |
| `src/components/editor/` | CMS front end (React + TipTap); `ProjectEditor.tsx` is the main app |
| `src/pages/editor/` | CMS entry page and hosted help pages |
| `editor/` | CMS logic shared by both APIs: parsing, saving, drafts, GitHub, publishing. Also unit (`*.test.mjs`) and browser (`*.browser.mjs`) tests |
| `editor/server.mjs` | Local development API (`npm run editor`) |
| `functions/api/[[path]].js` | Hosted API handler, including GitHub OAuth. `netlify/functions/api.mjs` runs it on Netlify |
| `netlify.toml` | Netlify build settings for the editor |
| `astro.editor.config.ts` | Separate build for the CMS (`npm run build:editor`) |
| `docs/` | Internal documentation: CMS user guide, setup, design notes in `docs/cms-editor/` |
| `tests/` | Site-level and render tests |
| `.github/workflows/` | CI and GitHub Pages deployment |
| `public/admin/` | Old Decap CMS (legacy, likely to be removed) |

## Publishing model

- Each page has one working branch, `cms/drafts/<area>/<filename>`. Save Draft
  commits there; `main` never changes.
- Publish opens a PR from that branch and turns on auto-merge. GitHub merges it
  when `build` passes and deletes the branch. The PR is the only publication record.
- Don't reintroduce snapshot branches, lock tags, coordinator state or cleanup
  workflows. See `docs/cms-editor/decisions.md`.

## CI and branch policy

- The only required check on `main` is **`build`** (`.github/workflows/validate.yml`).
  It doesn't require branches to be up to date.
- `.github/workflows/editor-tests.yml` runs the editor build and the Chrome
  browser suite. It is optional and runs only when CMS code changes.
- Trusted maintainers may commit directly to `main`. Force pushes and branch
  deletion stay disabled.
- The CMS checks only the repository's merge settings before publishing
  (`editor/publicationPolicy.mjs`). It doesn't read or enforce branch protection.
  Keep it that way.

## Useful commands

```sh
npm ci                    # install (applies patches/)
npm run dev               # public site at http://localhost:4321 (editor at /editor/)
npm run editor            # local CMS API (real GitHub operations; needs .env.local)
npm run build             # build the public site
npm run build:editor      # build the CMS
npm run test:editor       # CMS unit/API tests
npm run test:editor:render  # CMS render tests
npm run test:editor:browser # Chrome browser tests (slow; editor UI changes only)
```
