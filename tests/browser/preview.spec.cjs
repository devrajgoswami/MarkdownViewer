const { resolve } = require("node:path");
const { pathToFileURL } = require("node:url");
const { test, expect, sample, pixel } = require("./fixtures.cjs");

test("A1 opening index.html directly renders Markdown without a server", async ({ app }) => {
  const url = pathToFileURL(resolve(__dirname, "..", "..", "index.html"));
  await app.page.goto(url.href);
  await app.editor.fill("# Local document\n\n```js\nconst answer = 42;\n```");
  await expect(app.preview.getByRole("heading", { name: "Local document" })).toBeVisible();
  await expect(app.preview.locator("code .hljs-keyword")).toHaveText("const");
});

test("A2 editing, Find and Save work without the parser and sanitizer", async ({ app }) => {
  app.blocked.add("marked@");
  app.blocked.add("dompurify@");
  await app.picker();
  await app.editor.fill("# Offline");
  await expect(app.preview).toContainText("Preview unavailable");
  await app.find("Offline");
  await expect(app.page.locator("#find-count")).toHaveText("1 of 1");
  await app.choose("save", "offline.md");
  await app.click("save-file");
  await expect(app.page.locator("#file-name")).toHaveText("offline.md");
  expect(await app.readDisk("offline.md")).toBe("# Offline");
});

test("A2 a stalled sanitizer does not delay editing or Find", async ({ app }) => {
  let release;
  const stalled = new Promise((resolve) => { release = resolve; });
  await app.page.route("**/purify.min.js", async (route) => {
    await stalled;
    await route.abort();
  });
  try {
    await app.page.goto("/", { waitUntil: "domcontentloaded" });
    await app.editor.fill("still editable");
    await app.find("editable");
    await expect(app.page.locator("#find-count")).toHaveText("1 of 1");
    await expect(app.preview).not.toContainText("still editable");
  } finally {
    release();
  }
});

async function clipboard(app) {
  await app.page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: async (value) => {
          if (window.denyClipboard) throw new DOMException("Test clipboard denial", "NotAllowedError");
          window.copiedText = value;
        },
      },
    });
  });
}

test("A3 missing Highlight.js leaves readable code and working Copy", async ({ app }) => {
  app.blocked.add("@highlightjs");
  await app.start();
  await app.editor.fill("```js\nconst answer = 42;\n```");
  await expect(app.preview.locator("pre code")).toHaveText("const answer = 42;");
  await expect(app.preview.locator("pre code span")).toHaveCount(0);
  await clipboard(app);
  await app.preview.getByRole("button", { name: "Copy code" }).click();
  await expect.poll(() => app.page.evaluate(() => window.copiedText)).toBe("const answer = 42;");
  app.blocked.delete("@highlightjs");
  await app.page.waitForFunction(() => performance.now() >= highlightRetryAt);
  await app.editor.fill("```js\nconst answer = 43;\n```");
  await expect(app.preview.locator("code .hljs-keyword")).toHaveText("const");
});

test("C1 the sample renders the supported GFM and fenced code features", async ({ app }) => {
  await app.start();
  await app.upload("sample.md", sample);
  await expect(app.preview.getByRole("heading", { name: "Markdown Viewer Feature Sample" })).toBeVisible();
  for (const selector of ["strong", "em", "del", "ol", "ul ul", "blockquote", "a[href]", "table", "kbd"]) {
    await expect(app.preview.locator(selector).first()).toBeVisible();
  }
  await expect(app.preview.locator("p br").first()).toBeAttached();
  await expect(app.preview.getByRole("checkbox")).toHaveCount(4);
  await expect(app.preview.locator("input[disabled]:checked")).toHaveCount(2);
  await expect(app.preview.locator("pre code")).toHaveCount(9);
  for (const language of ["javascript", "python", "java", "cpp", "csharp", "xml", "json", "bash"]) {
    await expect(app.preview.locator(`code.language-${language} span[class^="hljs"]`).first()).toBeVisible();
  }
  await expect(app.preview.locator("code.language-text span")).toHaveCount(0);
  await expect(app.preview).toContainText("[Image: Placeholder image");
  await expect(app.preview).toContainText("[Image: External sample badge]");
  for (const label of ["Three colored tiles", "Four palette swatches"]) {
    await expect.poll(() => app.preview.getByAltText(label).evaluate((image) => image.naturalWidth)).toBe(96);
  }
  expect(app.external).toHaveLength(0);
  await app.click("load-images");
  await expect(app.preview.getByAltText("Placeholder image illustrating a preview")).toBeVisible();
  await expect(app.preview.getByAltText("External sample badge")).toBeVisible();
  expect(app.external).toHaveLength(2);
});

