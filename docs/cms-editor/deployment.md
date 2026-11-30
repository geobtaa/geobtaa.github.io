# CMS editor hosting and deployment

## Hosting

The editor runs on Netlify at `https://gin-editor.netlify.app`, under the program's shared account. `https://gin.btaa.org` remains the public GitHub Pages website. It moved from Cloudflare Pages (`gin-editor.pages.dev`) because Cloudflare's free plan allows only 10 ms of CPU per request, and saving a large page takes about 35 ms.

Netlify reads its build settings from `netlify.toml`. The API is one Netlify function, `netlify/functions/api.mjs`, which passes each `/api/*` request to the shared handler in `functions/api/[[path]].js`. Settings and secrets live in the Netlify dashboard, never in the repository.

## Dedicated editor build

| Setting | Configuration |
| --- | --- |
| Repository | `geobtaa/geobtaa.github.io` |
| Production branch | `main` |
| Build command, output | `npm run build:editor` into `dist-editor` (from `netlify.toml`) |
| Deploy Previews, branch deploys | None. `cms/drafts/*` branches must never build. |
| Node version | `.node-version` |

The free plan has 300 credits a month, and each production deploy costs 15. The `ignore` command in `netlify.toml` skips the build unless a push changed editor code, so content edits and CMS publishes cost nothing. If a change outside those paths needs a new editor build, use **Trigger deploy** in Netlify. Check **Usage** in the Netlify team settings occasionally. If credits run out, Netlify pauses the editor until the next month. The public website is unaffected.

`astro.editor.config.ts` injects `src/components/editor/EditorPage.astro` at `/`, without discovering public pages or content collections. Keep all generated `_astro/` dependencies. The artifact includes `_routes.json`, `_redirects`, a small `404.html`, and `_headers` if present. It excludes public pages, CNAME, search indexes, sitemaps, gallery data, and Decap admin. Do not replace the dedicated build with selective copying or pruning of a full-site build.

Legacy `/editor` and `/editor/` redirect temporarily to `/`. Check preservation of document queries and fragments before changing these redirects. The custom 404 prevents unknown routes from becoming editor pages. Public-content links resolve to `https://gin.btaa.org` in this build without modifying saved content. API and repository-image requests remain same-origin.

The public website's `/editor/` route is a static redirect page to
`https://gin-editor.netlify.app/`. Its script preserves the query string and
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
| `EDITOR_ORIGIN` | Required HTTPS origin, `https://gin-editor.netlify.app` |
| `CMS_AUTO_MERGE_ENABLED` | `true` lets Publish turn on auto-merge |
| `GITHUB_OWNER`, `GITHUB_REPO` | Repository identity; defaults are `geobtaa` and `geobtaa.github.io` |
| `GITHUB_CLIENT_ID` | Dedicated editor OAuth App client ID |
| `GITHUB_CLIENT_SECRET` | Encrypted OAuth App secret |
| `SESSION_SECRET` | Independent encrypted secret of at least 32 characters |
| `ALLOWED_GITHUB_USERS` | Comma-separated approved GitHub handles; restrict during testing |
| `CMS_UNPUBLISH_ENABLED` | Defaults disabled; enable only after trusted protocol and marker rollout |
| `CMS_PUBLISH_ENABLED` | `true` permits publication PR creation after rollout gates pass |

In Netlify, mark the client and session secrets as secret and limit all variables to the Production context. Leave `PUBLIC_PROJECT_EDITOR_API_URL` unset for hosted use. No hosted personal access token, local gateway token, storage binding, or separate publishing credential is needed. Do not put secrets in tracked files or browser variables. Preview deployments should have no OAuth/session secrets, including inherited bindings.

Use a dedicated OAuth App, separate from staging. Its callback is `https://gin-editor.netlify.app/api/auth/callback`. Both `/` and legacy `/editor/` same-origin return paths are accepted with queries/fragments. OAuth uses PKCE and `public_repo`; tokens remain server-side in encrypted HttpOnly eight-hour session cookies. Authenticated requests recheck the allowlist, and writes recheck repository permissions. Empty allowlists permit accounts with repository push permission at sign-in, so keep the testing allowlist populated.

Before cookies, OAuth, request parsing, or GitHub calls, the Function compares the actual request origin with `EDITOR_ORIGIN`. Missing/malformed configuration fails closed. Other origins receive 403 for all API routes, even with a copied valid session. Forwarding headers cannot select the canonical host. Mutations also require matching Origin headers. Preview hosts must not be configured as separate authorized origins.

The local Node gateway is separate: `npm run editor` uses `GITHUB_TOKEN` and optional `PROJECT_EDITOR_OWNER`/`PROJECT_EDITOR_REPO`, with loopback/CORS development behavior. It does not require the hosted origin setting. See [local development](../../editor/README.md).

## Release and rollback checks

1. Review the PR from current `main`. Leave test content and uploaded test images out of it.
2. In Netlify, check that the production branch is `main` and that Deploy Previews and branch deploys are off.
3. Keep the OAuth callback, credentials, repository identity and recovery workspace unchanged when deploying a new editor version.
4. After deploying, check: sign-in, opening a page, Save draft and reopen, image upload, browser recovery, and one Publish of a test page through to the live site.

Rollback is publishing the previous deploy from Netlify's **Deploys** list. Don't delete draft branches as part of a rollback: they hold editors' saved work.

## Enable auto-merge publishing

1. In the GitHub repository, open **Settings → General → Pull Requests**. Turn on **Allow auto-merge**, **Allow squash merging** and **Automatically delete head branches**. The CMS refuses to publish if any of these is off.
2. In **Settings → Branches**, protect `main` with the required **`build`** check (see [validation](validation.md#required-publication-checks)).
3. In the Netlify project, set `CMS_PUBLISH_ENABLED=true` and `CMS_AUTO_MERGE_ENABLED=true`. To allow unpublishing, also set `CMS_UNPUBLISH_ENABLED=true`; `editor/publication-capabilities.json` on `main` must list `unpublish`.
4. Test with a disposable page: Save draft, Publish, and confirm GitHub merges the PR, deletes the `cms/drafts/...` branch, and the page goes live. Then Unpublish it the same way.

To pause publishing, set the flags to `false`. That doesn't cancel a request already waiting to merge: cancel it from the page's publication details first.

## Branch cleanup

No cleanup workflow is needed. GitHub deletes each page's working branch when its PR merges. Branches that remain are pages with unpublished saved work.

Editors can remove their own abandoned drafts with **Discard saved draft** under Recovery options. A maintainer can also delete a branch from the repository's **Branches** page; ask the editor to save a backup file first.

Branches and tags created by the older CMS design (`cms/publish/*`, `cms/publication-state/*`, `cms/drafts/...-<hash>` names, and `cms-publication-locks/*` and `cms-draft-routes/*` tags) are no longer used. Check that none holds unpublished work you need, then delete them.
