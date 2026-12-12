const DOCUMENT_KEY = "markdown-viewer:document";
const MODE_KEY = "markdown-viewer:theme";
const MODES = ["light", "dark", "auto"];
const MODE_LABELS = { light: "Light", dark: "Dark", auto: "Auto" };
const PALETTE_KEY = "markdown-viewer:palette";
const PALETTES = ["classic", "ocean", "forest", "sunset", "lavender"];
const LAYOUT_KEY = "markdown-viewer:layout";
const SPLIT_MIN = 15;
const SPLIT_MAX = 85;
const SPLIT_DEFAULT = 50;
const DEFAULT_NAME = "Untitled.md";
const FILE_TYPES = [
  { description: "Markdown", accept: { "text/markdown": [".md", ".markdown"] } },
  { description: "Text", accept: { "text/plain": [".txt"] } },
];

const editor = document.getElementById("editor");
const preview = document.getElementById("preview");
const tocToggle = document.getElementById("toc-toggle");
const tocPanel = document.getElementById("toc-panel");
const tocPin = document.getElementById("toc-pin");
const tocList = document.getElementById("toc-list");
const tocEmpty = document.getElementById("toc-empty");
const findToggle = document.getElementById("find-toggle");
const findBar = document.getElementById("find-bar");
const findInput = document.getElementById("find-input");
const replaceInput = document.getElementById("replace-input");
const findCount = document.getElementById("find-count");
const findPrevButton = document.getElementById("find-prev");
const findNextButton = document.getElementById("find-next");
const replaceOneButton = document.getElementById("replace-one");
const replaceAllButton = document.getElementById("replace-all");
const findCase = document.getElementById("find-case");
const findWord = document.getElementById("find-word");
const findRegex = document.getElementById("find-regex");
const editorHighlights = document.getElementById("editor-highlights");
const FIND_HIGHLIGHT_LIMIT = 10000;
const viewerIds = new Set(Array.from(document.querySelectorAll("[id]"), (element) => element.id));
const codeActionsTemplate = document.getElementById("code-actions-template");
const fileInput = document.getElementById("file-input");
const fileNameLabel = document.getElementById("file-name");
const toggleEditorButton = document.getElementById("toggle-editor");
const modeButton = document.getElementById("toggle-mode");
const colorThemeSelect = document.getElementById("color-theme");
const main = document.getElementById("main");
const splitter = document.getElementById("splitter");
const stackedQuery = window.matchMedia("(max-width: 800px)");
const overlay = document.getElementById("drop-overlay");
const recentToggle = document.getElementById("recent-toggle");
const recentMenu = document.getElementById("recent-menu");
const recentList = document.getElementById("recent-list");
const recentEmpty = document.getElementById("recent-empty");
const clearRecentButton = document.getElementById("clear-recent");

const supportsFsAccess = "showOpenFilePicker" in window && "showSaveFilePicker" in window;

let fileHandle = null;
let fileName = null;
let dirty = false;

const highlighter = window.hljs;
if (!highlighter) console.warn("Could not load syntax highlighting. Code blocks will display as plain text.");

marked.use({
  gfm: true,
  breaks: false,
  extensions: [{
    name: "code",
    renderer({ codeBlockStyle, lang, text }) {
      if (codeBlockStyle === "indented") return false;
      const code = document.createElement("code");
      const language = lang?.match(/^\S+/)?.[0];
      if (language) code.className = `language-${language}`;
      code.textContent = text;
      return `<div class="fenced-code"><pre>${code.outerHTML}</pre></div>\n`;
    },
  }],
});