test("C2 unrelated edits preserve disclosure state without overriding an authored change", async ({ app }) => {
  await app.start();
  const disclosure = (body) => `<details><summary>More</summary>\n\n${body}\n\n</details>`;
  const first = disclosure("First details body.");
  const second = disclosure("Second details body.");
  await app.editor.fill(`${first}\n\n${second}`);
  await app.preview.getByText("More", { exact: true }).nth(1).click();
  await expect(app.preview.getByText("Second details body.")).toBeVisible();
  await app.editor.fill(`A new section.\n\n${disclosure("Inserted body.")}\n\n${first}\n\n${second}`);
  await expect(app.preview.getByText("Inserted body.")).toBeAttached();
  await expect(app.preview.getByText("Second details body.")).toBeVisible();
  await expect(app.preview.getByText("First details body.")).toBeHidden();
  await app.editor.fill(`${first}\n\n${second}`);
  await expect(app.preview.getByText("Second details body.")).toBeVisible();
  await app.editor.fill(`A new paragraph.\n\n${disclosure("Authored body.")}`);
  await expect(app.preview.getByText("A new paragraph.")).toBeVisible();
  await expect(app.preview.getByText("Authored body.")).toBeHidden();
  await app.editor.fill(disclosure("Authored body.").replace("<details>", "<details open>"));
  await expect(app.preview.getByText("Authored body.")).toBeVisible();
  const nested = "<details>\n<summary>Outer</summary>\n\n<details>\n<summary>Inner</summary>\n\nNested body.\n\n</details>\n\n</details>";
  await app.editor.fill(nested);
  await app.preview.getByText("Outer", { exact: true }).click();
  await app.preview.getByText("Inner", { exact: true }).click();
  await app.editor.fill(`${nested}\n\nAn unrelated paragraph.`);
  await expect(app.preview.getByText("An unrelated paragraph.")).toBeVisible();
  expect(await app.preview.locator("details").evaluateAll((nodes) => nodes.map((node) => node.open))).toEqual([true, true]);
});

test("C2 live edits update headings, lists and code without switching files", async ({ app }) => {
  await app.start();
  await app.upload("live.md", "# Before");
  await expect(app.editor).toHaveValue("# Before");
  const updated = "# After\n\n- item\n\n```text\ncode\n```";
  await app.editor.fill(updated);
  await expect(app.preview.getByRole("heading", { name: "After" })).toBeVisible();
  await expect(app.preview.getByRole("listitem")).toHaveText("item");
  await expect(app.preview.locator("pre code")).toHaveText("code");
  await expect(app.page.locator("#file-name")).toContainText("live.md");
  await expect(app.editor).toHaveValue(updated);
});

test("C2 a suspended preview can be cancelled by a newer edit", async ({ app }) => {
  await app.start();
  await app.editor.fill("# First");
  await expect(app.preview.getByRole("heading", { name: "First" })).toBeVisible();
  await app.page.evaluate(() => {
    const worker = previewWorker;
    const post = worker.postMessage.bind(worker);
    worker.postMessage = (data) => {
      if (data.source === "# Stalled") window.previewSuspended = true;
      else post(data);
    };
    const terminate = worker.terminate.bind(worker);
    worker.terminate = () => { window.previewCancelled = true; terminate(); };
  });
  await app.editor.fill("# Stalled");
  await expect.poll(() => app.page.evaluate(() => window.previewSuspended)).toBe(true);
  await app.editor.fill("# Newest");
  await expect(app.preview.getByRole("heading", { name: "Newest" })).toBeVisible();
  expect(await app.page.evaluate(() => window.previewCancelled)).toBe(true);
});

