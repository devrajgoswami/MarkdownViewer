# Markdown Viewer user regression test cases

The [Playwright suite](./browser) implements every case ID below, including the final
smoke workflow. Run `npm ci`, `npx playwright install`, and `npm test` from the
repository root. Run one case with `npm run test:browser -- --grep "B8"` or select
an engine with `--project=chromium`, `--project=firefox`, or `--project=webkit`.
Use the steps below for a manual check on a particular OS or browser build when needed.

## Test setup

1. Use a disposable browser profile or a test origin. The app stores drafts in
   `localStorage` and recent documents in IndexedDB.
2. Open `index.html`. For filesystem picker and persistent-storage tests, use a
   supported Chromium browser over HTTPS or `localhost`; opening as `file://` may
   disable browser APIs.
3. Keep [sample.md](../sample.md) available.
4. Create two small UTF-8 files:
   - `regression-a.md`: `# File A`, followed by `alpha alpha`.
   - `regression-b.txt`: `# File B`, followed by `beta`.
5. To check save-format preservation, make `format.md` with a UTF-8 BOM and CRLF
   line endings. Also prepare a non-UTF-8 text file and a file larger than 20 MiB.
6. Unless a case specifies otherwise, confirm prompts to discard changes. When the
   case says **Cancel**, cancel the prompt and check that the current text remains.

Mark each case **Pass**, **Fail**, or **N/A**. Do not use valuable documents: save,
clear-history, and clear-recovery cases intentionally change browser or file state.

## A. Start-up and recovery from unavailable services

### A1 — Clean start

1. Open the viewer in a fresh test profile.
2. Check the toolbar, editor, blank preview, and browser-tab title.

**Expected:** The page loads without a JavaScript error. The editor is visible,
the document is named `Untitled.md`, and the default mode and palette are Auto
and Classic.

### A2 — CDN unavailable

1. Block requests to the Marked and DOMPurify CDN scripts in browser developer tools.
2. Reload; type `# Offline` into the source editor.
3. Open Find and search for `Offline`.
4. Use Save or Save As.

**Expected:** A clear preview-unavailable message appears; editing, Find, and saving
remain available. No uncaught startup error prevents the controls from working.

### A3 — Highlight.js unavailable

1. Block only the Highlight.js CDN request and reload.
2. Open `sample.md`.

**Expected:** Markdown and fenced code still render as readable plain code. Copy
controls still work; the console may explain that syntax highlighting is unavailable.

### A4 — Browser storage unavailable or full

1. In a disposable profile, deny site storage or simulate a `localStorage` quota
   error in developer tools.
2. Change the theme, edit text, reload if safe, and try Recent.

**Expected:** The viewer reports that recovery is unavailable, rather than silently
claiming the draft is safe. Editing and file saving remain usable; Recent reports an
unavailable history if IndexedDB cannot be opened.

## B. Open, edit, save, and close documents

### B1 — Open each supported file type

1. Use Open to open `regression-a.md`, then `regression-b.txt`.
2. Check the title, editor contents, and rendered heading.

**Expected:** The correct text and filename appear. The preview updates and the file
is marked clean.

### B2 — Edit and unsaved state

1. Type in the editor.
2. Check the filename indicator, preview, and browser-tab title.

**Expected:** The filename is marked dirty, the title indicates unsaved changes, and
the preview updates after the short render delay.

### B3 — Confirm or cancel destructive document actions

Repeat with dirty text for New, Open, Close, and dropping another file:

1. Cancel the discard prompt.
2. Repeat and confirm the prompt.

**Expected:** Cancel keeps the current text and filename. Confirm performs only the
requested action and loads/clears the expected document.

### B4 — New, blank editor, and Close

1. Choose New and enter text.
2. Confirm Close.
3. Check the editor, preview, title, and filename.

**Expected:** New starts a blank `Untitled.md`; Close returns to the blank document
without deleting any file from disk.

### B5 — File picker cancellation and read errors

1. Open the file picker and cancel it.
2. If available, try a file that cannot be read or an unsupported encoding.

**Expected:** Picker cancellation is harmless. A read/encoding failure is reported
clearly and does not replace the current document.

### B6 — UTF-8 BOM and line endings

1. Open `format.md`.
2. Edit one word and save it.
3. Inspect the saved bytes using an editor that displays encoding and line endings.

**Expected:** UTF-8 BOM and consistent CRLF line endings are preserved. For a file
with mixed line endings, the viewer shows a notice and the saved file uses LF.

### B7 — Invalid encoding, NUL bytes, and size limit

1. Try opening the prepared non-UTF-8 file, a UTF-8 file containing a NUL character,
   and a file larger than 20 MiB.
2. Also try saving source containing a NUL character.

