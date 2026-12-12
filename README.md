# Markdown Viewer

A lightweight browser-based Markdown reader and editor with a live preview. Open an existing file or
write a new one without leaving the browser.

## Getting started

Download or clone this repository, then open [index.html](./index.html) in a browser. There is no
installation, build step, or local server. An internet connection is needed to load
[Marked](https://github.com/markedjs/marked) and [DOMPurify](https://github.com/cure53/DOMPurify)
from a CDN. The CDN scripts are pinned to exact versions and checked using Subresource Integrity.
Marked renders GitHub Flavored Markdown, and DOMPurify restricts the preview to a set of
read-only HTML elements. If either dependency is unavailable, you can still edit, find, and save
Markdown source. [Highlight.js](https://highlightjs.org/) handles syntax coloring when available.

## Reading and editing

- Choose **Open** or drag a Markdown file onto the page. The file picker accepts `.md`, `.markdown`,
  and plain-text `.txt` files.
- Type or paste Markdown in the editor. The preview updates as you type and supports headings,
  links, images, tables, task lists, blockquotes, and fenced code blocks.
- External images are blocked by default. Choose **Load remote images** and review the listed
  sites to approve the exact HTTP(S) URLs in the current revision. Added or changed URLs stay
  blocked; choose **Block remote images**, then **Load remote images** again to review them.
  Requests omit credentials and the referrer and do not follow redirects. Servers must allow
  cross-origin requests and return a supported raster image of at most 2 MiB. Approved images
  are reused across edits and discarded when you block images or change documents. Failed
  requests and decode failures can be retried with **Retry failed images**, without reloading
  successful images.
  Removing an image cancels its pending request once the new preview is ready; queued requests
  pause as soon as editing starts. Approval is
  limited to 15 sites and 20 distinct image URLs. The preview accepts static PNG, JPEG, GIF,
  and WebP, including embedded images. Images are limited to 4 megapixels each, with separate
  16-megapixel budgets for embedded and approved images in the current preview. Every
  placement counts toward the applicable budget, and images beyond it are not decoded.
  If approved images exceed the budget, earlier images have priority. The preview does not run
  document scripts, apply custom styles, or render forms.
  [The feature sample](./sample.md) includes local PNGs embedded in the Markdown and remote
  PNGs that require approval. The viewer does not read other local files by relative path.
- Add a language after the opening fence (such as `js`, `python`, or `bash`) to highlight the
  syntax in the preview. Unlabeled or unsupported languages stay plain. If the highlighter
  temporarily fails to load, a later preview update retries it. Select **Copy code** on
  any fenced block to copy just its text, not the Markdown fences or formatting. If the browser
  blocks clipboard access, select and copy the code manually.
- Select **Contents** to open a live outline of the preview headings. Select a heading to jump
  to it. Check **Keep visible** to dock the outline above the preview and leave it open as you
  read. Select **Contents** again to hide it.
- Select **Find** or press `Ctrl+F` (`Cmd+F`) to search the Markdown source. The current match has
  a distinct highlight; when there are thousands of results, highlights are shown around the active match
  while navigation still reaches every result. Press **Enter** or **Shift+Enter**
  (or `F3`/`Shift+F3`) to move between matches. Type a replacement and select **Replace** to change
  the current match, or **Replace all** (`Ctrl+Enter` in the replace box) to change every match.
  Turn on **Match case**, **Whole word**, or **Regex** to refine the search; regex replacements can
  use `$1`, `$<name>`, and `$&`. Replacements can be undone with `Ctrl+Z`. `Ctrl+H`
  (`Cmd+Option+F`) opens the bar with the replace box focused, and **Escape** closes it. While the
  editor is hidden, `Ctrl+F` uses the browser's own find to search the rendered preview; the
  **Find** button shows the editor first.
- Search runs separately from the editor and times out on sufficiently slow patterns. It accepts
  up to 2 million characters of source and caps replacement output at 4 million characters.
  Markdown parsing and highlighting run in a worker. Large DOM updates are prepared in batches.
  The preview has time and output limits;
  documents above 500,000 characters are still editable but aren't rendered.
- On wide screens, the editor and preview sit side by side. On narrow screens, they stack.
  Drag the divider between them to resize the panes. When the divider has focus, the arrow keys
  move it (hold Shift for larger steps), **Home**/**End** jump to the limits, and **Enter** or a
  double-click resets an even split. The split position and whether the editor is hidden are
  remembered across relaunches.
  Select **Hide editor** to fill the browser window below the toolbar with the preview, or
  **Show editor** to return to the editing layout.
  On short windows, scroll past the toolbar to reach the panes.
  Select **Sync scroll** to align the editor and preview by Markdown section; scrolling either
  pane moves the other. Alignment updates when preview content changes. The setting is remembered
  and can be turned off for independent scrolling.
- Use the **Mode** button to cycle through **Light**, **Dark**, and **Auto**. Auto follows your
  system appearance.
- Choose **Classic**, **Ocean**, **Forest**, **Sunset**, or **Lavender** from the **Theme** dropdown.
  Color themes change the toolbar, backgrounds, links, and Markdown accents independently of
  the mode. Every theme works in light and dark mode, including Auto. Classic retains the original
  neutral appearance and is the default. Both selections are remembered across relaunches.

## File controls

| Control | What it does |
| --- | --- |
| **New** | Starts a blank `Untitled.md`. Use **Save** to name it and choose a destination. |
| **Open** | Loads a file and displays its name in the toolbar and browser tab. |
| **Recent** | Lists up to 10 recently opened or saved documents, newest first. Select one to reopen it, select **×** to remove it, or choose **Clear history**. |
| **Save** | Writes to the current file when the browser has a writable file handle; otherwise acts like **Save As**. Shortcut: `Ctrl+S` or `Cmd+S`. |
| **Save As** | Saves to a new name or location and makes that the current document. Shortcut: `Ctrl+Shift+S` or `Cmd+Shift+S`. |
| **Close** | Clears the editor and preview back to a blank `Untitled.md`. It does not delete the file from disk or close the browser tab. |
| **Print** | Opens the browser's print dialog with only the rendered document. Choose **Save as PDF** as the destination if available. |

A dot next to the filename marks unsaved edits. If **New**, **Open**, **Close**, or a file drop
would discard edits, the viewer asks for confirmation. Cancel to keep editing. The browser may
also warn before you leave the page. A save writes the text at the time you started saving;
subsequent edits stay marked as unsaved. If the contents changed on disk, the viewer asks
before overwriting the file. Cancel and use **Save As** to keep both versions.

The viewer opens and saves UTF-8 text files of up to 20 MiB and rejects NUL characters in both
directions. It preserves a UTF-8 BOM and consistent
line endings. A literal leading `U+FEFF` is preserved by writing a separate BOM in front of it.
Files with mixed line endings show a notice and are saved with LF.
If a file uses an unsupported encoding, convert a copy to UTF-8 before opening it.

Print includes unsaved edits without changing the open Markdown file or its save status. It uses
the selected theme's light colors for headings, links, quotes, code, and tables on a white page.
Classic prints in grayscale. The toolbar, editor, table of contents, code copy controls, and
syntax highlighting are omitted. If background tints are missing, enable **Background graphics**
or **Print backgrounds** in the browser's print settings.
Printed tables with regular rows retain the preview's relative column widths and wrap to fit
the page. Wide tables may still benefit from landscape orientation or a smaller print scale.
Use the viewer's **Print** button to wait for the latest preview and its embedded or approved images. Images
that fail to load are identified as missing. The browser's native Print command may instead
print the last rendered version or omit still-loading images, with a warning.

### Browser differences when saving

Browsers that expose the [File System Access API](https://developer.mozilla.org/docs/Web/API/File_System_API),
such as Chrome and Edge, can save directly to a file opened with **Open** after granting write
permission. A dropped file can be saved in place only if the browser supplies a writable handle.
If the viewer has no handle, **Save** opens a save picker in supported browsers. Browsers without
that API, such as Firefox and Safari, ask for a filename and download a copy instead of overwriting
the original. After verifying the named file in your browser's downloads, choose **Confirm
download saved**. This marks only the downloaded revision as saved and adds its snapshot to
Recent; later edits stay marked as unsaved. Path separators and filename characters that browsers
do not accept are replaced before download; leading periods are removed and reserved Windows
device names are prefixed. The sanitized name is shown for confirmation.
Confirm or dismiss a pending download before
starting another.

In-place saves check for external changes before starting and again immediately before committing.
The browser cannot guarantee an atomic compare-and-write against native apps. If another app is
also editing the file, use **Save as** to keep both copies. If a save is in progress, retry after
it finishes to save newer edits.

## Recent documents

Every time you open or save a named document, the viewer adds it to a local history stored in the
browser's IndexedDB. The history never leaves your machine. Each entry is labelled:

- **Linked file**: the browser supplied a file handle (Chrome and Edge). Reopening it reads the
  current contents from disk, and **Save** writes back to that file. The browser may ask you to
  grant access again after a relaunch.
- **Saved copy**: there is no file handle (for example, in Firefox or Safari). Reopening it loads
  the content as it was when you last opened or saved it.

Every entry also keeps a copy of the document as it was last opened or saved. If a linked file has
been moved, deleted, or access is denied, the viewer offers to open that copy instead. The same
linked file is matched by its file handle, and only the 10 most recent entries are kept.
The history orders linked-file snapshots by when their contents were observed or saved,
not when someone first opened a picker or started a write.
Removing an entry also prevents earlier operations from adding a missing history entry;
those operations can still finish opening or saving the file itself.

### Identifying recent documents

The list shows the filename, linked-file or saved-copy status, size in bytes, last modification
time when available, and last opened/saved time. Same-named entries also show a short history ID.
Hover over an entry for the full filename, all metadata, its complete history ID, and a short
content preview, even if the list truncates a detail. Metadata reflects the last open or save,
not live changes on disk; older entries may have an unknown modification time.

Different linked files with the same name stay separate because their handles identify them.
Without handles, the viewer matches copies by name, contents, and available modification time.
Copies with different contents or modification times stay separate; identical copies cannot
reliably be distinguished. Downloaded copies use the saved text's size and may have no known
modification time. Browsers do not expose absolute paths, and no folder selection is needed.

## What returns on relaunch

The viewer stores recovery drafts in browser-local storage, including unsaved edits to an unnamed
document. Reloading a tab restores its own draft; a fresh launch can reopen an independent
snapshot of the latest draft without adding a duplicate to the recovery list.
**New** and **Close** discard only that tab's current draft after
confirmation. Use **Recent → Recovery drafts** to reopen or remove an individual draft.
Removing a draft also invalidates unedited recovery copies of it in other tabs, without
changing what those tabs currently show. Edits saved to a tab's own draft are independent.
Drafts do not retain file handles, so **Save** asks where to write the recovered text. Reopen the
original file with **Open** to work from the current disk contents.

If session storage is full, an available draft still opens. Save it before leaving if the tab
could not keep its own recovery copy. To remove retained
browser data, use **Recent → Clear history** for saved snapshots and **Recent → Clear recovery
drafts** for drafts. Neither action deletes files from disk or clears the open editor. Editing
again after clearing drafts starts a new recovery draft. If IndexedDB is unavailable, Clear uses
a local-storage generation marker to invalidate drafts; edits made while clearing completes are
kept in a new draft.

## Project files

- [index.html](./index.html): toolbar, editor, preview, and dependency loading.
- [app.js](./app.js): Markdown rendering, file operations, draft restoration, the Recent menu, and theme controls.
- [history.js](./history.js): IndexedDB storage for the recent documents history.
- [raster.js](./raster.js): raster format and dimension checks before preview decoding.
- [styles.css](./styles.css): responsive layout, preview styling, and theme palettes.

## Regression tests

Install the test-only dependencies and browser engines, then run the full suite:

```sh
npm ci
npx playwright install
npm test
```

`npm run test:unit` runs the focused Node tests. `npm run test:browser` runs the
[user regression cases](./tests/USER_TEST_CASES.md) in Chromium, Firefox, and WebKit.
To run a single case or engine, use, for example,
`npm run test:browser -- --project=chromium --grep "C5"`.
The app itself still requires no installation or build.
