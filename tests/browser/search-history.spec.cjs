const { test, expect, sample } = require("./fixtures.cjs");

const count = (app) => app.page.locator("#find-count");
const input = (app) => app.page.locator("#find-input");
const replace = (app) => app.page.locator("#replace-input");

test("D1 toolbar, keyboard and Escape open or close Find with the correct focus", async ({ app }) => {
  await app.start();
  await app.click("find-toggle");
  await expect(input(app)).toBeFocused();
  await input(app).press("Escape");
  await expect(app.editor).toBeFocused();
  await app.editor.press("Control+f");
  await expect(input(app)).toBeFocused();
  await app.click("find-close");
  await app.editor.press("Control+h");
  await expect(replace(app)).toBeFocused();
  await app.click("find-close");
  await app.editor.press("Meta+Alt+f");
  await expect(replace(app)).toBeFocused();
  await app.click("toggle-editor");
  await app.click("find-toggle");
  await expect(app.editor).toBeVisible();
  await expect(input(app)).toBeFocused();
});

test("D2 literal metacharacters, navigation keys, wrapping and scroll stay in sync", async ({ app }) => {
  await app.start();
  await app.editor.fill(["a.b", ...Array(100).fill("padding"), "a.b x a.b"].join("\n"));
  await app.editor.press("Control+Home");
  await app.find("a.b");
  await expect(count(app)).toHaveText("1 of 3");
  await input(app).press("Enter");
  await expect(count(app)).toHaveText("2 of 3");
  expect(await app.editor.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await input(app).press("F3");
  await expect(count(app)).toHaveText("3 of 3");
  await app.click("find-next");
  await expect(count(app)).toHaveText("1 of 3");
  await app.click("find-prev");
  await expect(count(app)).toHaveText("3 of 3");
  await input(app).press("Shift+F3");
  await expect(count(app)).toHaveText("2 of 3");
  await input(app).press("Shift+Enter");
  await expect(count(app)).toHaveText("1 of 3");
  expect(await app.editor.evaluate((element) => [element.selectionStart, element.selectionEnd])).toEqual([0, 3]);
});

test("D2 mixed-direction matches are highlighted without splitting the text", async ({ app }) => {
  await app.start();
  const text = "abc \u05e9\u05dc\u05d5\u05dd 123 \u05e9\u05dc\u05d5\u05dd xyz";
  const query = "\u05e9\u05dc\u05d5\u05dd";
  await app.editor.fill(text);
  await app.find(query);
  await expect(count(app)).toHaveText("1 of 2");
  await app.click("find-next");
  await expect(count(app)).toHaveText("2 of 2");
  const start = text.lastIndexOf(query);
  expect(await app.page.evaluate(() => {
    const layer = document.getElementById("editor-highlights");
    const field = document.getElementById("editor");
    const matches = CSS.highlights.get("find-match");
    const [active] = CSS.highlights.get("find-current");
    return {
      selection: [field.selectionStart, field.selectionEnd],
      highlighted: [active.startOffset, active.endOffset],
      matches: matches.size,
      sameTextRun: layer.childNodes.length === 1 && active.startContainer === layer.firstChild,
    };
  })).toEqual({ selection: [start, start + query.length], highlighted: [start, start + query.length],
    matches: 2, sameTextRun: true });
});

test("D3 match case, whole word, regex and invalid patterns", async ({ app }) => {
  await app.start();
  await app.editor.fill("Apple apple pineapple\nitem-1 item-22");
  await app.find("apple");
  await expect(count(app)).toHaveText(/of 3$/);
  await app.page.locator("#find-case").check();
  await expect(count(app)).toHaveText(/of 2$/);
  await app.page.locator("#find-word").check();
  await expect(count(app)).toHaveText("1 of 1");
  await app.page.locator("#find-case").uncheck();
  await expect(count(app)).toHaveText(/of 2$/);
  await app.page.locator("#find-word").uncheck();
  await app.page.locator("#find-regex").check();
  await app.find("item-(\\d+)");
  await expect(count(app)).toHaveText(/of 2$/);
  await app.find("(");
  await expect(count(app)).toHaveText("Invalid regex");
  await expect(input(app)).toHaveAttribute("aria-invalid", "true");
  await expect(app.page.locator("#replace-all")).toBeDisabled();
});

test("D4 empty matches are ignored and a stalled worker times out without blocking edits", async ({ app }) => {
  await app.start();
  await app.editor.fill("plain");
  await app.find("x*");
  await app.page.locator("#find-regex").check();
  await expect(count(app)).toHaveText("No results");
  await app.find("^");
  await expect(count(app)).toHaveText("No results");
  await app.page.evaluate(() => {
    window.realWorker = window.Worker;
    window.Worker = class {
      postMessage() {}
      terminate() { window.workerTerminated = true; }
    };
  });
  await app.find("ordinary");
  await expect(count(app)).toContainText("timed out");
  expect(await app.page.evaluate(() => window.workerTerminated)).toBe(true);
  await app.page.evaluate(() => { window.Worker = window.realWorker; });
  await app.editor.fill("still editable");
  await expect(app.preview).toHaveText("still editable");
});

test("D5 replace one and all use captures, refresh result counts and support undo", async ({ app }) => {
  await app.start();
  await app.editor.fill("a a");
  await app.editor.press("Control+Home");
  await app.find("a");
  await expect(count(app)).toHaveText("1 of 2");
  await replace(app).fill("aa");
  await app.click("replace-one");
  await expect(app.editor).toHaveValue("aa a");
  await expect(count(app)).toHaveText("3 of 3");
  await app.editor.press("Control+z");
  await expect(app.editor).toHaveValue("a a");
  await app.editor.fill("item-1 item-22");
  await app.page.locator("#find-regex").check();
  await app.find("item-(?<n>\\d+)");
  await expect(count(app)).toHaveText(/of 2$/);
  await replace(app).fill("$<n>/$1/$&");
  await replace(app).press("Control+Enter");
  await expect(app.editor).toHaveValue("1/1/item-1 22/22/item-22");
  await expect(app.page.locator("#replace-notice")).toHaveText("Replaced 2");
  await expect(count(app)).toHaveText("1 of 2");
  await expect(app.preview).toContainText("22/22/item-22");
  await expect(app.page.locator("#file-name.dirty")).toBeVisible();
  await app.editor.press("Control+z");
  await expect(app.editor).toHaveValue("item-1 item-22");
});

test("D6 large result sets navigate past 10,000; search and replace limits preserve source", async ({ app }) => {
  await app.start();
  await app.editor.fill("x ".repeat(10001));
  await app.editor.press("Control+Home");
  await app.find("x");
  await expect(count(app)).toHaveText("1 of 10001");
  await app.click("find-prev");
  await expect(count(app)).toHaveText("10001 of 10001");
  expect(await app.editor.evaluate((element) => element.selectionStart)).toBe(20000);
  await app.find("y".repeat(2001));
  await expect(count(app)).toContainText("too large");
  await app.find("x");
  await expect(count(app)).toHaveText(/of 10001$/);
  await replace(app).fill("z".repeat(1500));
  await app.click("replace-all");
  await expect(app.page.locator("#replace-notice")).toContainText("too large");
  expect(await app.editor.evaluate((element) => element.value.length)).toBe(20002);
  await app.editor.evaluate((element) => {
    element.value = "x".repeat(2_000_001);
    element.dispatchEvent(new Event("input"));
  });
  await expect(count(app)).toContainText("too large");
  await expect(app.preview).toContainText("too large to preview");
  expect(await app.editor.evaluate((element) => element.value.length)).toBe(2_000_001);
});

test("D7 hidden editor leaves Ctrl+F native but the toolbar opens source Find", async ({ app }) => {
  await app.start();
  await app.click("toggle-editor");
  const native = await app.page.evaluate(() => document.dispatchEvent(new KeyboardEvent("keydown", {
    key: "f", code: "KeyF", ctrlKey: true, cancelable: true, bubbles: true,
  })));
  expect(native).toBe(true);
  await expect(app.page.locator("#find-bar")).toBeHidden();
  await app.click("find-toggle");
  await expect(app.editor).toBeVisible();
  await expect(input(app)).toBeFocused();
});

async function recent(app) {
  const menu = app.page.locator("#recent-menu");
  if (!(await menu.isVisible())) await app.click("recent-toggle");
  return menu;
}

test("G1 recent snapshots are newest first and distinguish documents with the same name", async ({ app }) => {
  await app.fallback();
  await app.upload("shared.md", "first snapshot");
  await expect(app.editor).toHaveValue("first snapshot");
  await app.page.evaluate(() => RecentDocuments.list());
  await app.upload("shared.md", "second snapshot");
  await expect(app.editor).toHaveValue("second snapshot");
  const menu = await recent(app);
  const entries = menu.locator(".recent-open");
  await expect(entries).toHaveCount(2);
  await expect(entries.first()).toHaveAttribute("title", /second snapshot/);
  await expect(entries.last()).toContainText("Entry:");
  await expect(entries.last()).toContainText("Saved copy");
  await entries.last().click();
  await expect(app.editor).toHaveValue("first snapshot");
});

test("G2 linked entries read live disk and offer a saved snapshot if the file disappears", async ({ app, browserName }) => {
  test.skip(browserName === "webkit", "Headless WebKit cannot persist the filesystem handles used by this test.");
  await app.picker();
  await app.disk("linked.md", "old snapshot");
  await app.open("linked.md");
  await app.disk("linked.md", "new disk content");
  const menu = await recent(app);
  await expect(menu.locator(".recent-open")).toContainText("Linked file");
  await menu.locator(".recent-open").click();
  await expect(app.editor).toHaveValue("new disk content");
  await app.editor.fill("committed revision");
  await app.page.evaluate(() => {
    const write = writeToHandle;
    writeToHandle = async (...args) => {
      await new Promise((resolve) => { window.resumeWrite = resolve; });
      return write(...args);
    };
  });
  await app.click("save-file");
  await app.page.waitForFunction(() => typeof window.resumeWrite === "function");
  const second = await app.context.newPage();
  second.on("dialog", async (dialog) => dialog.accept());
  await second.goto("/");
  await second.evaluate(async () => {
    const handle = await (await navigator.storage.getDirectory()).getFileHandle("linked.md");
    await openDocument(beginOpen(), await handle.getFile(), handle);
  });
  await expect(second.locator("#editor")).toHaveValue("new disk content");
  await app.page.evaluate(() => window.resumeWrite());
  await expect(app.page.locator("#file-name.dirty")).toHaveCount(0);
  await app.page.evaluate(async () => {
    await RecentDocuments.list();
    await (await navigator.storage.getDirectory()).removeEntry("linked.md");
  });
  await recent(app);
  await menu.locator(".recent-open").click();
  await expect.poll(() => app.dialogs.at(-1)?.message).toContain("copy saved in history");
  await expect(app.editor).toHaveValue("committed revision");
});

test("G3 an opened file is in Recent by the time the editor shows it", async ({ app }) => {
  await app.fallback();
  await app.page.evaluate(() => {
    const record = RecentDocuments.record;
    RecentDocuments.record = async (entry, isCurrent, signal) => {
      await new Promise((resolve) => { window.resumeHistoryRecord = resolve; });
      return record(entry, isCurrent, signal);
    };
  });
  await app.upload("persistent.md", "persist this snapshot");
  await app.page.waitForFunction(() => typeof window.resumeHistoryRecord === "function");
  await expect(app.editor).toHaveValue("");
  await app.page.evaluate(() => window.resumeHistoryRecord());
  await expect(app.editor).toHaveValue("persist this snapshot");
  await app.page.reload();
  const menu = await recent(app);
  await expect(menu.locator(".recent-open")).toContainText("persistent.md");
});

test("G3 an open superseded while waiting for history does not leave a saved copy", async ({ app }) => {
  await app.fallback();
  await app.page.evaluate(() => {
    const record = RecentDocuments.record;
    RecentDocuments.record = async (...args) => {
      await new Promise((resolve) => { window.resumeHistoryRecord = resolve; });
      await record(...args);
      window.historyRecordFinished = true;
    };
  });
  await app.upload("superseded.md", "Never shown");
  await app.page.waitForFunction(() => window.resumeHistoryRecord);
  await app.click("new-file");
  await app.page.evaluate(() => window.resumeHistoryRecord());
  await app.page.waitForFunction(() => window.historyRecordFinished);
  await expect(app.editor).toHaveValue("");
  await expect((await recent(app)).locator(".recent-open")).toHaveCount(0);
});

test("G3 an open superseded after history writes are queued aborts the transaction", async ({ app }) => {
  await app.fallback();
  await app.page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args);
      if (this.name === "recent-document-content" && args[0] === "Not retained") {
        request.addEventListener("success", () => {
          window.historyWritesQueued = true;
          const keepTransactionAlive = () => {
            if (window.releaseHistoryTransaction) return;
            const keepalive = this.get("__history-cancel-test__");
            keepalive.onsuccess = keepTransactionAlive;
          };
          keepTransactionAlive();
        });
      }
      return request;
    };
  });
  await app.upload("late-cancel.md", "Not retained");
  await app.page.waitForFunction(() => window.historyWritesQueued);
  await app.click("new-file");
  await expect(app.editor).toHaveValue("");
  await expect((await recent(app)).locator(".recent-open")).toHaveCount(0);
});