test("C2 the preview rejects excessive markup without losing source and recovers on edit", async ({ app }) => {
  await app.start();
  const intact = (element) => element.value === "- Item\n".repeat(10_001);
  await app.editor.evaluate((element) => {
    element.value = "- Item\n".repeat(10_001);
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect(app.preview).toContainText("The generated preview is too large.");
  expect(await app.editor.evaluate(intact)).toBe(true);
  await app.editor.evaluate((element) => {
    element.value = "# Short document";
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect(app.preview.getByRole("heading", { name: "Short document" })).toBeVisible();
});

test("C3 the preview strips disallowed markup while preserving safe formatting", async ({ app }) => {
  await app.start();
  await app.editor.fill([
    '<script type="application/json">{}</script>',
    "<style>p { color: red }</style>",
    '<p style="color: red" onclick="">Text</p>',
    "<form><input type=\"text\"></form>",
    "<kbd>Ctrl</kbd>",
  ].join("\n\n"));
  await expect(app.preview.locator("kbd")).toHaveText("Ctrl");
  await expect(app.preview.locator("script, style, form, [style], [onclick], input")).toHaveCount(0);
  await expect(app.preview.getByRole("button")).toHaveCount(0);
});

test("C4 routes linked headings and disables unsupported links", async ({ app }) => {
  await app.start();
  await app.editor.fill([
    "[Heading jump](#section)", "[Missing](#missing)", "[External](https://example.test/)",
    "[Reference][r]", "[r]: https://example.test/reference", '<a href="javascript:">Unavailable</a>', "# Section",
  ].join("\n\n"));
  await expect(app.preview.getByRole("link", { name: "External" })).toHaveAttribute("href", "https://example.test/");
  await expect(app.preview.getByRole("link", { name: "Reference" })).toHaveAttribute("rel", "noreferrer");
  await expect(app.preview.getByRole("link", { name: /Missing|Unavailable/ })).toHaveCount(0);
  await app.preview.getByRole("link", { name: "Heading jump" }).click();
  await expect(app.page).toHaveURL(/#heading-section$/);
});

test("C5 images are opt-in, omit referrers and reset on document change", async ({ app }) => {
  await app.start();
  const image = "![Remote sample](https://placehold.co/1x1/png)";
  const embedded = `![Local raster](data:image/png;base64,${pixel})`;
  await app.editor.fill(`${image}\n\n${embedded}`);
  await expect(app.preview).toContainText("[Image: Remote sample]");
  await expect(app.preview.getByAltText("Local raster")).toHaveAttribute("src", /^data:image\/png/);
  expect(app.external).toHaveLength(0);
  await app.click("load-images");
  await expect(app.preview.getByAltText("Remote sample")).toHaveAttribute("referrerpolicy", "no-referrer");
  await expect.poll(() => app.preview.getByAltText("Remote sample").evaluate((image) => image.naturalWidth)).toBe(1);
  await expect.poll(() => app.external.length).toBe(1);
  expect(app.external[0].headers.referer).toBeUndefined();
  expect(app.dialogs.at(-1).message).toContain("https://placehold.co");
  await app.editor.fill(`${image}\n\n![Added later](https://placehold.co/new.png)`);
  await expect(app.preview).toContainText("[Image: Added later]");
  await expect(app.preview.getByAltText("Remote sample")).toBeVisible();
  expect(app.external).toHaveLength(1);
  expect(app.external.some(({ url }) => url.endsWith("/new.png"))).toBe(false);
  await expect(app.page.locator("#load-images")).toHaveText("Block remote images");
  await app.click("load-images");
  await expect(app.preview.getByAltText("Remote sample")).toHaveCount(0);
  await app.click("load-images");
  await app.upload("next.md", image);
  await expect(app.page.locator("#file-name")).toHaveText("next.md");
  await expect(app.preview.getByAltText("Remote sample")).toHaveCount(0);
  await expect(app.page.locator("#load-images")).toHaveText("Load remote images");
});

test("C5 an approved image redirect is not followed", async ({ app }) => {
  const destinations = [];
  app.page.on("request", (request) => destinations.push(request.url()));
  await app.start();
  const redirect = new URL("/redirect-image", app.page.url()).href;
  const destination = new URL("/redirect-destination.png", redirect).href;
  await app.editor.fill(`![Redirected image](${redirect})`);
  await expect(app.preview).toContainText("[Image: Redirected image]");
  await app.click("load-images");
  await expect(app.preview).toContainText("[Remote image unavailable: Redirected image]");
  expect(destinations).toContain(redirect);
  expect(destinations).not.toContain(destination);
});

test("C5 a transient remote image failure can be retried without requesting successful images again", async ({ app }) => {
  let attempts = 0;
  await app.page.route("https://placehold.co/retry.png", (route) => {
    attempts++;
    const headers = { "Access-Control-Allow-Origin": "*" };
    return attempts === 1 ? route.fulfill({ status: 503, headers }) :
      route.fulfill({ contentType: "image/png", headers, body: Buffer.from(pixel, "base64") });
  });
  await app.start();
  await app.editor.fill("![Retry](https://placehold.co/retry.png)\n\n![Loaded](https://placehold.co/loaded.png)");
  await app.click("load-images");
  await expect(app.preview).toContainText("[Remote image unavailable: Retry]");
  await expect(app.preview.getByAltText("Loaded")).toBeVisible();
  await app.click("retry-images");
  await expect(app.preview.getByAltText("Retry")).toBeVisible();
  expect(attempts).toBe(2);
  expect(app.external.map(({ url }) => url)).toEqual(["https://placehold.co/loaded.png"]);
});

test("C5 a response that passes header checks but fails decoding can be retried", async ({ app }) => {
  await app.start();
  const url = "https://placehold.co/decode.png";
  const noPixels = Buffer.from("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000049454e44ae426082", "hex");
  let requests = 0;
  await app.context.route(url, (route) => route.fulfill({
    contentType: "image/png",
    headers: { "Access-Control-Allow-Origin": "*" },
    body: ++requests === 1 ? noPixels : Buffer.from(pixel, "base64"),
  }));
  await app.editor.fill(`![Decode sample](${url})`);
  await app.click("load-images");
  await expect(app.preview).toContainText("[Remote image unavailable: Decode sample]");
  await app.click("retry-images");
  await expect(app.preview.getByAltText("Decode sample")).toBeVisible();
  expect(requests).toBe(2);
});

test("C5 remote image retries bypass a cached failed response", async ({ app }) => {
  await app.start();
  let attempts = 0;
  await app.page.route("https://placehold.co/retry-cache.png", (route) => {
    attempts++;
    return attempts === 1
      ? route.fulfill({ status: 503, headers: { "Access-Control-Allow-Origin": "*" } })
      : route.fulfill({ contentType: "image/png", headers: { "Access-Control-Allow-Origin": "*" }, body: Buffer.from(pixel, "base64") });
  });
  await app.page.evaluate(() => {
    const original = window.fetch;
    window.fetch = (input, options) => {
      if (String(input).includes("retry-cache.png")) window.retryFetchCacheMode = options?.cache;
      return original(input, options);
    };
  });
  await app.editor.fill("![Retry](https://placehold.co/retry-cache.png)");
  await app.click("load-images");
  await expect(app.preview).toContainText("[Remote image unavailable: Retry]");
  await app.click("retry-images");
  await expect(app.preview.getByAltText("Retry")).toBeVisible();
  expect(attempts).toBe(2);
  expect(await app.page.evaluate(() => window.retryFetchCacheMode)).toBe("no-store");
});

test("C5 the image budget is assigned in document order and freed on removal", async ({ app }) => {
  await app.start();
  await app.page.evaluate(() => { PreviewRaster.maxPixels = 1; PreviewRaster.maxTotalPixels = 1; });
  const first = "![First](https://placehold.co/first.png)";
  const second = "![Second](https://placehold.co/second.png)";
  await app.editor.fill(`${first}\n\n${second}`);
  await app.click("load-images");
  await expect(app.preview.getByAltText("First")).toBeVisible();
  await expect(app.preview).toContainText("[Remote image unavailable: Second]");
  await app.editor.fill(second);
  await expect(app.preview.getByAltText("Second")).toBeVisible();
  expect(app.external).toHaveLength(2);
});

test("C5 a failed decode releases its pixel budget for following images", async ({ app }) => {
  await app.start();
  await app.page.evaluate(() => {
    PreviewRaster.maxPixels = 1;
    PreviewRaster.maxTotalPixels = 3;
    const decode = decodePreviewImage;
    window.decodeFailed = false;
    decodePreviewImage = async (image) => {
      if (image.alt === "Broken" && !window.decodeFailed) {
        window.decodeFailed = true;
        throw new Error("Decode failure for budget test.");
      }
      return decode(image);
    };
  });
  const markdown = ["Broken", "Second", "Third", "Fourth"]
    .map((name) => `![${name}](https://placehold.co/${name.toLowerCase()}.png)`).join("\n\n");
  await app.editor.fill(markdown);
  await app.click("load-images");
  await expect(app.preview).toContainText("[Remote image unavailable: Broken]");
  await expect(app.preview.getByAltText("Second")).toBeVisible();
  await expect(app.preview.getByAltText("Third")).toBeVisible();
  await expect(app.preview.getByAltText("Fourth")).toBeVisible();
});

test("C5 remote images over the pixel budget are not decoded", async ({ app }) => {
  await app.start();
  await app.page.evaluate(() => {
    PreviewRaster.maxPixels = 1;
    PreviewRaster.maxTotalPixels = 3;
    const decode = decodePreviewImage;
    window.decodeCount = 0;
    decodePreviewImage = async (image) => {
      window.decodeCount++;
      return decode(image);
    };
  });
  const markdown = Array.from({ length: 5 }, (_, i) =>
    `![Image ${i}](https://placehold.co/budget-${i}.png)`).join("\n\n");
  await app.editor.fill(markdown);
  await app.click("load-images");
  await expect(app.preview.getByRole("img")).toHaveCount(3);
  await expect.poll(() => app.page.evaluate(() => imageView?.pending)).toBe(0);
  expect(await app.page.evaluate(() => window.decodeCount)).toBe(3);
  expect(await app.page.evaluate(() => imageView.urls.length)).toBe(3);
});

test("C5 repeated placements of one URL each count toward the pixel budget", async ({ app }) => {
  await app.start();
  await app.page.evaluate(() => {
    PreviewRaster.maxPixels = 1;
    PreviewRaster.maxTotalPixels = 3;
  });
  const repeated = Array.from({ length: 4 }, () =>
    "![Repeated](https://placehold.co/repeated.png)").join("\n\n");
  await app.editor.fill(repeated);
  await app.click("load-images");
  await expect(app.preview.getByRole("img")).toHaveCount(0);
  await expect(app.preview).toContainText("[Remote image unavailable: Repeated]");
  expect(app.external.map(({ url }) => url)).toEqual(["https://placehold.co/repeated.png"]);
});

test("C5 editing removes queued URLs before they can be requested", async ({ app }) => {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  const requested = [];
  await app.page.route("https://placehold.co/queue-*.png", async (route) => {
    requested.push(route.request().url());
    await held;
    await route.fulfill({ contentType: "image/png", headers: { "Access-Control-Allow-Origin": "*" },
      body: Buffer.from(pixel, "base64") });
  });
  try {
    await app.start();
    const urls = Array.from({ length: 5 }, (_, i) => `https://placehold.co/queue-${i}.png`);
    const sources = urls.map((url, i) => `![Queued ${i}](${url})`);
    await app.editor.fill(sources.join("\n\n"));
    await app.click("load-images");
    await expect.poll(() => requested.length).toBe(4);
    await app.editor.fill(`${sources.slice(0, 4).join("\n\n")}\n\nRemoved the fifth image.`);
    release();
    await expect(app.preview).toContainText("Removed the fifth image.");
    await expect(app.preview.getByRole("img")).toHaveCount(4);
    expect(requested).not.toContain(urls[4]);
  } finally {
    release();
  }
});

test("C5 blocking images removes them before the preview worker responds", async ({ app }) => {
  await app.start();
  await app.editor.fill("![Remote](https://placehold.co/blocked.png)");
  await app.click("load-images");
  await expect(app.preview.getByAltText("Remote")).toBeVisible();
  await app.page.evaluate(() => { previewWorker.postMessage = () => {}; });
  await app.click("load-images");
  await app.page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await expect(app.preview.getByAltText("Remote")).toHaveCount(0);
  await expect(app.page.locator("#print-warning")).toContainText("image settings");
});

test("C5 slow images do not queue ahead of every other image and toolbar printing waits", async ({ app }) => {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await app.page.route("https://placehold.co/slow.png", async (route) => {
    await held;
    await route.fulfill({ contentType: "image/png", headers: { "Access-Control-Allow-Origin": "*" },
      body: Buffer.from(pixel, "base64") });
  });
  try {
    await app.start();
    await app.page.evaluate(() => {
      window.print = () => { window.printedImages = Array.from(preview.querySelectorAll("img"), (image) => image.alt); };
    });
    await app.editor.fill("![Slow](https://placehold.co/slow.png)\n\n![Fast](https://placehold.co/fast.png)");
    await expect(app.preview).toContainText("[Image: Slow]");
    await app.click("load-images");
    await expect(app.preview.getByAltText("Fast")).toBeVisible();
    await app.page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
    await expect(app.page.locator("#print-warning")).toContainText("still loading");
    await app.page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
    await app.click("print");
    await expect(app.page.locator("#file-notice")).toContainText("Waiting for preview images");
    expect(await app.page.evaluate(() => window.printedImages)).toBeUndefined();
    release();
    await expect.poll(() => app.page.evaluate(() => window.printedImages)).toEqual(["Slow", "Fast"]);
  } finally {
    release();
  }
});

test("F2 printing a new preview waits for embedded images to decode", async ({ app }) => {
  await app.start();
  await app.page.evaluate((data) => {
    const decode = HTMLImageElement.prototype.decode;
    HTMLImageElement.prototype.decode = async function () {
      await new Promise((resolve) => { window.releaseEmbedded = resolve; });
      await decode.call(this);
    };
    window.print = () => { window.printedImage = preview.querySelector("img").naturalWidth; };
    editor.value = `![Embedded](data:image/png;base64,${data})`;
    editor.dispatchEvent(new Event("input"));
  }, pixel);
  await app.click("print");
  await expect(app.page.locator("#file-notice")).toContainText("Waiting for preview images");
  expect(await app.page.evaluate(() => window.printedImage)).toBeUndefined();
  await app.page.evaluate(() => window.releaseEmbedded());
  await expect.poll(() => app.page.evaluate(() => window.printedImage)).toBe(1);
});

test("C5 embedded images over the pixel budget are not attached to the preview", async ({ app }) => {
  const image = Buffer.from(pixel, "base64");
  image.writeUInt32BE(2048, 16);
  image.writeUInt32BE(2048, 20);
  await app.start();
  await app.editor.fill(`![Large raster](data:image/png;base64,${image.toString("base64")})`);
  const placeholder = app.preview.getByText("[Image: Large raster]", { exact: true });
  await expect(placeholder).toHaveAttribute("title", /pixel limit/);
  await expect(app.preview.getByRole("img")).toHaveCount(0);
});

test("C5 the raster checks preserve supported still images", async ({ app }) => {
  await app.start();
  const images = await app.page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 3;
    canvas.height = 2;
    return ["image/png", "image/jpeg", "image/webp"].flatMap((type) => {
      const source = canvas.toDataURL(type);
      return source.startsWith(`data:${type};`) ? [[type, source]] : [];
    });
  });
  images.push(["image/gif", "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"]);
  await app.editor.fill(images.map(([type, source]) => `![${type}](${source})`).join("\n\n"));
  for (const [type] of images) {
    await expect.poll(() => app.preview.getByAltText(type).evaluate((image) => image.naturalWidth))
      .toBe(type === "image/gif" ? 1 : 3);
  }
});

test("C6 Copy uses unformatted source for supported, plain and unknown languages", async ({ app }) => {
  await app.start();
  await clipboard(app);
  await app.editor.fill("```js\nlet hello = '<>&';\n```\n\n```\nplain\n```\n\n```unknown-xyz\nunknown\n```");
  const buttons = app.preview.getByRole("button", { name: "Copy code" });
  await expect(buttons).toHaveCount(3);
  const expected = ["let hello = '<>&';", "plain", "unknown"];
  for (const [index, code] of expected.entries()) {
    await buttons.nth(index).click();
    await expect.poll(() => app.page.evaluate(() => window.copiedText)).toBe(code);
  }
  await app.page.evaluate(() => { window.denyClipboard = true; });
  await buttons.first().click();
  await expect(app.preview.locator(".code-copy-status").first()).toContainText("Copy failed");
});

test("E1 outline nests, pins, anchors duplicates, updates and reports no headings", async ({ app }) => {
  await app.start();
  await app.editor.fill("# Parent\n\n## Child\n\n## Child\n\n<h2 id=\"explicit\">Other</h2>");
  await app.click("toc-toggle");
  const panel = app.page.locator("#toc-panel");
  await expect(panel.locator("ul ul a")).toHaveCount(3);
  const children = panel.getByRole("link", { name: "Child", exact: true });
  await expect(children.nth(1)).toHaveAttribute("href", "#heading-child-2");
  await expect(panel.getByRole("link", { name: "Other" })).toHaveAttribute("href", "#user-content-explicit");
  await panel.getByRole("checkbox", { name: "Keep visible" }).check();
  await children.nth(1).click();
  await expect(app.page).toHaveURL(/#heading-child-2$/);
  await expect(panel).toBeVisible();
  await expect(panel).toHaveCSS("position", "static");
  await app.editor.fill("no headings now");
  await expect(panel).toContainText("No headings in this document.");
  await panel.getByRole("checkbox").uncheck();
  await panel.getByRole("checkbox").press("Escape");
  await expect(panel).toBeHidden();
  await app.editor.fill("# New");
  await app.click("toc-toggle");
  await panel.getByRole("link", { name: "New" }).click();
  await expect(panel).toBeHidden();
  await app.click("toc-toggle");
  await app.editor.click();
  await expect(panel).toBeHidden();
});

test("E2 preview fills the window when the editor is hidden and restores on reload", async ({ app }) => {
  await app.start();
  await app.click("toggle-editor");
  await expect(app.editor).toBeHidden();
  await expect(app.page.locator("#splitter")).toBeHidden();
  const sizes = await app.page.evaluate(() => ["preview", "main"].map((id) =>
    document.getElementById(id).getBoundingClientRect().width));
  expect(sizes[0]).toBeCloseTo(sizes[1], 0);
  await app.page.reload();
  await expect(app.editor).toBeHidden();
  await app.click("toggle-editor");
  await expect(app.editor).toBeVisible();
});

test("E5 synchronized scrolling follows Markdown sections in both directions and persists", async ({ app }) => {
  await app.page.setViewportSize({ width: 1100, height: 720 });
  await app.start();
  const lines = (label, count) => Array.from({ length: count }, (_, index) =>
    `${label} paragraph line ${index + 1}.`).join("\n");
  await app.editor.fill([
    "# First",
    lines("First", 28),
    "```markdown",
    "# Not a section",
    "```",
    "<!--\n## Not rendered\n-->",
    `<details>\n<summary>Extra content</summary>\n\n${lines("Extra", 16).replaceAll("\n", "\n\n")}\n\n</details>`,
    "## Second",
    lines("Second", 34),
    "<h2>\nHTML heading\n</h2>",
    "Third\n-----",
    lines("Third", 30).replaceAll("\n", "\n\n"),
  ].join("\n\n"));
  await expect(app.preview.getByRole("heading", { name: "Third" })).toBeVisible();
  const sync = app.page.locator("#sync-scroll");
  await expect(sync).toHaveAttribute("aria-pressed", "false");
  await sync.click();
  await expect(sync).toHaveAttribute("aria-pressed", "true");

  await app.preview.getByText("Extra content", { exact: true }).click();
  await expect(app.preview.getByText("Extra paragraph line 16.", { exact: true })).toBeVisible();
  await app.page.evaluate(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const offset = editor.value.indexOf("## Second");
    const range = document.createRange();
    range.setStart(editorHighlights.firstChild, offset);
    range.setEnd(editorHighlights.firstChild, offset + 1);
    const headingTop = range.getBoundingClientRect().top - editor.getBoundingClientRect().top + editor.scrollTop;
    editor.scrollTop = Math.max(0, headingTop - 16);
  });
  const secondTop = () => app.page.evaluate(() => {
    const heading = [...preview.querySelectorAll("h2")].find((item) => item.textContent === "Second");
    return heading.getBoundingClientRect().top - preview.getBoundingClientRect().top;
  });
  await expect.poll(secondTop).toBeGreaterThan(-20);
  await expect.poll(secondTop).toBeLessThan(100);

  const sourceTop = () => app.page.evaluate(() => {
    const offset = editor.value.indexOf("Third\n-----");
    const range = document.createRange();
    range.setStart(editorHighlights.firstChild, offset);
    range.setEnd(editorHighlights.firstChild, offset + 1);
    return range.getBoundingClientRect().top - editor.getBoundingClientRect().top;
  });
  expect(await sourceTop()).toBeGreaterThan(100);
  await app.click("toc-toggle");
  await app.page.locator("#toc-list").getByRole("link", { name: "Third", exact: true }).click();
  await expect(app.page).toHaveURL(/#heading-third$/);
  await expect(app.page.locator("#toc-panel")).toBeHidden();
  await expect.poll(sourceTop).toBeGreaterThan(-20);
  await expect.poll(sourceTop).toBeLessThan(100);

  await app.page.reload();
  await expect(sync).toHaveAttribute("aria-pressed", "true");
  await expect(app.editor).toHaveValue(/Third/);
  await expect(app.preview.getByRole("heading", { name: "Third" })).toBeVisible();
  await sync.click();
  await expect(sync).toHaveAttribute("aria-pressed", "false");
  const scrollPositions = await app.page.evaluate(async () => {
    const before = { source: editor.scrollTop, preview: preview.scrollTop };
    editor.scrollTop = before.source === 0 ? editor.scrollHeight : 0;
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return { before, after: { source: editor.scrollTop, preview: preview.scrollTop } };
  });
  expect(scrollPositions.after.source).not.toBe(scrollPositions.before.source);
  expect(scrollPositions.after.preview).toBe(scrollPositions.before.preview);
});

test("E3 pointer and keyboard resizing clamp, reset, reorient and persist", async ({ app }) => {
  await app.page.setViewportSize({ width: 1100, height: 800 });
  await app.start();
  const splitter = app.page.locator("#splitter");
  await expect(splitter).toHaveAttribute("aria-orientation", "vertical");
  await splitter.press("Home");
  await expect(splitter).toHaveAttribute("aria-valuenow", "15");
  await splitter.press("End");
  await expect(splitter).toHaveAttribute("aria-valuenow", "85");
  await splitter.press("ArrowLeft");
  await expect(splitter).toHaveAttribute("aria-valuenow", "83");
  await splitter.press("Shift+ArrowLeft");
  await expect(splitter).toHaveAttribute("aria-valuenow", "73");
  await splitter.press("Enter");
  await expect(splitter).toHaveAttribute("aria-valuenow", "50");
  const box = await splitter.boundingBox();
  await app.page.mouse.move(box.x + box.width / 2, box.y + 100);
  await app.page.mouse.down();
  await app.page.mouse.move(10, box.y + 100, { steps: 3 });
  await app.page.mouse.up();
  await expect(splitter).toHaveAttribute("aria-valuenow", "15");
  await splitter.dblclick();
  await expect(splitter).toHaveAttribute("aria-valuenow", "50");
  await app.page.setViewportSize({ width: 700, height: 800 });
  await expect(splitter).toHaveAttribute("aria-orientation", "horizontal");
  await splitter.press("ArrowDown");
  await expect(splitter).toHaveAttribute("aria-valuenow", "52");
  await app.page.reload();
  await expect(splitter).toHaveAttribute("aria-valuenow", "52");
});

test("E4 narrow toolbar, Recent and Find stay reachable in their intended order", async ({ app }) => {
  for (const width of [320, 420]) {
    await app.page.setViewportSize({ width, height: 800 });
    await app.start();
    await app.click("recent-toggle");
    const menu = await app.page.locator("#recent-menu").boundingBox();
    expect(menu.x).toBeGreaterThanOrEqual(0);
    expect(menu.x + menu.width).toBeLessThanOrEqual(width + 1);
    await app.page.keyboard.press("Escape");
    await app.click("find-toggle");
    await app.page.locator("#splitter").press("Home");
    const geometry = await app.page.evaluate(() => ({
      width: document.documentElement.scrollWidth,
      editorHeight: document.querySelector("#editor").clientHeight,
      order: document.querySelector("#load-images").nextElementSibling.id,
    }));
    expect(geometry.width).toBeLessThanOrEqual(width);
    expect(geometry.editorHeight).toBeGreaterThanOrEqual(48);
    expect(geometry.order).toBe("toggle-editor");
  }
});

test("E4 preview-only mode stays readable below the toolbar on a short screen", async ({ app }) => {
  await app.page.setViewportSize({ width: 320, height: 240 });
  await app.start();
  await app.editor.fill("# Short screen");
  await app.click("toggle-editor");
  const heading = app.preview.getByRole("heading", { name: "Short screen" });
  await heading.scrollIntoViewIfNeeded();
  await expect(heading).toBeInViewport();
  expect(await app.preview.evaluate((element) => element.clientHeight)).toBeGreaterThanOrEqual(160);
});

test("F1 appearance modes and every palette apply and persist", async ({ app }) => {
  await app.start();
  const root = app.page.locator("html");
  for (const mode of ["light", "dark"]) {
    await app.click("toggle-mode");
    await expect(root).toHaveAttribute("data-theme", mode);
    await expect(root).toHaveCSS("color-scheme", mode);
    for (const palette of ["classic", "ocean", "forest", "sunset", "lavender"]) {
      await app.page.locator("#color-theme").selectOption(palette);
      await expect(root).toHaveAttribute("data-palette", palette);
    }
  }
  await app.click("toggle-mode");
  for (const colorScheme of ["dark", "light"]) {
    await app.page.emulateMedia({ colorScheme });
    await expect(root).toHaveAttribute("data-theme", "auto");
    await expect(root).toHaveCSS("color-scheme", colorScheme);
  }
  await app.page.reload();
  await expect(root).toHaveAttribute("data-theme", "auto");
  await expect(app.page.locator("#color-theme")).toHaveValue("lavender");
});

test("F2 print flushes unsaved content, applies print styles and omits controls", async ({ app, browserName }) => {
  await app.start();
  await app.editor.fill(sample);
  await expect(app.preview.locator("table")).toBeVisible();
  await app.click("toc-toggle");
  await app.page.locator("#toc-pin").check();
  await app.page.locator("#color-theme").selectOption("ocean");
  await app.click("toggle-mode");
  await app.page.evaluate(() => {
    window.print = () => {
      window.printCalled = true;
      window.dispatchEvent(new Event("beforeprint"));
    };
  });
  const text = `${sample.replace(/\r\n/g, "\n")}\n\n## Unsaved print heading`;
  await app.editor.fill(text);
  await app.click("print");
  await expect.poll(() => app.page.evaluate(() => window.printCalled)).toBe(true);
  await expect(app.preview.getByRole("heading", { name: "Unsaved print heading" })).toBeVisible();
  await app.page.emulateMedia({ media: "print" });
  for (const selector of ["header", "#editor-pane", "#toc-panel", ".code-actions"]) {
    await expect(app.page.locator(selector).first()).toBeHidden();
  }
  await expect(app.preview).toHaveCSS("background-color", "rgb(255, 255, 255)");
  const table = app.preview.locator("table");
  await expect(table).toHaveCSS("overflow-wrap", "anywhere");
  await expect(table).toHaveCSS("table-layout", "fixed");
  const widths = await table.locator("col").evaluateAll((cols) => cols.map((col) => parseFloat(col.style.width)));
  expect(widths.length).toBeGreaterThan(1);
  expect(widths.reduce((sum, width) => sum + width, 0)).toBeCloseTo(100);
  await expect(app.preview.locator("tr").first()).toHaveCSS("break-inside", "avoid");
  if (browserName === "chromium") expect((await app.page.pdf()).subarray(0, 5).toString()).toBe("%PDF-");
  await app.page.emulateMedia({ media: "screen" });
  await expect(app.editor).toHaveValue(text);
  await expect(app.page.locator("#file-name.dirty")).toBeVisible();
  await expect(app.page.locator("#color-theme")).toHaveValue("ocean");
});