function enhanceCodeBlock(code) {
  const text = code.textContent;
  const language = code.className.match(/^language-(\S+)$/)?.[1];
  if (language && highlighter?.getLanguage(language)) {
    code.innerHTML = DOMPurify.sanitize(highlighter.highlight(text, { language }).value, {
      ALLOWED_TAGS: ["span"],
      ALLOWED_ATTR: ["class"],
    });
  }

  const actions = codeActionsTemplate.content.cloneNode(true);
  const status = actions.querySelector(".code-copy-status");
  let feedbackTimer;
  actions.querySelector(".code-copy").addEventListener("click", async () => {
    clearTimeout(feedbackTimer);
    status.textContent = "";
    try {
      if (!navigator.clipboard) throw new Error("Clipboard access is unavailable in this browser context.");
      await navigator.clipboard.writeText(text);
      status.textContent = "Copied!";
      feedbackTimer = setTimeout(() => { status.textContent = ""; }, 2000);
    } catch (err) {
      console.warn("Could not copy code to the clipboard.", err);
      status.textContent = "Copy failed. Select and copy the code manually.";
    }
  });
  code.closest(".fenced-code").prepend(actions);
}

function render() {
  const content = DOMPurify.sanitize(marked.parse(editor.value), { RETURN_DOM_FRAGMENT: true });
  content.querySelectorAll(".fenced-code > pre > code").forEach(enhanceCodeBlock);
  renderToc(content);
  preview.replaceChildren(content);
  refreshFind();
}

let findMatches = [];
let findCurrent = -1;
let findAnchor = 0;

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildFindRegex() {
  if (!findInput.value) return null;
  let source = findRegex.checked ? findInput.value : escapeRegExp(findInput.value);
  if (findWord.checked) source = `(?<![\\p{L}\\p{N}_])(?:${source})(?![\\p{L}\\p{N}_])`;
  return new RegExp(source, `gmu${findCase.checked ? "" : "i"}`);
}

function collectMatches(text, regex, limit = Infinity) {
  const matches = [];
  regex.lastIndex = 0;
  let match;
  while (matches.length < limit && (match = regex.exec(text))) {
    if (match[0] === "") {
      // Skip empty matches (such as ^ or a*) so they can't stall the search or be "replaced".
      regex.lastIndex = match.index + (text.codePointAt(match.index) > 0xffff ? 2 : 1);
      continue;
    }
    matches.push(match);
  }
  return matches;
}

