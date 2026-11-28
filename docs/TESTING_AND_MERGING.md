# Website tests and when to merge

Pull requests into `main` must pass one automated check, **`build`**, before
they can merge. It usually takes about 2 minutes. It confirms that the website
still builds and that the editor's content handling still works. After merging,
the public website updates once **Deploy Astro site to Pages** finishes.

For a short explanation to other editors:

> After you submit a change, GitHub checks that the website still builds. When
> the `build` check is green, the change can merge. The live site updates a few
> minutes after the merge.

## When content editors need to wait

| Action | What to wait for |
| --- | --- |
| Edit or preview content in the CMS | Nothing. Review the text and appearance yourself. |
| Save Draft | The editor's save confirmation. Drafts never change the live site. |
| Publish or Unpublish through the CMS | The CMS status. GitHub runs `build` and merges automatically when it passes. |
| Open a pull request in GitHub | The `build` check. Then merge. |
| Commit directly to `main` (trusted editors only) | Nothing before committing. Check **Actions → Deploy Astro site to Pages** afterward. |
| After any merge or direct commit | **Deploy Astro site to Pages**, then review the public page. |

Your branch doesn't need to be up to date with `main` to merge. GitHub stops you
only if there is a real merge conflict.

## What the checks run

| Workflow | What it checks | Required? |
| --- | --- | --- |
| **Validate site** (`build`) | Astro source checks, configuration and navigation tests, editor unit tests (content parsing, saving, publishing logic), a full site build with link validation, and render tests for CMS components. | Yes, on every pull request. |
| **Editor tests** (`editor`) | Builds the separate CMS application and runs the Chrome browser tests. | No. Runs only when CMS code changes, or when started by hand from the Actions tab. |
| **Deploy Astro site to Pages** | Builds and deploys `main`. | Runs after every change to `main`. |

If a build fails on `main` (for example after a direct commit), the live site
stays on its last good version. Fix or revert the commit and the next deployment
replaces it.

## When a check fails

1. Open the pull request, find the failed check and choose **Details**.
2. Read the failed step's error. Fix the problem on the same branch and commit
   again. The check reruns automatically.
3. If you're stuck, send a maintainer the pull request link and the error message.

**Clean up completed CMS branches** is manual maintenance, not a merge check. See
[cleanup operations](cms-editor/deployment.md#manual-branch-cleanup).

The workflow definitions are the source of truth:
[validation](../.github/workflows/validate.yml),
[editor tests](../.github/workflows/editor-tests.yml) and
[deployment](../.github/workflows/astro.yml).
