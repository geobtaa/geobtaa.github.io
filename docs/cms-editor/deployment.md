# CMS editor hosting and deployment

## Project separation

`gin-editor` is the permanent Cloudflare Pages editor project, with canonical origin `https://gin-editor.pages.dev`. The older `geobtaa-github-io` project and its `custom-cms` branch are separate staging infrastructure. `https://gin.btaa.org` remains the public GitHub Pages website.

Each Cloudflare project owns its build, runtime variables, secrets, compatibility settings, and branch controls in its dashboard. There is deliberately no automatically discovered root Wrangler configuration. A shared deployable configuration could replace another project's settings. The removed historical staging configuration is available in Git history; do not restore it as an active deployment configuration.

Use Git integration for normal releases. Exceptional manual deployment must explicitly select the reviewed project and branch from an isolated checkout; do not rely on a cached Wrangler target. Building locally does not deploy anything.

## Dedicated editor build

| Setting | Intended gin-editor configuration |
| --- | --- |
| Repository | `geobtaa/geobtaa.github.io` |
| Production branch | `main` after reviewed release; `editor/cms-release` was the initial test branch |
| Root directory | Repository root |
| Build command | `npm run build:editor` |
| Output | `dist-editor` |
| Automatic preview deployments | None |
| Node version | Follow `.node-version` and `package.json` |

`astro.editor.config.ts` injects `src/components/editor/EditorPage.astro` at `/`, without discovering public pages or content collections. Keep all generated `_astro/` dependencies. The artifact includes `_routes.json`, `_redirects`, a small `404.html`, and `_headers` if present. It excludes public pages, CNAME, search indexes, sitemaps, gallery data, and Decap admin. Do not replace the dedicated build with selective copying or pruning of a full-site build.

Legacy `/editor` and `/editor/` redirect temporarily to `/`. Check preservation of document queries and fragments before changing these redirects. The custom 404 prevents unknown routes from becoming editor pages. Public-content links resolve to `https://gin.btaa.org` in this build without modifying saved content. API and repository-image requests remain same-origin.

The public website's `/editor/` route is a static redirect page to
`https://gin-editor.pages.dev/`. Its script preserves the query string and
fragment so document links still work; the meta-refresh and visible link provide
fallbacks to the editor home page. GitHub Pages serves this as HTML rather than an
HTTP redirect. Local `npm run dev` still renders the editor at `/editor/`.
The dedicated build injects its own application entry and does not use the public
redirect page.

The older staging build and the normal `npm run build` public-site build remain independent. Do not copy gin-editor build settings to staging.

## Authentication and origin restrictions

Hosted settings:

| Variable | Purpose |
| --- | --- |
| `EDITOR_ORIGIN` | Required HTTPS origin, normally `https://gin-editor.pages.dev` |
| `GITHUB_OWNER`, `GITHUB_REPO` | Repository identity; defaults are `geobtaa` and `geobtaa.github.io` |
| `GITHUB_CLIENT_ID` | Dedicated editor OAuth App client ID |
| `GITHUB_CLIENT_SECRET` | Encrypted OAuth App secret |
| `SESSION_SECRET` | Independent encrypted secret of at least 32 characters |
| `ALLOWED_GITHUB_USERS` | Comma-separated approved GitHub handles; restrict during testing |
| `CMS_UNPUBLISH_ENABLED` | Defaults disabled; enable only after trusted protocol and marker rollout |
| `CMS_PUBLISH_ENABLED` | `true` permits publication PR creation after rollout gates pass |

Leave `PUBLIC_PROJECT_EDITOR_API_URL` unset for hosted use. No hosted personal access token, local gateway token, storage binding, or separate publishing credential is needed. Do not put secrets in tracked files or browser variables. Preview deployments should have no OAuth/session secrets, including inherited bindings.

Use a dedicated OAuth App, separate from staging. Preserve its callback `https://gin-editor.pages.dev/api/auth/callback`. Both `/` and legacy `/editor/` same-origin return paths are accepted with queries/fragments. OAuth uses PKCE and `public_repo`; tokens remain server-side in encrypted HttpOnly eight-hour session cookies. Authenticated requests recheck the allowlist, and writes recheck repository permissions. Empty allowlists permit accounts with repository push permission at sign-in, so keep the testing allowlist populated.

Before cookies, OAuth, request parsing, or GitHub calls, the Function compares the actual request origin with `EDITOR_ORIGIN`. Missing/malformed configuration fails closed. Other origins receive 403 for all API routes, even with a copied valid session. Forwarding headers cannot select the canonical host. Mutations also require matching Origin headers. Preview hosts must not be configured as separate authorized origins.

The local Node gateway is separate: `npm run editor` uses `GITHUB_TOKEN` and optional `PROJECT_EDITOR_OWNER`/`PROJECT_EDITOR_REPO`, with loopback/CORS development behavior. It does not require the hosted origin setting. See [local development](../../editor/README.md).

## Release and rollback checks

1. Review the PR from current `main`. Leave test content and uploaded test images out of it.
2. In the Cloudflare dashboard, check the **gin-editor** project's production branch and build settings. Keep automatic preview builds off, or exclude `cms/drafts/*` from them. CMS commits start with `[CF-Pages-Skip]` so they don't trigger editor builds.
3. Keep the OAuth callback, credentials, repository identity and recovery workspace unchanged when deploying a new editor version.
4. After deploying, check: sign-in, opening a page, Save Draft and reopen, image upload, browser recovery, and one Publish of a test page through to the live site.

Rollback is redeploying the previous editor version in Cloudflare. Don't delete draft branches as part of a rollback: they hold editors' saved work.

## Enable auto-merge publishing

1. In the GitHub repository, open **Settings → General → Pull Requests**. Turn on **Allow auto-merge**, **Allow squash merging** and **Automatically delete head branches**. The CMS refuses to publish if any of these is off.
2. In **Settings → Branches**, protect `main` with the required **`build`** check (see [validation](validation.md#required-publication-checks)).
3. In the **gin-editor** Cloudflare project, set `CMS_PUBLISH_ENABLED=true` and `CMS_AUTO_MERGE_ENABLED=true`. To allow unpublishing, also set `CMS_UNPUBLISH_ENABLED=true`; `editor/publication-capabilities.json` on `main` must list `unpublish`.
4. Test with a disposable page: Save Draft, Publish, and confirm GitHub merges the PR, deletes the `cms/drafts/...` branch, and the page goes live. Then Unpublish it the same way.

To pause publishing, set the flags to `false`. That doesn't cancel a request already waiting to merge: cancel it from the page's publication details first.

## Branch cleanup

No cleanup workflow is needed. GitHub deletes each page's working branch when its PR merges. Branches that remain are pages with unpublished saved work.

A branch can be deleted by hand from the repository's **Branches** page when a draft is abandoned, or when its page was changed on the website and the editor says the draft can no longer be saved. Ask the editor to download a backup of their edits first.

Branches and tags created by the older CMS design (`cms/publish/*`, `cms/publication-state/*`, `cms/drafts/...-<hash>` names, and `cms-publication-locks/*` and `cms-draft-routes/*` tags) are no longer used. Check that none holds unpublished work you need, then delete them.