**Expected:** Unsupported input and over-limit files show a clear error without
replacing the current document. Opening and saving must agree about which text is
supported; no accepted file should become impossible for the viewer to reopen.

### B8 — Save an opened file

1. Open a file through the supported file picker.
2. Edit it and choose Save; grant write permission if prompted.
3. Reopen or inspect the file.

**Expected:** The saved content matches the source snapshot that was saved, and the
document becomes clean if no newer edits were made.

### B9 — Save As

1. Choose Save As, select a new filename and location, then edit and choose Save.
2. Inspect both files and the current filename.

**Expected:** The new file contains the snapshot, becomes the current document, and
Save writes to that file. The original file is unchanged.

### B10 — Save permission denied, write failure, and concurrent edit

1. Deny write permission, then retry after granting it.
2. Modify the opened file outside the viewer and choose Save.
3. If possible, change the file again while a save is in progress.

**Expected:** Permission and write errors are visible; failed writes do not clear the
dirty state. An external modification prompts before overwrite. Edits made in the
viewer during an in-flight save remain dirty and are not represented as saved.
Record if a simultaneous external write is overwritten: browser file APIs may not
provide an atomic compare-and-write guarantee.

### B11 — Newer edits while a save is running

1. Start a slow save (a large test document or throttled filesystem can help).
2. Edit the source and press Save again before the first save completes.

**Expected:** No newer edit is silently marked clean. The interface either queues
the newer save or clearly indicates that another save is needed.

### B12 — Download fallback

1. In a browser without the File System Access API, edit a document and choose Save
   or Save As.
2. Check the downloads UI and open the downloaded file.

**Expected:** The downloaded bytes contain the saved text. The viewer reports that
the download started rather than claiming the browser confirmed a disk write. The
displayed confirmation name matches the sanitized name in the downloads UI. After
verifying the download, choose **Confirm download saved**. Newer edits remain unsaved.
Check that `CON.md` downloads as `_CON.md`, `.archive.md` as `archive.md`, and
`reports/May.md` as `reports_May.md`, with the same name shown in the confirmation.

### B13 — Save shortcuts and browser exit warning

1. Test Ctrl/Cmd+S and Ctrl/Cmd+Shift+S.
2. Make an edit and attempt to reload or close the tab; cancel the browser warning.

**Expected:** Save shortcuts match the buttons. The browser warns about dirty edits;
cancelling leaves the document intact.

### B14 — Drag and drop

1. Drag `regression-a.md` over the page and drop it.
2. Repeat with a dirty editor and test both Cancel and Confirm at the discard prompt.
3. Drag a non-file item over the page.

**Expected:** The drop overlay appears only for files. A file opens after confirmation;
Cancel preserves edits. Non-file drops do not navigate away or trigger a document open.

## C. Markdown rendering, sanitization, and code

### C1 — Sample document coverage

1. Open `sample.md`.
2. Check headings, text formatting, line breaks, lists and task lists, blockquotes,
   links, embedded and external images, table, and every language-labelled code sample.

**Expected:** Supported Markdown renders in the preview; tasks are disabled; syntax
highlighting appears where the language is supported; unknown and plain-text blocks
remain readable. The two embedded images display without approval; the two external
images display only after approval.

### C2 — Live Markdown editing

1. Change a heading, add a list item, and add a fenced code block.
2. Wait for the preview update.
3. Open an HTML `<details>` section in the preview and edit an unrelated paragraph.

**Expected:** The preview reflects the latest source without losing editor content
or changing the open filename. The disclosure stays open unless its authored state changes.

### C3 — Raw HTML safety

1. In a disposable document, try a script tag, inline event handler, `<style>`,
   `<form>`, ordinary text input, and safe inline HTML such as `<kbd>`.
2. Check the preview and console.

**Expected:** Scripts and event handlers do not execute. Document styles and forms
are not applied/rendered. Allowed safe inline HTML remains readable. No document HTML
can create trusted application controls or alter the viewer's toolbar.

### C4 — Links and heading fragments

1. Add an external HTTPS link, an unsafe `javascript:` link, a link to a heading, a
   reference-style link, and a link to a nonexistent fragment.
2. Click each link.

**Expected:** Safe links work. Unsafe and unresolved fragments are inert. Valid
heading links and table-of-contents links reach the intended heading.

### C5 — Remote images

1. Open `sample.md` with remote images disabled.
2. Choose **Load remote images** and review the listed sites before approving.
3. Add a new remote image URL, then choose **Block remote images**.
4. Open another document and return.

**Expected:** Images are blocked by default; approving loads only the reviewed URLs. The new
URL stays blocked, and blocking again removes the approved images. Image requests omit
credentials and the page referrer and do not follow redirects. The permission resets on
document change. Embedded supported raster data images may render without remote access.
Failed requests and responses that cannot be decoded can be retried without refetching
successful images. Add enough distinct URLs and repeated placements to exceed the preview
pixel budget; over-budget images must not be decoded, and each placement must count toward it.

