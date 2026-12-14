// Ricerca nel testo estratto delle sbobine. Scorre le pagine senza caricarle tutte insieme.
import { db, S } from './db.js';

export function normalize(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[’'`´]/g, "'")
    .replace(/[“”«»]/g, '"')
    .replace(/[-‐-―]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function snippet(text, idx, len) {
  const start = Math.max(0, idx - 60);
  const end = Math.min(text.length, idx + len + 60);
  return {
    before: (start > 0 ? '…' : '') + text.slice(start, idx),
    match: text.slice(idx, idx + len),
    after: text.slice(idx + len, end) + (end < text.length ? '…' : ''),
  };
}

// Cerca una frase (tutte le parole, in ordine) e restituisce pagine e anteprime.
export async function searchDoc(docId, query, { from = 1, to = Infinity, limit = 300 } = {}) {
  const q = normalize(query);
  if (q.length < 2) return { results: [], total: 0, truncated: false };
  const results = [];
  let total = 0;
  await db.iterate(S.pagetext, 'docId', docId, (row) => {
    if (row.page < from || row.page > to || !row.text) return true;
    const flat = row.text.replace(/\s+/g, ' ');
    const norm = normalize(flat);
    let idx = norm.indexOf(q);
    if (idx === -1) return true;
    let count = 0;
    let firstIdx = idx;
    while (idx !== -1) { count++; idx = norm.indexOf(q, idx + q.length); }
    total += count;
    // la normalizzazione non cambia la lunghezza per i caratteri latini comuni
    if (results.length < limit) results.push({ page: row.page, count, ...snippet(flat, firstIdx, q.length) });
    return true;
  });
  results.sort((a, b) => a.page - b.page);
  return { results, total, truncated: results.length >= limit };
}
