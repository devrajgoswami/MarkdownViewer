# Markdown Viewer

A lightweight browser-based Markdown reader and editor with a live preview. Open an existing file or
write a new one without leaving the browser.

## Getting started

Download or clone this repository, then open [index.html](./index.html) in a browser. There is no
installation, build step, or local server. An internet connection is needed to load
[Marked](https://github.com/markedjs/marked) and [DOMPurify](https://github.com/cure53/DOMPurify)
from a CDN. Marked renders GitHub Flavored Markdown, and DOMPurify sanitizes the resulting HTML
before it appears in the preview.

## Reading and editing

- Choose **Open** or drag a Markdown file onto the page. The file picker accepts `.md`, `.markdown`,
  and plain-text `.txt` files.
- Type or paste Markdown in the editor. The preview updates as you type and supports headings,
  links, images, tables, task lists, blockquotes, and fenced code blocks.
- On wide screens, the editor and preview sit side by side. On narrow screens, they stack.
  Select **Hide editor** to fill the browser window below the toolbar with the preview, or
  **Show editor** to return to the editing layout.
- Use the **Theme** button to cycle through **Light**, **Dark**, and **Auto**. Auto follows your
  system appearance, and your selected mode is remembered in the browser.

## File controls

| Control | What it does |
| --- | --- |
| **New** | Starts a blank `Untitled.md`. Use **Save** to name it and choose a destination. |
| **Open** | Loads a file and displays its name in the toolbar and browser tab. |
| **Save** | Writes to the current file when the browser has a writable file handle; otherwise acts like **Save As**. Shortcut: `Ctrl+S` or `Cmd+S`. |
| **Save As** | Saves to a new name or location and makes that the current document. Shortcut: `Ctrl+Shift+S` or `Cmd+Shift+S`. |
| **Close** | Clears the editor and preview back to a blank `Untitled.md`. It does not delete the file from disk or close the browser tab. |

A dot next to the filename marks unsaved edits. If **New**, **Open**, **Close**, or a file drop
would discard edits, the viewer asks for confirmation. Cancel to keep editing. The browser may
also warn before you leave the page.

### Browser differences when saving

Browsers that expose the [File System Access API](https://developer.mozilla.org/docs/Web/API/File_System_API),
such as Chrome and Edge, can save directly to a file opened with **Open** after granting write
permission. A dropped file can be saved in place only if the browser supplies a writable handle.
If the viewer has no handle, **Save** opens a save picker in supported browsers. Browsers without
that API, such as Firefox and Safari, ask for a filename and download a copy instead of overwriting
the original.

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
- [app.js](./app.js): Markdown rendering, file operations, draft restoration, and theme controls.
- [styles.css](./styles.css): responsive layout, preview styling, and theme palettes.
