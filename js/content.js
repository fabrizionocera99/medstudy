// Contenuti importati: verifica dei riferimenti, duplicati, salvataggio.
import { db, S, uid } from './db.js';
import { norm, similarity } from './protocol.js';

// Cerca ogni citazione nel testo della pagina indicata, poi nel resto della sbobina.
// Esiti: trovata, altra_pagina, simile, non_trovata, non_verificabile.
export async function verifyRefs(pkg, doc) {
  if (!doc || !doc.hasText) {
    for (const it of pkg.items) for (const r of it.refs) r.status = 'non_verificabile';
    return;
  }
  const cache = new Map();
  const pageText = async (n) => {
    if (!cache.has(n)) {
      const row = await db.get(S.pagetext, `${doc.id}:${n}`);
      cache.set(n, row ? norm(row.text) : null);
    }
    return cache.get(n);
  };
  let all = null; // testo di tutte le pagine, caricato solo se serve
  for (const it of pkg.items) {
    for (const r of it.refs) {
      const q = norm(r.quote);
      if (!q || q.length < 8) { r.status = r.page ? 'non_verificabile' : 'non_trovata'; continue; }
      if (r.page) {
        const t = await pageText(r.page);
        if (t === null) { r.status = 'non_verificabile'; continue; }
        // la citazione può continuare sulla pagina successiva
        const t2 = (t + ' ' + ((await pageText(r.page + 1)) || '')).trim();
        if (t.includes(q) || t2.includes(q)) { r.status = 'trovata'; continue; }
      }
      if (!all) {
        all = [];
        await db.iterate(S.pagetext, 'docId', doc.id, (row) => { all.push([row.page, norm(row.text)]); });
      }
      const hit = all.find(([, t]) => t.includes(q));
      if (hit) { r.status = 'altra_pagina'; r.foundPage = hit[0]; continue; }
      // somiglianza: almeno l'85% delle parole della citazione presenti nella pagina indicata
      if (r.page) {
        const t = await pageText(r.page);
        const words = q.split(' ').filter((w) => w.length > 3);
        if (t && words.length >= 4) {
          const present = words.filter((w) => t.includes(w)).length / words.length;
          if (present >= 0.85) { r.status = 'simile'; continue; }
        }
      }
      r.status = 'non_trovata';
    }
  }
}

export const REF_LABEL = {
  trovata: 'Citazione trovata',
  altra_pagina: 'Trovata in un\'altra pagina',
  simile: 'Citazione simile, non identica',
  non_trovata: 'Citazione non trovata',
  non_verificabile: 'Non verificabile',
  da_verificare: 'Da verificare',
};

// Segna i duplicati rispetto ai contenuti già presenti e all'interno del pacchetto.
export async function markDuplicates(pkg, target) {
  const existing = [];
  if (target.lessonId) existing.push(...await db.byIndex(S.items, 'lessonId', target.lessonId));
  else if (target.examId) existing.push(...(await db.byIndex(S.items, 'examId', target.examId)).filter((x) => x.docId === target.docId));
  const same = existing.filter((x) => x.type === pkg.type);
  const seen = [];
  for (const it of pkg.items) {
    if (!it.data || !it.key) continue;
    const k = norm(it.key);
    const twin = same.find((x) => norm(x.key) === k || similarity(x.key, it.key) >= 0.85);
    if (twin) it.duplicate = 'già presente';
    else if (seen.some((s) => s === k || similarity(s, k) >= 0.85)) it.duplicate = 'ripetuto nel pacchetto';
    seen.push(k);
  }
}

export function cleanTopic(t) {
  const s = String(t || '').replace(/\s+/g, ' ').trim().replace(/[.:;]+$/, '');
  return s ? s[0].toUpperCase() + s.slice(1) : '';
}

export async function saveItems(pkg, target, selected) {
  const now = new Date().toISOString();
  const batchId = uid();
  const rows = pkg.items.filter((it) => selected.has(it.n) && it.data && !it.errors.length).map((it) => ({
    id: uid(),
    type: pkg.type,
    examId: target.examId,
    lessonId: target.lessonId || null,
    docId: target.docId || null,
    requestId: pkg.requestId || null,
    aiId: it.aiId || null,
    topic: cleanTopic(it.topic),
    batchId,
    difficulty: it.difficulty || '',
    data: it.data,
    key: it.key,
    refs: it.refs,
    external: it.external,
    durationMin: pkg.durationMin || null,
    createdAt: now,
    updatedAt: now,
    edited: !!it.edited,
  }));
  if (rows.length) await db.putMany(S.items, rows);
  if (pkg.requestId) {
    const req = await db.get(S.requests, pkg.requestId);
    if (req) await db.put(S.requests, { ...req, importedAt: now, imports: (req.imports || 0) + 1 });
  }
  return rows.length;
}