test("G3 edits made while history is pending cancel an open the user declines to discard", async ({ app }) => {
  await app.fallback();
  await app.page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args);
      if (this.name === "recent-document-content" && args[0] === "Candidate was not opened") {
        request.addEventListener("success", () => {
          window.historyWritesQueued = true;
          const keepTransactionAlive = () => {
            if (window.releaseHistoryTransaction) return;
            const keepalive = this.get("__history-cancel-test__");
            keepalive.onsuccess = keepTransactionAlive;
          };
          keepTransactionAlive();
        });
      }
      return request;
    };
  });
  await app.upload("candidate.md", "Candidate was not opened");
  await app.page.waitForFunction(() => window.historyWritesQueued);
  app.replies.push(false);
  await app.editor.fill("Keep my edit");
  await app.page.evaluate(() => { window.releaseHistoryTransaction = true; });
  await expect.poll(() => app.dialogs.at(-1)?.type).toBe("confirm");
  await expect(app.editor).toHaveValue("Keep my edit");
  await expect((await recent(app)).locator(".recent-open")).toHaveCount(0);
});

test("G3 history deduplicates, caps at ten, removes entries and clears independently of recovery", async ({ app }) => {
  await app.picker();
  await app.disk("repeat.md", "repeat");
  await app.open("repeat.md");
  await app.open("repeat.md");
  expect(await app.page.evaluate(async () => (await RecentDocuments.list()).length)).toBe(1);
  await app.page.evaluate(async () => {
    await Promise.all(Array.from({ length: 11 }, (_, i) =>
      RecentDocuments.record({ name: `entry-${i}.md`, content: `text ${i}` })));
  });
  const menu = await recent(app);
  await expect(menu.locator(".recent-open")).toHaveCount(10);
  await menu.locator(".recent-remove").first().click();
  await expect(menu.locator(".recent-open")).toHaveCount(9);
  await app.click("clear-recent");
  await expect(menu.locator(".recent-open")).toHaveCount(0);
  await expect(app.editor).toHaveValue("repeat");
  expect(await app.page.evaluate(() => JSON.parse(localStorage.getItem(draftKey)).content)).toBe("repeat");
  expect(await app.readDisk("repeat.md")).toBe("repeat");
});

