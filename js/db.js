// Database locale (IndexedDB). Nessun dato lascia il dispositivo.
const DB_NAME = 'medstudy';
const DB_VERSION = 2;

export const S = {
  exams: 'exams',         // { id, name, examDate, color, createdAt }
  documents: 'documents', // { id, examId, name, size, lastModified, pageCount, fingerprint, outline, textStatus, textDone, hasText, storage, lastPage, createdAt }
  pagetext: 'pagetext',   // { key: docId:page, docId, page, text }
  lessons: 'lessons',     // { id, examId, docId, title, from, to, createdAt }
  bookmarks: 'bookmarks', // { id, docId, page, label, createdAt }
  settings: 'settings',   // { key, value }
  requests: 'requests',   // { id (codice richiesta), examId, lessonId, docId, type, from, to, options, createdAt, importedAt }
  items: 'items',         // { id, type, examId, lessonId, docId, requestId, aiId, topic, difficulty, data, refs, external, createdAt, updatedAt, edited }
};

let dbPromise = null;

export function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      const mk = (name, keyPath, indexes = []) => {
        if (db.objectStoreNames.contains(name)) return;
        const s = db.createObjectStore(name, { keyPath });
        indexes.forEach((i) => s.createIndex(i, i));
      };
      mk(S.exams, 'id');
      mk(S.documents, 'id', ['examId']);
      mk(S.pagetext, 'key', ['docId']);
      mk(S.lessons, 'id', ['examId', 'docId']);
      mk(S.bookmarks, 'id', ['docId']);
      mk(S.settings, 'key');
      mk(S.requests, 'id', ['lessonId']);
      mk(S.items, 'id', ['lessonId', 'examId', 'requestId', 'type']);
      // archivio di riserva per i PDF quando il browser non offre OPFS
      if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('Chiudi le altre schede di MedStudy e ricarica.'));
  });
  return dbPromise;
}

const wrap = (req) => new Promise((resolve, reject) => {
  req.onsuccess = () => resolve(req.result);
  req.onerror = () => reject(req.error);
});

async function tx(stores, mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(stores, mode);
    let result;
    Promise.resolve(fn(t)).then((r) => { result = r; }, reject);
    t.oncomplete = () => resolve(result);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('Operazione annullata'));
  });
}

export const db = {
  get: (store, key) => tx(store, 'readonly', (t) => wrap(t.objectStore(store).get(key))),
  all: (store) => tx(store, 'readonly', (t) => wrap(t.objectStore(store).getAll())),
  byIndex: (store, index, value) => tx(store, 'readonly', (t) => wrap(t.objectStore(store).index(index).getAll(value))),
  count: (store, index, value) => tx(store, 'readonly', (t) => wrap(index ? t.objectStore(store).index(index).count(value) : t.objectStore(store).count())),
  put: (store, value) => tx(store, 'readwrite', (t) => wrap(t.objectStore(store).put(value))),
  putMany: (store, values) => tx(store, 'readwrite', (t) => { const s = t.objectStore(store); values.forEach((v) => s.put(v)); }),
  del: (store, key) => tx(store, 'readwrite', (t) => wrap(t.objectStore(store).delete(key))),
  async delByIndex(store, index, value) {
    return tx(store, 'readwrite', (t) => new Promise((resolve, reject) => {
      const req = t.objectStore(store).index(index).openKeyCursor(IDBKeyRange.only(value));
      req.onsuccess = () => {
        const c = req.result;
        if (!c) return resolve();
        t.objectStore(store).delete(c.primaryKey);
        c.continue();
      };
      req.onerror = () => reject(req.error);
    }));
  },
  // Scorre i record di un indice senza caricarli tutti in memoria.
  async iterate(store, index, value, onRow) {
    return tx(store, 'readonly', (t) => new Promise((resolve, reject) => {
      const req = t.objectStore(store).index(index).openCursor(IDBKeyRange.only(value));
      req.onsuccess = () => {
        const c = req.result;
        if (!c) return resolve();
        if (onRow(c.value) === false) return resolve();
        c.continue();
      };
      req.onerror = () => reject(req.error);
    }));
  },
  // Aggiorna solo alcuni campi di un record, leggendo e scrivendo nella stessa transazione.
  update(store, key, patch) {
    return tx(store, 'readwrite', (t) => new Promise((resolve, reject) => {
      const s = t.objectStore(store);
      const g = s.get(key);
      g.onsuccess = () => {
        if (!g.result) return resolve(null);
        const v = { ...g.result, ...(typeof patch === 'function' ? patch(g.result) : patch) };
        s.put(v);
        resolve(v);
      };
      g.onerror = () => reject(g.error);
    }));
  },
  async getSetting(key, fallback) {
    const r = await this.get(S.settings, key);
    return r ? r.value : fallback;
  },
  setSetting: (key, value) => db.put(S.settings, { key, value }),
  blobPut: (key, blob) => tx('blobs', 'readwrite', (t) => wrap(t.objectStore('blobs').put(blob, key))),
  blobGet: (key) => tx('blobs', 'readonly', (t) => wrap(t.objectStore('blobs').get(key))),
  blobDel: (key) => tx('blobs', 'readwrite', (t) => wrap(t.objectStore('blobs').delete(key))),
};

export function uid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}