// Mirrors String.prototype.replace substitutions: $$, $&, $`, $', $1-$99 and $<name>.
function expandReplacement(template, match) {
  return template.replace(/\$([$&`']|\d{1,2}|<([^>]*)>)/g, (token, key, name) => {
    if (key === "$") return "$";
    if (key === "&") return match[0];
    if (key === "`") return match.input.slice(0, match.index);
    if (key === "'") return match.input.slice(match.index + match[0].length);
    if (name !== undefined) return match.groups ? match.groups[name] ?? "" : token;
    if (key.length === 2 && Number(key) >= match.length) {
      const single = Number(key[0]);
      return single >= 1 && single < match.length ? (match[single] ?? "") + key[1] : token;
    }
    const group = Number(key);
    return group >= 1 && group < match.length ? match[group] ?? "" : token;
  });
}

function refreshFind({ reveal = false } = {}) {
  if (findBar.hidden) return;
  let regex = null;
  let invalid = false;
  try {
    regex = buildFindRegex();
  } catch {
    invalid = true;
  }
  if (invalid) findInput.setAttribute("aria-invalid", "true");
  else findInput.removeAttribute("aria-invalid");

  const text = editor.value;
  const found = regex ? collectMatches(text, regex, FIND_HIGHLIGHT_LIMIT + 1) : [];
  const truncated = found.length > FIND_HIGHLIGHT_LIMIT;
  findMatches = found.slice(0, FIND_HIGHLIGHT_LIMIT);
  const next = findMatches.findIndex((match) => match.index >= findAnchor);
  findCurrent = findMatches.length ? Math.max(next, 0) : -1;
  if (findCurrent >= 0) findAnchor = findMatches[findCurrent].index;

  const layer = document.createDocumentFragment();
  let position = 0;
  findMatches.forEach((match, index) => {
    layer.append(text.slice(position, match.index));
    const mark = document.createElement("mark");
    mark.textContent = match[0];
    if (index === findCurrent) mark.className = "current";
    layer.append(mark);
    position = match.index + match[0].length;
  });
  // The trailing space keeps a final empty line, so both layers scroll to the same height.
  layer.append(`${text.slice(position)} `);
  editorHighlights.replaceChildren(layer);
  syncHighlights();

  if (invalid) findCount.textContent = "Invalid regex";
  else if (!findInput.value) findCount.textContent = "";
  else if (!findMatches.length) findCount.textContent = "No results";
  else findCount.textContent = `${findCurrent + 1} of ${findMatches.length}${truncated ? "+" : ""}`;
  const none = !findMatches.length;
  findPrevButton.disabled = none;
  findNextButton.disabled = none;
  replaceOneButton.disabled = none;
  replaceAllButton.disabled = none;
  if (reveal) revealCurrentMatch();
}

function syncHighlights() {
  if (findBar.hidden) return;
  editorHighlights.style.width = `${editor.clientWidth}px`;
  editorHighlights.style.height = `${editor.clientHeight}px`;
  editorHighlights.scrollTop = editor.scrollTop;
  editorHighlights.scrollLeft = editor.scrollLeft;
}

function revealCurrentMatch() {
  const match = findMatches[findCurrent];
  const mark = editorHighlights.querySelector("mark.current");
  if (!match || !mark) return;
  editor.setSelectionRange(match.index, match.index + match[0].length);
  const top = mark.offsetTop;
  if (top < editor.scrollTop || top + mark.offsetHeight > editor.scrollTop + editor.clientHeight) {
    editor.scrollTop = top - editor.clientHeight / 3;
  }
  syncHighlights();
}

function stepFind(direction) {
  if (!findMatches.length) return;
  const marks = editorHighlights.querySelectorAll("mark");
  marks[findCurrent]?.classList.remove("current");
  findCurrent = (findCurrent + direction + findMatches.length) % findMatches.length;
  findAnchor = findMatches[findCurrent].index;
  marks[findCurrent]?.classList.add("current");
  findCount.textContent = findCount.textContent.replace(/^\d+/, String(findCurrent + 1));
  revealCurrentMatch();
}

// Edits through execCommand so the browser's undo history keeps working.
function replaceEditorRange(start, end, text) {
  editor.focus({ preventScroll: true });
  editor.setSelectionRange(start, end);
  let applied = false;
  try {
    applied = text ? document.execCommand("insertText", false, text) : start === end || document.execCommand("delete");
  } catch {
    applied = false;
  }
  if (!applied) {
    editor.setRangeText(text, start, end, "end");
    editor.dispatchEvent(new Event("input"));
  }
}

function replaceCurrentMatch() {
  const match = findMatches[findCurrent];
  if (!match) return;
  const replacement = findRegex.checked ? expandReplacement(replaceInput.value, match) : replaceInput.value;
  findAnchor = match.index + replacement.length;
  replaceEditorRange(match.index, match.index + match[0].length, replacement);
  revealCurrentMatch();
  replaceInput.focus();
}

function replaceAllMatches() {
  let regex;
  try {
    regex = buildFindRegex();
  } catch {
    return;
  }
  if (!regex) return;
  const text = editor.value;
  const matches = collectMatches(text, regex);
  if (!matches.length) return;
  let result = "";
  let position = 0;
  for (const match of matches) {
    result += text.slice(position, match.index) + (findRegex.checked ? expandReplacement(replaceInput.value, match) : replaceInput.value);
    position = match.index + match[0].length;
  }
  result += text.slice(position);
  const { scrollTop } = editor;
  findAnchor = 0;
  replaceEditorRange(0, text.length, result);
  editor.setSelectionRange(0, 0);
  editor.scrollTop = scrollTop;
  syncHighlights();
  findCount.textContent = `Replaced ${matches.length}`;
  replaceInput.focus();
}

function openFind({ replace = false } = {}) {
  if (main.classList.contains("preview-only")) setEditorHidden(false);
  const { selectionStart, selectionEnd } = editor;
  const selected = editor.value.slice(selectionStart, selectionEnd);
  if (selected && !selected.includes("\n") && selected.length <= 200) {
    findInput.value = findRegex.checked ? escapeRegExp(selected) : selected;
  }
  findBar.hidden = false;
  findToggle.setAttribute("aria-expanded", "true");
  findAnchor = selectionStart;
  refreshFind({ reveal: true });
  const field = replace ? replaceInput : findInput;
  field.focus();
  field.select();
}

function closeFind({ focusEditor = true } = {}) {
  if (findBar.hidden) return;
  const match = findMatches[findCurrent];
  findBar.hidden = true;
  findToggle.setAttribute("aria-expanded", "false");
  editorHighlights.replaceChildren();
  findMatches = [];
  findCurrent = -1;
  if (focusEditor) {
    editor.focus({ preventScroll: true });
    if (match) editor.setSelectionRange(match.index, match.index + match[0].length);
  }
}

function renderToc(content) {
  const entries = document.createDocumentFragment();
  const anchors = new Map();
  for (const element of content.querySelectorAll("[id]")) {
    if (!anchors.has(element.id)) anchors.set(element.id, element);
  }

  const parents = [];
  for (const heading of content.querySelectorAll("h1, h2, h3, h4, h5, h6")) {
    if (heading.closest("[hidden]")) continue;
    const title = heading.textContent.trim() || heading.querySelector("img[alt]")?.alt.trim();
    if (!title) continue;

    if (!heading.id || anchors.get(heading.id) !== heading || viewerIds.has(heading.id)) {
      const slug = title.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
      const base = `heading-${slug || "section"}`;
      let id = base;
      for (let suffix = 2; anchors.has(id) || viewerIds.has(id); suffix++) id = `${base}-${suffix}`;
      anchors.set(id, heading);
      heading.id = id;
    }
    if (!heading.hasAttribute("tabindex")) heading.tabIndex = -1;

    const link = document.createElement("a");
    link.href = `#${encodeURIComponent(heading.id)}`;
    link.textContent = title;
    const item = document.createElement("li");
    item.append(link);

    const level = Number(heading.tagName[1]);
    while (parents.at(-1)?.level >= level) parents.pop();
    const parent = parents.at(-1);
    if (parent) {
      if (!parent.children) {
        parent.children = document.createElement("ul");
        parent.item.append(parent.children);
      }
      parent.children.append(item);
    } else {
      entries.append(item);
    }
    parents.push({ level, item, children: null });
  }

  tocEmpty.hidden = entries.hasChildNodes();
  tocList.replaceChildren(entries);
}

function setTocOpen(open) {
  tocPanel.hidden = !open;
  tocToggle.setAttribute("aria-expanded", String(open));
}

function updateStatus() {
  const name = fileName ?? DEFAULT_NAME;
  fileNameLabel.textContent = dirty ? `${name} •` : name;
  fileNameLabel.classList.toggle("dirty", dirty);
  document.title = `${dirty ? "• " : ""}${name} – Markdown Viewer`;
}

function rememberDocument() {
  try {
    if (fileName === null) {
      localStorage.removeItem(DOCUMENT_KEY);
    } else {
      localStorage.setItem(DOCUMENT_KEY, JSON.stringify({ name: fileName, content: editor.value, dirty }));
    }
  } catch (err) {
    console.warn("Could not remember the current Markdown document.", err);
  }
}

function readRememberedDocument() {
  let saved;
  try {
    const stored = localStorage.getItem(DOCUMENT_KEY);
    if (stored === null) return null;
    saved = JSON.parse(stored);
  } catch (err) {
    console.warn("Could not load the last Markdown document.", err);
    return null;
  }
  if (!saved || typeof saved.name !== "string" || !saved.name ||
      typeof saved.content !== "string" || typeof saved.dirty !== "boolean") {
    console.warn("The remembered Markdown document is invalid.");
    return null;
  }
  return saved;
}

function setDocument(content, name, handle, hasUnsavedChanges = false) {
  editor.value = content;
  fileName = name;
  fileHandle = handle;
  dirty = hasUnsavedChanges;
  render();
  updateStatus();
  rememberDocument();
}

function confirmDiscard() {
  return !dirty || confirm("You have unsaved changes. Discard them?");
}

function isAbort(err) {
  return err && err.name === "AbortError";
}

function addToHistory({ id, handle = fileHandle, file } = {}) {
  if (fileName === null) return;
  RecentDocuments.record({ id, name: fileName, content: editor.value, handle, file })
    .catch((err) => console.warn("Could not update recent documents.", err));
}

function openDocument(content, name, handle, file) {
  setDocument(content, name, handle);
  addToHistory({ file });
}

async function ensurePermission(handle, mode) {
  const options = { mode };
  return (await handle.queryPermission(options)) === "granted" ||
    (await handle.requestPermission(options)) === "granted";
}

async function openRecent(id) {
  closeRecentMenu();
  if (!confirmDiscard()) return;
  let entry;
  try {
    entry = await RecentDocuments.get(id);
  } catch (err) {
    alert(`Could not read recent documents: ${err.message}`);
    return;
  }
  if (!entry) {
    alert("That document is no longer in the recent history.");
    return;
  }
  if (entry.handle) {
    try {
      if (!(await ensurePermission(entry.handle, "read"))) throw new Error("permission was denied");
      const file = await entry.handle.getFile();
      setDocument(await file.text(), file.name, entry.handle);
      addToHistory({ id: entry.id, file });
      return;
    } catch (err) {
      if (!confirm(`Could not read "${entry.name}" from disk (${err.message}).\n\nOpen the copy saved in history instead?`)) return;
    }
  }
  setDocument(entry.content, entry.name, null);
  addToHistory({ id: entry.id, handle: entry.handle });
}

function formatOpenedAt(timestamp) {
  return new Date(timestamp).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "medium" });
}