test("G4 reload and fresh launch restore named, untitled and independent per-tab drafts", async ({ app }) => {
  await app.fallback();
  await app.upload("named.md", "original");
  await expect(app.page.locator("#file-name")).toHaveText("named.md");
  await app.editor.fill("first tab draft");
  await expect.poll(() => app.page.evaluate(() => JSON.parse(localStorage.getItem(draftKey)).content)).toBe("first tab draft");
  await app.page.reload();
  await expect(app.editor).toHaveValue("first tab draft");
  await expect(app.page.locator("#file-name.dirty")).toContainText("named.md");
  const second = await app.context.newPage();
  second.on("dialog", async (dialog) => dialog.accept());
  await second.goto("/");
  await expect(second.locator("#editor")).toHaveValue("first tab draft");
  expect(await second.evaluate(() => draftKeys().length)).toBe(1);
  await app.editor.fill("first tab revised draft");
  await expect.poll(() => app.page.evaluate(() => JSON.parse(localStorage.getItem(draftKey))?.content)).toBe("first tab revised draft");
  await second.reload();
  await expect(second.locator("#editor")).toHaveValue("first tab draft");
  await second.locator("#close-file").click();
  const third = await app.context.newPage();
  await third.goto("/");
  await expect(third.locator("#editor")).toHaveValue("first tab revised draft");
  await third.close({ runBeforeUnload: false });
  await second.locator("#new-file").click();
  await second.locator("#editor").fill("second tab untitled draft");
  await expect.poll(() => second.evaluate(() => JSON.parse(localStorage.getItem(draftKey))?.content)).toBe("second tab untitled draft");
  await second.reload();
  await app.page.reload();
  await expect(second.locator("#editor")).toHaveValue("second tab untitled draft");
  await expect(second.locator("#file-name.dirty")).toContainText("Untitled.md");
  await expect(app.editor).toHaveValue("first tab revised draft");
  await recent(app);
  const secondDraft = app.page.locator("#draft-list").getByRole("button", { name: /^Untitled.md/ });
  await secondDraft.click();
  await expect(app.editor).toHaveValue("second tab untitled draft");
  await recent(app);
  await app.page.getByRole("button", { name: "Remove recovery draft: Untitled.md" }).click();
  await expect(secondDraft).toHaveCount(0);
});

