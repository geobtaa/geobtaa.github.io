# BTAA-GIN Website Editor user guide

Use the custom CMS (content management system) to create and update website pages. You can write, format text, add images, and save your work in the editor. When the page is ready, submit it for publication.

## Words the editor uses

| Word | Meaning |
|---|---|
| **Page** | One page of the website, such as a blog post or project. |
| **Draft** | Your saved changes to a page. Other editors can open it, but the website doesn't change. |
| **Publish** | Put the saved draft on the website. It goes live after a few minutes. |
| **Unpublish** | Take a page off the website. The editor keeps your saved work. |
| **Backup** | A copy of your unsaved changes, kept in this browser or downloaded as a file. Use it to get work back if something goes wrong. |

## Workflow at a glance

1. **Open a page and edit.** Use Text blocks for most writing. Your changes stay in the editor until you save them.
2. **Preview your work.** Toggle the editor **Preview** to see the current content, including unsaved changes.
3. **Save draft.** This keeps your changes without changing the website. It may take some time for the draft to save, as the changes are synced to GitHub.
4. **Publish.** Click **Publish**, then confirm. Once **Publishing…** appears, the saved version will go online automatically, but it will take several minutes.

To take a page off the website, use **Unpublish** and confirm.

Note: Publishing and unpublishing require GitHub checks before merging, followed by a
website deployment. See [Website tests and when to merge](TESTING_AND_MERGING.md)
for a summary of the tests and how to follow their progress.


## Sign in and find a page

You need a GitHub account with permission to edit the website.

1. Open the editor link.
2. Click **Sign in with GitHub**.
3. Sign in to your GitHub account. If GitHub asks you to authorize the editor, follow the prompts.
4. On the editor dashboard, choose a content area, such as **Projects**, **Blog Posts**, or **Program Updates**.
5. Click an existing file name to open it, or click the **New** button to create one.

The list of pages may show **New draft**, **Unpublished changes**, or **Needs review**. 


## Create or edit a page

### Page metadata

This is the frontmatter or metadata for the page. The available fields depend on the content area or type of page.

| Field | What to enter |
| --- | --- |
| Title | The page's main title. |
| Filename | For new pages where this field appears, you can leave it blank to use a name based on the title. It helps determine the page's web address. |
| Description | A short summary of the page. |
| Publication date or Date | The date associated with the content. This does not schedule automatic publication. |
| Excerpt | A short introduction or summary for an article. |
| Authors | Click **Add author** and enter each author's name. |
| Tags | Short topic labels, separated by commas. |
| Cover image | An optional article image, with required alt text and an optional caption. |
| Year | The year associated with the item, where offered. |
| Working group fields | Committee, lead, active dates, and members, where offered. |

Note: After a page is created, changing its title does not change its filename or web address. 

### Page settings

 This controls the page navigation and visibility. You can usually leave **Page settings** as they are by default.

| Setting | What it controls |
| --- | --- |
| Page layout | **Document** is the normal page layout. **Splash** is for landing pages with a different layout. |
| Page heading | Shows or hides the main title on the page. |
| Table of contents | Shows or hides the list of section headings. You can also choose which heading levels appear. |
| Site search | Includes the page in the website's search or leaves it out. |
| Navigation label | The name used for the page in website navigation. |
| Navigation order | The page's order in navigation where that order is used. Lower numbers appear first. |
| Navigation visibility | Shows or hides the navigation entry. Hiding an entry does not make the page private or remove it from the website. |
| Announcement banner | Adds a message to the page, where offered. Ask a maintainer for help with HTML formatting. |
| Social sharing images | Sets image web addresses used when sharing the page, where offered. |

## Page code imports

Some pages have a **Page code imports** panel. It shows imports and other page code used for customized layouts. This code is read-only in the editor.

## Blocks

A block is a section of page content. Choose **Add block below** to insert text, links,
cards, callouts, and other supported layouts.

See the [Blocks guide](CMS_BLOCKS_GUIDE.md) for the block types, a visual example
of each in editor help, formatting controls, and instructions for adding, moving,
and removing blocks.

The editor doesn't accept pasted HTML or other code. To add a list of links, for
example, use a Text block with the list and link buttons. Existing code on older
pages appears as a locked original block, which you can keep or remove.

## Images

### Add images

For a new page, you need to click Save draft once **before** uploading an image.

