// Local history of recently opened documents, stored in IndexedDB so that
// File System Access handles can be kept alongside a snapshot of the content.
const RecentDocuments = (() => {
  const DB_NAME = "markdown-viewer";
  const STORE = "recent-documents";
  const LIMIT = 10;
  let dbPromise = null;

  function openDb() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, 3);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
          if (db.objectStoreNames.contains("settings")) db.deleteObjectStore("settings");
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      dbPromise.catch(() => { dbPromise = null; });
    }
    return dbPromise;
  }

  async function run(mode, action) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = action(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request ? request.result : undefined);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  }

  function newId() {
    return window.crypto && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }

  async function list() {
    const entries = await run("readonly", (store) => store.getAll());
    return entries.sort((a, b) => b.openedAt - a.openedAt);
  }

  function get(id) {
    return run("readonly", (store) => store.get(id));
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
    return entries.find((entry) => !entry.handle && entry.name === name &&
      entry.content === content && (lastModified === undefined || entry.lastModified === lastModified)) || null;
  }

  function update(id, changes) {
    return run("readwrite", (store) => {
      const request = store.get(id);
      request.onsuccess = () => {
        if (request.result) store.put({ ...request.result, ...changes });
      };
      return request;
    });
  }

  async function record({ id, name, content, handle, file }) {
    if (!file && handle) {
      try {
        file = await handle.getFile();
      } catch (err) {
        console.warn("Could not read recent file metadata; keeping the saved snapshot.", err);
      }
    }
    const changes = {
      name,
      content,
      handle: handle || null,
      openedAt: Date.now(),
      size: file ? file.size : new Blob([content]).size,
    };
    if (file) changes.lastModified = file.lastModified;
    if (id) {
      await update(id, changes);
      return;
    }

    const entries = await list();
    const match = await findMatch(entries, name, content, handle, file?.lastModified);
    if (match) {
      await update(match.id, changes);
      return;
    }

    await run("readwrite", (store) => {
      store.put({ id: newId(), ...changes });
      entries.slice(LIMIT - 1).forEach((e) => store.delete(e.id));
    });
  }

  function remove(id) {
    return run("readwrite", (store) => store.delete(id));
  }

  function clear() {
    return run("readwrite", (store) => store.clear());
  }

  return { list, get, record, remove, clear, LIMIT };
})();
