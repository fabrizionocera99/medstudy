// Crea un PDF temporaneo con le sole pagine scelte, stampando su ognuna il numero di pagina originale.
// pdf-lib deve leggere il file intero: lo si fa solo qui, su richiesta.
import { PDFDocument, StandardFonts, rgb } from '../vendor/pdf-lib.esm.min.js';

export async function extractPages(file, from, to, label, onProgress) {
  const bytes = await file.arrayBuffer();
  onProgress && onProgress('apertura');
  const src = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false });
  const out = await PDFDocument.create();
  out.setTitle(`${label} · pp. ${from}-${to}`);
  out.setProducer('MedStudy');
  const indices = [];
  for (let i = from; i <= to; i++) indices.push(i - 1);
  onProgress && onProgress('copia');
  const pages = await out.copyPages(src, indices);
  const font = await out.embedFont(StandardFonts.HelveticaBold);
  pages.forEach((p, k) => {
    out.addPage(p);
    const n = from + k;
    const text = `Sbobina p. ${n}`;
    const size = 9;
    const w = font.widthOfTextAtSize(text, size);
    const { width, height } = p.getSize();
    const box = p.getCropBox ? p.getCropBox() : { x: 0, y: 0, width, height };
    const x = box.x + box.width - w - 14;
    const y = box.y + box.height - 16;
    p.drawRectangle({ x: x - 4, y: y - 3, width: w + 8, height: size + 6, color: rgb(1, 1, 1), opacity: 0.9 });
    p.drawText(text, { x, y, size, font, color: rgb(0.1, 0.2, 0.55) });
  });
  onProgress && onProgress('salvataggio');
  const data = await out.save({ useObjectStreams: true });
  return new Blob([data], { type: 'application/pdf' });
}

export function safeFileName(s) {
  return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').slice(0, 60) || 'estratto';
}
