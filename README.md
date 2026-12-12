# Markdown Viewer

A lightweight browser-based Markdown reader and editor with a live preview. Open an existing file or
write a new one without leaving the browser.

## Getting started

Download or clone this repository, then open [index.html](./index.html) in a browser. There is no
installation, build step, or local server. An internet connection is needed to load
[Marked](https://github.com/markedjs/marked) and [DOMPurify](https://github.com/cure53/DOMPurify)
from a CDN. Marked renders GitHub Flavored Markdown, and DOMPurify sanitizes the resulting HTML
before it appears in the preview. [Highlight.js](https://highlightjs.org/) also loads from the CDN
for syntax coloring; code remains readable if that library is unavailable.

## Reading and editing

- Choose **Open** or drag a Markdown file onto the page. The file picker accepts `.md`, `.markdown`,
  and plain-text `.txt` files.
- Type or paste Markdown in the editor. The preview updates as you type and supports headings,
  links, images, tables, task lists, blockquotes, and fenced code blocks.
- Add a language after the opening fence (such as `js`, `python`, or `bash`) to highlight the
  syntax in the preview. Unlabeled or unsupported languages stay plain. Select **Copy code** on
  any fenced block to copy just its text, not the Markdown fences or formatting. If the browser
  blocks clipboard access, select and copy the code manually.
- Select **Contents** to open a live outline of the preview headings. Select a heading to jump
  to it. Check **Keep visible** to dock the outline above the preview and leave it open as you
  read. Select **Contents** again to hide it.
- Select **Find** or press `Ctrl+F` (`Cmd+F`) to search the Markdown source. Every match is
  highlighted in the editor and the current one is outlined. Press **Enter** or **Shift+Enter**
  (or `F3`/`Shift+F3`) to move between matches. Type a replacement and select **Replace** to change
  the current match, or **Replace all** (`Ctrl+Enter` in the replace box) to change every match.
  Turn on **Match case**, **Whole word**, or **Regex** to refine the search; regex replacements can
  use `$1`, `$<name>`, and `$&`. Replacements can be undone with `Ctrl+Z`. `Ctrl+H`
  (`Cmd+Option+F`) opens the bar with the replace box focused, and **Escape** closes it. While the
  editor is hidden, `Ctrl+F` uses the browser's own find to search the rendered preview; the
  **Find** button shows the editor first.
- On wide screens, the editor and preview sit side by side. On narrow screens, they stack.
  Drag the divider between them to resize the panes. When the divider has focus, the arrow keys
  move it (hold Shift for larger steps), **Home**/**End** jump to the limits, and **Enter** or a
  double-click resets an even split. The split position and whether the editor is hidden are
  remembered across relaunches.
  Select **Hide editor** to fill the browser window below the toolbar with the preview, or
  **Show editor** to return to the editing layout.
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
also warn before you leave the page.

Print includes unsaved edits without changing the open Markdown file or its save status. It uses
the selected theme's light colors for headings, links, quotes, code, and tables on a white page.
Classic prints in grayscale. The toolbar, editor, table of contents, code copy controls, and
syntax highlighting are omitted. If background tints are missing, enable **Background graphics**
or **Print backgrounds** in the browser's print settings.
Printed tables wrap at word boundaries rather than splitting words to squeeze columns. Very
wide tables may need landscape orientation or a smaller print scale to fit the paper.

### Browser differences when saving

Browsers that expose the [File System Access API](https://developer.mozilla.org/docs/Web/API/File_System_API),
such as Chrome and Edge, can save directly to a file opened with **Open** after granting write
permission. A dropped file can be saved in place only if the browser supplies a writable handle.
If the viewer has no handle, **Save** opens a save picker in supported browsers. Browsers without
that API, such as Firefox and Safari, ask for a filename and download a copy instead of overwriting
the original.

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

The viewer keeps one named document's text, filename, and unsaved status in browser-local storage.
On relaunch, it restores that draft and displays its original filename. It does not re-read the
file from disk or retain access to it, so **Save** asks where to write the draft and suggests its
original name. Reopen the original file with **Open** to work from the current disk contents.

If there is no named draft, the viewer starts with a blank `Untitled.md`. **New** and **Close** clear
the remembered document, and edits to an unnamed document are not restored. Save a new document
before leaving if you want to keep it. The app does not upload documents; images with external
URLs may still be fetched by the browser when shown in the preview.

## Project files

- [index.html](./index.html): toolbar, editor, preview, and dependency loading.
- [app.js](./app.js): Markdown rendering, file operations, draft restoration, the Recent menu, and theme controls.
- [history.js](./history.js): IndexedDB storage for the recent documents history.
- [styles.css](./styles.css): responsive layout, preview styling, and theme palettes.
