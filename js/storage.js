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
  await db.blobPut(id, file);
  onProgress && onProgress(1);
  return 'idb';
}

export async function getFile(id, storage) {
  if (storage === 'opfs') {
    const dir = await opfsDir();
    const handle = await dir.getFileHandle(id);
    return handle.getFile();
  }
  const blob = await db.blobGet(id);
  if (!blob) throw new Error('File non trovato nell\'archivio.');
  return blob;
}

export async function deleteFile(id, storage) {
  if (storage === 'opfs') {
    const dir = await opfsDir();
    if (dir) { try { await dir.removeEntry(id); } catch { /* già assente */ } }
  } else {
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
