// Archivio delle sbobine PDF: il file originale si salva una volta sola.
// Primo tentativo: archivio file del browser (OPFS). Riserva: IndexedDB.
import { db } from './db.js';

const DIR = 'sbobine';

async function opfsDir() {
  if (!navigator.storage || !navigator.storage.getDirectory) return null;
  try {
    const root = await navigator.storage.getDirectory();
    return await root.getDirectoryHandle(DIR, { create: true });
  } catch {
    return null;
  }
}

function writeWithWorker(name, file, onProgress) {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./opfs-worker.js', import.meta.url), { type: 'module' });
    w.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'progress') onProgress && onProgress(m.done / m.total);
      if (m.type === 'done') { w.terminate(); resolve(); }
      if (m.type === 'error') { w.terminate(); reject(new Error(m.message)); }
    };
    w.onerror = (e) => { w.terminate(); reject(new Error(e.message || 'Errore del worker')); };
    w.postMessage({ dir: DIR, name, file });
  });
}

// Restituisce il tipo di archivio usato: 'opfs' oppure 'idb'
export async function saveFile(id, file, onProgress) {
  const dir = await opfsDir();
  if (dir) {
    try {
      const handle = await dir.getFileHandle(id, { create: true });
      if (handle.createWritable) {
        const writable = await handle.createWritable();
        const total = file.size;
        let done = 0;
        const reader = file.stream().getReader();
        for (;;) {
          const { value, done: end } = await reader.read();
          if (end) break;
          await writable.write(value);
          done += value.byteLength;
          onProgress && onProgress(done / total);
        }
        await writable.close();
      } else {
        await writeWithWorker(id, file, onProgress);
      }
      const check = await (await dir.getFileHandle(id)).getFile();
      if (check.size !== file.size) throw new Error('Copia incompleta');
      return 'opfs';
    } catch (err) {
      console.warn('OPFS non disponibile, uso IndexedDB', err);
      try { await dir.removeEntry(id); } catch { /* niente */ }
    }
  }
  // Riserva: il file a blocchi da 4 MB nel database (funziona anche dove OPFS e i Blob in IndexedDB no)
  const CH = 4 * 1024 * 1024;
  let i = 0;
  for (let at = 0; at < file.size; at += CH, i++) {
    const buf = await file.slice(at, at + CH).arrayBuffer();
    await db.blobPut(`${id}:${i}`, buf);
    onProgress && onProgress(Math.min(1, (at + CH) / file.size));
  }
  await db.blobPut(id, { chunks: i, size: file.size, chunkSize: CH, type: 'application/pdf' });
  return 'idb';
}

// File letto a blocchi dal database: carica in memoria solo i pezzi richiesti.
class ChunkedFile {
  constructor(id, meta) { this.id = id; this.size = meta.size; this.cs = meta.chunkSize; this.n = meta.chunks; this.type = meta.type; }
  slice(begin = 0, end = this.size) {
    const self = this;
    begin = Math.max(0, begin); end = Math.min(this.size, end);
    return {
      size: end - begin,
      async arrayBuffer() {
        const out = new Uint8Array(end - begin);
        for (let c = Math.floor(begin / self.cs); c * self.cs < end; c++) {
          const buf = new Uint8Array(await db.blobGet(`${self.id}:${c}`));
          const cStart = c * self.cs;
          const from = Math.max(begin, cStart), to = Math.min(end, cStart + buf.byteLength);
          out.set(buf.subarray(from - cStart, to - cStart), from - begin);
        }
        return out.buffer;
      },
    };
  }
  arrayBuffer() { return this.slice(0, this.size).arrayBuffer(); }
}

export async function getFile(id, storage) {
  if (storage === 'opfs') {
    const dir = await opfsDir();
    const handle = await dir.getFileHandle(id);
    return handle.getFile();
  }
  const rec = await db.blobGet(id);
  if (!rec) throw new Error('File non trovato nell\'archivio.');
  if (rec instanceof Blob) return rec;
  return new ChunkedFile(id, rec);
}

export async function deleteFile(id, storage) {
  if (storage === 'opfs') {
    const dir = await opfsDir();
    if (dir) { try { await dir.removeEntry(id); } catch { /* già assente */ } }
  } else {
    const rec = await db.blobGet(id);
    if (rec && rec.chunks) for (let i = 0; i < rec.chunks; i++) await db.blobDel(`${id}:${i}`);
    await db.blobDel(id);
  }
}

export async function storageInfo() {
  const info = { persisted: null, usage: null, quota: null };
  if (navigator.storage) {
    if (navigator.storage.persisted) info.persisted = await navigator.storage.persisted();
    if (navigator.storage.estimate) {
      const e = await navigator.storage.estimate();
      info.usage = e.usage; info.quota = e.quota;
    }
  }
  return info;
}

export async function requestPersistence() {
  if (navigator.storage && navigator.storage.persist) return navigator.storage.persist();
  return false;
}
