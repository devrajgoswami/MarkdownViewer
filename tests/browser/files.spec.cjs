const { readFile } = require("node:fs/promises");
const { test, expect } = require("./fixtures.cjs");

const dirty = (page) => page.locator("#file-name.dirty");

test("A1 starts with a blank untitled document and default appearance", async ({ app }) => {
  const errors = [];
  app.page.on("pageerror", (error) => errors.push(error.message));
  await app.start();
  await expect(app.editor).toBeVisible();
  await expect(app.editor).toHaveValue("");
  await expect(app.preview).toBeEmpty();
  await expect(app.page).toHaveTitle("Untitled.md – Markdown Viewer");
  await expect(app.page.locator("#toggle-mode")).toHaveText("Mode: Auto");
  await expect(app.page.locator("#color-theme")).toHaveValue("classic");
  expect(errors).toEqual([]);
});

test("A4 storage failures surface without preventing editing and saving", async ({ app }) => {
  await app.page.addInitScript(() => {
    Storage.prototype.setItem = () => { throw new DOMException("Test quota", "QuotaExceededError"); };
    IDBFactory.prototype.open = () => { throw new DOMException("Test storage denial", "SecurityError"); };
  });
  await app.picker();
  await app.click("toggle-mode");
  await expect(app.page.locator("#toggle-mode")).toHaveText("Mode: Light");
  await app.editor.fill("still editable");
  await expect(app.page.locator("#recovery-notice")).toContainText("Draft recovery is unavailable");
  await app.click("recent-toggle");
  await expect(app.page.locator("#recent-empty")).toContainText("unavailable");
  await app.choose("save", "available.md");
  await app.click("save-file");
  await expect(app.page.locator("#file-name")).toHaveText("available.md");
  expect(await app.readDisk("available.md")).toBe("still editable");
});

test("B1 opens UTF-8 .md, .markdown and .txt", async ({ app }) => {
  await app.fallback();
  for (const [name, title] of [["a.md", "File A"], ["b.markdown", "File B"], ["c.txt", "File C"]]) {
    await app.upload(name, `# ${title}`);
    await expect(app.editor).toHaveValue(`# ${title}`);
    await expect(app.preview.getByRole("heading", { name: title })).toBeVisible();
    await expect(app.page.locator("#file-name")).toHaveText(name);
    await expect(dirty(app.page)).toHaveCount(0);
  }
});

test("B2 editing updates the title, dirty flag and preview", async ({ app }) => {
  await app.start();
  await app.editor.fill("# Changed");
  await expect(dirty(app.page)).toContainText("Untitled.md");
  await expect(app.page).toHaveTitle(/^• Untitled\.md/);
  await expect(app.preview.getByRole("heading", { name: "Changed" })).toBeVisible();
});

async function drop(page, name, text, file = true) {
  await page.evaluate(({ name, text, file }) => {
    const dataTransfer = new DataTransfer();
    if (file) dataTransfer.items.add(new File([text], name, { type: "text/plain" }));
    else dataTransfer.setData("text/plain", text);
    for (const type of ["dragenter", "dragover", "drop"]) {
      window.dispatchEvent(new DragEvent(type, { dataTransfer, cancelable: true }));
      if (type === "dragenter") window.testOverlay = !document.querySelector("#drop-overlay").hidden;
    }
  }, { name, text, file });
}

for (const action of ["new-file", "open-file", "close-file", "drop"]) {
  test(`B3 ${action} respects both discard responses`, async ({ app }) => {
    await app.picker();
    await app.disk("incoming.md", "incoming");
    await app.choose("open", "incoming.md");
    const act = () => action === "drop" ? drop(app.page, "incoming.md", "incoming") : app.click(action);
    await app.editor.fill("dirty content");
    app.replies.push(false);
    await act();
    await expect.poll(() => app.dialogs.at(-1)?.type).toBe("confirm");
    await expect(app.editor).toHaveValue("dirty content");
    app.replies.push(true);
    await act();
    await expect(app.editor).toHaveValue(["open-file", "drop"].includes(action) ? "incoming" : "");
  });
}

test("B4 New and Close return to a clean untitled document without deleting files", async ({ app }) => {
  await app.picker();
  await app.disk("original.md", "original");
  await app.open("original.md");
  await app.click("toggle-editor");
  await app.click("new-file");
  await expect(app.editor).toBeVisible();
  await expect(app.editor).toHaveValue("");
  await expect(app.editor).toBeFocused();
  await app.editor.fill("scratch");
  await app.click("close-file");
  await expect(app.editor).toHaveValue("");
  await expect(app.preview).toBeEmpty();
  await expect(app.page).toHaveTitle("Untitled.md – Markdown Viewer");
  expect(await app.readDisk("original.md")).toBe("original");
});