test("G4 removing a draft invalidates borrowed recovery without changing the open editor", async ({ app }) => {
  await app.start();
  await app.editor.fill("Original recovery");
  await app.page.waitForFunction(() => localStorage.getItem(draftKey));
  const second = await app.context.newPage();
  second.on("dialog", async (dialog) => dialog.accept());
  await second.goto("/");
  await expect(second.locator("#editor")).toHaveValue("Original recovery");
  await recent(app);
  await app.page.getByRole("button", { name: "Remove recovery draft: Untitled.md" }).click();
  await expect(second.locator("#editor")).toHaveValue("Original recovery");
  await app.editor.fill("Re-created by original tab");
  await app.page.waitForFunction(() => JSON.parse(localStorage.getItem(draftKey))?.content === editor.value);
  await second.reload();
  await expect(second.locator("#editor")).toHaveValue("");
});

for (const action of ["Remove", "Clear"]) {
  test(`G4 ${action} can free draft storage at quota`, async ({ app }) => {
    await app.start();
    await app.editor.fill("Draft to delete");
    await app.page.waitForFunction(() => localStorage.getItem(draftKey));
    await app.page.evaluate(() => {
      let low = 0;
      let high = 6 * 1024 * 1024;
      while (low < high) {
        const size = Math.ceil((low + high) / 2);
        try {
          localStorage.setItem("quota-filler", "x".repeat(size));
          low = size;
        } catch (error) {
          if (error.name !== "QuotaExceededError") throw error;
          high = size - 1;
        }
      }
    });
    await recent(app);
    if (action === "Remove") await app.page.getByRole("button", { name: "Remove recovery draft: Untitled.md" }).click();
    else await app.click("clear-drafts");
    await expect(app.page.locator("#draft-list li")).toHaveCount(0);
    await expect(app.editor).toHaveValue("Draft to delete");
  });
}

