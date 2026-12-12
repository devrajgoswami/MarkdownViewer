const DOCUMENT_KEY = "markdown-viewer:document";
const DRAFT_PREFIX = `${DOCUMENT_KEY}:`;
const DRAFT_GENERATION_KEY = "markdown-viewer:recovery-generation";
const DRAFT_ACTIVE_KEY = "markdown-viewer:active-recovery-draft";
const DRAFT_SESSION_KEY = "markdown-viewer:recovered-snapshot";
const DRAFT_REMOVED_PREFIX = "markdown-viewer:removed-draft:";
const DRAFT_LATEST_KEY = "markdown-viewer:latest-recovery-draft";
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
const DEFAULT_FORMAT = { bom: false, newline: "\n" };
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
const replaceNotice = document.getElementById("replace-notice");
const HIGHLIGHT_PAGE_SIZE = 2000;
const SEARCH_TEXT_LIMIT = 2_000_000;
const REPLACEMENT_SIZE_LIMIT = 4_000_000;
const PREVIEW_TEXT_LIMIT = 500_000;
const FILE_SIZE_LIMIT = 20 * 1024 * 1024;
const viewerIds = new Set(Array.from(document.querySelectorAll("[id]"), (element) => element.id));
const codeActionsTemplate = document.getElementById("code-actions-template");
const fileInput = document.getElementById("file-input");
const fileNameLabel = document.getElementById("file-name");
const toggleEditorButton = document.getElementById("toggle-editor");
const syncScrollButton = document.getElementById("sync-scroll");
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
const loadImagesButton = document.getElementById("load-images");
const retryImagesButton = document.getElementById("retry-images");
const fileNotice = document.getElementById("file-notice");
const recoveryNotice = document.getElementById("recovery-notice");
const downloadConfirmation = document.getElementById("download-confirmation");
const downloadDetails = document.getElementById("download-details");
const draftList = document.getElementById("draft-list");

const supportsFsAccess = typeof window.showOpenFilePicker === "function" && typeof window.showSaveFilePicker === "function";

let fileHandle = null;
let fileName = null;
let dirty = false;
let documentId = 0;
let revision = 0;
let openRequest = 0;
let fallbackOpen;
let saving = false;
let pendingDownload;
let fileFormat = DEFAULT_FORMAT;
let diskBaseline = null;
let seenImages = new Set();
let approvedImages = new Set();
let imageJob;
let imageView;
let scrollSyncEnabled = false;
let scrollSyncStops;
let expectedSyncedScroll;
let renderTimer;
let previewWorker;
let previewWorkerSource;
let highlightRetryAt = Infinity;
let sanitizerLoading;
let previewJob;
let renderedSource;
let recoveryTimer;
let pendingRecoveryGeneration;
let draftKey;
const disclosureDefaults = new WeakMap();
const pendingOpenControllers = new Set();
const recoveryChannel = typeof BroadcastChannel === "function" ? new BroadcastChannel("markdown-viewer:recovery") : null;
let recoveryStateGeneration = null;
let clearingDrafts = false;

const previewTags = ("a abbr b blockquote br caption code dd del details div dl dt em h1 h2 h3 h4 h5 h6 hr i img input kbd li mark ol p pre s samp small span strong sub summary sup table tbody td th thead tr ul var").split(" ");

function getPreviewSanitizer() {
  if (window.DOMPurify?.isSupported) return Promise.resolve(window.DOMPurify);
  if (!sanitizerLoading) {
    const { href, integrity } = document.getElementById("sanitizer-script");
    if (!href || !integrity) return Promise.reject(new Error("Missing preview sanitizer integrity information."));
    sanitizerLoading = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      const done = (error) => {
        clearTimeout(timer);
        script.remove();
        if (error) reject(error);
        else resolve(window.DOMPurify);
      };
      const timer = setTimeout(() => done(new Error("Loading the preview sanitizer timed out.")), 4500);
      script.crossOrigin = "anonymous";
      script.integrity = integrity;
      script.src = href;
      script.onload = () => done(window.DOMPurify?.isSupported ? null : new Error("Unsupported preview sanitizer."));
      script.onerror = () => done(new Error("Could not load preview sanitizer."));
      document.head.append(script);
    }).finally(() => { sanitizerLoading = undefined; });
  }
  return sanitizerLoading;
}

function previewWorkerMain() {
  let fences;
  let marker;
  self.marked.use({
    gfm: true,
    extensions: [{
      name: "code",
      renderer({ codeBlockStyle, lang, text }) {
        if (codeBlockStyle === "indented") return false;
        const language = lang?.match(/^\S+/)?.[0];
        const highlighted = text.length <= 20_000 && language && self.hljs?.getLanguage(language)
          ? self.hljs.highlight(text, { language }).value : "";
        const index = fences.push({ text, highlighted, language }) - 1;
        return `<div class="${marker}-${index}"></div>\n`;
      },
    }],
  });
  self.onmessage = ({ data }) => {
    try {
      fences = [];
      marker = data.marker;
      const html = self.marked.parse(data.source);
      const htmlTags = (value) => value.match(/</g)?.length ?? 0;
      if (html.length + fences.reduce((total, fence) => total + fence.highlighted.length, 0) > 1_000_000 ||
          fences.length > 1000 || fences.reduce((total, fence) => total + htmlTags(fence.highlighted), htmlTags(html)) > 20_000) {
        throw new Error("The generated preview is too large.");
      }
      self.postMessage({ html, fences });
    } catch (error) {
      self.postMessage({ error: error.message });
    }
  };
}

async function loadPreviewDependency(id, timeout) {
  const { href, integrity } = document.getElementById(id);
  if (!integrity) throw new Error("Missing preview dependency integrity hash.");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(href, { integrity, credentials: "omit", signal: controller.signal });
    if (!response.ok) throw new Error(`Could not load preview dependency (${response.status}).`);
    return await response.text();
  } finally {
    clearTimeout(timer);
  }
}

function getPreviewWorkerSource() {
  if (!previewWorkerSource) {
    previewWorkerSource = Promise.all([
      loadPreviewDependency("marked-script", 4500),
      loadPreviewDependency("highlight-script", 2500).then((script) => {
        highlightRetryAt = Infinity;
        return script;
      }, (error) => {
        console.warn("Syntax highlighting unavailable; retrying on a future render.", error);
        highlightRetryAt = performance.now() + 3000;
        return "";
      }),
    ]).then((scripts) => [...scripts, `(${previewWorkerMain.toString()})()`].join("\n;\n"))
      .catch((error) => {
        previewWorkerSource = undefined;
        throw error;
      });
  }
  return previewWorkerSource;
}

