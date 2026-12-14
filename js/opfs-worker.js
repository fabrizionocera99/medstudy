// Scrive un file nell'archivio OPFS a blocchi, per i browser senza createWritable.
self.onmessage = async (e) => {
  const { dir, name, file } = e.data;
  try {
    const root = await navigator.storage.getDirectory();
    const d = await root.getDirectoryHandle(dir, { create: true });
    const fh = await d.getFileHandle(name, { create: true });
    const access = await fh.createSyncAccessHandle();
    const CHUNK = 4 * 1024 * 1024;
    let at = 0;
    access.truncate(0);
    while (at < file.size) {
      const buf = new Uint8Array(await file.slice(at, at + CHUNK).arrayBuffer());
      access.write(buf, { at });
      at += buf.byteLength;
      self.postMessage({ type: 'progress', done: at, total: file.size });
    }
    access.flush();
    access.close();
    self.postMessage({ type: 'done' });
  } catch (err) {
    self.postMessage({ type: 'error', message: String(err && err.message || err) });
  }
};