test("G4 switching to a borrowed draft cancels the previous edit's pagehide write", async ({ app }) => {
  await app.start();
  await app.editor.fill("Draft from first tab");
  await app.page.waitForFunction(() => localStorage.getItem(draftKey));
  const second = await app.context.newPage();
  second.on("dialog", async (dialog) => dialog.accept());
  await second.goto("/");
  await second.locator("#recent-toggle").click();
  await second.evaluate(() => {
    editor.value = "Discard this edit";
    editor.dispatchEvent(new Event("input"));
    document.querySelector(".draft-open").click();
    window.dispatchEvent(new Event("pagehide"));
  });
  await expect(second.locator("#editor")).toHaveValue("Draft from first tab");
  expect(await second.evaluate(() => localStorage.getItem(draftKey))).toBeNull();
});

test("G4 clearing recovery invalidates a tab-only copy even when local storage is full", async ({ app }) => {
  await app.start();
  await app.editor.fill("Session-only recovered copy");
  await app.page.waitForFunction(() => localStorage.getItem(draftKey));
  const second = await app.context.newPage();
  second.on("dialog", async (dialog) => dialog.accept());
  await second.goto("/");
  await expect(second.locator("#editor")).toHaveValue("Session-only recovered copy");
  await app.click("new-file");
  await app.page.evaluate(() => {
    let low = 0;
    let high = 6 * 1024 * 1024;
    while (low < high) {
      const size = Math.ceil((low + high) / 2);
      try {
        localStorage.setItem("quota-filler", "x".repeat(size));
        low = size;
      } catch (error) {
        if (error.name !== "QuotaExceededError") throw error;
        high = size - 1;
      }
    }
  });
  await recent(app);
  await app.click("clear-drafts");
  await second.reload();
  await expect(second.locator("#editor")).toHaveValue("");
});