function renderRecentEntry(entry, duplicateName) {
  const item = document.createElement("li");

  const openButton = document.createElement("button");
  openButton.type = "button";
  openButton.className = "recent-open";
  const size = entry.size ?? new Blob([entry.content]).size;
  const details = [
    `${entry.handle ? "Linked file" : "Saved copy"} · ${size.toLocaleString()} bytes`,
    `Modified: ${entry.lastModified === undefined ? "Unknown" : formatOpenedAt(entry.lastModified)}`,
    `Last opened/saved: ${formatOpenedAt(entry.openedAt)}`,
  ];
  if (duplicateName) details.push(`Entry: ${entry.id.slice(0, 8)}`);
  const excerpt = entry.content.replace(/\s+/g, " ").trim().slice(0, 120);
  openButton.title = [entry.name, ...details, `History ID: ${entry.id}`,
    ...(excerpt ? [`Preview: ${excerpt}`] : [])].join("\n");
  const name = document.createElement("span");
  name.className = "recent-name";
  name.textContent = entry.name;
  openButton.append(name);
  for (const detail of details) {
    const meta = document.createElement("span");
    meta.className = "recent-meta";
    meta.textContent = detail;
    openButton.append(meta);
  }
  openButton.addEventListener("click", () => openRecent(entry.id));

  const removeButton = document.createElement("button");
  removeButton.type = "button";
  removeButton.className = "recent-remove";
  removeButton.title = `Remove ${entry.name} from history`;
  removeButton.setAttribute("aria-label", removeButton.title);
  removeButton.textContent = "×";
  removeButton.addEventListener("click", async () => {
    await RecentDocuments.remove(entry.id).catch((err) => console.warn("Could not remove recent document.", err));
    refreshRecentMenu();
  });

  item.append(openButton, removeButton);
  return item;
}

