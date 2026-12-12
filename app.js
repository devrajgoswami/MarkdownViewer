const DOCUMENT_KEY = "markdown-viewer:document";
const THEME_KEY = "markdown-viewer:theme";
const THEMES = ["light", "dark", "auto"];
const THEME_LABELS = { light: "Light", dark: "Dark", auto: "Auto" };
const DEFAULT_NAME = "Untitled.md";
const FILE_TYPES = [
  { description: "Markdown", accept: { "text/markdown": [".md", ".markdown"] } },
  { description: "Text", accept: { "text/plain": [".txt"] } },
];

const editor = document.getElementById("editor");
const preview = document.getElementById("preview");
const fileInput = document.getElementById("file-input");
const fileNameLabel = document.getElementById("file-name");
const toggleEditorButton = document.getElementById("toggle-editor");
const themeButton = document.getElementById("toggle-theme");
const main = document.getElementById("main");
const overlay = document.getElementById("drop-overlay");

const supportsFsAccess = "showOpenFilePicker" in window && "showSaveFilePicker" in window;

let fileHandle = null;
let fileName = null;
let dirty = false;

marked.setOptions({ gfm: true, breaks: false });

function render() {
  preview.innerHTML = DOMPurify.sanitize(marked.parse(editor.value));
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
    setDocument(await file.text(), file.name, handle);
  } catch (err) {
    if (!isAbort(err)) alert(`Could not open file: ${err.message}`);
  }
}

async function writeToHandle(handle) {
  const options = { mode: "readwrite" };
  if ((await handle.queryPermission(options)) !== "granted" &&
      (await handle.requestPermission(options)) !== "granted") {
    throw new Error("Permission to write the file was denied.");
  }
  const writable = await handle.createWritable();
  await writable.write(editor.value);
  await writable.close();
}

function downloadFile(name) {
  const blob = new Blob([editor.value], { type: "text/markdown" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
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
      downloadFile(fileName);
    }
    dirty = false;
    updateStatus();
    rememberDocument();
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
  } catch (err) {
    if (!isAbort(err)) alert(`Could not save file: ${err.message}`);
  }
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  themeButton.textContent = `Theme: ${THEME_LABELS[theme]}`;
  localStorage.setItem(THEME_KEY, theme);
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

fileInput.addEventListener("change", async () => {
  const file = fileInput.files[0];
  fileInput.value = "";
  if (file) setDocument(await file.text(), file.name, null);
});

toggleEditorButton.addEventListener("click", () => {
  const hidden = main.classList.toggle("preview-only");
  toggleEditorButton.textContent = hidden ? "Show editor" : "Hide editor";
});

themeButton.addEventListener("click", () => {
  const current = document.documentElement.dataset.theme;
  applyTheme(THEMES[(THEMES.indexOf(current) + 1) % THEMES.length]);
});

document.addEventListener("keydown", (e) => {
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
});

applyTheme(THEMES.includes(document.documentElement.dataset.theme) ? document.documentElement.dataset.theme : "auto");
const remembered = readRememberedDocument();
setDocument(remembered?.content ?? "", remembered?.name ?? null, null, remembered?.dirty);