function enhanceCodeBlock(container, { text, highlighted, language }, sanitizer) {
  const pre = document.createElement("pre");
  const code = document.createElement("code");
  if (language && /^[\w+#.-]+$/.test(language)) code.className = `language-${language}`;
  if (highlighted) {
    code.append(sanitizer.sanitize(highlighted, {
      ALLOWED_TAGS: ["span"],
      ALLOWED_ATTR: ["class"],
      RETURN_DOM_FRAGMENT: true,
    }));
  } else {
    code.textContent = text;
  }
  container.className = "fenced-code";
  container.replaceChildren(pre);
  pre.append(code);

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
  container.prepend(actions);
}

function stopPreviewJob() {
  if (!previewJob) return;
  previewWorker?.terminate();
  previewWorker = undefined;
  previewJob.finish(false);
}

async function render() {
  clearTimeout(renderTimer);
  const source = editor.value;
  if (previewJob?.source === source) return previewJob.promise;
  stopPreviewJob();
  if (performance.now() >= highlightRetryAt) {
    previewWorker?.terminate();
    previewWorker = undefined;
    previewWorkerSource = undefined;
    highlightRetryAt = Infinity;
  }
  if (source.length > PREVIEW_TEXT_LIMIT) {
    showPreviewMessage("This document is too large to preview. You can still edit and save it.");
    return false;
  }
  let finish;
  const promise = new Promise((resolve) => { finish = resolve; });
  const job = {
    source, promise,
    finish(result) {
      clearTimeout(job.timeout);
      previewJob = undefined;
      finish(result);
    },
  };
  previewJob = job;
  const fail = (error, message = "Markdown could not be rendered.") => {
    if (previewJob !== job) return;
    console.warn("Could not render the Markdown preview.", error);
    showPreviewMessage(`Preview unavailable: ${message} You can still edit and save.`);
    if (previewWorker) stopPreviewJob();
    else job.finish(false);
  };
  job.timeout = setTimeout(() => fail("Preview timed out.", "Rendering timed out."), 6000);
  try {
    const [sanitizer, workerSource] = await Promise.all([
      getPreviewSanitizer(), previewWorker ? null : getPreviewWorkerSource(),
    ]);
    if (previewJob !== job) return promise;
    if (!previewWorker) {
      const url = URL.createObjectURL(new Blob([workerSource], { type: "text/javascript" }));
      try { previewWorker = new Worker(url); } finally { URL.revokeObjectURL(url); }
    }
    const marker = `viewer-${Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(16)).join("-")}`;
    previewWorker.onerror = (error) => fail(error);
    previewWorker.onmessage = async ({ data }) => {
      if (previewJob !== job) return;
      if (data.error) return fail(data.error, data.error);
      try {
        if (editor.value !== source) {
          job.finish(false);
          return;
        }
        await applyPreview(data, marker, sanitizer, () => previewJob === job);
        if (previewJob !== job) return;
        renderedSource = source;
        invalidateScrollSyncStops();
        syncScrollPosition(editor, preview);
        job.finish(true);
      } catch (error) {
        fail(error);
      }
    };
    previewWorker.postMessage({ source, marker });
  } catch (error) {
    fail(error);
  }
  return promise;
}

function imageUrl(source) {
  try {
    const url = new URL(source);
    if (["https:", "http:"].includes(url.protocol) && !url.username && !url.password) return url.href;
  } catch {
    // Relative and malformed URLs are not eligible for remote image permission.
  }
  return null;
}

async function forPreviewItems(items, visit, current) {
  let deadline = performance.now() + 8;
  for (const item of items) {
    visit(item);
    if (performance.now() >= deadline) {
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (!current()) return false;
      deadline = performance.now() + 8;
    }
  }
  return current();
}

function restoreDisclosures(content) {
  const states = new Map();
  const signature = (details) => {
    const copy = details.cloneNode(true);
    copy.removeAttribute("open");
    for (const nested of copy.querySelectorAll("details")) nested.removeAttribute("open");
    for (const generated of copy.querySelectorAll(".code-actions")) generated.remove();
    for (const generated of [copy, ...copy.querySelectorAll("[id], [tabindex]")]) {
      generated.removeAttribute("id");
      generated.removeAttribute("tabindex");
    }
    return `${copy.querySelector(":scope > summary")?.textContent ?? ""}\0${copy.innerHTML}`;
  };
  for (const details of preview.querySelectorAll("details")) {
    const key = signature(details);
    if (!states.has(key)) states.set(key, []);
    states.get(key).push({ authored: disclosureDefaults.get(details), open: details.open });
  }
  for (const matches of states.values()) matches.reverse();
  for (const details of content.querySelectorAll("details")) {
    const key = signature(details);
    const previous = states.get(key)?.pop();
    const authored = details.open;
    disclosureDefaults.set(details, authored);
    if (previous?.authored === authored) details.open = previous.open;
  }
}

function normalizeSectionTitle(title) {
  return title.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/<[^>]*>/g, "")
    .replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
    .replace(/[*_~`]/g, "").replace(/\\(.)/g, "$1")
    .replace(/\s+/g, " ").trim().toLowerCase();
}

function sourceHeadings(source) {
  const lines = source.split("\n");
  const headings = [];
  const headingLines = new Set();
  let offset = 0;
  let fenceCharacter;
  let fenceLength = 0;
  const add = (title, position, linePosition = position) => {
    headings.push({ title: normalizeSectionTitle(title), position });
    headingLines.add(linePosition);
  };
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const quote = /^(?: {0,3}> ?)+/.exec(line)?.[0] ?? "";
    const text = line.slice(quote.length);
    const fenceMatch = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(text);
    const fence = fenceMatch?.[1];
    if (fenceCharacter) {
      if (fence?.[0] === fenceCharacter && fence.length >= fenceLength && !fenceMatch[2].trim()) {
        fenceCharacter = undefined;
        fenceLength = 0;
      }
      offset += line.length + 1;
      continue;
    }
    if (fence) {
      fenceCharacter = fence[0];
      fenceLength = fence.length;
      offset += line.length + 1;
      continue;
    }
    const htmlHeading = /<h[1-6]\b[^>]*>(.*?)<\/h[1-6]\s*>/i.exec(text);
    if (htmlHeading) {
      add(htmlHeading[1], offset + quote.length + htmlHeading.index, offset);
    } else {
      const atx = /^ {0,3}(#{1,6})(?:[ \t]+(.*)|[ \t]*)$/.exec(text);
      if (atx) {
        const title = (atx[2] ?? "").replace(/[ \t]+#+[ \t]*$/, "").trim();
        const titleStart = atx[2] ? text.indexOf(atx[2], atx.index + atx[1].length) : atx.index + atx[1].length;
        add(title, offset + quote.length + Math.max(titleStart, 0), offset);
      } else if (/^ {0,3}(?:=+|-+)\s*$/.test(text) && index > 0) {
        const previous = lines[index - 1];
        const previousTitle = previous.replace(/^(?: {0,3}> ?)+/, "").trim();
        const previousOffset = offset - previous.length - 1;
        if (previousTitle && !headingLines.has(previousOffset)) {
          add(previousTitle, previousOffset + previous.indexOf(previousTitle), previousOffset);
        }
      }
    }
    offset += line.length + 1;
  }
  return headings;
}

function maxScroll(element) {
  return Math.max(0, element.scrollHeight - element.clientHeight);
}

function invalidateScrollSyncStops() {
  scrollSyncStops = undefined;
}

function measureScrollSyncStops(sourceMax, previewMax) {
  ensureEditorMirror();
  syncHighlights();
  const headingsByTitle = new Map();
  for (const [index, element] of Array.from(preview.querySelectorAll("h1, h2, h3, h4, h5, h6")).entries()) {
    if (!element.getClientRects().length) continue;
    const title = normalizeSectionTitle(element.textContent);
    if (!headingsByTitle.has(title)) headingsByTitle.set(title, []);
    headingsByTitle.get(title).push({ index, element });
  }
  for (const headings of headingsByTitle.values()) headings.reverse();
  const stops = [{ source: 0, preview: 0 }];
  const text = editorHighlights.firstChild;
  const sourceOrigin = editorHighlights.getBoundingClientRect().top - editorHighlights.scrollTop;
  const previewOrigin = preview.getBoundingClientRect().top - preview.scrollTop;
  const range = document.createRange();
  let next = 0;
  for (const heading of sourceHeadings(renderedSource)) {
    const matches = headingsByTitle.get(heading.title);
    while (matches?.length && matches.at(-1).index < next) matches.pop();
    const match = matches?.pop();
    if (!match || heading.position >= text.length) continue;
    next = match.index + 1;
    range.setStart(text, heading.position);
    range.setEnd(text, heading.position + 1);
    const sourcePosition = range.getBoundingClientRect().top - sourceOrigin;
    const previewPosition = match.element.getBoundingClientRect().top - previewOrigin;
    const previous = stops[stops.length - 1];
    if (sourcePosition > previous.source + 1 && previewPosition > previous.preview + 1 &&
        sourcePosition < sourceMax && previewPosition < previewMax) {
      stops.push({ source: sourcePosition, preview: previewPosition });
    }
  }
  stops.push({ source: sourceMax, preview: previewMax });
  return stops;
}

function mapScrollPosition(position, from, to) {
  for (let index = 1; index < scrollSyncStops.length; index++) {
    const start = scrollSyncStops[index - 1];
    const end = scrollSyncStops[index];
    if (position > end[from] && index < scrollSyncStops.length - 1) continue;
    const distance = end[from] - start[from];
    const progress = distance > 0 ? Math.min(1, Math.max(0, (position - start[from]) / distance)) : 0;
    return start[to] + (end[to] - start[to]) * progress;
  }
  return position;
}

function syncScrollPosition(source, target) {
  if (!scrollSyncEnabled || main.classList.contains("preview-only")) return;
  if (renderedSource !== editor.value) return;
  if (expectedSyncedScroll?.element === source && Math.abs(source.scrollTop - expectedSyncedScroll.position) < 1) {
    expectedSyncedScroll = undefined;
    return;
  }
  expectedSyncedScroll = undefined;
  const sourceMax = maxScroll(editor);
  const previewMax = maxScroll(preview);
  if (!sourceMax || !previewMax) return;
  if (scrollSyncStops?.at(-1).source !== sourceMax || scrollSyncStops?.at(-1).preview !== previewMax) {
    scrollSyncStops = measureScrollSyncStops(sourceMax, previewMax);
  }
  const from = source === editor ? "source" : "preview";
  const to = source === editor ? "preview" : "source";
  const position = mapScrollPosition(source.scrollTop, from, to);
  if (Math.abs(target.scrollTop - position) < 1) return;
  target.scrollTop = position;
  expectedSyncedScroll = { element: target, position: target.scrollTop };
}

async function applyPreview({ html, fences }, marker, sanitizer, current) {
  const template = document.createElement("template");
  template.innerHTML = html;
  const candidates = new Set();
  const pending = [];
  let omittedRemoteImages = 0;
  let embeddedPixels = 0;
  let embeddedCount = 0;
  if (!await forPreviewItems(template.content.querySelectorAll("[srcset]"), (element) => element.removeAttribute("srcset"), current)) return;
  if (!await forPreviewItems(template.content.querySelectorAll("[src]"), (element) => {
    if (element.localName !== "img") {
      element.removeAttribute("src");
      return;
    }
    const source = element.getAttribute("src");
    const remote = imageUrl(source);
    if (remote) candidates.add(remote);
    const embedded = /^data:(image\/[\w+-]+);base64,/i.exec(source);
    const placeholder = document.createElement("span");
    placeholder.textContent = element.alt ? `[Image: ${element.alt}]` : "[Image blocked]";
    if (embedded) {
      try {
        const type = embedded[1].toLowerCase();
        if (!PreviewRaster.mime.test(type)) throw new Error("Unsupported embedded raster format.");
        if (embeddedCount >= 20) throw new Error("Too many embedded images in this preview.");
        const bytes = Uint8Array.from(atob(source.slice(embedded[0].length)), (char) => char.charCodeAt(0));
        const pixels = PreviewRaster.pixels(bytes, type);
        if (embeddedPixels + pixels > PreviewRaster.maxTotalPixels) throw new Error("Embedded images exceed the total preview pixel limit.");
        embeddedPixels += pixels;
        embeddedCount++;
        element.setAttribute("referrerpolicy", "no-referrer");
        return;
      } catch (error) {
        placeholder.title = error.message;
      }
    } else if (approvedImages.has(remote) && pending.length < 20) {
      placeholder.className = `${marker}-image-${pending.length}`;
      pending.push({ url: remote, alt: element.alt, title: element.title });
    } else if (approvedImages.has(remote)) {
      placeholder.title = "Too many remote images in this preview.";
      omittedRemoteImages++;
    }
    element.replaceWith(placeholder);
  }, current)) return;
  const content = sanitizer.sanitize(template.content, {
    ALLOWED_TAGS: previewTags,
    ALLOWED_ATTR: ["align", "alt", "checked", "class", "colspan", "disabled", "href", "id", "open", "referrerpolicy", "rowspan", "src", "start", "title", "type"],
    ALLOW_ARIA_ATTR: false,
    ALLOW_DATA_ATTR: false,
    SANITIZE_NAMED_PROPS: true,
    RETURN_DOM_FRAGMENT: true,
  });
  const images = [];
  if (!await forPreviewItems(content.querySelectorAll("[class]"), (element) => {
    const className = element.getAttribute("class");
    element.removeAttribute("class");
    if (element.localName === "span" && className.startsWith(`${marker}-image-`)) {
      const image = pending[Number(className.slice(marker.length + 7))];
      if (image) images.push({ ...image, placeholder: element });
      return;
    }
    if (element.localName !== "div" || !className.startsWith(`${marker}-`)) return;
    const index = Number(className.slice(marker.length + 1));
    if (className === `${marker}-${index}` && fences[index]) enhanceCodeBlock(element, fences[index], sanitizer);
  }, current)) return;
  if (!await forPreviewItems(content.querySelectorAll("input"), (input) => {
    if (input.type !== "checkbox") input.remove();
    else input.disabled = true;
  }, current)) return;
  const entries = await buildToc(content, current);
  if (!current()) return;
  const anchors = new Set(Array.from(content.querySelectorAll("[id]"), (element) => element.id));
  if (!await forPreviewItems(content.querySelectorAll("a[href]"), (link) => {
    const href = link.getAttribute("href");
    if (href.startsWith("#")) {
      let fragment = href.slice(1);
      try { fragment = decodeURIComponent(fragment); } catch { /* Leave malformed escapes literal. */ }
      const target = [`user-content-${fragment}`, fragment, `heading-${fragment}`].find((id) => anchors.has(id));
      if (target) link.href = `#${encodeURIComponent(target)}`;
      else link.removeAttribute("href");
    } else {
      link.rel = "noreferrer";
    }
  }, current)) return;
  tocEmpty.hidden = entries.hasChildNodes();
  tocList.replaceChildren(entries);
  restoreDisclosures(content);
  clearImageView();
  preview.replaceChildren(content);
  seenImages = candidates;
  updateImageToggle();
  schedulePrintLayout();
  trackPreviewImages(images, omittedRemoteImages);
}