async function refreshRecentMenu() {
  let entries = [];
  let failed = false;
  try {
    entries = await RecentDocuments.list();
  } catch (err) {
    console.warn("Could not load recent documents.", err);
    failed = true;
  }
  recentList.replaceChildren(...entries.map((entry) =>
    renderRecentEntry(entry, entries.some((other) => other.id !== entry.id && other.name === entry.name))));
  recentEmpty.textContent = failed ? "Recent history is unavailable in this browser" : "No recent documents";
  recentEmpty.hidden = entries.length > 0;
  clearRecentButton.hidden = entries.length === 0;
}

async function openRecentMenu() {
  await refreshRecentMenu();
  recentMenu.hidden = false;
  recentToggle.setAttribute("aria-expanded", "true");
}

function closeRecentMenu() {
  recentMenu.hidden = true;
  recentToggle.setAttribute("aria-expanded", "false");
}

function newFile() {
  if (!confirmDiscard()) return;
  setDocument("", null, null);
  editor.focus();
}

function closeFile() {
  if (!confirmDiscard()) return;
  setDocument("", null, null);
}

async function openFile() {
  if (!confirmDiscard()) return;
  if (!supportsFsAccess) {
    fileInput.click();
    return;
  }
  try {
    const [handle] = await window.showOpenFilePicker({ types: FILE_TYPES });
    const file = await handle.getFile();
    openDocument(await file.text(), file.name, handle, file);
  } catch (err) {
    if (!isAbort(err)) alert(`Could not open file: ${err.message}`);
  }
}