test("B5 cancelled picker and unreadable file leave the current document intact", async ({ app }) => {
  await app.picker();
  await app.editor.fill("keep me");
  await app.click("open-file");
  await expect.poll(() => app.dialogs.map((dialog) => dialog.type)).toEqual(["confirm"]);
  await expect(app.editor).toHaveValue("keep me");
  await app.page.evaluate(() => {
    window.testPicker.open = { getFile: async () => { throw new Error("Test read failure"); } };
  });
  await app.click("open-file");
  await expect.poll(() => app.dialogs.at(-1)?.message).toContain("Test read failure");
  await expect(app.editor).toHaveValue("keep me");
});

test("B6 BOM and CRLF survive a save; mixed endings are reported and normalized", async ({ app }) => {
  await app.picker();
  await app.disk("format.md", [...Buffer.from("\uFEFFbefore\r\nnext\r\n")]);
  await app.open("format.md");
  await app.editor.fill("after\nnext\n");
  await app.click("save-file");
  await expect(dirty(app.page)).toHaveCount(0);
  expect(await app.readBytes("format.md")).toEqual([...Buffer.from("\uFEFFafter\r\nnext\r\n")]);
  await app.disk("mixed.md", "one\r\ntwo\n");
  await app.open("mixed.md");
  await expect(app.page.locator("#file-notice")).toContainText("mixes line endings");
  await app.editor.fill("one\ntwo\nthree\n");
  await app.click("save-file");
  await expect.poll(() => app.readDisk("mixed.md")).toBe("one\ntwo\nthree\n");
  await expect(dirty(app.page)).toHaveCount(0);
  await app.disk("literal.md", "plain text");
  await app.open("literal.md");
  await app.editor.fill("\uFEFFHeading");
  await app.click("save-file");
  await expect(dirty(app.page)).toHaveCount(0);
  expect(await app.readBytes("literal.md")).toEqual([...Buffer.from("\uFEFF\uFEFFHeading")]);
  await app.open("literal.md");
  await expect(app.editor).toHaveValue("\uFEFFHeading");
});

test("B7 rejects non-UTF-8, NUL input, and oversized files without replacing source", async ({ app }) => {
  await app.fallback();
  await app.editor.fill("keep me");
  for (const [name, bytes, message] of [
    ["invalid.txt", Buffer.from([255]), "UTF-8"],
    ["nul.md", Buffer.from("one\0two"), "UTF-8"],
    ["large.md", Buffer.alloc(20 * 1024 * 1024 + 1, 65), "20 MiB"],
  ]) {
    const alertCount = app.dialogs.filter((dialog) => dialog.type === "alert").length;
    await app.upload(name, bytes);
    await expect.poll(() => app.dialogs.filter((dialog) => dialog.type === "alert")).toHaveLength(alertCount + 1);
    expect(app.dialogs.at(-1).message).toContain(message);
    await expect(app.editor).toHaveValue("keep me");
  }
});

