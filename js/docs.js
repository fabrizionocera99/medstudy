// Gestione delle sbobine: importazione, apertura, estrazione del testo in sottofondo.
import { db, S, uid } from './db.js';
import { saveFile, getFile, deleteFile } from './storage.js';
import { openPdf, readOutline, extractAllText } from './pdf.js';

const open = new Map(); // docId -> Promise<{ pdf, file }>
const listeners = new Set();
let extracting = null;   // { docId, done, total }
const queue = [];

export function onExtractProgress(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function extractionState() { return extracting; }
function emit() { listeners.forEach((fn) => { try { fn(extracting); } catch { /* vista chiusa */ } }); }

export async function loadPdf(doc) {
  if (open.has(doc.id)) return open.get(doc.id);
  // tiene aperte al massimo due sbobine
  if (open.size >= 2) {
    const [oldId, oldP] = open.entries().next().value;
    if (!extracting || extracting.docId !== oldId) {
      open.delete(oldId);
      oldP.then(({ pdf }) => pdf.destroy()).catch(() => {});
    }
  }
  const p = (async () => {
    const file = await getFile(doc.id, doc.storage);
    const pdf = await openPdf(file);
    return { pdf, file };
  })();
  open.set(doc.id, p);
  p.catch(() => open.delete(doc.id));
  return p;
}

export async function importPdf(file, examId, onStep) {
  if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
    throw new Error('Il file non è un PDF.');
  }
  const id = uid();
  onStep && onStep('copia', 0);
  const storage = await saveFile(id, file, (f) => onStep && onStep('copia', f));
  onStep && onStep('analisi', 0);
  let pdf;
  try {
    pdf = await openPdf(await getFile(id, storage));
  } catch (err) {
    await deleteFile(id, storage);
    const name = err && err.name;
    const detail = `${name || 'Errore'}: ${(err && err.message) || err}`;
    console.error('Apertura PDF fallita', err);
    if (name === 'PasswordException') throw new Error('Questo PDF è protetto da password: MedStudy non può aprirlo.');
    if (name === 'InvalidPDFException') throw new Error(`Il file non sembra un PDF valido. (${detail})`);
    throw new Error(`Il PDF non si apre su questo browser. Dettaglio tecnico da inviare: ${detail}`);
  }
  const fingerprint = (pdf.fingerprints && pdf.fingerprints[0]) || null;
  let outline = [];
  try { outline = await readOutline(pdf); } catch { outline = []; }
  const doc = {
    id, examId, name: file.name.replace(/\.pdf$/i, ''), size: file.size, lastModified: file.lastModified || null,
    pageCount: pdf.numPages, fingerprint, outline, storage,
    textStatus: 'pending', textDone: 0, textChars: 0, hasText: null, lastPage: 1,
    createdAt: new Date().toISOString(),
  };
  await db.put(S.documents, doc);
  open.set(id, Promise.resolve({ pdf, file: await getFile(id, storage) }));
  queueExtraction(id);
  return doc;
}

// Scarica e importa la sbobina di prova inclusa nell'app (testo finto, 1.500 pagine).
export async function importSample(examId, onStep) {
  const res = await fetch(new URL('../esempi/sbobina-di-prova.pdf', import.meta.url));
  if (!res.ok) throw new Error('Sbobina di prova non raggiungibile: serve la connessione.');
  const blob = await res.blob();
  const file = new File([blob], 'Sbobina di prova (testo finto).pdf', { type: 'application/pdf', lastModified: Date.now() });
  return importPdf(file, examId, onStep);
}

export async function findDuplicate(fingerprintOrNull, size, name) {
  const docs = await db.all(S.documents);
  return docs.find((d) => (fingerprintOrNull && d.fingerprint === fingerprintOrNull) || (d.size === size && d.name === name.replace(/\.pdf$/i, '')));
}

export function queueExtraction(docId) {
  if (!queue.includes(docId) && (!extracting || extracting.docId !== docId)) queue.push(docId);
  if (!extracting) runQueue();
}

async function runQueue() {
  while (queue.length) {
    const docId = queue.shift();
    const doc = await db.get(S.documents, docId);
    if (!doc || doc.textStatus === 'done') continue;
    extracting = { docId, done: doc.textDone || 0, total: doc.pageCount };
    emit();
    try {
      const { pdf } = await loadPdf(doc);
      await extractAllText(pdf, doc, {
        onProgress: (done, total) => { extracting = { docId, done, total }; emit(); },
        shouldStop: () => extracting && extracting.stop,
      });
    } catch (err) {
      console.warn('Estrazione del testo interrotta', err);
    }
    extracting = null;
    emit();
  }
}

export async function resumePendingExtractions() {
  const docs = await db.all(S.documents);
  docs.filter((d) => d.textStatus !== 'done').forEach((d) => queueExtraction(d.id));
}

export async function deleteDocument(doc) {
  if (extracting && extracting.docId === doc.id) extracting.stop = true;
  const i = queue.indexOf(doc.id);
  if (i >= 0) queue.splice(i, 1);
  if (open.has(doc.id)) {
    open.get(doc.id).then(({ pdf }) => pdf.destroy()).catch(() => {});
    open.delete(doc.id);
  }
  await db.delByIndex(S.pagetext, 'docId', doc.id);
  await db.delByIndex(S.lessons, 'docId', doc.id);
  await db.delByIndex(S.bookmarks, 'docId', doc.id);
  await deleteFile(doc.id, doc.storage);
  await db.del(S.documents, doc.id);
}

// Propone le lezioni a partire dall'indice del PDF (voci di primo livello).
export function lessonsFromOutline(doc, level = 0) {
  const entries = doc.outline.filter((o) => o.level === level && o.page);
  const sorted = [...entries].sort((a, b) => a.page - b.page);
  return sorted.map((e, i) => ({
    title: e.title,
    from: e.page,
    to: i + 1 < sorted.length ? Math.max(e.page, sorted[i + 1].page - 1) : doc.pageCount,
  }));
}