async function writeToHandle(handle) {
  if (!(await ensurePermission(handle, "readwrite"))) {
    throw new Error("Permission to write the file was denied.");
  }
  const writable = await handle.createWritable();
  await writable.write(editor.value);
  await writable.close();
}

function downloadFile(name, blob) {
  const link = document.createElement("a");
  const url = URL.createObjectURL(blob);
  try {
    link.href = url;
    link.download = name;
    link.click();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

async function saveFileAs() {
  try {
    const suggestedName = fileName ?? DEFAULT_NAME;
    if (supportsFsAccess) {
      const handle = await window.showSaveFilePicker({ suggestedName, types: FILE_TYPES });
      await writeToHandle(handle);
      fileHandle = handle;
      fileName = handle.name;
    } else {
      const name = prompt("Save as:", suggestedName);
      if (!name) return;
      fileName = /\.(md|markdown|txt)$/i.test(name) ? name : `${name}.md`;
      downloadFile(fileName, new Blob([editor.value], { type: "text/markdown" }));
    }
    dirty = false;
    updateStatus();
    rememberDocument();
    addToHistory();
  } catch (err) {
    if (!isAbort(err)) alert(`Could not save file: ${err.message}`);
  }
}

async function saveFile() {
  if (!fileHandle) return saveFileAs();
  try {
    await writeToHandle(fileHandle);
    dirty = false;
    updateStatus();
    rememberDocument();
    addToHistory();
  } catch (err) {
    if (!isAbort(err)) alert(`Could not save file: ${err.message}`);
  }
}

function applyMode(mode) {
  document.documentElement.dataset.theme = mode;
  modeButton.querySelector(".button-label").textContent = `Mode: ${MODE_LABELS[mode]}`;
  localStorage.setItem(MODE_KEY, mode);
}

function applyPalette(palette) {
  document.documentElement.dataset.palette = palette;
  colorThemeSelect.value = palette;
  try {
    localStorage.setItem(PALETTE_KEY, palette);
  } catch (err) {
    console.warn("Could not remember the selected color theme.", err);
  }
}

editor.addEventListener("input", () => {
  render();
  if (!dirty) {
    dirty = true;
    updateStatus();
  }
  rememberDocument();
});

document.getElementById("new-file").addEventListener("click", newFile);
document.getElementById("open-file").addEventListener("click", openFile);
document.getElementById("save-file").addEventListener("click", saveFile);
document.getElementById("save-file-as").addEventListener("click", saveFileAs);
document.getElementById("close-file").addEventListener("click", closeFile);
document.getElementById("print").addEventListener("click", () => window.print());

findToggle.addEventListener("click", () => {
  if (findBar.hidden) openFind();
  else closeFind();
});
findInput.addEventListener("input", () => refreshFind({ reveal: true }));
[findCase, findWord, findRegex].forEach((option) => option.addEventListener("change", () => refreshFind({ reveal: true })));
findPrevButton.addEventListener("click", () => stepFind(-1));
findNextButton.addEventListener("click", () => stepFind(1));
replaceOneButton.addEventListener("click", replaceCurrentMatch);
replaceAllButton.addEventListener("click", replaceAllMatches);
document.getElementById("find-close").addEventListener("click", () => closeFind());

findInput.addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  e.preventDefault();
  stepFind(e.shiftKey ? -1 : 1);
});