### C6 — Copy code

1. Select **Copy code** on labelled, unlabelled, and unknown-language fences.
2. Paste into a plain-text field.
3. Deny clipboard access and repeat.

**Expected:** Clipboard text is code only, with no toolbar labels or syntax markup.
When access fails, the UI explains that manual selection is available.

## D. Find and Replace

### D1 — Open and close Find

1. With the editor visible, test the Find button, Ctrl/Cmd+F, Ctrl+H, and
   Cmd+Option+F where applicable.
2. Test Escape and the close button.

**Expected:** Find opens; replace shortcuts focus the replacement field. Escape
closes the bar and restores editor focus. Opening Find while the editor is hidden
shows the editor.

### D2 — Literal search, navigation, and wrapping

1. Search for `a` in text containing repeated matches, including punctuation.
2. Use Enter, Shift+Enter, F3, Shift+F3, and navigation buttons through both ends.

**Expected:** Literal characters are searched literally. The active match is selected
and scrolled into view. Navigation wraps, and count/selection stay in sync.

### D3 — Match options

1. Toggle Match case and Whole word over text such as `Apple apple pineapple`.
2. Toggle Regex; test `item-(\d+)` and an invalid pattern such as `(`.

**Expected:** Each option changes the match set as labelled. Captures are available
for replacement. Invalid expressions show an error and do not break editing.

### D4 — Empty matches and regex timeout

1. Search with regex patterns that can match empty strings, such as `x*` or `^`.
2. Try a deliberately slow pattern on a disposable short document.

**Expected:** Empty matches do not create an infinite loop or mass insertions. A slow
search ends with a timeout message and the page remains responsive.

### D5 — Replace one, Replace all, and undo

1. Replace one occurrence, then replace all occurrences.
2. Try named and numbered captures, `$&`, and a replacement that would match again
   (for example replace `a` with `aa`).
3. Press Ctrl/Cmd+Z after each operation.

**Expected:** Replace One moves past the just-replaced text. Replace All changes only
the original matches and acts as one undoable edit where the browser supports it.
Search count, replacement status, source, preview, and dirty indicator update correctly.

### D6 — Large searches and output limits

1. Search a document with more than 10,000 matches and navigate to the end.
2. Try source over 2 million characters, a query over 2,000 characters, and a
   replacement that would exceed 4 million characters.

**Expected:** Every accepted match remains navigable even when only nearby matches
are highlighted. Over-limit requests show an explanation and do not alter the source.

### D7 — Find while editor is hidden

1. Hide the editor and press Ctrl/Cmd+F.
2. Then choose the toolbar Find button.

**Expected:** The keyboard shortcut is left to the browser's native find for rendered
preview text. The toolbar button reveals the editor and opens source Find.

## E. Table of contents and layout

### E1 — Generated table of contents

1. Open `sample.md` and choose Contents.
2. Navigate to headings at different levels. Pin the panel, then unpin it.
3. Edit headings, remove all headings, and test duplicate heading names and explicit IDs.

**Expected:** The outline nests headings, creates unique anchors, updates with edits,
and shows an empty state when no headings remain. Pin keeps the panel docked while
reading; unpinned panel closes after navigation, outside click, or Escape.

### E2 — Full-window preview

1. Choose Hide editor, then Show editor.
2. Repeat after reloading the page.

**Expected:** Hidden mode fills the available page area below the toolbar with preview.
The Show editor control restores the editing layout; the saved preference is restored
on reload.

### E3 — Split resizing

1. Drag the divider near both ends, double-click it, and use arrow keys, Shift+arrows,
   Home, End, and Enter.
2. Resize the browser across the 800 px breakpoint and test the divider again.
3. Reload.

**Expected:** Split stays within 15–85%, orientation and cursor switch between
horizontal/vertical layouts, keyboard and pointer controls work, and the chosen split
persists after reload.

### E4 — Narrow viewport and toolbar

1. Set the viewport to approximately 320–420 px.
2. Open Recent and Find; inspect toolbar wrapping and scrollability.
3. Check that **Load remote images** is immediately left of **Hide editor**.
4. Reduce the viewport height to around 240 px, hide the editor, and scroll below the toolbar.

**Expected:** No page-wide horizontal overflow; menus remain within the viewport;
the editor retains usable space while Find is open; toolbar actions remain reachable.
The preview still has a readable area when the toolbar fills the short viewport.

### E5 — Synchronized scrolling

1. Enable **Sync scroll** and move the editor to several Markdown headings and sections.
2. Expand a disclosure above a heading, then scroll to that heading in the editor.
3. Select a different heading from unpinned Contents to scroll the preview.
4. Reload, confirm the preference is restored, then disable it and scroll independently.

