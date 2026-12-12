// Local history of recently opened documents, stored in IndexedDB so that
// File System Access handles can be kept alongside a snapshot of the content.
const RecentDocuments = (() => {
  const DB_NAME = "markdown-viewer";
  const STORE = "recent-documents";
  const CONTENT = "recent-document-content";
  const APP_STATE = "app-state";
  const RECOVERY_GENERATION = "recovery-generation";
  const CLEAR_MARKER = "history-clear-marker";
  const LIMIT = 10;
  let dbPromise = null;
  let mutation = Promise.resolve();

  function openDb() {
    if (!dbPromise) {
      const pending = new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, 5);
        let blocked = false;
        request.onupgradeneeded = () => {
          const db = request.result;
          const store = db.objectStoreNames.contains(STORE) ? request.transaction.objectStore(STORE) :
            db.createObjectStore(STORE, { keyPath: "id" });
          const content = db.objectStoreNames.contains(CONTENT) ? request.transaction.objectStore(CONTENT) :
            db.createObjectStore(CONTENT);
          if (!db.objectStoreNames.contains(APP_STATE)) db.createObjectStore(APP_STATE);
          const cursor = store.openCursor();
          cursor.onsuccess = () => {
            const row = cursor.result;
            if (!row) return;
            const { content: text, ...metadata } = row.value;
            if (typeof text === "string") {
              content.put(text, metadata.id);
              row.update({ ...metadata, size: metadata.size ?? new Blob([text]).size, excerpt: excerpt(text) });
            }
            row.continue();
          };
          if (db.objectStoreNames.contains("settings")) db.deleteObjectStore("settings");
        };
        request.onblocked = () => {
          blocked = true;
          reject(new Error("Close other Markdown Viewer tabs to upgrade recent history."));
        };
        request.onsuccess = () => {
          const db = request.result;
          if (blocked) {
            db.close();
            return;
          }
          db.onversionchange = db.onclose = () => {
            db.close();
            if (dbPromise === pending) dbPromise = null;
          };
          resolve(db);
        };
        request.onerror = () => reject(request.error);
      });
      dbPromise = pending;
      pending.catch(() => { if (dbPromise === pending) dbPromise = null; });
    }
    return dbPromise;
  }

  function mutate(action) {
    const pending = mutation.then(action);
    mutation = pending.catch(() => {});
    return pending;
  }

  async function run(mode, action, includeContent = false, signal) {
    if (signal?.aborted) throw new DOMException("The operation was cancelled.", "AbortError");
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(includeContent ? [STORE, CONTENT] : STORE, mode);
      if (signal?.aborted) {
        transaction.abort();
        reject(new DOMException("The operation was cancelled.", "AbortError"));
        return;
      }
      const abort = () => {
        try { transaction.abort(); } catch { /* The transaction has already finished. */ }
      };
      signal?.addEventListener("abort", abort, { once: true });
      const result = action(transaction.objectStore(STORE), includeContent ? transaction.objectStore(CONTENT) : null);
      transaction.oncomplete = () => {
        signal?.removeEventListener("abort", abort);
        try {
          resolve(typeof result === "function" ? result() : result?.result);
        } catch (error) {
          reject(error);
        }
      };
      transaction.onerror = () => {
        signal?.removeEventListener("abort", abort);
        reject(transaction.error);
      };
      transaction.onabort = () => {
        signal?.removeEventListener("abort", abort);
        reject(signal?.aborted ? new DOMException("The operation was cancelled.", "AbortError") :
          transaction.error ?? new Error("Recent history transaction was aborted."));
      };
    });
  }

  function newId() {
    return window.crypto && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }

  async function list() {
    await mutation;
    return (await readSnapshot()).entries;
  }

  function snapshot(rows) {
    const marker = rows.find((entry) => entry.id === CLEAR_MARKER);
    return {
      entries: rows.filter((entry) => entry.id !== CLEAR_MARKER).sort((a, b) => b.openedAt - a.openedAt),
      clearVersion: marker?.version,
      clearedAt: marker?.clearedAt,
      removedAt: marker?.removedAt,
    };
  }

  async function readSnapshot() {
    return snapshot(await run("readonly", (store) => store.getAll()));
  }

  function get(id) {
    return run("readonly", (store, content) => {
      const metadata = store.get(id);
      const text = content.get(id);
      return () => {
        if (!metadata.result) return undefined;
        if (typeof text.result !== "string") throw new Error("Recent document content is missing.");
        return { ...metadata.result, content: text.result };
      };
    }, true);
  }

  function readContent(id) {
    return run("readonly", (_store, content) => content.get(id), true);
  }

  function excerpt(text) {
    return text.slice(0, 1000).replace(/\s+/g, " ").trim().slice(0, 120);
  }

  async function isSameFile(a, b) {
    try {
      return await a.isSameEntry(b);
    } catch (err) {
      console.warn("Could not compare recent file handles.", err);
      return false;
    }
  }

  // Entries with handles are matched by file identity; entries without handles
  // are matched by name, contents, and available modification time.
  async function findMatch(entries, name, content, handle, lastModified) {
    if (handle) {
      for (const entry of entries) {
        if (entry.handle && await isSameFile(entry.handle, handle)) return entry;
      }
      return null;
    }
    for (const entry of entries) {
      if (!entry.handle && entry.name === name && (lastModified === undefined || entry.lastModified === lastModified) &&
          await readContent(entry.id) === content) return entry;
    }
    return null;
  }

  function record(entry, isCurrent = () => true, signal) {
    const openedAt = Number.isFinite(entry.openedAt) ? entry.openedAt : performance.timeOrigin + performance.now();
    return mutate(() => saveEntry({ ...entry, openedAt,
      startedAt: entry.startedAt ?? openedAt, contentAt: entry.contentAt ?? openedAt }, isCurrent, signal));
  }

  async function saveEntry({ id, name, content, handle, file, format, size, lastModified, openedAt, startedAt, contentAt }, isCurrent, signal) {
    if (!isCurrent() || signal?.aborted) return;
    let before = await readSnapshot();
    if (!isCurrent() || signal?.aborted) return;
    if (before.clearedAt !== undefined && startedAt <= before.clearedAt) return;
    const { clearVersion } = before;
    if (!file && handle) {
      try {
        file = await handle.getFile();
      } catch (err) {
        console.warn("Could not read recent file metadata; keeping the saved snapshot.", err);
      }
    }
    const changes = {
      name,
      handle: handle || null,
      openedAt,
      contentAt,
      excerpt: excerpt(content),
      size: size ?? file?.size ?? new Blob([content]).size,
      lastModified: file?.lastModified ?? lastModified,
      format,
      version: newId(),
    };
    for (let attempt = 0; attempt < 8; attempt++) {
      if (!isCurrent() || signal?.aborted) return;
      const { entries } = before;
      const match = id ? entries.find((entry) => entry.id === id)
        : await findMatch(entries, name, content, handle, changes.lastModified);
      if (id && !match) return;
      if (match && (match.contentAt ?? match.openedAt) > contentAt) return;
      // Do not reinsert a missing row from older work or retain identities of deleted documents.
      if (!match && before.removedAt !== undefined && startedAt <= before.removedAt) return;
      const { removedAt } = before;
      let committed = false;
      // File identity checks are asynchronous, so verify their snapshot inside the write transaction.
      await run("readwrite", (store, text) => {
        const request = store.getAll();
        request.onsuccess = () => {
          before = snapshot(request.result);
          if (!isCurrent() || before.clearVersion !== clearVersion || before.removedAt !== removedAt || before.entries.length !== entries.length ||
              before.entries.some((entry, index) => entry.id !== entries[index].id || entry.version !== entries[index].version)) return;
          const key = match?.id ?? newId();
          const updated = { id: key, ...changes, openedAt: Math.max(openedAt, match?.openedAt ?? 0) };
          const newest = [...entries.filter((entry) => entry !== match), updated]
            .sort((a, b) => b.openedAt - a.openedAt);
          if (newest.slice(0, LIMIT).some((entry) => entry.id === key)) {
            store.put(updated);
            text.put(content, key);
          }
          for (const entry of newest.slice(LIMIT)) {
            store.delete(entry.id);
            text.delete(entry.id);
          }
          committed = true;
        };
      }, true, signal);
      if (committed || !isCurrent() || before.clearVersion !== clearVersion) return;
    }
    throw new Error("Recent history changed repeatedly in another tab. Try again.");
  }

  function remove(id) {
    const removedAt = performance.timeOrigin + performance.now();
    return mutate(() => run("readwrite", (store, text) => {
      const request = store.get(CLEAR_MARKER);
      request.onsuccess = () => {
        const marker = request.result;
        store.put({ ...marker, id: CLEAR_MARKER, removedAt: Math.max(marker?.removedAt ?? 0, removedAt) });
        store.delete(id);
        text.delete(id);
      };
    }, true));
  }

  function clear() {
    const clearedAt = performance.timeOrigin + performance.now();
    return mutate(() => run("readwrite", (store, text) => {
      store.clear();
      text.clear();
      store.put({ id: CLEAR_MARKER, version: newId(), clearedAt });
    }, true));
  }

  async function getRecoveryGeneration() {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      try {
        const request = db.transaction(APP_STATE, "readonly").objectStore(APP_STATE).get(RECOVERY_GENERATION);
        request.onsuccess = () => resolve(request.result ?? null);
        request.onerror = () => reject(request.error);
      } catch (error) {
        reject(error);
      }
    });
  }

  async function setRecoveryGeneration(generation) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      try {
        const transaction = db.transaction(APP_STATE, "readwrite");
        transaction.objectStore(APP_STATE).put(generation, RECOVERY_GENERATION);
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error ?? new Error("Could not update recovery generation."));
      } catch (error) {
        reject(error);
      }
    });
  }

  return { list, get, record, remove, clear, getRecoveryGeneration, setRecoveryGeneration, LIMIT };
})();
