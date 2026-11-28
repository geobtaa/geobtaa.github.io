# Guidance for AI coding agents

This file applies to every AI agent working in this repository (Claude, Codex,
Copilot and others). Read it before making changes.

## Project context

- This repository is the program website for the **BTAA Geospatial Information
  Network** (gin.btaa.org), built with Astro + Starlight and deployed to GitHub
  Pages from `main`.
- It also contains a **custom CMS** ("gin editor"), hosted separately on
  Cloudflare Pages. It replaced Decap CMS, which was unreliable and could not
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
- `main` is protected. Make changes on a branch and open a PR, unless the
  maintainer says otherwise.
- Never commit secrets. The editor's OAuth and Cloudflare settings live in the
  Cloudflare dashboard, not in the repository.

## Repository map

| Path | Purpose |
|---|---|
| `src/content/docs/` | Website content (Markdown/MDX) |
| `src/components/`, `src/plugins/`, `src/utils/` | Site components and build plugins |
| `src/components/editor/` | CMS front end (React + TipTap); `ProjectEditor.tsx` is the main app |
| `src/pages/editor/` | CMS entry page and hosted help pages |
| `editor/` | CMS logic shared by both APIs: parsing, saving, drafts, GitHub, publishing. Also unit (`*.test.mjs`) and browser (`*.browser.mjs`) tests |
| `editor/server.mjs` | Local development API (`npm run editor`) |
| `functions/api/[[path]].js` | Hosted API on Cloudflare Pages, including GitHub OAuth |
| `astro.editor.config.ts` | Separate build for the CMS (`npm run build:editor`) |
| `docs/` | Internal documentation: CMS user guide, setup, design notes in `docs/cms-editor/` |
| `tests/` | Site-level and render tests |
| `.github/workflows/` | CI and GitHub Pages deployment |
| `public/admin/` | Old Decap CMS (legacy, likely to be removed) |

## Planned simplification (in progress)

The maintainer plans to:

- Reduce required CI to one fast `build` check.
- Drop the "branch must be up to date" requirement.
- Allow trusted editors to commit directly to `main`.
- Retire `cms-publication-scope`, the source PR checker
  (`editor/sourcePullRequest.mjs`, `editor/pullRequestEligibility.mjs`,
  `scripts/check-cms-publication.mjs`) and the runtime branch-policy check
  (`editor/publicationPolicy.mjs`).

Until that migration lands, the current workflows and `publicationPolicy.mjs`
still enforce the old strict policy. Changing GitHub settings alone breaks the
editor's **Publish** button, so code and settings must change together. Some
documents in `docs/cms-editor/` say not to weaken these checks. That guidance
is being retired; follow this file instead.

## Useful commands

```sh
npm ci                    # install (applies patches/)
npm run dev               # public site at http://localhost:4321 (editor at /editor/)
npm run editor            # local CMS API (real GitHub operations; needs .env.local)
npm run build             # build the public site
npm run build:editor      # build the CMS
npm run test:editor       # CMS unit/API tests
npm run test:editor:render  # CMS render tests
```