1. Place the cursor in a Text block where the image should go.
2. Click **Image** in that block's toolbar.
3. Choose an existing image from the library, or use **Upload a new image**. Use PNG, JPEG, GIF, or WebP, up to 5 MB per image. You can filter the library by filename.
4. Enter **Alt text**: a short description of what the image shows. This helps people who use screen readers. Select **This image is decorative** only if the image adds no information.
5. Add a caption if needed.
6. Click **Insert image**.
7. Click **Save draft** to save the page and its attached new image together.

Uploading alone does not save the image to GitHub. Until you save the draft, new uploads stay in the browser. Keep the tab open if you see a backup or storage error.

### Styling images

Select an image in the editor to access its controls. Use **Edit image** to change its source, alt text, or caption, then click **Apply changes**. You can also choose **Left**, **Center**, or **Right**, and choose **Small**, **Medium**, or **Large**. **Reset formatting** returns it to the normal image format. Save the draft afterward.


### PDFs and other documents

The editor uploads images only. PDFs, HTML slides, spreadsheets, and other files are added by a site maintainer.

1. Send the file to a maintainer. Use a short filename without spaces, such as `impact-report-2026.pdf`.
2. The maintainer adds it to the website's `public/documents/` folder and sends you its web address, such as `/documents/impact-report-2026.pdf`.
3. In the editor, select some text, click **Link**, and paste that address. In a Callout or Card message, type `[Download the report](/documents/impact-report-2026.pdf)`.

The link works after the maintainer's change is live, usually a few minutes after they add the file.