replaceInput.addEventListener("keydown", (e) => {
  if (e.key !== "Enter") return;
  e.preventDefault();
  if (e.ctrlKey || e.metaKey) replaceAllMatches();
  else replaceCurrentMatch();
});

editor.addEventListener("scroll", syncHighlights);
new ResizeObserver(syncHighlights).observe(editor);

tocToggle.addEventListener("click", () => {
  const open = tocPanel.hidden;
  setTocOpen(open);
  if (open) tocPin.focus();
});

tocList.addEventListener("click", (e) => {
  if (!tocPin.checked && e.target.closest("a") && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey) {
    setTocOpen(false);
  }
});

recentToggle.addEventListener("click", () => {
  if (recentMenu.hidden) openRecentMenu();
  else closeRecentMenu();
});

clearRecentButton.addEventListener("click", async () => {
  if (!confirm("Clear the recent documents history?")) return;
  await RecentDocuments.clear().catch((err) => console.warn("Could not clear recent documents.", err));
  refreshRecentMenu();
});

document.addEventListener("click", (e) => {
  if (!recentMenu.hidden && !e.target.closest(".recent")) closeRecentMenu();
  if (!tocPanel.hidden && !tocPin.checked && !tocPanel.contains(e.target) && !tocToggle.contains(e.target)) {
    setTocOpen(false);
  }
});

fileInput.addEventListener("change", async () => {
  const file = fileInput.files[0];
  fileInput.value = "";
  if (file) openDocument(await file.text(), file.name, null, file);
});

toggleEditorButton.addEventListener("click", () => {
  setEditorHidden(!main.classList.contains("preview-only"));
  rememberLayout();
});

function readLayout() {
  try {
    const layout = JSON.parse(localStorage.getItem(LAYOUT_KEY));
    return layout && typeof layout === "object" ? layout : {};
  } catch {
    return {};
  }
}

function rememberLayout() {
  try {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify({ split: splitSize, editorHidden: main.classList.contains("preview-only") }));
  } catch (err) {
    console.warn("Could not remember the layout.", err);
  }
}

function setEditorHidden(hidden) {
  if (hidden) closeFind({ focusEditor: false });
  main.classList.toggle("preview-only", hidden);
  toggleEditorButton.querySelector(".button-label").textContent = hidden ? "Show editor" : "Hide editor";
}

let splitSize = SPLIT_DEFAULT;

function setSplit(percent) {
  splitSize = Math.round(Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, percent)) * 10) / 10;
  main.style.setProperty("--editor-size", `${splitSize}%`);
  splitter.setAttribute("aria-valuenow", String(Math.round(splitSize)));
}

function updateSplitterOrientation() {
  splitter.setAttribute("aria-orientation", stackedQuery.matches ? "horizontal" : "vertical");
}

function splitFromPointer(e) {
  const rect = main.getBoundingClientRect();
  const stacked = stackedQuery.matches;
  const offset = stacked ? e.clientY - rect.top : e.clientX - rect.left;
  const total = stacked ? rect.height : rect.width;
  if (total > 0) setSplit((offset / total) * 100);
}

splitter.addEventListener("pointerdown", (e) => {
  if (e.button !== 0) return;
  e.preventDefault();
  splitter.setPointerCapture(e.pointerId);
  splitter.classList.add("dragging");
  main.classList.add("resizing");
  splitter.focus();
});

splitter.addEventListener("pointermove", (e) => {
  if (splitter.hasPointerCapture(e.pointerId)) splitFromPointer(e);
});

function endDrag(e) {
  if (!splitter.classList.contains("dragging")) return;
  if (splitter.hasPointerCapture(e.pointerId)) splitter.releasePointerCapture(e.pointerId);
  splitter.classList.remove("dragging");
  main.classList.remove("resizing");
  rememberLayout();
}

