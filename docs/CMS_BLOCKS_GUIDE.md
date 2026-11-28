# Blocks in the website editor

A block is a section of page content. This guide explains the block types, shows
visual examples in editor help, and covers adding, moving, and removing blocks.
Return to the [user guide](CMS_USER_GUIDE.md) for saving, images, and publishing.

## Block types

Choose **Add block** to insert one of these blocks. Each has fields or controls for its content.

| Block | What it does | When to use it |
| --- | --- | --- |
| Text | Holds formatted writing, headings, links, images, lists, and tables. | Use this for most content. |
| Link Card | A clickable box with a title, an optional description, and a destination address. | Highlight a related page or resource. |
| Link Button | A link displayed as a button. Enter the button text and address, then choose Primary, Secondary, or Minimal appearance. | Highlight an action, such as opening a registration page. |
| Badge | A short label with a choice of color style and size. | Mark a brief status, such as “New.” |
| Callout | A separate message box. Choose Note, Tip, Caution, or Danger, with an optional title. | Draw attention to a short note or instruction. |
| Card | A box containing a title and a plain text message. | Separate a short piece of information from surrounding text. |
| Chip List | A group of short text labels. Add, remove, or reorder the labels. | Display a small set of terms or categories. |
| Card Grid | A group of cards, each with a title and editable content. Add, remove, or reorder cards. | Present several related items together. |
| Metrics | A group of labels and values that you enter yourself. | Display figures such as “New records” and “1,250.” These values do not update automatically. |

## Visual examples

These examples show the finished appearance of each block, not its editing
controls. They are illustrative examples, with the site’s Chip List and Metrics components
used directly; spacing and colors can vary with the page layout. Example links lead to other
help sections. Metrics use sample figures and do not update automatically.

## Text

Use Text for most writing. One block can include headings, paragraphs, lists,
links, images, and tables.

[View this example in editor help](https://gin-editor.pages.dev/help/blocks/#text)

## Link Card

Use a Link Card to highlight another page or resource with a title and description.

[View this example in editor help](https://gin-editor.pages.dev/help/blocks/#link-card)

## Link Button

Use a Link Button for an action. Choose Primary, Secondary, or Minimal appearance.

[View this example in editor help](https://gin-editor.pages.dev/help/blocks/#link-button)

## Badge

Use a Badge for a short status label, such as New. Color and size are selectable.

[View this example in editor help](https://gin-editor.pages.dev/help/blocks/#badge)

## Callout

Use a Callout for a note, tip, caution, or danger message. A title is optional.

[View this example in editor help](https://gin-editor.pages.dev/help/blocks/#callout)

## Card

Use a Card for a title and a plain text message about one item.

[View this example in editor help](https://gin-editor.pages.dev/help/blocks/#card)

## Chip List

Use a Chip List for a group of short labels or categories.

[View this example in editor help](https://gin-editor.pages.dev/help/blocks/#chip-list)

## Card Grid

Use a Card Grid to present related items together. Each card has a title and body.

[View this example in editor help](https://gin-editor.pages.dev/help/blocks/#card-grid)

## Metrics

Use Metrics for values and labels you enter yourself. These are illustrative data.

[View this example in editor help](https://gin-editor.pages.dev/help/blocks/#metrics)

## Text blocks

Text blocks are the main writing tool. Use them for ordinary page content, including links, images, and tables. Use the other block types only when their specific layout helps the reader.

Click inside a Text block to write. Select text, then use the toolbar to format it. Hover over an icon to see its name.

- **Paragraph and headings:** Use the text style menu. Normally, use **Heading 2** for main sections and **Heading 3** for sections within them. The Title field supplies the page's main heading.
- **Text formatting:** Apply bold, italic, underline, or strikethrough to selected text.
- **Links:** Select the words to link, click **Link**, enter the address, and confirm. Use the full address for another website, such as `https://example.org/`. A link within this website can use a path such as `/projects/`.
- **Lists:** Use **Bullets** for an unordered list or **Numbered** for steps.
- **Images:** Click **Image** to select or upload an image. See [Images in the user guide](CMS_USER_GUIDE.md#images).
- **Tables:** Click **Table** to insert a table. Click inside it to show tools for adding or deleting rows and columns, or deleting the table.
- **Other tools:** Quote, Divider, Line break, Code, and Code block are available when needed.
- **Undo and Redo:** Use these to reverse or repeat recent edits within the Text block.


## Add, move, or remove blocks

- Click **Add block** beside a block to insert another block after it. This adds a whole block; it does not insert one at the typing cursor inside your text.
- Use **Move up** or **Move down** to change a block's position. Blocks cannot move across protected content.
- Use **Remove Text block**, or the matching Remove button for another block, to remove the whole block. Removing a Text block also removes the images and tables inside it.
- **Undo removal** restores the most recently removed block. Use it before adding, moving, or removing another block, since those actions clear or replace this undo option.
- Click **Save Draft** to save block changes.

Text blocks next to each other may appear as one Text block when you reopen the page. Their content stays in the same order. Empty Text blocks are not saved as separate sections. **Remove Text block** refers to the whole Text block above that control; it does not indicate an extra empty block.

## Protected blocks on existing pages

Some existing pages contain older legacy layouts, embedded items, or code that the Editor is not configured to edit. These appear as separate protected, read-only blocks labelled with their component or syntax type.

Only eligible protected blocks offer **Remove original block**. Review the replacement content before removing an original block. Page code imports and blocks without that control remain read-only; ask a maintainer for help changing them.