function clearImageView(block = false) {
  if (imageView) {
    if (block) {
      for (const { image, placeholder } of imageView.displayed) image.replaceWith(placeholder);
      invalidateScrollSyncStops();
    }
    for (const url of imageView.urls) URL.revokeObjectURL(url);
    imageView.cancel();
  }
  imageView = undefined;
  retryImagesButton.hidden = true;
}

function stopImageJob() {
  clearImageView(true);
  if (!imageJob) return;
  reconcileImageRequests(new Set());
  imageJob = undefined;
}

function reconcileImageRequests(wanted) {
  const job = imageJob;
  if (!job) return;
  for (const [url, entry] of job.cache) {
    if (wanted.has(url) || entry.result) continue;
    job.cache.delete(url);
    entry.controller?.abort();
    entry.resolve(null);
  }
  job.queue = job.queue.filter((entry) => job.cache.get(entry.url) === entry);
}

async function fetchRemoteRaster(url, signal) {
  const response = await fetch(url, { signal, mode: "cors", redirect: "error", credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store" });
  const type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (!response.ok || !PreviewRaster.mime.test(type ?? "") || !response.body) {
    await response.body?.cancel();
    throw new Error("The server did not return a supported raster image.");
  }
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        const blob = new Blob(chunks, { type });
        const pixels = PreviewRaster.pixels(new Uint8Array(await blob.arrayBuffer()), type);
        return { blob, pixels };
      }
      size += value.byteLength;
      if (size > 2 * 1024 * 1024) {
        await reader.cancel();
        throw new Error("The remote image exceeds 2 MiB.");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
}

function pumpImageRequests(job) {
  while (imageJob === job && !job.paused && job.active < 4 && job.queue.length) {
    const entry = job.queue.shift();
    job.active++;
    entry.controller = new AbortController();
    const timeout = setTimeout(() => entry.controller.abort(), 5000);
    fetchRemoteRaster(entry.url, entry.controller.signal).catch((error) => {
      if (job.cache.get(entry.url) !== entry) return null;
      console.warn("Could not load an approved remote image.", error);
      return { error };
    }).then((result) => {
      if (job.cache.get(entry.url) === entry) {
        entry.result = result;
        entry.resolve(result);
      }
    }).finally(() => {
      job.active--;
      clearTimeout(timeout);
      pumpImageRequests(job);
    });
  }
}

async function decodePreviewImage(image) {
  let timer;
  try {
    await Promise.race([
      image.decode(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("Image decoding timed out.")), 5000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function trackPreviewImages(images, omitted = 0) {
  const groups = new Map();
  const embedded = preview.querySelectorAll("img[src]");
  for (const image of images) {
    if (!groups.has(image.url)) groups.set(image.url, []);
    groups.get(image.url).push(image);
  }
  reconcileImageRequests(groups);
  if (!groups.size && !omitted && !embedded.length) return;

  if (groups.size && !imageJob) imageJob = { cache: new Map(), queue: [], active: 0, paused: false };
  const job = imageJob;
  const view = { pending: images.length + embedded.length, failed: omitted, retryable: new Set(), displayed: [], urls: [] };
  imageView = view;
  const cancelled = new Promise((resolve) => { view.cancel = resolve; });
  const admissions = [];
  const current = () => imageView === view && imageJob === job;
  const markRetryable = (url) => {
    view.retryable.add(url);
    retryImagesButton.hidden = false;
  };
  const draws = Array.from(embedded, async (image) => {
    try {
      await decodePreviewImage(image);
    } catch (error) {
      if (!current()) return;
      view.failed++;
      const placeholder = document.createElement("span");
      placeholder.textContent = `[Embedded image unavailable${image.alt ? `: ${image.alt}` : ""}]`;
      placeholder.title = error.message;
      image.replaceWith(placeholder);
    } finally {
      view.pending--;
      if (current()) invalidateScrollSyncStops();
    }
  });
  for (const [url, slots] of groups) {
    let entry = job.cache.get(url);
    if (!entry) {
      entry = { url };
      entry.ready = new Promise((resolve) => { entry.resolve = resolve; });
      job.cache.set(url, entry);
      job.queue.push(entry);
    }
    const earlier = admissions.slice();
    const charge = { pixels: PreviewRaster.maxPixels * slots.length, ready: null };
    charge.ready = (async () => {
      let result = entry.result ?? await entry.ready;
      if (!current() || !result || result.error) {
        charge.pixels = 0;
        return result;
      }
      const pixels = result.pixels * slots.length;
      const earlierPixels = () => earlier.reduce((sum, item) => sum + item.pixels, 0);
      if (earlierPixels() + pixels > PreviewRaster.maxTotalPixels) {
        await Promise.all(earlier.map((item) => item.ready));
        if (!current()) return null;
      }
      if (earlierPixels() + pixels > PreviewRaster.maxTotalPixels) {
        charge.pixels = 0;
        return { error: new Error("Remote images exceed the total preview pixel limit.") };
      }
      charge.pixels = pixels;
      const localUrl = URL.createObjectURL(result.blob);
      view.urls.push(localUrl);
      const decoded = await Promise.all(slots.map(async ({ alt, title }) => {
        const image = document.createElement("img");
        image.alt = alt;
        image.title = title;
        image.referrerPolicy = "no-referrer";
        image.src = localUrl;
        await decodePreviewImage(image);
        return image;
      })).catch((error) => {
        entry.result = { error };
        charge.pixels = 0;
        return { error };
      });
      if (!current()) return null;
      if (decoded.error) return { error: decoded.error, localUrl };
      charge.pixels = pixels;
      return { ...result, localUrl, decoded };
    })();
    admissions.push(charge);
    draws.push(charge.ready.then(async (result) => {
      if (!current() || !result) return;
      let localUrl;
      if (!result.error) {
        localUrl = result.localUrl;
      } else if (entry.result?.error) {
        markRetryable(url);
      }
      await Promise.all(slots.map(async ({ placeholder, alt }, index) => {
        try {
          if (result.error) throw result.error;
          if (!current()) return;
          const image = result.decoded[index];
          placeholder.replaceWith(image);
          view.displayed.push({ image, placeholder });
        } catch (error) {
          if (!current()) return;
          if (localUrl) {
            entry.result = { error };
            markRetryable(url);
          }
          view.failed++;
          placeholder.textContent = `[Remote image unavailable${alt ? `: ${alt}` : ""}]`;
          placeholder.title = error.message;
        } finally {
          view.pending--;
          if (current()) invalidateScrollSyncStops();
        }
      }));
    }));
  }
  view.ready = Promise.race([Promise.all(draws), cancelled]);
  if (job) {
    job.paused = false;
    pumpImageRequests(job);
  }
}

function showPreviewMessage(message) {
  clearImageView();
  reconcileImageRequests(new Set());
  renderedSource = undefined;
  seenImages.clear();
  updateImageToggle();
  preview.textContent = message;
  tocList.replaceChildren();
  tocEmpty.hidden = false;
}

function updateImageToggle() {
  const allowed = approvedImages.size > 0;
  loadImagesButton.setAttribute("aria-pressed", String(allowed));
  loadImagesButton.textContent = allowed ? "Block remote images" : "Load remote images";
  loadImagesButton.title = allowed ? "Stop loading remote images for this document" :
    "Review external sites before loading this revision’s remote images";
}

let printColumns = [];
let printLayoutFrame;
let printing = false;
const printWarning = document.getElementById("print-warning");

function schedulePrintLayout() {
  cancelAnimationFrame(printLayoutFrame);
  printLayoutFrame = requestAnimationFrame(rememberPrintLayout);
}

function rememberPrintLayout() {
  if (window.matchMedia("print").matches) return;
  printColumns = Array.from(preview.querySelectorAll("table")).flatMap((table) => {
    const row = table.rows[0];
    if (!row?.cells.length || Array.from(table.rows).some((item) => item.cells.length !== row.cells.length ||
        Array.from(item.cells).some((cell) => cell.colSpan !== 1 || cell.rowSpan !== 1))) return [];
    const widths = Array.from(row.cells, (cell) => cell.getBoundingClientRect().width);
    const total = widths.reduce((sum, width) => sum + width, 0);
    return total ? [{ table, widths: widths.map((width) => 100 * width / total) }] : [];
  });
}

function preparePrint() {
  const warnings = [];
  if (previewJob || renderedSource !== editor.value) warnings.push("This printed preview may not include the latest edits or image settings. Use the viewer's Print button to print the current document.");
  if (imageView?.pending) warnings.push("Some preview images are still loading and may be absent from this printout.");
  if (imageView?.failed) warnings.push("Some preview images could not be loaded and are absent from this printout.");
  printWarning.hidden = !warnings.length;
  printWarning.textContent = warnings.join(" ");
  for (const { table, widths } of printColumns) {
    if (!table.isConnected || table.classList.contains("print-columns")) continue;
    const group = document.createElement("colgroup");
    for (const width of widths) {
      const col = document.createElement("col");
      col.style.width = `${width}%`;
      group.append(col);
    }
    table.insertBefore(group, table.tHead ?? table.tBodies[0] ?? table.firstChild);
    table.classList.add("print-columns");
  }
}

async function printDocument() {
  if (printing) return;
  printing = true;
  const id = documentId;
  const rev = revision;
  try {
    if ((previewJob || renderedSource !== editor.value) && !await render()) {
      if (id === documentId) showNotice(fileNotice, "The current preview is not ready to print. Wait for it to finish and try again.");
      return;
    }
    const images = imageView;
    if (images?.pending) {
      showNotice(fileNotice, "Waiting for preview images before printing...");
      await images.ready;
    }
    if (id !== documentId || rev !== revision || images !== imageView || previewJob || renderedSource !== editor.value) {
      if (id === documentId) showNotice(fileNotice, "The preview changed while preparing to print. Try printing again.");
      return;
    }
    if (images) showNotice(fileNotice, images.failed ? "Some preview images could not be loaded and will be omitted." : "");
    rememberPrintLayout();
    window.print();
  } finally {
    printing = false;
  }
}

let findRanges = new Uint32Array();
let findCurrent = -1;
let findAnchor = 0;
let renderedFindPage = -1;
let findTimer;
let cancelFindJob;

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Mirrors String.prototype.replace substitutions: $$, $&, $`, $', $1-$99 and $<name>.
function expandReplacement(template, match, limit) {
  function substitute(token, key, name) {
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
  }
  const pieces = [];
  let position = 0;
  let size = 0;
  for (const token of template.matchAll(/\$([$&`']|\d{1,2}|<([^>]*)>)/g)) {
    const literal = template.slice(position, token.index);
    const value = substitute(...token);
    size += literal.length + value.length;
    if (size > limit) return null;
    pieces.push(literal, value);
    position = token.index + token[0].length;
  }
  return size + template.length - position > limit ? null : pieces.join("") + template.slice(position);
}

function runSearch({ text, query, regexMode, wholeWord, matchCase, action, replacement, matchStart, outputLimit }) {
  let source = regexMode ? query : escapeRegExp(query);
  if (wholeWord) source = `(?<![\\p{L}\\p{M}\\p{N}_])(?:${source})(?![\\p{L}\\p{M}\\p{N}_])`;
  let regex;
  try {
    regex = new RegExp(source, `gmu${matchCase ? "" : "i"}`);
  } catch {
    return { invalid: true };
  }
  const positions = [];
  const pieces = [];
  let position = 0;
  let count = 0;
  let size = 0;
  let match;
  if (action === "one") regex.lastIndex = matchStart;
  while ((match = regex.exec(text))) {
    if (!match[0]) {
      // Advance by one Unicode code point; empty matches are not highlighted or replaced.
      regex.lastIndex = match.index + (text.codePointAt(match.index) > 0xffff ? 2 : 1);
      continue;
    }
    if (action === "find") {
      positions.push(match.index, match[0].length);
      continue;
    }
    const value = regexMode ? expandReplacement(replacement, match, outputLimit - size) : replacement;
    if (value === null) return { tooLarge: true };
    const end = match.index + match[0].length;
    if (action === "one") {
      if (text.length - match[0].length + value.length > outputLimit) return { tooLarge: true };
      return match.index === matchStart ? { value, start: matchStart, end, count: 1 } : { count: 0 };
    }
    size += match.index - position + value.length;
    if (size > outputLimit) return { tooLarge: true };
    pieces.push(text.slice(position, match.index), value);
    position = end;
    count++;
  }
  if (action === "find") return { ranges: Uint32Array.from(positions) };
  if (size + text.length - position > outputLimit) return { tooLarge: true };
  pieces.push(text.slice(position));
  return { value: pieces.join(""), start: 0, end: text.length, count };
}

function stopFindJob() {
  clearTimeout(findTimer);
  cancelFindJob?.();
}

function startFindJob(action, onResult) {
  const text = editor.value;
  if (text.length > SEARCH_TEXT_LIMIT || findInput.value.length > 2000 || (replaceInput.value.length > 2000 && action !== "find")) {
    onResult({ error: "Document or search input is too large." });
    return;
  }
  const source = `${escapeRegExp}\n${expandReplacement}\n${runSearch}
self.onmessage = ({ data }) => {
  const result = runSearch(data);
  self.postMessage(result, result.ranges ? [result.ranges.buffer] : []);
};`;
  const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
  let worker;
  try {
    worker = new Worker(url);
  } catch (error) {
    URL.revokeObjectURL(url);
    console.warn("Could not start search worker.", error);
    onResult({ error: "Search is unavailable in this browser context." });
    return;
  }
  const cancel = () => {
    clearTimeout(timeout);
    worker.terminate();
    URL.revokeObjectURL(url);
    if (cancelFindJob === cancel) cancelFindJob = undefined;
  };
  cancelFindJob = cancel;
  const finish = (result) => {
    if (cancelFindJob !== cancel) return;
    cancel();
    onResult(result);
  };
  const timeout = setTimeout(() => finish({ error: "Search timed out. Try a simpler pattern." }), 2000);
  worker.onmessage = ({ data }) => finish(data);
  worker.onerror = (error) => {
    console.warn("Search worker failed.", error.message);
    finish({ error: "Search failed in this browser context." });
  };
  worker.postMessage({
    text, action, query: findInput.value, regexMode: findRegex.checked,
    wholeWord: findWord.checked, matchCase: findCase.checked, replacement: replaceInput.value,
    matchStart: findRanges[findCurrent * 2], outputLimit: REPLACEMENT_SIZE_LIMIT,
  });
}

function setFindActions(enabled) {
  for (const button of [findPrevButton, findNextButton, replaceOneButton, replaceAllButton]) button.disabled = !enabled;
}

function findPosition() {
  const total = findRanges.length / 2;
  findCount.textContent = total ? `${findCurrent + 1} of ${total}` : "No results";
}

function refreshFind({ reveal = false } = {}) {
  stopFindJob();
  if (findBar.hidden) return;
  findRanges = new Uint32Array();
  findCurrent = renderedFindPage = -1;
  clearHighlights();
  findInput.removeAttribute("aria-invalid");
  setFindActions(false);
  replaceNotice.textContent = "";
  findCount.textContent = findInput.value ? "Searching..." : "";
  if (!findInput.value) return;
  findTimer = setTimeout(() => startFindJob("find", (result) => {
    if (result.invalid || result.error) {
      if (result.invalid) findInput.setAttribute("aria-invalid", "true");
      findCount.textContent = result.error || "Invalid regex";
      return;
    }
    findRanges = result.ranges;
    let index = 0;
    while (index < findRanges.length && findRanges[index] < findAnchor) index += 2;
    findCurrent = findRanges.length ? (index === findRanges.length ? 0 : index / 2) : -1;
    if (findCurrent >= 0) findAnchor = findRanges[findCurrent * 2];
    findPosition();
    setFindActions(findCurrent >= 0);
    if (findCurrent >= 0) renderHighlights();
    if (reveal) revealCurrentMatch();
  }), 100);
}

function clearHighlights() {
  window.CSS?.highlights?.delete("find-match");
  window.CSS?.highlights?.delete("find-current");
  editorHighlights.replaceChildren();
}

function matchRange(index) {
  const range = document.createRange();
  const start = findRanges[index * 2];
  range.setStart(editorHighlights.firstChild, start);
  range.setEnd(editorHighlights.firstChild, start + findRanges[index * 2 + 1]);
  return range;
}

function renderHighlights() {
  const page = Math.floor(findCurrent / HIGHLIGHT_PAGE_SIZE);
  ensureEditorMirror();
  if (window.CSS?.highlights && window.Highlight) {
    if (renderedFindPage !== page) {
      const first = page * HIGHLIGHT_PAGE_SIZE;
      const last = Math.min(first + HIGHLIGHT_PAGE_SIZE, findRanges.length / 2);
      const matches = new Highlight();
      for (let index = first; index < last; index++) matches.add(matchRange(index));
      CSS.highlights.set("find-match", matches);
    }
    const current = new Highlight(matchRange(findCurrent));
    current.priority = 1;
    CSS.highlights.set("find-current", current);
  }
  renderedFindPage = page;
  syncHighlights();
}

function ensureEditorMirror() {
  if (editorHighlights.firstChild) return;
  const text = editor.value;
  editorHighlights.textContent = text + (text.endsWith("\n") || !text ? " " : "");
}

function syncHighlights() {
  if (findBar.hidden && !scrollSyncEnabled) return;
  if (!editorHighlights.firstChild) return;
  editorHighlights.style.width = `${editor.clientWidth}px`;
  editorHighlights.style.height = `${editor.clientHeight}px`;
  editorHighlights.scrollTop = editor.scrollTop;
  editorHighlights.scrollLeft = editor.scrollLeft;
}

function revealCurrentMatch() {
  if (findCurrent < 0) return;
  const start = findRanges[findCurrent * 2];
  editor.setSelectionRange(start, start + findRanges[findCurrent * 2 + 1]);
  const rect = matchRange(findCurrent).getBoundingClientRect();
  const layer = editorHighlights.getBoundingClientRect();
  if (rect.height && (rect.top < layer.top || rect.bottom > layer.bottom)) {
    editor.scrollTop += rect.top - layer.top - editor.clientHeight / 3;
  }
  syncHighlights();
}

function stepFind(direction) {
  if (findNextButton.disabled) return;
  const total = findRanges.length / 2;
  findCurrent = (findCurrent + direction + total) % total;
  findAnchor = findRanges[findCurrent * 2];
  replaceNotice.textContent = "";
  findPosition();
  renderHighlights();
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
    return false;
  }
  return true;
}

function replaceMatches(all) {
  if (replaceOneButton.disabled) return;
  setFindActions(false);
  replaceNotice.textContent = "Replacing...";
  startFindJob(all ? "all" : "one", (result) => {
    setFindActions(findCurrent >= 0);
    if (!result.count) {
      replaceNotice.textContent = result.error || (result.tooLarge ? "Replacement would make the document too large." : "No replacement was made.");
      return;
    }
    const { start, end, value, count } = result;
    const focus = document.activeElement;
    const { scrollTop } = editor;
    findAnchor = all ? 0 : start + value.length;
    const undoable = editor.value.slice(start, end) === value || replaceEditorRange(start, end, value);
    if (all) {
      editor.setSelectionRange(0, 0);
      editor.scrollTop = scrollTop;
    }
    refreshFind({ reveal: !all });
    const notice = `Replaced ${count}${undoable ? "" : " (browser undo unavailable)"}`;
    // Keep replacement feedback independent of the asynchronously updated match count.
    replaceNotice.textContent = notice;
    if (findBar.contains(focus) || focus === document.body) replaceInput.focus();
    else focus?.focus({ preventScroll: true });
  });
}

function openFind({ replace = false } = {}) {
  if (main.classList.contains("preview-only")) setEditorHidden(false);
  const { selectionStart, selectionEnd } = editor;
  const selected = editor.value.slice(selectionStart, selectionEnd);
  if ((findBar.hidden || document.activeElement === editor) && selected && !selected.includes("\n") && selected.length <= 200) {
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
  stopFindJob();
  const start = findRanges[findCurrent * 2];
  const length = findRanges[findCurrent * 2 + 1];
  findBar.hidden = true;
  findToggle.setAttribute("aria-expanded", "false");
  clearHighlights();
  findRanges = new Uint32Array();
  findCurrent = -1;
  if (focusEditor) {
    editor.focus({ preventScroll: true });
    if (start !== undefined) editor.setSelectionRange(start, start + length);
  }
}

async function buildToc(content, current) {
  const entries = document.createDocumentFragment();
  const anchors = new Map();
  const suffixes = new Map();
  if (!await forPreviewItems(content.querySelectorAll("[id]"), (element) => {
    if (!anchors.has(element.id)) anchors.set(element.id, element);
  }, current)) return entries;

  const parents = [];
  await forPreviewItems(content.querySelectorAll("h1, h2, h3, h4, h5, h6"), (heading) => {
    if (heading.closest("[hidden]")) return;
    const title = heading.textContent.trim() || heading.querySelector("img[alt]")?.alt.trim();
    if (!title) return;

    if (!heading.id || anchors.get(heading.id) !== heading || viewerIds.has(heading.id)) {
      const slug = title.normalize("NFC").toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, "-").replace(/^-|-$/g, "");
      const base = `heading-${slug || "section"}`;
      let id = base;
      let suffix = suffixes.get(base) ?? 2;
      while (anchors.has(id) || viewerIds.has(id)) id = `${base}-${suffix++}`;
      suffixes.set(base, suffix);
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
  }, current);
  return entries;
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

function showNotice(element, message = "") {
  element.textContent = message;
  element.hidden = !message;
}

function draftKeys() {
  return Object.keys(localStorage).filter((key) => key.startsWith(DRAFT_PREFIX));
}

function recoveryFailed(error) {
  console.warn("Could not use document recovery.", error);
  showNotice(recoveryNotice, "Draft recovery is unavailable. Save your changes to keep them.");
}

function rememberDocument() {
  clearTimeout(recoveryTimer);
  pendingRecoveryGeneration = undefined;
  try {
    if (!draftKey) throw new Error("No recovery key is available.");
    if (fileName !== null || dirty || editor.value) {
      localStorage.setItem(draftKey, JSON.stringify({
        name: fileName, content: editor.value, dirty, format: fileFormat, updated: Date.now(),
      }));
      localStorage.setItem(DRAFT_LATEST_KEY, draftKey);
    } else {
      localStorage.removeItem(draftKey);
      if (localStorage.getItem(DRAFT_LATEST_KEY) === draftKey) localStorage.removeItem(DRAFT_LATEST_KEY);
    }
    sessionStorage.removeItem(DRAFT_SESSION_KEY);
    sessionStorage.setItem(DRAFT_ACTIVE_KEY, draftKey);
    showNotice(recoveryNotice);
  } catch (error) {
    recoveryFailed(error);
  }
}

function scheduleRecovery() {
  clearTimeout(recoveryTimer);
  try {
    pendingRecoveryGeneration = currentRecoveryGeneration();
    if (pendingRecoveryGeneration === undefined) return;
    recoveryTimer = setTimeout(flushRecovery, 350);
  } catch (error) {
    recoveryFailed(error);
  }
}

function flushRecovery() {
  if (pendingRecoveryGeneration === undefined) return;
  const generation = pendingRecoveryGeneration;
  pendingRecoveryGeneration = undefined;
  try {
    if (generation === currentRecoveryGeneration()) rememberDocument();
  } catch (error) {
    recoveryFailed(error);
  }
}

function recoveryDraft(key) {
  try {
    if (key !== DOCUMENT_KEY && !key?.startsWith(DRAFT_PREFIX)) return null;
    const saved = JSON.parse(localStorage.getItem(key));
    if (saved && (saved.name === null || typeof saved.name === "string") &&
        typeof saved.content === "string" && typeof saved.dirty === "boolean" &&
        (saved.dirty || saved.name || saved.content)) {
      return { ...saved, key };
    }
  } catch (error) {
    console.warn("Could not read one recovery draft.", error);
  }
  return null;
}

function listDrafts() {
  return [DOCUMENT_KEY, ...draftKeys()].map(recoveryDraft).filter(Boolean)
    .sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0));
}

function rememberRecoveredSnapshot(draft) {
  try {
    sessionStorage.removeItem(DRAFT_SESSION_KEY);
    sessionStorage.setItem(DRAFT_ACTIVE_KEY, draftKey);
    sessionStorage.setItem(DRAFT_SESSION_KEY, JSON.stringify({
      draft, generation: localStorage.getItem(DRAFT_GENERATION_KEY),
      removed: localStorage.getItem(DRAFT_REMOVED_PREFIX + draft.key),
      stateGeneration: recoveryStateGeneration,
    }));
    return true;
  } catch (error) {
    console.warn("Could not keep a tab-local copy of the recovered draft.", error);
    showNotice(recoveryNotice, "Draft opened, but this tab could not keep a recovery copy. Save your changes before leaving.");
    return false;
  }
}

function recoverTabSnapshot() {
  const snapshot = JSON.parse(sessionStorage.getItem(DRAFT_SESSION_KEY));
  if (!snapshot) return null;
  if (snapshot.generation === localStorage.getItem(DRAFT_GENERATION_KEY) &&
      (snapshot.stateGeneration ?? null) === recoveryStateGeneration &&
      (snapshot.removed ?? null) === localStorage.getItem(DRAFT_REMOVED_PREFIX + snapshot.draft.key)) {
    return snapshot.draft;
  }
  sessionStorage.setItem(DRAFT_ACTIVE_KEY, draftKey);
  sessionStorage.removeItem(DRAFT_SESSION_KEY);
  return null;
}

async function readRememberedDocument() {
  draftKey = DRAFT_PREFIX + newRecoveryToken();
  try {
    try {
      recoveryStateGeneration = await RecentDocuments.getRecoveryGeneration();
    } catch (error) {
      recoveryStateGeneration = localStorage.getItem(DRAFT_GENERATION_KEY) ?? "unavailable";
      console.warn("Could not read the recovery generation from browser storage.", error);
    }
    const previousKey = sessionStorage.getItem(DOCUMENT_KEY);
    const continuing = previousKey?.startsWith(DRAFT_PREFIX) &&
      performance.getEntriesByType("navigation")[0]?.type !== "navigate";
    if (continuing) {
      draftKey = previousKey;
      const snapshot = recoverTabSnapshot();
      if (snapshot) return snapshot;
      const previousDraft = recoveryDraft(sessionStorage.getItem(DRAFT_ACTIVE_KEY) || draftKey);
      if (previousDraft && previousDraft.key !== draftKey) rememberRecoveredSnapshot(previousDraft);
      return previousDraft;
    }
    const latestKey = localStorage.getItem(DRAFT_LATEST_KEY);
    const newest = recoveryDraft(latestKey) ?? listDrafts()[0];
    try {
      sessionStorage.setItem(DOCUMENT_KEY, draftKey);
    } catch (error) {
      recoveryFailed(error);
      return newest ?? null;
    }
    if (newest) rememberRecoveredSnapshot(newest);
    else {
      sessionStorage.removeItem(DRAFT_SESSION_KEY);
      sessionStorage.setItem(DRAFT_ACTIVE_KEY, draftKey);
    }
    return newest ?? null;
  } catch (error) {
    recoveryFailed(error);
    return null;
  }
}

function markRecoveryDeletion(key, discard) {
  const token = newRecoveryToken();
  try {
    localStorage.setItem(key, token);
  } catch (error) {
    if (error.name !== "QuotaExceededError") throw error;
    // At quota, free the space being released before retrying the deletion marker.
    discard();
    localStorage.setItem(key, token);
    return;
  }
  discard();
}

async function clearDrafts() {
  if (clearingDrafts) return;
  if (!confirm("Clear all browser recovery drafts? This does not close open documents or clear recent history.")) return;
  clearingDrafts = true;
  const documentAtClear = documentId;
  const revisionAtClear = revision;
  clearTimeout(recoveryTimer);
  pendingRecoveryGeneration = undefined;
  try {
    const generation = newRecoveryToken();
    let indexedDbMarker = false;
    try {
      await RecentDocuments.setRecoveryGeneration(generation);
      indexedDbMarker = true;
    } catch (error) {
      console.warn("Could not store the recovery generation in IndexedDB.", error);
    }
    recoveryStateGeneration = generation;
    let localMarker = false;
    try {
      localStorage.setItem(DRAFT_GENERATION_KEY, generation);
      localMarker = true;
    } catch (error) {
      if (error.name !== "QuotaExceededError") console.warn("Could not store the recovery generation in local storage.", error);
    }
    const removeLocalDrafts = () => {
      for (const key of [DOCUMENT_KEY, ...draftKeys()]) localStorage.removeItem(key);
      localStorage.removeItem(DRAFT_LATEST_KEY);
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith(DRAFT_REMOVED_PREFIX)) localStorage.removeItem(key);
      }
    };
    if (!localMarker) {
      try {
        removeLocalDrafts();
        localStorage.setItem(DRAFT_GENERATION_KEY, generation);
        localMarker = true;
      } catch (error) {
        console.warn("Could not persist the recovery deletion marker.", error);
      }
    }
    removeLocalDrafts();
    recoverTabSnapshot();
    recoveryChannel?.postMessage({ generation, at: Date.now() });
    const changedDuringClear = documentAtClear !== documentId || revisionAtClear !== revision;
    if (changedDuringClear) {
      clearTimeout(recoveryTimer);
      pendingRecoveryGeneration = undefined;
      rememberDocument();
    }
    refreshDraftList();
    showNotice(recoveryNotice, [
      changedDuringClear && "Edits made while clearing were kept as a new draft.",
      !indexedDbMarker && !localMarker && "Other tabs may keep tab-local recovery copies; close them to finish clearing.",
      "Recovery drafts cleared.",
    ].filter(Boolean).join(" "));
  } catch (error) {
    recoveryFailed(error);
  } finally {
    clearingDrafts = false;
  }
}

function validFormat(format) {
  return typeof format?.bom === "boolean" && ["\n", "\r\n", "\r"].includes(format.newline) ? format : DEFAULT_FORMAT;
}

function setDocument(content, name, handle, { unsaved = false, format, bytes = null, persist = true } = {}) {
  documentId++;
  invalidateOpenRequests();
  revision = 0;
  clearTimeout(recoveryTimer);
  pendingRecoveryGeneration = undefined;
  showNotice(fileNotice);
  dismissDownload();
  editor.value = content;
  clearHighlights();
  invalidateScrollSyncStops();
  fileName = name;
  fileHandle = handle;
  fileFormat = validFormat(format);
  diskBaseline = bytes;
  dirty = unsaved;
  stopPreviewJob();
  stopImageJob();
  renderedSource = undefined;
  seenImages.clear();
  approvedImages.clear();
  preview.replaceChildren();
  updateImageToggle();
  render();
  refreshFind();
  updateStatus();
  if (persist) rememberDocument();
}

function confirmDiscard() {
  return !dirty || confirm("You have unsaved changes. Discard them?");
}

function isAbort(err) {
  return err && err.name === "AbortError";
}

async function addToHistory(entry, isCurrent, signal) {
  try {
    await RecentDocuments.record(entry, isCurrent, signal);
    return true;
  } catch (error) {
    if (isAbort(error)) return false;
    console.warn("Could not update recent documents.", error);
    return false;
  }
}

function operationTime() {
  return performance.timeOrigin + performance.now();
}

function invalidateOpenRequests() {
  openRequest++;
  abortPendingOpenTransactions();
}

function abortPendingOpenTransactions() {
  for (const controller of pendingOpenControllers) controller.abort();
  pendingOpenControllers.clear();
}

function beginOpen() {
  invalidateOpenRequests();
  if (!confirmDiscard()) return null;
  const controller = new AbortController();
  pendingOpenControllers.add(controller);
  const token = { request: openRequest, revision, startedAt: operationTime(), controller };
  return token;
}

function mayOpen(token) {
  return token.request === openRequest && (token.revision === revision || confirmDiscard());
}

async function openDocument(token, file, handle, id, contentAt = operationTime()) {
  if (token.request !== openRequest) return;
  if (file.size > FILE_SIZE_LIMIT) throw new Error("Markdown Viewer can open files up to 20 MiB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  let content;
  try {
    content = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    if (content.includes("\0")) throw new Error("Unexpected null byte.");
  } catch {
    throw new Error("This is not a supported UTF-8 text file. Convert a copy to UTF-8 before opening it.");
  }
  const bom = content.startsWith("\uFEFF");
  if (bom) content = content.slice(1);
  const firstNewline = content.match(/\r\n|\r|\n/)?.[0] ?? "\n";
  const mixed = /[\r\n]/.test(content.replaceAll(firstNewline, ""));
  const format = { bom, newline: mixed ? "\n" : firstNewline };
  const entry = { id, name: file.name, content: content.replace(/\r\n?/g, "\n"),
    handle, file, format, startedAt: token.startedAt, openedAt: operationTime(), contentAt };
  let recorded;
  let accepted = token;
  do {
    if (!mayOpen(accepted)) return;
    const acceptedRevision = revision;
    if (token.controller.signal.aborted) {
      token.controller = new AbortController();
      pendingOpenControllers.add(token.controller);
    }
    accepted = { ...token, revision: acceptedRevision };
    recorded = await addToHistory(entry, () => token.request === openRequest && acceptedRevision === revision, token.controller.signal);
    if (token.request !== openRequest) return;
  } while (accepted.revision !== revision);
  pendingOpenControllers.delete(token.controller);
  setDocument(content, file.name, handle, { format, bytes: handle ? bytes : null });
  showNotice(fileNotice, [
    mixed && "This file mixes line endings. Saving will normalize them to LF.",
    !recorded && "Could not update browser history.",
  ].filter(Boolean).join(" "));
}

async function ensurePermission(handle, mode) {
  const options = { mode };
  return (await handle.queryPermission(options)) === "granted" ||
    (await handle.requestPermission(options)) === "granted";
}

async function openRecent(id) {
  closeRecentMenu();
  const token = beginOpen();
  if (!token) return;
  let entry;
  try {
    entry = await RecentDocuments.get(id);
  } catch (err) {
    if (token.request === openRequest) alert(`Could not read recent documents: ${err.message}`);
    return;
  }
  if (token.request !== openRequest) return;
  if (!entry) {
    alert("That document is no longer in the recent history.");
    return;
  }
  if (entry.handle) {
    try {
      if (!(await ensurePermission(entry.handle, "read"))) throw new Error("permission was denied");
      const contentAt = operationTime();
      const file = await entry.handle.getFile();
      await openDocument(token, file, entry.handle, entry.id, contentAt);
      return;
    } catch (err) {
      if (token.request !== openRequest) return;
      if (!confirm(`Could not read "${entry.name}" from disk (${err.message}).\n\nOpen the copy saved in history instead?`)) return;
    }
  }
  if (!mayOpen(token)) return;
  setDocument(entry.content, entry.name, null, { format: entry.format });
  const idAtOpen = documentId;
  const recorded = await addToHistory({ ...entry, startedAt: token.startedAt, openedAt: operationTime(),
    contentAt: entry.contentAt ?? entry.openedAt });
  if (!recorded && idAtOpen === documentId) showNotice(fileNotice, "Could not update browser history.");
}

function formatOpenedAt(timestamp) {
  return new Date(timestamp).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "medium" });
}