**Expected:** Both panes stay aligned within the corresponding section in either direction.
Headings inside fenced code do not affect alignment, and disabling sync leaves the other pane
where it is.

## F. Themes and printing

### F1 — Appearance modes and palettes

1. Cycle Light, Dark, Auto. In Auto, change the operating-system light/dark setting.
2. Try Classic, Ocean, Forest, Sunset, and Lavender in both modes.
3. Reload.

**Expected:** Mode and palette combine correctly; Auto follows system appearance;
choices persist after reload; text and controls remain legible.

### F2 — Print and PDF

1. Make unsaved edits, choose a non-default theme, pin Contents, and print or Save as PDF.
2. Check toolbar, editor, contents, code controls, links, code colors, tables, long
   cells, page breaks, and margins.
3. Cancel printing; return to the editor.

**Expected:** Printed output includes current unsaved content and theme colours, but
not application controls or copy buttons. Cancelling print does not change source,
save state, or theme. Check table column wrapping and note browser-specific differences.

## G. Recent documents and recovery

### G1 — Recent list and saved snapshots

1. Open and save several documents, including two with the same filename.
2. Open Recent; inspect details and reopen entries.

**Expected:** Entries are newest first, show useful name/status/metadata, and reopening
a saved copy restores its snapshot. Same-named documents remain distinguishable.

### G2 — Recent linked file and fallback

In browsers with file-handle support:

1. Open a file with the system picker, grant access, and check Recent.
2. Reopen it from Recent; modify the file outside the viewer and open again.
3. Deny permission or remove the file, then choose the saved history copy.

**Expected:** Linked entries read current disk content when permitted. A missing or
inaccessible file offers the saved snapshot; permission errors are not silently ignored.

### G3 — Recent limit, deduplication, remove, and clear

1. Open or save the same document repeatedly; create more than ten distinct entries.
2. Remove one entry with ×; use Clear history.
3. Reopen the menu and verify the list.

**Expected:** Reopening the same file updates its history entry; the list is capped at
ten; remove and clear take effect. Clearing history does not remove open files or
recovery drafts. An open superseded while waiting to write its history entry does not
leave a saved copy.

### G4 — Recovery after edits and reload

1. Edit a named document and an unnamed document; reload each tab.
2. Open the same viewer in another tab, edit different text, and reload both.
3. Start a save, then use Clear recovery drafts before it completes.
4. Edit while Clear recovery drafts is waiting for storage; repeat with IndexedDB writes
   unavailable.

**Expected:** The same tab restores its own latest draft; tabs do not overwrite each
other. Fresh launch offers the most recently updated recoverable draft. Clearing drafts
removes them and an in-flight save does not silently recreate one.
Edits made during the clear are preserved in a new draft; if IndexedDB is unavailable,
the local generation marker still prevents old drafts from returning after reload.
Deleting a draft at storage quota frees its space. Removing an individual draft
also invalidates its unedited copies in other tabs without clearing their editors.
Switching drafts with an edit still queued does not save a duplicate on page exit.

### G5 — New/Close and recovery deletion

1. Edit a document, choose New or Close, and confirm.
2. Choose Recent → Clear recovery drafts.
3. Edit again and reload.

**Expected:** Confirmed New/Close discard that tab's previous draft. Clear recovery
drafts does not clear Recent or the open editor. Further edits create a new recoverable
draft.

## H. Final smoke test

1. Open `sample.md`.
2. Find a word, replace one match, undo, and verify the preview.
3. Open Contents, pin it, and jump to a heading.
4. Change theme, resize the split, hide the editor, and print preview.
5. Reopen the editor, save a test copy, and reload.

**Expected:** All selected features work together; no action corrupts the source,
changes the wrong document, or falsely clears unsaved status.

## What automation verifies

- Each test runs on a local test origin with isolated browser storage. The production
  CDN URLs are served locally with the matching pinned script bytes, so tests also
  exercise the integrity checks without live network dependencies.
- Native file picker and clipboard prompts use test doubles. File writes use the
  browser's origin-private filesystem in Chromium and Firefox, and an in-memory
  filesystem in headless WebKit. The linked-file history test (G2) runs only where
  real handles can be persisted. Download tests read actual downloaded bytes. Print
  tests check page styles and what is hidden, and Chromium also produces a PDF.
  Native OS dialog layout, physical printing, and platform-specific permission
  prompts remain manual checks.
- The save race test (B10) covers an external change detected before the final
  close. The browser cannot guarantee atomic conflict detection during the close itself.
- The focused Node tests cover save snapshots, stale open requests, disk-conflict
  prompts, large match navigation, and bounded regex replacement.
