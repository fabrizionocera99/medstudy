// Apertura dei PDF a blocchi con PDF.js: il file non viene mai letto tutto in memoria.
import * as pdfjsLib from '../vendor/pdfjs/pdf.min.mjs';
import { db, S } from './db.js';

const base = new URL('../vendor/pdfjs/', import.meta.url).href;
pdfjsLib.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs';

const CHUNK = 256 * 1024;

export async function openPdf(file) {
  const first = new Uint8Array(await file.slice(0, Math.min(file.size, CHUNK)).arrayBuffer());
  const transport = new pdfjsLib.PDFDataRangeTransport(file.size, first);
  transport.requestDataRange = (begin, end) => {
    file.slice(begin, end).arrayBuffer().then(
      (buf) => transport.onDataRange(begin, new Uint8Array(buf)),
      (err) => console.error('Lettura blocco fallita', err),
    );
  };
  const task = pdfjsLib.getDocument({
    range: transport,
    length: file.size,
    rangeChunkSize: CHUNK,
    disableAutoFetch: true,
    disableStream: true,
    cMapUrl: base + 'cmaps/',
    cMapPacked: true,
    standardFontDataUrl: base + 'standard_fonts/',
    wasmUrl: base + 'wasm/',
    iccUrl: base + 'iccs/',
    isEvalSupported: false,
  });
  return task.promise;
}

// Indice originale del PDF, appiattito: [{ title, page, level }]
export async function readOutline(pdf) {
  const outline = await pdf.getOutline();
  if (!outline || !outline.length) return [];
  const flat = [];
  const walk = async (items, level) => {
    for (const it of items) {
      let page = null;
      try {
        let dest = it.dest;
        if (typeof dest === 'string') dest = await pdf.getDestination(dest);
        if (Array.isArray(dest) && dest[0]) {
          page = typeof dest[0] === 'number' ? dest[0] + 1 : (await pdf.getPageIndex(dest[0])) + 1;
        }
      } catch { /* destinazione non valida */ }
      flat.push({ title: (it.title || '').trim() || 'Senza titolo', page, level });
      if (it.items && it.items.length && level < 3) await walk(it.items, level + 1);
    }
  };
  await walk(outline, 0);
  return flat;
}

export async function pageText(pdf, n) {
  const page = await pdf.getPage(n);
  const tc = await page.getTextContent();
  let out = '';
  for (const item of tc.items) {
    if (typeof item.str !== 'string') continue;
    out += item.str;
    out += item.hasEOL ? '\n' : (item.str.endsWith(' ') ? '' : ' ');
  }
  page.cleanup();
  return out.replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').trim();
}

// Estrazione del testo in sottofondo, ripresa da dove si era fermata.
export async function extractAllText(pdf, doc, { onProgress, shouldStop } = {}) {
  let start = (doc.textDone || 0) + 1;
  let withText = doc.textChars || 0;
  const batch = [];
  for (let n = start; n <= pdf.numPages; n++) {
    if (shouldStop && shouldStop()) break;
    let text = '';
    try { text = await pageText(pdf, n); } catch { text = ''; }
    withText += text.length;
    batch.push({ key: `${doc.id}:${n}`, docId: doc.id, page: n, text });
    if (batch.length >= 25 || n === pdf.numPages) {
      await db.putMany(S.pagetext, batch.splice(0));
      doc.textDone = n;
      doc.textChars = withText;
      doc.textStatus = n === pdf.numPages ? 'done' : 'partial';
      doc.hasText = withText > n * 20;
      await db.update(S.documents, doc.id, { textDone: doc.textDone, textChars: doc.textChars, textStatus: doc.textStatus, hasText: doc.hasText });
      onProgress && onProgress(n, pdf.numPages);
      // lascia respirare l'interfaccia
      await new Promise((r) => setTimeout(r, 0));
    }
  }
  return doc;
}

export { pdfjsLib };