function renderRecentEntry(entry, duplicateName) {
  const item = document.createElement("li");

  const openButton = document.createElement("button");
  openButton.type = "button";
  openButton.className = "recent-open";
  const size = entry.size;
  const details = [
    `${entry.handle ? "Linked file" : "Saved copy"} · ${size.toLocaleString()} bytes`,
    `Modified: ${entry.lastModified === undefined ? "Unknown" : formatOpenedAt(entry.lastModified)}`,
    `Last opened/saved: ${formatOpenedAt(entry.openedAt)}`,
  ];
  if (duplicateName) details.push(`Entry: ${entry.id.slice(0, 8)}`);
  const excerpt = entry.excerpt;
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
    try {
      await RecentDocuments.remove(entry.id);
      refreshRecentMenu();
    } catch (error) {
      alert(`Could not remove recent document: ${error.message}`);
    }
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

function refreshDraftList() {
  const entries = document.createDocumentFragment();
  try {
    for (const draft of listDrafts()) {
      const name = draft.name ?? DEFAULT_NAME;
      const row = document.createElement("li");
      const open = document.createElement("button");
      open.type = "button";
      open.className = "draft-open";
      open.textContent = `${name}${draft.updated ? ` · ${formatOpenedAt(draft.updated)}` : ""}`;
      open.addEventListener("click", () => {
        if (!confirmDiscard()) return;
        try {
          const current = recoveryDraft(draft.key);
          if (!current) throw new Error("That recovery draft is no longer available.");
          if (current.key !== draftKey && rememberRecoveredSnapshot(current)) {
            localStorage.removeItem(draftKey);
          }
          setDocument(current.content, current.name, null, { unsaved: current.dirty, format: current.format, persist: false });
          closeRecentMenu();
        } catch (error) {
          recoveryFailed(error);
        }
      });
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "draft-remove";
      remove.textContent = "×";
      remove.setAttribute("aria-label", `Remove recovery draft: ${name}`);
      remove.addEventListener("click", () => {
        try {
          markRecoveryDeletion(DRAFT_REMOVED_PREFIX + draft.key, () => {
            localStorage.removeItem(draft.key);
            if (localStorage.getItem(DRAFT_LATEST_KEY) === draft.key) localStorage.removeItem(DRAFT_LATEST_KEY);
          });
          recoverTabSnapshot();
          refreshDraftList();
          showNotice(recoveryNotice, "Recovery draft removed.");
        } catch (error) {
          recoveryFailed(error);
        }
      });
      row.append(open, remove);
      entries.append(row);
    }
  } catch (error) {
    recoveryFailed(error);
  }
  document.getElementById("draft-heading").hidden = !entries.hasChildNodes();
  draftList.replaceChildren(entries);
}

async function openRecentMenu() {
  recentMenu.hidden = false;
  recentToggle.setAttribute("aria-expanded", "true");
  positionRecentMenu();
  refreshDraftList();
  await refreshRecentMenu();
}

function positionRecentMenu() {
  if (recentMenu.hidden) return;
  const left = recentToggle.getBoundingClientRect().left;
  const room = document.documentElement.clientWidth - recentMenu.offsetWidth - 8;
  recentMenu.style.setProperty("--recent-offset", `${Math.max(8, Math.min(left, room)) - left}px`);
}

function closeRecentMenu() {
  recentMenu.hidden = true;
  recentToggle.setAttribute("aria-expanded", "false");
}

function newFile() {
  invalidateOpenRequests();
  if (!confirmDiscard()) return;
  setDocument("", null, null);
  if (main.classList.contains("preview-only")) setEditorHidden(false);
  editor.focus();
}

function closeFile() {
  invalidateOpenRequests();
  if (!confirmDiscard()) return;
  setDocument("", null, null);
}

async function openFile() {
  const token = beginOpen();
  if (!token) return;
  if (!supportsFsAccess) {
    fallbackOpen = token;
    fileInput.click();
    return;
  }
  try {
    const [handle] = await window.showOpenFilePicker({ types: FILE_TYPES });
    const contentAt = operationTime();
    const file = await handle.getFile();
    await openDocument(token, file, handle, undefined, contentAt);
  } catch (err) {
    if (token.request === openRequest && !isAbort(err)) alert(`Could not open file: ${err.message}`);
  }
}

async function writeToHandle(handle, bytes, baseline) {
  if (!(await ensurePermission(handle, "readwrite"))) {
    throw new Error("Permission to write the file was denied.");
  }
  const before = await handle.getFile();
  if (before.size > FILE_SIZE_LIMIT) {
    throw new Error("The disk file exceeds 20 MiB and cannot be checked for changes. Use Save As to keep a separate copy.");
  }
  const beforeBytes = new Uint8Array(await before.arrayBuffer());
  if (baseline && !equalBytes(baseline, beforeBytes) &&
      !confirm("This file changed on disk. Overwrite the disk version? Cancel to keep both versions and use Save As.")) {
    return false;
  }
  const writable = await handle.createWritable({ mode: "exclusive" });
  try {
    await writable.write(bytes);
    const latest = await handle.getFile();
    const changed = latest.size !== before.size || latest.lastModified !== before.lastModified ||
      !equalBytes(beforeBytes, new Uint8Array(await latest.arrayBuffer()));
    if (changed) {
      throw new Error("The disk file changed while saving. The write was cancelled; try again or use Save As.");
    }
    await writable.close();
  } catch (error) {
    try { await writable.abort(); } catch (abortError) { console.warn("Could not abort the write.", abortError); }
    throw error;
  }
  return true;
}

function equalBytes(a, b) {
  return a.length === b.length && a.every((byte, index) => byte === b[index]);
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

function downloadName(name) {
  const safe = name.trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .replace(/^\.+/, "").replace(/[. ]+$/g, "");
  const nameWithoutExtension = safe.replace(/\.(md|markdown|txt)$/i, "");
  const reserved = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(nameWithoutExtension);
  const base = safe && !/^\.+$/.test(safe) ? `${reserved ? "_" : ""}${safe}` : "Untitled";
  return /\.(md|markdown|txt)$/i.test(base) ? base : `${base}.md`;
}

function encodeDocument(content, format) {
  if (content.includes("\0")) throw new Error("The document contains a NUL character that the viewer cannot reopen.");
  const needsBom = format.bom || content.startsWith("\uFEFF");
  return new TextEncoder().encode((needsBom ? "\uFEFF" : "") + content.replaceAll("\n", format.newline));
}

function saveFileAs() {
  return saveFile({ saveAs: true });
}

async function saveFile({ saveAs = false } = {}) {
  if (saving) {
    showNotice(fileNotice, "A save is already in progress. Save again when it finishes to include any newer edits.");
    return;
  }
  saving = true;
  const snapshot = { documentId, revision, content: editor.value, format: fileFormat, startedAt: operationTime(),
    recoveryGeneration: currentRecoveryGeneration() };
  const sourceHandle = fileHandle;
  const sourceBaseline = diskBaseline;
  const suggestedName = fileName ?? DEFAULT_NAME;
  try {
    const bytes = encodeDocument(snapshot.content, snapshot.format);
    if (bytes.length > FILE_SIZE_LIMIT) throw new Error("Markdown Viewer can save files up to 20 MiB.");
    if (!supportsFsAccess && (saveAs || !sourceHandle)) {
      if (pendingDownload) {
        showNotice(fileNotice, "Confirm or dismiss the pending download before starting another.");
        return;
      }
      const requestedName = prompt("Save as:", suggestedName);
      if (!requestedName?.trim()) return;
      const name = downloadName(requestedName);
      downloadFile(name, new Blob([bytes], { type: "text/markdown" }));
      pendingDownload = { ...snapshot, name, size: bytes.length };
      updateDownloadDetails();
      downloadConfirmation.hidden = false;
      showNotice(fileNotice, "Download started. Check your browser’s downloads to confirm it was saved.");
      return;
    }
    let handle = sourceHandle;
    if (saveAs || !handle) {
      try {
        handle = await window.showSaveFilePicker({ suggestedName, types: FILE_TYPES });
      } catch (error) {
        if (isAbort(error)) return;
        throw error;
      }
    }
    const sameFile = handle === sourceHandle || (sourceHandle && await handle.isSameEntry(sourceHandle));
    if (!(await writeToHandle(handle, bytes, sameFile ? sourceBaseline : null))) return;
    const recorded = await addToHistory({ name: handle.name, content: snapshot.content, handle, format: snapshot.format,
      size: bytes.length, startedAt: snapshot.startedAt, openedAt: operationTime() });
    if (snapshot.documentId === documentId) {
      dismissDownload();
      fileHandle = handle;
      fileName = handle.name;
      diskBaseline = bytes;
      if (snapshot.revision === revision) dirty = false;
      updateStatus();
      if (snapshot.recoveryGeneration !== undefined && snapshot.recoveryGeneration === currentRecoveryGeneration()) rememberDocument();
      showNotice(fileNotice, [
        dirty && "Saved an earlier version. Newer edits are still unsaved.",
        !recorded && "File saved, but browser history could not be updated.",
      ].filter(Boolean).join(" "));
    }
  } catch (err) {
    alert(`Could not save file: ${err.message}`);
  } finally {
    saving = false;
  }
}

function currentRecoveryGeneration() {
  try {
    return JSON.stringify([recoveryStateGeneration, localStorage.getItem(DRAFT_GENERATION_KEY),
      localStorage.getItem(DRAFT_REMOVED_PREFIX + draftKey)]);
  } catch (error) {
    recoveryFailed(error);
    return undefined;
  }
}

function newRecoveryToken() {
  return crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
}

async function confirmDownload() {
  const snapshot = pendingDownload;
  if (!snapshot || snapshot.documentId !== documentId) return;
  dismissDownload();
  if (!fileHandle) fileName = snapshot.name;
  if (revision === snapshot.revision) dirty = false;
  updateStatus();
  if (snapshot.recoveryGeneration !== undefined && snapshot.recoveryGeneration === currentRecoveryGeneration()) rememberDocument();
  const message = dirty ? "Download confirmed for an earlier revision. Newer edits are still unsaved." : "Download confirmed.";
  showNotice(fileNotice, message);
  const recorded = await addToHistory({ name: snapshot.name, content: snapshot.content, format: snapshot.format,
    size: snapshot.size, startedAt: snapshot.startedAt, openedAt: operationTime() });
  if (!recorded && snapshot.documentId === documentId && fileNotice.textContent === message) {
    showNotice(fileNotice, `${message} Browser history could not be updated.`);
  }
}

function updateDownloadDetails() {
  const { name, revision: downloadedRevision } = pendingDownload;
  downloadDetails.textContent = `${name}${revision === downloadedRevision ? " (current revision)" : " (earlier revision)"}`;
}

function dismissDownload() {
  pendingDownload = undefined;
  downloadConfirmation.hidden = true;
  downloadDetails.textContent = "";
}

function applyMode(mode) {
  document.documentElement.dataset.theme = mode;
  modeButton.querySelector(".button-label").textContent = `Mode: ${MODE_LABELS[mode]}`;
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch (error) {
    console.warn("Could not remember the selected color mode.", error);
  }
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
  revision++;
  abortPendingOpenTransactions();
  if (scrollSyncEnabled) {
    if (findBar.hidden) editorHighlights.replaceChildren();
    invalidateScrollSyncStops();
  }
  if (imageJob) imageJob.paused = true;
  if (pendingDownload) updateDownloadDetails();
  if (!dirty) {
    dirty = true;
    updateStatus();
  }
  scheduleRecovery();
  stopPreviewJob();
  clearTimeout(renderTimer);
  renderTimer = setTimeout(render, 150);
  refreshFind();
});

document.getElementById("new-file").addEventListener("click", newFile);
document.getElementById("open-file").addEventListener("click", openFile);
document.getElementById("save-file").addEventListener("click", saveFile);
document.getElementById("save-file-as").addEventListener("click", saveFileAs);
document.getElementById("confirm-download").addEventListener("click", confirmDownload);
document.getElementById("dismiss-download").addEventListener("click", () => {
  dismissDownload();
  showNotice(fileNotice, "Download confirmation dismissed. Check your browser’s downloads for any copies.");
});
document.getElementById("close-file").addEventListener("click", closeFile);
document.getElementById("print").addEventListener("click", printDocument);
retryImagesButton.addEventListener("click", () => {
  if (!imageView || !imageJob) return;
  for (const url of imageView.retryable) imageJob.cache.delete(url);
  retryImagesButton.hidden = true;
  render();
});
loadImagesButton.addEventListener("click", async () => {
  if (approvedImages.size) {
    approvedImages.clear();
    stopPreviewJob();
    stopImageJob();
  } else {
    const id = documentId;
    if (renderedSource !== editor.value && !await render()) return;
    if (id !== documentId || renderedSource !== editor.value || approvedImages.size) return;
    if (!seenImages.size) {
      showNotice(fileNotice, "There are no eligible remote images in this revision.");
      return;
    }
    const hosts = [...new Set(Array.from(seenImages, (url) => new URL(url).origin))];
    if (hosts.length > 15 || seenImages.size > 20) {
      showNotice(fileNotice, "Remote images stay blocked: approval is limited to 15 sites and 20 image URLs.");
      return;
    }
    if (!confirm(`Load the current image URLs from these sites?\n\n${hosts.join("\n")}\n\nRequests omit credentials and do not follow redirects.`)) return;
    approvedImages = new Set(seenImages);
  }
  updateImageToggle();
  render();
});

findToggle.addEventListener("click", () => {
  if (findBar.hidden) openFind();
  else closeFind();
});
findInput.addEventListener("input", () => refreshFind({ reveal: true }));
[findCase, findWord, findRegex].forEach((option) => option.addEventListener("change", () => refreshFind({ reveal: true })));
findPrevButton.addEventListener("click", () => stepFind(-1));
findNextButton.addEventListener("click", () => stepFind(1));
replaceOneButton.addEventListener("click", () => replaceMatches(false));
replaceAllButton.addEventListener("click", () => replaceMatches(true));
replaceInput.addEventListener("input", () => {
  if (cancelFindJob && findCurrent >= 0) refreshFind();
});
document.getElementById("find-close").addEventListener("click", () => closeFind());

findInput.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || e.isComposing) return;
  e.preventDefault();
  stepFind(e.shiftKey ? -1 : 1);
});