test("B7 rejects a NUL-containing document before opening the save picker", async ({ app }) => {
  await app.picker();
  await app.editor.evaluate((element) => {
    element.value = "one\0two";
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await app.choose("save", "nul.md");
  await app.click("save-file");
  await expect.poll(() => app.dialogs.at(-1)?.message).toContain("NUL character");
  expect(await app.page.evaluate(() => window.testPicker.calls)).toEqual([]);
  await expect(dirty(app.page)).toBeVisible();
});

test("B8 saves an opened file and clears the dirty flag", async ({ app }) => {
  await app.picker();
  await app.disk("notes.md", "old");
  await app.open("notes.md");
  await app.editor.fill("new");
  await app.click("save-file");
  await expect(dirty(app.page)).toHaveCount(0);
  expect(await app.readDisk("notes.md")).toBe("new");
});

test("B9 Save As binds the new file without changing the original", async ({ app }) => {
  await app.picker();
  await app.disk("old.md", "original");
  await app.open("old.md");
  await app.editor.fill("copy");
  await app.choose("save", "copy.md");
  await app.click("save-file-as");
  await expect(app.page.locator("#file-name")).toHaveText("copy.md");
  expect(await app.readDisk("copy.md")).toBe("copy");
  await app.editor.fill("copy again");
  await app.click("save-file");
  await expect(dirty(app.page)).toHaveCount(0);
  expect(await app.readDisk("copy.md")).toBe("copy again");
  expect(await app.readDisk("old.md")).toBe("original");
});

test("B10 denial and write failure preserve dirty edits; retry can save", async ({ app }) => {
  await app.picker();
  await app.editor.fill("unsaved");
  await app.click("save-file");
  await app.page.waitForFunction(() => !saving);
  expect(app.dialogs).toHaveLength(0);
  await app.page.evaluate(() => {
    window.testPicker.save = {
      getFile: async () => new File([], "denied.md", { lastModified: 1 }),
      queryPermission: async () => "denied",
      requestPermission: async () => "denied",
    };
  });
  await app.click("save-file");
  await expect.poll(() => app.dialogs.at(-1)?.message).toContain("Permission");
  await expect(dirty(app.page)).toBeVisible();
  await app.page.evaluate(() => {
    window.testPicker.save.queryPermission = async () => "granted";
    window.testPicker.save.createWritable = async () => ({
      write: async () => { throw new DOMException("Test write failure", "AbortError"); },
      abort: async () => { window.writeAborted = true; },
    });
  });
  await app.click("save-file");
  await expect.poll(() => app.dialogs.at(-1)?.message).toContain("Test write failure");
  expect(await app.page.evaluate(() => window.writeAborted)).toBe(true);
  await expect(dirty(app.page)).toBeVisible();
  await app.choose("save", "retry.md");
  await app.click("save-file");
  await expect(app.page.locator("#file-name")).toHaveText("retry.md");
  expect(await app.readDisk("retry.md")).toBe("unsaved");
});

test("B10 external modification prompts before overwrite", async ({ app }) => {
  await app.picker();
  await app.disk("changed.md", "original");
  await app.open("changed.md");
  await app.editor.fill("local");
  await app.disk("changed.md", "external");
  app.replies.push(false);
  await app.click("save-file");
  await expect.poll(() => app.dialogs.at(-1)?.message).toContain("changed on disk");
  expect(await app.readDisk("changed.md")).toBe("external");
  await expect(dirty(app.page)).toBeVisible();
  await app.click("save-file");
  await expect(dirty(app.page)).toHaveCount(0);
  expect(await app.readDisk("changed.md")).toBe("local");
});

test("B10 an external write between comparison and commit must not be overwritten silently", async ({ app }) => {
  await app.picker();
  await app.page.evaluate(() => {
    let diskText = "original";
    let staged;
    window.diskText = () => diskText;
    window.testPicker.open = {
      name: "racing.md",
      getFile: async () => new File([diskText], "racing.md", { lastModified: 1 }),
      queryPermission: async () => "granted",
      createWritable: async () => {
        diskText = "external";
        return {
          write: async (bytes) => { staged = new TextDecoder().decode(bytes); },
          close: async () => { diskText = staged; },
          abort: async () => {},
        };
      },
    };
    RecentDocuments.record = async () => {};
  });
  await app.click("open-file");
  await expect(app.editor).toHaveValue("original");
  await app.editor.fill("local edit");
  await app.click("save-file");
  await app.page.waitForFunction(() => !saving);
  await expect.poll(() => app.dialogs.at(-1)?.message).toContain("changed while saving");
  expect(await app.page.evaluate(() => window.diskText())).toBe("external");
});

test("B11 edits during a pending save stay dirty and the saved snapshot is announced", async ({ app }) => {
  await app.picker();
  await app.page.evaluate(() => {
    window.testPicker.save = {
      name: "pending.md",
      getFile: async () => new File([], "pending.md", { lastModified: 1 }),
      queryPermission: async () => "granted",
      createWritable: async () => ({
        write: async (bytes) => { window.writtenText = new TextDecoder().decode(bytes); },
        close: () => new Promise((resolve) => { window.finishSave = resolve; }),
      }),
    };
    RecentDocuments.record = async (entry) => { window.historySnapshot = entry.content; };
  });
  await app.editor.fill("first revision");
  await app.click("save-file");
  await expect.poll(() => app.page.evaluate(() => typeof window.finishSave)).toBe("function");
  await app.editor.fill("second revision");
  await app.click("save-file");
  await expect(app.page.locator("#file-notice")).toContainText("A save is already in progress");
  await app.page.evaluate(() => window.finishSave());
  await expect(app.page.locator("#file-notice")).toContainText("Newer edits are still unsaved");
  await expect(dirty(app.page)).toBeVisible();
  await expect(app.editor).toHaveValue("second revision");
  expect(await app.page.evaluate(() => [window.writtenText, window.historySnapshot])).toEqual(["first revision", "first revision"]);
});

test("B12 download fallback writes a copy and does not claim a confirmed save", async ({ app }) => {
  await app.fallback();
  await app.editor.fill("download me");
  app.replies.push("download.md");
  const pending = app.page.waitForEvent("download");
  await app.click("save-file");
  const download = await pending;
  expect(download.suggestedFilename()).toBe("download.md");
  expect(await readFile(await download.path(), "utf8")).toBe("download me");
  await expect(app.page.locator("#file-notice")).toContainText("Download started");
  await expect(dirty(app.page)).toBeVisible();
  await app.click("confirm-download");
  await expect(app.page.locator("#file-name")).toHaveText("download.md");
  await expect(dirty(app.page)).toHaveCount(0);
});

test("B12 download paths are sanitized consistently with the displayed saved name", async ({ app }) => {
  await app.fallback();
  await app.editor.fill("download name");
  app.replies.push("reports/May.md");
  const pending = app.page.waitForEvent("download");
  await app.click("save-file");
  const download = await pending;
  expect(download.suggestedFilename()).toBe("reports_May.md");
  await expect(app.page.locator("#download-details")).toHaveText("reports_May.md (current revision)");
  await app.click("confirm-download");
  await expect(app.page.locator("#file-name")).toHaveText("reports_May.md");
  const entries = await app.page.evaluate(() => RecentDocuments.list());
  expect(entries[0].name).toBe("reports_May.md");
});

test("B12 reserved and hidden download names match browser filename rules", async ({ app }) => {
  await app.fallback();
  for (const [input, expected] of [["CON.md", "_CON.md"], [".archive.md", "archive.md"]]) {
    app.replies.push(input);
    const pending = app.page.waitForEvent("download");
    await app.click("save-file");
    const download = await pending;
    expect(download.suggestedFilename()).toBe(expected);
    await expect(app.page.locator("#download-details")).toHaveText(`${expected} (current revision)`);
    await app.click("dismiss-download");
  }
});

test("B12 a second save cannot replace an unconfirmed download with a newer revision", async ({ app }) => {
  await app.fallback();
  await app.editor.fill("revision one");
  app.replies.push("first.md");
  const pending = app.page.waitForEvent("download");
  await app.click("save-file");
  await pending;
  expect(await app.page.evaluate(() => RecentDocuments.list())).toEqual([]);
  await app.editor.fill("revision two");
  const prompts = app.dialogs.length;
  await app.click("save-file");
  await expect(app.page.locator("#file-notice")).toContainText("Confirm or dismiss");
  await expect(app.page.locator("#download-details")).toHaveText("first.md (earlier revision)");
  expect(app.dialogs).toHaveLength(prompts);
  await app.click("confirm-download");
  await expect(dirty(app.page)).toBeVisible();
  await expect(app.editor).toHaveValue("revision two");
  expect(await app.page.evaluate(async () => {
    const [entry] = await RecentDocuments.list();
    return (await RecentDocuments.get(entry.id)).content;
  })).toBe("revision one");
});

test("B13 keyboard shortcuts invoke Save and Save As; dirty exit is cancellable", async ({ app }) => {
  await app.picker();
  await app.editor.fill("shortcut");
  await app.choose("save", "shortcut.md");
  await app.editor.press("Control+s");
  await expect(app.page.locator("#file-name")).toHaveText("shortcut.md");
  await app.editor.fill("another");
  await app.choose("save", "shortcut-copy.md");
  await app.editor.press("Control+Shift+s");
  await expect(app.page.locator("#file-name")).toHaveText("shortcut-copy.md");
  await app.editor.fill("dirty");
  const warning = await app.page.evaluate(() => {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(warning).toBe(true);
  await expect(app.editor).toHaveValue("dirty");
});

test("B14 only file drops show the overlay and can open a document", async ({ app }) => {
  await app.start();
  await drop(app.page, "drop.md", "# Dropped");
  expect(await app.page.evaluate(() => window.testOverlay)).toBe(true);
  await expect(app.preview.getByRole("heading", { name: "Dropped" })).toBeVisible();
  await expect(app.page.locator("#drop-overlay")).toBeHidden();
  const url = app.page.url();
  await drop(app.page, "", "plain text drag", false);
  expect(await app.page.evaluate(() => window.testOverlay)).toBe(false);
  expect(app.page.url()).toBe(url);
  await expect(app.editor).toHaveValue("# Dropped");
});