test("G4 edits made while clearing drafts are kept under the new generation", async ({ app }) => {
  await app.start();
  await app.editor.fill("Existing draft");
  await expect.poll(() => app.page.evaluate(() => JSON.parse(localStorage.getItem(draftKey))?.content))
    .toBe("Existing draft");
  await app.page.evaluate(() => {
    const setGeneration = RecentDocuments.setRecoveryGeneration;
    RecentDocuments.setRecoveryGeneration = async (generation) => {
      await new Promise((resolve) => { window.finishClear = resolve; });
      return setGeneration(generation);
    };
  });
  await recent(app);
  await app.click("clear-drafts");
  await app.page.waitForFunction(() => typeof window.finishClear === "function");
  await app.editor.fill("Edited while Clear was running");
  await app.page.evaluate(() => window.finishClear());
  await expect(app.page.locator("#recovery-notice")).toContainText("Edits made while clearing were kept");
  await expect.poll(() => app.page.evaluate(() => JSON.parse(localStorage.getItem(draftKey))?.content))
    .toBe("Edited while Clear was running");
});

test("G4 Clear falls back to local recovery markers when IndexedDB writes fail", async ({ app }) => {
  await app.start();
  await app.editor.fill("Draft without IndexedDB writes");
  await expect.poll(() => app.page.evaluate(() => JSON.parse(localStorage.getItem(draftKey))?.content))
    .toBe("Draft without IndexedDB writes");
  await app.page.evaluate(() => {
    RecentDocuments.setRecoveryGeneration = async () => { throw new Error("IndexedDB write denied."); };
  });
  await recent(app);
  await app.click("clear-drafts");
  await expect(app.page.locator("#draft-list li")).toHaveCount(0);
  await expect(app.page.locator("#recovery-notice")).toContainText("Recovery drafts cleared.");
  expect(await app.page.evaluate(() => localStorage.getItem(DRAFT_GENERATION_KEY))).toBeTruthy();
  await app.page.reload();
  await expect(app.editor).toHaveValue("");
});