replaceInput.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || e.isComposing) return;
  e.preventDefault();
  replaceMatches(e.ctrlKey || e.metaKey);
});

editor.addEventListener("scroll", () => {
  syncHighlights();
  syncScrollPosition(editor, preview);
});
preview.addEventListener("scroll", () => syncScrollPosition(preview, editor));
preview.addEventListener("toggle", invalidateScrollSyncStops, true);
const scrollSyncResizeObserver = new ResizeObserver(() => {
  syncHighlights();
  invalidateScrollSyncStops();
});
scrollSyncResizeObserver.observe(editor);
scrollSyncResizeObserver.observe(preview);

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
  try {
    await RecentDocuments.clear();
    refreshRecentMenu();
  } catch (error) {
    alert(`Could not clear recent documents: ${error.message}`);
  }
});
document.getElementById("clear-drafts").addEventListener("click", clearDrafts);
window.addEventListener("resize", positionRecentMenu);

document.addEventListener("click", (e) => {
  if (!recentMenu.hidden && !e.target.closest(".recent")) closeRecentMenu();
  if (!tocPanel.hidden && !tocPin.checked && !tocPanel.contains(e.target) && !tocToggle.contains(e.target)) {
    setTocOpen(false);
  }
});

fileInput.addEventListener("change", async () => {
  const file = fileInput.files[0];
  const token = fallbackOpen ?? beginOpen();
  fallbackOpen = undefined;
  fileInput.value = "";
  if (!file || !token) return;
  try {
    await openDocument(token, file, null);
  } catch (error) {
    if (token.request === openRequest) alert(`Could not open file: ${error.message}`);
  }
});

