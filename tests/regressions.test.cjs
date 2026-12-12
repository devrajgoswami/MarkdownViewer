const assert = require("node:assert/strict");
const { File } = require("node:buffer");
const { readFileSync } = require("node:fs");
const test = require("node:test");
const vm = require("node:vm");
const { webcrypto } = require("node:crypto");

const source = readFileSync(require("node:path").join(__dirname, "..", "app.js"), "utf8");

function deferred() {
  let resolve;
  const promise = new Promise((complete) => { resolve = complete; });
  return { promise, resolve };
}

function loadApp() {
  const elements = new Map();
  const recorded = [];
  const alerts = [];
  const element = () => ({
    value: "", hidden: true, textContent: "", classList: { toggle() {}, contains() {} },
    style: { setProperty() {} }, setAttribute() {}, addEventListener() {},
    replaceChildren() {}, querySelector: element, focus() {},
  });
  const storage = () => ({
    getItem(key) { return this[key] ?? null; },
    setItem(key, value) { this[key] = value; },
    removeItem(key) { delete this[key]; },
  });
  const context = vm.createContext({
    document: {
      documentElement: { dataset: {} },
      getElementById(id) {
        if (!elements.has(id)) elements.set(id, element());
        return elements.get(id);
      },
      querySelectorAll: () => [], addEventListener() {},
    },
    localStorage: storage(), sessionStorage: storage(),
    TextDecoder, TextEncoder, File, performance, crypto: webcrypto, AbortController,
    ResizeObserver: class { observe() {} },
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener() {}, clearTimeout() {}, setTimeout() {},
    hljs: {}, confirm: () => true, alert: (message) => alerts.push(message),
    showOpenFilePicker() {}, showSaveFilePicker() {},
    RecentDocuments: { record: async (entry) => recorded.push(entry) },
  });
  context.window = context;
  vm.runInContext(source, context);
  return { context, editor: elements.get("editor"), recorded, alerts, read: (expression) => vm.runInContext(expression, context) };
}

test("saving writes and records the original snapshot, leaving intervening edits dirty", async () => {
  const { context: app, editor, recorded, read } = loadApp();
  const closing = deferred();
  const close = deferred();
  let written;
  const handle = {
    name: "notes.md",
    queryPermission: async () => "granted",
    getFile: async () => new File(["old"], "notes.md", { lastModified: 1 }),
    createWritable: async () => ({
      write: async (bytes) => { written = new TextDecoder().decode(bytes); },
      close: () => { closing.resolve(); return close.promise; },
    }),
  };
  app.setDocument("old", "notes.md", handle, { unsaved: true });
  const saving = app.saveFile();
  await closing.promise;
  editor.value = "new";
  read("revision++");
  close.resolve();
  await saving;
  assert.equal(written, "old");
  assert.equal(recorded.at(-1).content, "old");
  assert.equal(read("dirty"), true);
});

test("a superseded picker cannot replace the new document", async () => {
  const { context: app, editor, alerts } = loadApp();
  const picker = deferred();
  app.showOpenFilePicker = () => picker.promise;
  const opening = app.openFile();
  app.newFile();
  editor.value = "keep this";
  picker.resolve([{ getFile: async () => new File(["discard this"], "stale.md") }]);
  await opening;
  assert.equal(editor.value, "keep this");
  assert.deepEqual(alerts, []);
});

test("save asks before overwriting a file modified outside the viewer", async () => {
  const { context: app, read } = loadApp();
  let asked = false;
  let wrote = false;
  const handle = {
    name: "changed.md",
    queryPermission: async () => "granted",
    getFile: async () => new File(["new from disk"], "changed.md"),
    createWritable: async () => { wrote = true; },
  };
  app.confirm = () => { asked = true; return false; };
  app.setDocument("edit", "changed.md", handle, { unsaved: true, bytes: new TextEncoder().encode("old on disk") });
  await app.saveFile();
  assert.equal(asked, true);
  assert.equal(wrote, false);
  assert.equal(read("dirty"), true);
});

test("search retains every navigable position above the old highlight cap", () => {
  const { context: app } = loadApp();
  const { ranges } = app.runSearch({ text: "x ".repeat(10001), query: "x", action: "find" });
  assert.equal(ranges.length / 2, 10001);
  assert.deepEqual(Array.from(ranges.slice(-2)), [20000, 1]);
});

test("regex replacement supports captures and rejects output beyond its limit", () => {
  const { context: app } = loadApp();
  const request = { text: "id:1 id:22", query: "id:(?<number>\\d+)", regexMode: true, action: "all" };
  const result = app.runSearch({ ...request, replacement: "#$<number>", outputLimit: 20 });
  assert.equal(result.value, "#1 #22");
  assert.equal(result.count, 2);
  assert.equal(app.runSearch({ ...request, replacement: "$`$'", outputLimit: 4 }).tooLarge, true);
});