for (const action of ["clear", "remove"]) {
  test(`G3 ${action} prevents an in-flight save from restoring a deleted snapshot`, async ({ app }) => {
    await app.picker();
    await app.page.evaluate(async () => {
      await RecentDocuments.record({ name: "prior.md", content: "prior record" });
      await RecentDocuments.record({ name: "pending.md", content: "prior revision" });
      window.testPicker.save = {
        name: "pending.md",
        getFile: async () => new File([], "pending.md", { lastModified: 1 }),
        queryPermission: async () => "granted",
        createWritable: async () => ({ write: async () => {}, close: () => new Promise((resolve) => {
          window.finishSave = resolve;
        }) }),
      };
      const record = RecentDocuments.record;
      RecentDocuments.record = (entry, isCurrent, signal) => record({ ...entry, handle: null }, isCurrent, signal);
    });
    await app.editor.fill("pending revision");
    await app.click("save-file");
    await app.page.waitForFunction(() => typeof window.finishSave === "function");
    const menu = await recent(app);
    if (action === "clear") await app.click("clear-recent");
    else await menu.getByRole("button", { name: "Remove pending.md from history" }).click();
    await expect(menu.locator(".recent-open")).toHaveCount(action === "clear" ? 0 : 1);
    await app.page.evaluate(() => window.finishSave());
    await expect(app.page.locator("#file-name")).toHaveText("pending.md");
    expect(await app.page.evaluate(async () => (await RecentDocuments.list()).map(({ name }) => name)))
      .toEqual(action === "clear" ? [] : ["prior.md"]);
  });
}

test("G4 a full session store does not prevent opening a locally stored draft", async ({ app }) => {
  await app.start();
  await app.editor.fill("retained draft");
  await expect.poll(() => app.page.evaluate(() => draftKeys().length)).toBe(1);
  const second = await app.context.newPage();
  await second.addInitScript(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (this === sessionStorage && key === "markdown-viewer:recovered-snapshot") {
        throw new DOMException("Test quota exceeded", "QuotaExceededError");
      }
      return setItem.call(this, key, value);
    };
  });
  await second.goto("/");
  await expect(second.locator("#editor")).toHaveValue("retained draft");
  await expect(second.locator("#recovery-notice")).toContainText("could not keep a recovery copy");
  expect(await second.evaluate(() => draftKeys().length)).toBe(1);
});

test("G4 removing one draft cancels an already queued recovery write", async ({ app }) => {
  await app.start();
  await app.editor.fill("original draft");
  await expect.poll(() => app.page.evaluate(() => draftKeys().length)).toBe(1);
  const menu = await recent(app);
  await app.page.evaluate(() => {
    const remove = document.querySelector(".draft-remove");
    editor.value = "still open in the editor";
    editor.dispatchEvent(new Event("input"));
    remove.click();
    flushRecovery();
  });
  await expect(menu.locator(".draft-open")).toHaveCount(0);
  expect(await app.page.evaluate(() => draftKeys().length)).toBe(0);
  await expect(app.editor).toHaveValue("still open in the editor");
});

test("G3 history migrates old snapshots and refuses to replace newer metadata with stale work", async ({ app }) => {
  await app.page.addInitScript(() => {
    const request = indexedDB.open("markdown-viewer", 3);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("recent-documents", { keyPath: "id" }).put({
        id: "legacy", name: "legacy.md", content: "Legacy document", openedAt: 100,
      });
    };
    request.onsuccess = () => request.result.close();
  });
  await app.start();
  const result = await app.page.evaluate(async () => {
    const [metadata] = await RecentDocuments.list();
    const initial = await RecentDocuments.get("legacy");
    await RecentDocuments.record({ ...initial, content: "newer snapshot", openedAt: 300 });
    await RecentDocuments.record({ ...initial, content: "stale snapshot", openedAt: 200 });
    return {
      listedBody: Object.hasOwn(metadata, "content"),
      excerpt: metadata.excerpt,
      initialBody: initial.content,
      latestBody: (await RecentDocuments.get("legacy")).content,
    };
  });
  expect(result).toEqual({ listedBody: false, excerpt: "Legacy document", initialBody: "Legacy document", latestBody: "newer snapshot" });
});