toggleEditorButton.addEventListener("click", () => {
  setEditorHidden(!main.classList.contains("preview-only"));
  rememberLayout();
});

function setScrollSync(enabled, persist = true) {
  scrollSyncEnabled = enabled;
  main.classList.toggle("sync-scroll", enabled);
  syncScrollButton.setAttribute("aria-pressed", String(enabled));
  expectedSyncedScroll = undefined;
  invalidateScrollSyncStops();
  if (enabled) syncScrollPosition(editor, preview);
  else if (findBar.hidden) editorHighlights.replaceChildren();
  if (persist) rememberLayout();
}

syncScrollButton.addEventListener("click", () => setScrollSync(!scrollSyncEnabled));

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
    localStorage.setItem(LAYOUT_KEY, JSON.stringify({
      split: splitSize,
      editorHidden: main.classList.contains("preview-only"),
      syncScroll: scrollSyncEnabled,
    }));
  } catch (err) {
    console.warn("Could not remember the layout.", err);
  }
}

function setEditorHidden(hidden) {
  if (hidden) closeFind({ focusEditor: false });
  main.classList.toggle("preview-only", hidden);
  toggleEditorButton.querySelector(".button-label").textContent = hidden ? "Show editor" : "Hide editor";
  invalidateScrollSyncStops();
  if (!hidden) syncScrollPosition(preview, editor);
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
  if (e.key === "Escape" && !findBar.hidden && (findBar.contains(document.activeElement) || document.activeElement === editor)) {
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
  if (dirty) {
    e.preventDefault();
    e.returnValue = true;
  }
});
window.addEventListener("pagehide", flushRecovery);
window.addEventListener("storage", (event) => {
  if (event.key === DRAFT_GENERATION_KEY) recoveryStateGeneration = event.newValue;
  else if (!event.key?.startsWith(DRAFT_REMOVED_PREFIX)) return;
  try {
    recoverTabSnapshot();
    refreshDraftList();
  } catch (error) {
    recoveryFailed(error);
  }
});
recoveryChannel?.addEventListener("message", ({ data }) => {
  recoveryStateGeneration = data.generation;
  try {
    recoverTabSnapshot();
    refreshDraftList();
  } catch (error) {
    recoveryFailed(error);
  }
});
window.addEventListener("beforeprint", preparePrint);
window.addEventListener("afterprint", () => {
  for (const table of preview.querySelectorAll(".print-columns")) {
    table.querySelector(":scope > colgroup")?.remove();
    table.classList.remove("print-columns");
  }
  printWarning.hidden = true;
});
if (typeof ResizeObserver === "function") new ResizeObserver(schedulePrintLayout).observe(preview);