splitter.addEventListener("pointerup", endDrag);
splitter.addEventListener("pointercancel", endDrag);
splitter.addEventListener("lostpointercapture", endDrag);

splitter.addEventListener("dblclick", () => {
  setSplit(SPLIT_DEFAULT);
  rememberLayout();
});

splitter.addEventListener("keydown", (e) => {
  const step = e.shiftKey ? 10 : 2;
  const stacked = stackedQuery.matches;
  const decrease = stacked ? "ArrowUp" : "ArrowLeft";
  const increase = stacked ? "ArrowDown" : "ArrowRight";
  let next;
  if (e.key === decrease) next = splitSize - step;
  else if (e.key === increase) next = splitSize + step;
  else if (e.key === "Home") next = SPLIT_MIN;
  else if (e.key === "End") next = SPLIT_MAX;
  else if (e.key === "Enter") next = SPLIT_DEFAULT;
  else return;
  e.preventDefault();
  setSplit(next);
  rememberLayout();
});

stackedQuery.addEventListener("change", updateSplitterOrientation);

modeButton.addEventListener("click", () => {
  const current = document.documentElement.dataset.theme;
  applyMode(MODES[(MODES.indexOf(current) + 1) % MODES.length]);
});

colorThemeSelect.addEventListener("change", () => {
  applyPalette(colorThemeSelect.value);
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !recentMenu.hidden) {
    closeRecentMenu();
    recentToggle.focus();
    return;
  }
  if (e.key === "Escape" && !findBar.hidden && findBar.contains(document.activeElement)) {
    e.preventDefault();
    closeFind();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === "KeyF") {
    // With the editor hidden, leave Ctrl+F to the browser so it searches the rendered preview.
    if (main.classList.contains("preview-only")) return;
    e.preventDefault();
    openFind();
    return;
  }
  if ((e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && e.code === "KeyH") ||
      (e.metaKey && e.altKey && e.code === "KeyF")) {
    e.preventDefault();
    openFind({ replace: true });
    return;
  }
  if (e.key === "F3" && !findBar.hidden) {
    e.preventDefault();
    stepFind(e.shiftKey ? -1 : 1);
    return;
  }
  if (e.key === "Escape" && !tocPanel.hidden && !tocPin.checked) {
    const restoreFocus = tocPanel.contains(document.activeElement);
    setTocOpen(false);
    if (restoreFocus) tocToggle.focus();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
    e.preventDefault();
    if (e.shiftKey) saveFileAs();
    else saveFile();
  }
});

window.addEventListener("beforeunload", (e) => {
  if (dirty) e.preventDefault();
});

let dragDepth = 0;
window.addEventListener("dragenter", (e) => {
  e.preventDefault();
  dragDepth++;
  overlay.hidden = false;
});
window.addEventListener("dragleave", () => {
  if (--dragDepth <= 0) {
    dragDepth = 0;
    overlay.hidden = true;
  }
});
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", async (e) => {
  e.preventDefault();
  dragDepth = 0;
  overlay.hidden = true;
  const item = e.dataTransfer.items[0];
  const file = e.dataTransfer.files[0];
  if (!file) return;
  // Must be requested synchronously within the drop event.
  const handlePromise = item && item.getAsFileSystemHandle ? item.getAsFileSystemHandle() : null;
  if (!confirmDiscard()) return;
  const handle = handlePromise ? await handlePromise.catch(() => null) : null;
  setDocument(await file.text(), file.name, handle && handle.kind === "file" ? handle : null);
  addToHistory({ file });
});

applyMode(MODES.includes(document.documentElement.dataset.theme) ? document.documentElement.dataset.theme : "auto");
applyPalette(PALETTES.includes(document.documentElement.dataset.palette) ? document.documentElement.dataset.palette : "classic");
const layout = readLayout();
setSplit(Number.isFinite(layout.split) ? layout.split : SPLIT_DEFAULT);
setEditorHidden(layout.editorHidden === true);
updateSplitterOrientation();
const remembered = readRememberedDocument();
setDocument(remembered?.content ?? "", remembered?.name ?? null, null, remembered?.dirty);