test("G4 clearing recovery is not undone by a save already in flight", async ({ app }) => {
  await app.picker();
  await app.page.evaluate(() => {
    window.testPicker.save = {
      name: "pending.md",
      getFile: async () => new File([], "pending.md", { lastModified: 1 }),
      queryPermission: async () => "granted",
      createWritable: async () => ({ write: async () => {}, close: () => new Promise((resolve) => {
        window.finishSave = resolve;
      }) }),
    };
    RecentDocuments.record = async () => {};
  });
  await app.editor.fill("keep open");
  await expect.poll(() => app.page.evaluate(() => draftKeys().length)).toBe(1);
  await app.click("save-file");
  await expect.poll(() => app.page.evaluate(() => typeof window.finishSave)).toBe("function");
  await recent(app);
  await app.click("clear-drafts");
  await expect.poll(() => app.page.evaluate(() => draftKeys().length)).toBe(0);
  await app.page.evaluate(() => window.finishSave());
  await expect(app.page.locator("#file-name")).toHaveText("pending.md");
  expect(await app.page.evaluate(() => draftKeys().length)).toBe(0);
});

test("G5 New and Close discard per-tab recovery; clearing drafts keeps history and permits future recovery", async ({ app }) => {
  await app.fallback();
  await app.upload("history.md", "history copy");
  await expect(app.page.locator("#file-name")).toHaveText("history.md");
  for (const action of ["new-file", "close-file"]) {
    await app.editor.fill("scratch edits");
    await app.click(action);
    await app.page.reload();
    await expect(app.editor).toHaveValue("");
  }
  await app.editor.fill("keep open");
  const menu = await recent(app);
  await expect(menu.locator(".recent-open")).toHaveCount(1);
  await app.click("clear-drafts");
  await expect(menu.locator(".recent-open")).toHaveCount(1);
  await expect(app.editor).toHaveValue("keep open");
  await expect.poll(() => app.page.evaluate(() => draftKeys().length)).toBe(0);
  await app.editor.fill("recover me");
  await expect.poll(() => app.page.evaluate(() => draftKeys().length)).toBe(1);
  await app.page.reload();
  await expect(app.editor).toHaveValue("recover me");
});

test("H smoke: sample, Find/Undo, Contents, theme, layout, Print, Save As and reload", async ({ app }) => {
  await app.picker();
  await app.disk("sample.md", sample);
  await app.open("sample.md");
  await app.find("Markdown Viewer Feature Sample");
  await expect(count(app)).toHaveText("1 of 1");
  await replace(app).fill("Regression heading");
  await app.click("replace-one");
  await expect(app.preview.getByRole("heading", { name: "Regression heading" })).toBeVisible();
  await app.editor.press("Control+z");
  await expect(app.editor).toHaveValue(sample.replace(/\r\n/g, "\n"));
  await app.click("toc-toggle");
  await app.page.locator("#toc-pin").check();
  await app.page.locator("#toc-panel").getByRole("link", { name: "Tables", exact: true }).click();
  await expect(app.page).toHaveURL(/#heading-tables$/);
  await app.page.locator("#color-theme").selectOption("forest");
  await app.page.locator("#splitter").press("End");
  await app.click("toggle-editor");
  await expect(app.editor).toBeHidden();
  await app.page.evaluate(() => { window.print = () => { window.smokePrinted = true; }; });
  await app.click("print");
  expect(await app.page.evaluate(() => window.smokePrinted)).toBe(true);
  await app.click("toggle-editor");
  await app.choose("save", "sample-copy.md");
  await app.click("save-file-as");
  await expect(app.page.locator("#file-name")).toHaveText("sample-copy.md");
  expect(await app.readDisk("sample-copy.md")).toBe(sample);
  await app.page.reload();
  await expect(app.page.locator("#file-name")).toHaveText("sample-copy.md");
  await expect(app.page.locator("#color-theme")).toHaveValue("forest");
  await expect(app.page.locator("#splitter")).toHaveAttribute("aria-valuenow", "85");
});