let dragDepth = 0;
window.addEventListener("dragenter", (e) => {
  if (!e.dataTransfer.types.includes("Files")) return;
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
window.addEventListener("dragover", (e) => {
  if (e.dataTransfer.types.includes("Files")) e.preventDefault();
});
window.addEventListener("drop", async (e) => {
  e.preventDefault();
  dragDepth = 0;
  overlay.hidden = true;
  const item = Array.from(e.dataTransfer.items).find((entry) => entry.kind === "file");
  const file = e.dataTransfer.files[0];
  if (!file) return;
  const contentAt = operationTime();
  const token = beginOpen();
  if (!token) return;
  try {
    // Must be requested synchronously within the drop event.
    const handle = await item?.getAsFileSystemHandle?.().catch((error) => {
      console.warn("Could not retain write access to the dropped file.", error);
      return null;
    });
    await openDocument(token, file, handle?.kind === "file" ? handle : null, undefined, contentAt);
  } catch (error) {
    if (token.request === openRequest) alert(`Could not open dropped file: ${error.message}`);
  }
});

applyMode(MODES.includes(document.documentElement.dataset.theme) ? document.documentElement.dataset.theme : "auto");
applyPalette(PALETTES.includes(document.documentElement.dataset.palette) ? document.documentElement.dataset.palette : "classic");
const layout = readLayout();
setSplit(Number.isFinite(layout.split) ? layout.split : SPLIT_DEFAULT);
setEditorHidden(layout.editorHidden === true);
setScrollSync(layout.syncScroll === true, false);
updateSplitterOrientation();
const initialDocumentId = documentId;
const initialRevision = revision;
const initialOpenRequest = openRequest;
readRememberedDocument().then((remembered) => {
  if (documentId !== initialDocumentId || revision !== initialRevision || openRequest !== initialOpenRequest) return;
  setDocument(remembered?.content ?? "", remembered?.name ?? null, null, {
    unsaved: remembered?.dirty, format: remembered?.format, persist: false,
  });
});
