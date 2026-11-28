# Website tests and when to merge

Every pull request to `main`, including a text-only content change, goes through
automated GitHub checks before it can merge. Wait for both required checks,
**`validate`** and **`cms-publication-scope`**, to pass for the current version of
the pull request. After merging, wait for a separate deployment before expecting
the change on the public website.

For a short explanation to other editors:

> After you submit content, GitHub checks that the change follows the publishing
> rules and that the website still builds and works. Wait for `validate` and
> `cms-publication-scope` to pass before merging. After the merge, GitHub needs
> additional time to build and deploy the public website.

## When content editors need to wait

| Action | What to wait for |
| --- | --- |
| Edit or preview content in the CMS | Review the text and appearance yourself. There is no pull request validation to wait for yet. |
| Save Draft | Wait for the editor to confirm the save. This preserves working content without publishing it or running the pull request checks. |
| Publish or Unpublish through the CMS | Wait for GitHub to validate the publication request. If you authorized automatic merging, GitHub merges it when the required conditions pass. If you chose manual merging, wait for both required checks before merging in GitHub. |
| Open a content pull request directly in GitHub | Wait for `validate` and `cms-publication-scope` before merging, even for a spelling correction or image change. |
| Add another commit to an open pull request | Wait for checks on the updated version. A green result on the earlier version does not validate the new commit. |
| Complete a merge | Wait for **Deploy Astro site to Pages** and confirmation that the page is online. A successful merge alone does not mean the public website has updated. |

If `main` changes while a pull request is waiting, GitHub can require the branch
to be brought up to date and checked again. Follow the pull request's merge
requirements; do not bypass checks to shorten the wait.

## Main checks and test groups

The **Validate Astro site** workflow runs the validation groups below;
**CMS publication scope** runs independently. Some are tests; others are build
or policy checks that also have to succeed.

| Check or group | What it checks | When it runs before merging |
| --- | --- | --- |
| Publication classification (`publication-plan`) | Determines whether the change is a verified CMS publication snapshot or an ordinary source pull request. Branch names and labels alone cannot earn a browser-test skip. | Every pull request to `main`. |
| Source and configuration (`site-validation`) | Astro source/type checks and the fullview configuration regression test. Helps catch invalid page data, code, and configuration. | Every pull request to `main`. |
| Editor regression tests (`site-validation`) | Draft saves, concurrent edits, recovery, images, content preservation, publication and unpublishing, authentication, API behavior, and cleanup safeguards. Uses simulated GitHub operations rather than publishing real content. | Every pull request to `main`, including content-only changes. |
| Site and editor builds (`site-validation`) | Builds the public website, validates internal links, checks built navigation, and verifies that the separate editor build has its required files and starts correctly in a browser. | Every pull request to `main`. |
| Rendering and unpublishing (`render-tests`) | Builds temporary example pages to check supported cards, buttons, older layouts, and safe links. Checks that unpublished pages stay out of the built site and that affected links are reported. | Every pull request to `main`. |
| Full browser regressions (`browser-tests`) | Exercises editing, saving, previews, blocks, images, recovery, publication status, navigation, and related filtering behavior in Chrome. | Ordinary source pull requests. Skipped only for independently verified CMS snapshots. |
| Final validation result (`validate`) | Confirms that all required validation jobs succeeded and that any browser-suite skip was permitted. | Every pull request to `main`. This is one of the two required merge checks. |
| Publication scope (`cms-publication-scope`) | Independently checks that a CMS snapshot matches its saved publication records and allowed content/assets. For ordinary source pull requests, checks the source-change policy, including protected content and routes. | Every pull request to `main`. This is the other required merge check. |

A skipped **`browser-tests`** job can be normal for a verified CMS snapshot.
That snapshot still runs the editor regression suite, rendering tests, source
checks, builds, and the browser check of the built editor. Look for the final
**`validate`** result rather than assuming that an individual skipped job means
the request is ready.

## Reading the results in GitHub

1. Open the pull request and find its checks near the merge controls. Expand
   **Show all checks** if needed.
2. Wait while the required checks are queued or running. Jobs run in parallel,
   so some can finish while others are still working.
3. If a required check fails, open **Details** to find the failed job and step.
   Fix the reported problem or send the pull request link and error message to
   a maintainer. Repeating the same submission does not fix a content or policy
   error.
4. Merge when both required checks pass and GitHub permits merging, or allow
   the automatic merge you already authorized to complete.
5. After the merge, follow **Actions → Deploy Astro site to Pages**. In the CMS,
   wait for the publication status to confirm the page is online, then review
   the public page.

Allow several minutes for validation and additional time for deployment. There
is no fixed completion time: GitHub queueing, the size of the build, browser
tests, and checks repeated after an update can extend the wait. Automated tests
do not replace reviewing the accuracy of the writing and the finished page.

## Other tests and maintenance jobs

The repository also has focused tests for features such as the news archive and
conference editing. Not every test file is a separate required GitHub job. The
[developer validation reference](cms-editor/validation.md#command-reference)
lists the main local commands and their prerequisites.

**Clean up completed CMS branches** is manual maintenance, not a pre-merge
check. It removes eligible completed CMS branch chains after a recovery window
and verification of the live page. Content editors do not need to run it or wait
for it before merging. See [cleanup operations](cms-editor/deployment.md#manual-branch-cleanup).

The workflow definitions are the source for the jobs described here:
[validation](../.github/workflows/validate.yml),
[publication scope](../.github/workflows/cms-publication-scope.yml), and
[deployment](../.github/workflows/astro.yml).