**For maintainers:** add the file to `public/documents/` in GitHub (see [When you need to edit in GitHub](#when-you-need-to-edit-in-github)). Anything in `public/` is served at the same path without `public`. HTML slides with several files go in their own folder, such as `public/documents/my-slides/`. Don't put documents in `src/assets/`: the website doesn't serve files from there.

## Preview your work

Preview does not save, submit, or publish anything. It is a check of the content and an approximation of the page's appearance. Protected blocks appear as placeholders.


## Save a draft and return later

Choose **Save draft** whenever you want to keep your progress without publishing it.

1. Click **Save draft**.
2. Wait for **Saving…** to finish. The status normally becomes **Draft saved**, and Save draft becomes unavailable until you make another change. During publication, the status may remain **Publishing…** while explaining that newer saved changes are not included. The saved time is shown as secondary information in your local timezone.
3. You can now return to the content list or sign out.
4. To continue later, sign in, choose the same content area, and open the same entry.

Saved drafts can be reopened from another browser or computer. Other authorized editors can also open and continue them. Saving changes to an existing page leaves its public version in place until the changes are published.

There is no Draft/Published switch to set. Use Save draft to keep work and Publish to authorize publication.

### Understand the status

The compact status area below the title describes your current work and any publication in progress. Brief text explains when the editor and website have different versions.

| Status | What it means |
| --- | --- |
| Unsaved changes | You have edits that still need Save draft. An earlier version may already be online. |
| Draft saved | Your changes are kept, but they have not been confirmed as published. An earlier version may still be online. |
| Publishing… | The submitted saved version is being published automatically. Newer edits are separate. You can leave the editor. |
| Published | The latest saved version has been verified online. |
| Unpublishing… | Removal is in progress. You can leave the editor. |
| Unpublished | The page has been verified as removed from the website. |
| Needs attention | The saved draft is safe, but an action needs review or maintainer help. Read the short explanation. |

The editor and content list use the same publication terms. A temporary verification problem does not mean publication failed. The editor keeps checking automatically; **Checking publication status…** may appear while it obtains a result.

### Browser backups and downloaded backups

The editor tries to keep a recovery copy of unsaved edits in your browser. This helps you return to unfinished work, but it does not replace **Save draft**. Use Save draft to keep work that you or another authorized editor can reopen from another browser or computer.

**Unsaved changes kept in this browser only** means a local recovery copy is available. It has not been confirmed saved as a draft. Browser copies belong to the account, editor address, and browser where you were working. Clearing browser data can remove them.

#### Recover earlier work

Look for an **Unsaved edits** label beside a page in the content list. Open that page in the same browser and account where you were working. If an earlier browser copy is available, an **Unsaved changes available** notice appears above the editing controls.

That notice has two buttons:

- **Restore changes** loads the earlier copy into the editor when it can be restored safely. Review the restored content, then choose **Save draft**. Restoring alone does not save or publish it.
- **Discard** asks you to confirm deletion of that browser copy. It does not change a saved draft or the website. Discarded browser copies cannot be recovered unless you kept a separate backup.

You may instead see a **Find unsaved work** dialog if versions differ, the saved page changed, or you already have unsaved edits open. That dialog offers **Resume editing**, **Save backup file**, and **Discard unsaved changes** for stored copies. **View earlier versions** and **Resume this version** appear when several versions are available. These stored-version controls appear only in that dialog. The separate **Recovery options** panel described below works with backup files.

If restoring is unavailable, save a backup of the stored version and ask a maintainer to help compare it with the latest page. Copies are not combined automatically. The latest timestamp does not mean that version includes every earlier edit.

#### Recovery options

On an open page, expand **Recovery options** at the upper right, just below the application header. This small panel is for problems with saving or publishing; you do not need to download backups during ordinary editing. It also links to this guide's [troubleshooting section](#troubleshooting-and-common-errors).

- **Save backup file** downloads the content currently in the editor, including unsaved edits, as a `.json` file. It does not save a draft, publish, or change the page. It works even if the browser cannot store its automatic recovery copy.
- **Restore backup file** lets you choose a previously downloaded editor backup. The file is read locally, then checked against the open page before anything is restored.
- **Discard saved draft** (shown when the page has a saved draft) throws away the saved draft and returns the page to the version on the website. A page that was never published is removed from the editor. You'll be asked to confirm; save a backup file first if you might want the changes later. It isn't available while the page is being published.

A download from **Find unsaved work** contains the particular stored version shown in that dialog, which may differ from your current edits. **Download unsaved edits**, offered during a sign-in or storage problem, downloads your current work. Keep the original `.json` file; do not paste its contents into a Text block.

#### Recover from a downloaded file

1. Sign in and open the page the backup came from. For a backup of a page that was never saved, start a blank new page in the same content area.
2. Expand **Recovery options** below the header.
3. Choose **Restore backup file** and select the editor's `.json` backup.
4. Check the title, page, and backup date in the confirmation. Choose **Cancel** to leave the editor unchanged, or **Restore backup** to load that version.
5. Review the restored work in **Edit** or **Preview**, then choose **Save draft**. Restoring does not save or publish anything automatically.

Restoration is unavailable while you have current unsaved edits or need to check your sign-in. Save your current edits first. If saving is not working, download a separate backup of those edits before reopening the page to restore another version.

If the saved page changed since the backup was made, the editor leaves the open page unchanged and refuses automatic restoration. Keep the file and ask a maintainer to help compare the versions. A file from a different page, a malformed file, or an unsupported backup version is also rejected without replacing your work. The editor does not combine different versions automatically.

If you try to leave with unsaved changes, choose **Keep editing** to return and save. **Leave editor** leaves without saving a draft; later recovery depends on a browser copy or downloaded backup being available.

## Publish a page

1. Review the page in **Preview**.
2. Click **Save draft** if there are unsaved changes and wait for saving to finish.
3. Click **Publish**. The short confirmation asks **Publish this page?** or **Publish these changes?**
4. Choose **Cancel** to keep working, or **Publish** to authorize publication of the saved version.
5. Once **Publishing…** appears, you can return to the content list or close the editor. Publication continues automatically, usually taking about 5 minutes.

Ordinary confirmations omit filenames, timestamps, and version codes. If recovery selects an earlier saved version, the confirmation identifies it and explains that newer saved changes are not included.

The editor confirms completion only after the submitted version is verified on the website. When there are no newer edits, the status becomes **Published**. Use **View published page** to review the result.

### Editing during publication

While **Publishing…** is waiting for GitHub's check, **Save draft** is paused, so a new change can't slip into the version being published. You can keep typing; save once the page shows **Published** (or after the website update, if that takes a while), and publish again when ready.

If the check fails and the page shows **Needs attention**, you can fix the problem and choose **Save draft**. The fix joins the same publish request and GitHub tries again.

If two editors save the same page at the same moment, the second save is rejected and their edits stay in the editor. Reopen the page to see the other person's version, then reapply your edits. If both create new pages with the same address at nearly the same time, one of them gets an error; rename that page.

If you see an error while publishing, open **Recovery options** and choose **Save backup file** to keep a copy of your work. You or a maintainer can restore it later.

### Automatic progress and Publication details

You do not need to check progress manually. The editor refreshes unresolved requests automatically while the tab is visible. It checks less often during a long wait or temporary connection problem. Checks pause when the tab is hidden and resume when you return. Reopening the page restores the request's status.

**Publication details** is a secondary troubleshooting area. It contains diagnostic information, a GitHub request link when available, cancellation, and relevant recovery controls.

It also shows **Last published update**, the date of the latest file change included in the verified live website, and **View this file in GitHub**, which opens the file on the main branch in a new tab. The date is not the time a site deployment finished. If the page is unpublished or the date cannot be verified, it shows **Unavailable**.

**Refresh status** makes an immediate manual check. It shows **Refreshing…** while working, then **Status check complete. The latest result is shown above.** A successful check shows that message even if nothing changed. If verification fails, it says so and automatic checks continue. Refreshing does not save, submit, or restart publication.

### Cancel a pending action

Open **Publication details** and choose **Cancel publishing** or **Cancel unpublishing**, when available. Your saved work stays available. Cancellation stops an action that is still waiting; it cannot undo an update already accepted for the website. If cancellation cannot be confirmed, the action may still complete.

### If an action needs attention

Read the explanation beside **Needs attention**. Your saved draft is safe. Ask a maintainer for help with failed checks, changed website content, or repeated errors.

If the website check fails, choose **See what failed**. The check's page on GitHub has a table of problems. Scroll down to **Starlight Links Validator**: **File** is the page that contains the bad link, and **Link** is the link itself. If the file is the page you are publishing, fix the link and choose **Save draft**. If it is a different page, see the next section.

### A link on another page stopped working

Changing a page can break a link on a different page, for example after you remove a section that another page links to. The editor publishes one page at a time, so fix the other page first:

1. Leave your page as it is. Its publish request waits and nothing goes live.
2. Open the page named in the **File** column. Remove the link from the **Link** column, or point it somewhere that still exists. Choose **Save draft**, then **Publish**, and wait for **Published**.
3. Return to your page. Open **Publication details**, choose **Cancel publishing**, then choose **Publish** again.

If you get stuck, ask a maintainer. Your saved work is safe.

If the editor says the page was also changed on the website, your draft can no longer be saved or published. Open **Recovery options**, choose **Save backup file**, then **Discard saved draft**. Reopen the page, restore your backup with **Restore backup file**, and save again.

If publishing is unavailable, keep your draft saved and contact the maintainer. You do not need to manage GitHub requests or website deployments yourself.

## Unpublish a page

1. Save any unsaved changes. An unchanged page does not need another save.
2. Click **Unpublish** at the top and read the short confirmation.
3. Choose **Cancel** to leave the page online, or **Unpublish** to authorize removal.
4. Once **Unpublishing…** appears, you can leave the editor. Removal completes automatically after the required checks and website update.

**Unpublished** confirms removal from the website. A temporary verification problem does not mean the page is offline; the editor continues checking automatically.

Unpublishing hides the page and keeps your saved changes. If you saved edits that were never published, they stay with the hidden page and appear when you publish it again. The page and its images stay in the repository. Site search and Navigation visibility settings are also kept. To put the page online again, open it, save any changes, and use **Publish**.

If navigation settings prevent removal or Unpublish is unavailable, ask a maintainer for help. Cancellation and any relevant recovery controls are under **Publication details**.

## Work with Program Updates

For a new Program Update, choose **Start with monthly outline** to begin with suggested headings, or **Start blank** to write your own. You can change, remove, or reorder the headings. Use Text blocks and include only the sections you need.

Some older updates use a layout that is partly read-only. To make supported content editable:

1. Save any current text changes.
2. Click **Preview editable version**.
3. Review the proposed single-column version. Some complex items may remain protected.
4. Choose **Cancel preview** to keep the original, or **Use editable version** to put the proposed content in the editor.
5. Make any further edits, then click **Save draft** to save the conversion.

**Use editable version** changes the open editor; Save draft saves it. Publication still follows the normal submission process. If the conversion asks for manual review, keep the original layout and ask a maintainer for help.

## When you need to edit in GitHub

Some pages and sections use custom layouts, read-only components, or data files
that the editor cannot change. For those updates, use GitHub to create a new
branch from `main`, edit and commit the relevant files on that branch, and open
a pull request into `main`. Wait for the `build` check, then merge and wait for
the website deployment. Trusted editors may commit small fixes directly to `main`.

Save or download any unsaved editor work first and coordinate with other editors.
Changes to custom layouts or components can break the build. Ask a maintainer
if you're unsure.

Follow [Edit this website with a GitHub branch and pull request](GITHUB_WORKFLOW.md)
for the step-by-step instructions in GitHub. The full guide is maintained in the
repository rather than hosted as an editor help page.

## Troubleshooting and common errors

### The editor will not let me sign in

Check that you are using the editor link supplied by the maintainer and the correct GitHub account. A GitHub account alone is not enough; it needs permission to edit this website. If you see an access or sign-in configuration error, contact the maintainer with the exact message.

### My sign-in expired while I was writing

Keep the original editing tab open. Click **Sign in again with GitHub**, which opens a separate tab. Sign in with the same account, return to your original tab, and click **Check sign-in**. Then save your draft. Use **Download unsaved edits** if you need an extra copy.

### Save draft reports an error

Read the message and keep the editing tab open. Fix a missing title or other field named in the message, then try again. If the error concerns a changed page, use the next instructions before reloading.

If the message says pasted code or read-only content stopped the save, remove anything pasted as HTML or code and rebuild it with the editor's tools. If the server couldn't complete the request, wait a moment and try again; your edits stay in the tab.

If a new Blog Post or Program Update shows **Retry creation safely**, use that button to check and retry the original save. Do not start a second article. A lost response can leave the first save's result unconfirmed even when the page was created.

If saving finished successfully but the content list then failed to refresh, the confirmed save still stands. Return to the list and open the entry to check it.

### Someone saved a newer version, or the draft uses an earlier published version

Someone may have saved another version or changed the published page since you opened it. The editor stops the save to avoid overwriting their work.

1. Keep or download a backup of your unsaved edits before reloading. If no download control is available, copy your text into a separate document and keep the tab open.
2. Reopen the entry to load its latest saved version.
3. Compare the versions and copy in the changes you still need. Coordinate with the other editor.
4. Ask a maintainer for help if the editor says the draft is based on an earlier published version or will not let you continue.

Do not delete drafts or other CMS records to get around the error.

### A filename or web address is already in use

For a new page with a Filename field, choose a different filename and save again. For a new Blog Post or Program Update, the editor may offer **Create as …** with an alternative name. Choose it if that address works for your page. If creation is unconfirmed, use **Retry creation safely** instead of making a duplicate.

### Publishing is greyed out or unavailable

Save the draft first and wait for the save to finish. Submission requires a saved draft with no unsaved changes and a valid sign-in. If submission reports that publishing is disabled, contact the maintainer; your draft can remain saved.

### Progress could not be confirmed

The editor keeps checking automatically. A temporary verification problem does not mean the action failed, and it does not require another submission. Your saved draft remains available.

For an immediate check, open **Publication details** and choose **Refresh status**. The confirmation message means the check finished, even if the displayed result stayed the same. If the status remains uncertain or becomes **Needs attention**, give the maintainer the exact message and any request link.

Do not start a replacement request or remove CMS records to bypass an uncertain result. Any earlier saved version offered for recovery must be reviewed and confirmed before it can be published.

### I saved or submitted, but the public page has not changed

Check which step is complete. Save draft keeps working content. Publish authorizes the saved version after confirmation. Validation and the website update must succeed before the changes are confirmed online. Follow the publication steps above, then refresh the public page.

### An image will not upload or save

Save a new page once before uploading. Check the file type and 5 MB limit. Add alt text or mark a purely decorative image as decorative. Make sure you inserted the image into the body or selected it as a cover, then save the draft.

If the error says there are too many pending uploads or the save is too large, save smaller groups of images. If it concerns retained images or a publication limit, ask a maintainer for help.

### Browser backup is unavailable or storage is full

Keep the tab open. Use **Download unsaved edits** if offered, or copy the text into a separate document. Try Save draft to keep the work in GitHub. Do not clear browser data until you have a confirmed save or a separate copy. New article creation may wait until the browser can store its safe-retry information.

### Restoring an older browser copy is blocked

The saved page may have changed since the copy was made, or you may already have unsaved edits open. Download the older copy with **Save backup file** and compare it with the current page. Ask a maintainer to help recover text from the backup if needed. The editor does not combine different versions automatically.

### Saving reports that read-only content changed

Eligible protected content can be replaced: add a supported replacement block, then choose **Remove original block**. The editor records that deletion. Page code imports and blocks without that removal control must remain unchanged.

If saving rejects the result, keep the tab open and preserve your unsaved work. Send the maintainer the exact message and page address. Numeric ratios such as `4:3` and `16:9` are ordinary text in the updated editor. If an older editor still rejects them, writing “4 to 3” and “16 to 9” is a temporary workaround.

### A block cannot be edited or looks missing in Preview

Check whether it is labeled protected or read-only. The editor keeps that content, but cannot display or edit every older layout. Ask a maintainer to change it or check its finished appearance. For disabled special blocks in a `.md` page, continue using Text blocks.

