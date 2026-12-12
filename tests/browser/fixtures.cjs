const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test: base, expect } = require("@playwright/test");

const modules = join(__dirname, "..", "..", "node_modules");
const scripts = new Map([
  ["https://cdn.jsdelivr.net/npm/marked@12.0.2/marked.min.js", join(modules, "marked", "marked.min.js")],
  ["https://cdn.jsdelivr.net/npm/dompurify@3.5.1/dist/purify.min.js", join(modules, "dompurify", "dist", "purify.min.js")],
  ["https://cdn.jsdelivr.net/npm/@highlightjs/cdn-assets@11.11.1/highlight.min.js", join(modules, "@highlightjs", "cdn-assets", "highlight.min.js")],
]);
const sample = readFileSync(join(__dirname, "..", "..", "sample.md"), "utf8");
const pixel = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAALSURBVBhXY2AAAgAABQABqtXIUQAAAABJRU5ErkJggg==";

const test = base.extend({
  app: async ({ page, context, browserName }, use) => {
    const blocked = new Set();
    const external = [];
    await context.route(/^https:\/\//, async (route) => {
      const url = route.request().url();
      const path = scripts.get(url);
      if (path && ![...blocked].some((name) => url.includes(name))) {
        await route.fulfill({ path, contentType: "text/javascript", headers: { "Access-Control-Allow-Origin": "*" } });
      } else if (url.startsWith("https://placehold.co/")) {
        external.push({ url, headers: await route.request().allHeaders() });
        await route.fulfill({ contentType: "image/png", headers: { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" },
          body: Buffer.from(pixel, "base64") });
      } else {
        await route.abort();
      }
    });

    const dialogs = [];
    const replies = [];
    page.on("dialog", async (dialog) => {
      dialogs.push({ type: dialog.type(), message: dialog.message() });
      const reply = replies.shift();
      if (reply === false) await dialog.dismiss();
      else await dialog.accept(typeof reply === "string" ? reply : undefined);
    });

    await page.addInitScript(({ emulatedDisk }) => {
      window.testPicker = { open: null, save: null, calls: [] };
      window.testDirectory = () => navigator.storage.getDirectory();
      if (emulatedDisk) {
        const files = new Map();
        window.testDirectory = async () => ({
          async getFileHandle(name, { create = false } = {}) {
            if (!files.has(name) && create) files.set(name, new File([], name));
            if (!files.has(name)) throw new DOMException("Test file missing", "NotFoundError");
            return {
              name,
              kind: "file",
              queryPermission: async () => "granted",
              isSameEntry: async (other) => other.name === name,
              getFile: async () => files.get(name),
              createWritable: async () => {
                let pending;
                return {
                  write: async (bytes) => { pending = new File([bytes], name); },
                  close: async () => { files.set(name, pending); },
                  abort: async () => {},
                };
              },
            };
          },
        });
        window.addEventListener("load", () => {
          const record = RecentDocuments.record;
          // In-memory handles cannot be structured-cloned by IndexedDB.
          RecentDocuments.record = (entry, isCurrent, signal) => record({ ...entry, handle: null }, isCurrent, signal);
        }, { once: true });
      }
      if (window.FileSystemHandle) {
        for (const method of ["queryPermission", "requestPermission"]) {
          if (!FileSystemHandle.prototype[method]) {
            Object.defineProperty(FileSystemHandle.prototype, method, { value: async () => "granted" });
          }
        }
      }
    }, { emulatedDisk: browserName === "webkit" });
    const editor = page.locator("#editor");
    const preview = page.locator("#preview");
    await use({
      page, context, blocked, dialogs, replies, external, editor, preview,
      click: (id) => page.locator(`#${id}`).click(),
      start: () => page.goto("/"),
      async picker() {
        await page.addInitScript(() => {
          for (const [kind, name] of [["open", "showOpenFilePicker"], ["save", "showSaveFilePicker"]]) {
            window[name] = async () => {
              const { testPicker } = window;
              testPicker.calls.push(kind);
              const choice = testPicker[kind];
              if (!choice) throw new DOMException("Picker cancelled", "AbortError");
              const handle = typeof choice === "string"
                ? await (await window.testDirectory()).getFileHandle(choice, { create: kind === "save" })
                : choice;
              return kind === "open" ? [handle] : handle;
            };
          }
        });
        await page.goto("/");
      },
      async fallback() {
        await page.addInitScript(() => {
          window.showSaveFilePicker = window.showOpenFilePicker = undefined;
        });
        await page.goto("/");
      },
      async disk(name, bytes) {
        await page.evaluate(async ({ name, bytes }) => {
          const handle = await (await window.testDirectory()).getFileHandle(name, { create: true });
          const file = await handle.createWritable();
          await file.write(Array.isArray(bytes) ? Uint8Array.from(bytes) : bytes);
          await file.close();
        }, { name, bytes });
      },
      readDisk: (name) => page.evaluate(async (name) => {
        const handle = await (await window.testDirectory()).getFileHandle(name);
        return (await handle.getFile()).text();
      }, name),
      readBytes: (name) => page.evaluate(async (name) => {
        const handle = await (await window.testDirectory()).getFileHandle(name);
        return Array.from(new Uint8Array(await (await handle.getFile()).arrayBuffer()));
      }, name),
      choose: (kind, name) => page.evaluate(({ kind, name }) => {
        window.testPicker[kind] = name;
      }, { kind, name }),
      async open(name) {
        await this.choose("open", name);
        await this.click("open-file");
        await expect(page.locator("#file-name")).toHaveText(name);
      },
      upload: (name, buffer) => page.locator("#file-input").setInputFiles({
        name, buffer: Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer), mimeType: "text/plain",
      }),
      async find(text) {
        if (!(await page.locator("#find-bar").isVisible())) await this.click("find-toggle");
        await page.locator("#find-input").fill(text);
      },
    });
  },
});

module.exports = { test, expect, sample, pixel };
