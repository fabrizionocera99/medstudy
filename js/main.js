import { db, S, uid } from './db.js';
import { h, clear, toast, modal, confirmDialog, field, icon, formatBytes, formatDate } from './ui.js';
import { importPdf, importSample, loadPdf, deleteDocument, queueExtraction, resumePendingExtractions, onExtractProgress, extractionState, lessonsFromOutline } from './docs.js';
import { Viewer } from './viewer.js';
import { searchDoc } from './search.js';
import { storageInfo, requestPersistence } from './storage.js';
import { viewCentroAI, viewImport, viewLesson } from './views-ai.js';
import { viewStudy, viewReview, viewQuiz, studyCounts, studyCard } from './study.js';
import { viewGuide } from './guide.js';
import { viewMaterial } from './material.js';

const app = document.getElementById('app');
let cleanup = [];
const COLORS = ['#3b6fd8', '#0f8b6c', '#c2410c', '#9333ea', '#be123c', '#0e7490', '#a16207'];

// ---------- Tema ----------
async function applyTheme() {
  const t = await db.getSetting('theme', 'auto');
  document.documentElement.dataset.theme = t;
}

// ---------- Router ----------
function parseHash() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, qs] = raw.split('?');
  const parts = path.split('/').filter(Boolean);
  const q = Object.fromEntries(new URLSearchParams(qs || ''));
  return { parts, q };
}

async function route() {
  cleanup.forEach((fn) => { try { fn(); } catch { /* niente */ } });
  cleanup = [];
  const { parts, q } = parseHash();
  document.body.classList.toggle('reading', parts[0] === 'leggi');
  try {
    if (!parts.length) return await viewHome();
    if (parts[0] === 'esame') return await viewExam(parts[1]);
    if (parts[0] === 'sbobina') return await viewDoc(parts[1]);
    if (parts[0] === 'leggi') return await viewReader(parts[1], q);
    if (parts[0] === 'impostazioni') return await viewSettings();
    if (parts[0] === 'centro-ai') return await viewCentroAI(app, page, q);
    if (parts[0] === 'importa') return await viewImport(app, page, q);
    if (parts[0] === 'lezione') return await viewLesson(app, page, parts[1]);
    if (parts[0] === 'studia') return await viewStudy(app, page);
    if (parts[0] === 'ripasso') return await viewReview(app, page, q);
    if (parts[0] === 'quiz') return await viewQuiz(app, page, q);
    if (parts[0] === 'istruzioni') return await viewGuide(app, page);
    if (parts[0] === 'materiale') return await viewMaterial(app, page, q);
    location.hash = '#/';
  } catch (err) {
    console.error(err);
    clear(app).appendChild(page('Errore', '#/', h('div', { class: 'card error-card' },
      h('p', null, 'Qualcosa non ha funzionato: ', String(err.message || err)),
      h('a', { class: 'btn', href: '#/' }, 'Torna alla home'))));
  }
}

function page(title, backHref, ...content) {
  return h('div', { class: backHref ? 'page' : 'page home' },
    h('header', { class: 'topbar' },
      backHref ? h('a', { class: 'icon-btn', href: backHref, 'aria-label': 'Indietro' }, icon('back'))
        : h('span', { class: 'brand' }, h('span', { class: 'brand-mark' }, icon('pulse')), 'MedStudy'),
      h('h1', null, title),
      h('a', { class: 'icon-btn', href: '#/impostazioni', 'aria-label': 'Impostazioni' }, icon('gear'))),
    h('main', { class: 'content' }, content));
}

// ---------- Home: esami ----------
async function viewHome() {
  const [exams, docs, lessons, items] = await Promise.all([db.all(S.exams), db.all(S.documents), db.all(S.lessons), db.all(S.items)]);
  const sc = studyCounts(items);
  exams.sort((a, b) => (a.examDate || '9999').localeCompare(b.examDate || '9999') || a.name.localeCompare(b.name));
  const list = h('div', { class: 'grid' });
  for (const ex of exams) {
    const nd = docs.filter((d) => d.examId === ex.id);
    const nl = lessons.filter((l) => l.examId === ex.id).length;
    const pages = nd.reduce((s, d) => s + d.pageCount, 0);
    list.appendChild(h('a', { class: 'card exam-card', href: `#/esame/${ex.id}`, style: { '--accent': ex.color } },
      h('div', { class: 'exam-bar' }),
      h('div', { class: 'exam-head' },
        h('span', { class: 'exam-avatar' }, initials(ex.name)),
        h('h3', null, ex.name)),
      dateChip(ex.examDate),
      h('div', { class: 'exam-stats' },
        h('span', null, h('b', null, fmtNum(pages)), 'pagine'),
        h('span', null, h('b', null, String(nl)), nl === 1 ? 'lezione' : 'lezioni'),
        h('span', null, h('b', null, String(nd.length)), nd.length === 1 ? 'sbobina' : 'sbobine'))));
  }
  const totPages = docs.reduce((s, d) => s + d.pageCount, 0);
  const next = exams.find((e) => e.examDate && daysTo(e.examDate) >= 0);
  const hour = new Date().getHours();
  const hello = hour < 13 ? 'Buongiorno' : hour < 18 ? 'Buon pomeriggio' : 'Buonasera';
  const sub = !exams.length ? 'Crea il primo esame e carica le sbobine in PDF. Tutto resta su questo dispositivo: nulla viene inviato online.'
    : next ? `Prossimo esame: ${next.name}, ${daysLabel(daysTo(next.examDate))}.` : 'Scegli un esame per riprendere lo studio.';
  const hero = h('section', { class: 'hero' },
    h('p', { class: 'hero-date' }, new Date().toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' })),
    h('h2', { class: 'hero-title' }, exams.length ? `${hello}, si studia` : 'Benvenuta in MedStudy'),
    h('p', { class: 'hero-sub' }, sub),
    h('div', { class: 'row wrap' },
      sc.flash || sc.quiz ? h('a', { class: 'btn primary', href: '#/studia' }, icon('cards'), sc.due ? `Ripassa oggi (${sc.due})` : 'Studia') : null,
      h('button', { class: sc.flash || sc.quiz ? 'btn' : 'btn primary', onclick: () => editExam() }, icon('plus'), 'Nuovo esame'),
      h('a', { class: 'btn', href: '#/istruzioni' }, icon('help'), 'Istruzioni')),
    exams.length ? h('div', { class: 'stat-row' },
      stat(exams.length, exams.length === 1 ? 'esame' : 'esami'),
      stat(fmtNum(totPages), 'pagine di sbobine'),
      stat(lessons.length, lessons.length === 1 ? 'lezione' : 'lezioni'),
      stat(sc.due, 'flashcard da ripassare oggi')) : null);
  const actions = exams.length ? h('div', { class: 'actions' },
    tile('#/studia', 'cards', 'Studia', sc.flash || sc.quiz ? `${sc.flash} flashcard · ${sc.quiz} quiz${sc.due ? ` · ${sc.due} da ripassare oggi` : ''}` : 'Qui troverai flashcard e quiz importati'),
    tile('#/centro-ai', 'sparkle', 'Centro AI', 'Prepara estratto e prompt per ChatGPT', true),
    tile('#/importa', 'download', 'Importa da ChatGPT', 'Incolla la risposta e controllala', true),
    tile('#/istruzioni', 'help', 'Istruzioni', 'Il percorso completo, passo per passo')) : null;
  clear(app).appendChild(page('I tuoi esami', null,
    hero,
    persistBanner(),
    actions,
    exams.length ? h('section', null, h('div', { class: 'section-head' }, h('h2', null, 'I tuoi esami', h('span', { class: 'count' }, String(exams.length)))), list) : null,
    h('div', { class: 'card sample' },
      h('h3', null, 'Vuoi provare senza caricare nulla?'),
      h('p', { class: 'muted' }, 'Crea un esame di prova con una sbobina finta di 1.500 pagine, già divisa in 30 lezioni. Puoi eliminarlo quando vuoi.'),
      h('button', { class: 'btn', onclick: sampleFlow }, 'Prova con la sbobina di esempio'))));
}

function stat(n, label) { return h('div', { class: 'stat' }, h('span', { class: 'stat-num' }, String(n)), h('span', { class: 'stat-label' }, label)); }
function tile(href, ic, title, desc, ai) {
  return h('a', { class: 'action-tile', href },
    h('span', { class: ai ? 'tile-icon ai' : 'tile-icon' }, icon(ic)),
    h('span', null, h('strong', null, title), h('span', { class: 'muted' }, desc)));
}
function initials(name) {
  const w = String(name || '?').trim().split(/\s+/).filter((x) => /^[\p{L}\p{N}]/u.test(x) && x.length > 2);
  return ((w[0] || name || '?')[0] + (w[1] ? w[1][0] : '')).toUpperCase();
}
function fmtNum(n) { return Number(n).toLocaleString('it-IT'); }
function daysTo(iso) { return Math.ceil((new Date(iso + 'T00:00:00') - new Date(new Date().toDateString())) / 86400000); }
function daysLabel(d) { return d > 1 ? `tra ${d} giorni` : d === 1 ? 'domani' : 'oggi'; }
function dateChip(iso) {
  if (!iso) return h('span', { class: 'chip none' }, icon('calendar'), 'Data d\'esame non impostata');
  const d = daysTo(iso);
  const short = new Date(iso + 'T00:00:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
  const txt = d > 1 ? `Tra ${d} giorni · ${short}` : d === 1 ? `Domani · ${short}` : d === 0 ? 'Oggi' : `Esame del ${formatDate(iso)}`;
  return h('span', { class: d >= 0 && d <= 14 ? 'chip soon' : 'chip' }, icon('calendar'), txt);
}

async function sampleFlow() {
  const label = h('p', null, 'Scarico la sbobina di prova…');
  const bar = h('div', { class: 'progress' }, h('div', { class: 'progress-fill' }));
  const overlay = h('div', { class: 'overlay' }, h('div', { class: 'modal' }, h('h2', null, 'Esame di prova'), label, bar));
  document.body.appendChild(overlay);
  try {
    const all = await db.all(S.exams);
    const ex = { id: uid(), name: 'Esame di prova', examDate: null, color: COLORS[all.length % COLORS.length], createdAt: new Date().toISOString() };
    await db.put(S.exams, ex);
    const doc = await importSample(ex.id, (step, f) => {
      if (step === 'copia') { label.textContent = `Salvataggio sul dispositivo… ${Math.round(f * 100)}%`; bar.firstChild.style.width = `${Math.round(f * 100)}%`; }
      if (step === 'analisi') label.textContent = 'Lettura dell\'indice…';
    });
    await createLessons(ex.id, doc, lessonsFromOutline(doc));
    overlay.remove();
    location.hash = `#/esame/${ex.id}`;
  } catch (err) {
    overlay.remove();
    await modal({ title: 'Prova non riuscita', body: h('p', null, String(err.message || err)) });
    route();
  }
}

function countdown(iso) {
  const d = Math.ceil((new Date(iso + 'T00:00:00') - new Date(new Date().toDateString())) / 86400000);
  if (d > 1) return `Esame tra ${d} giorni · ${formatDate(iso)}`;
  if (d === 1) return 'Esame domani';
  if (d === 0) return 'Esame oggi';
  return `Esame del ${formatDate(iso)}`;
}

function isInstalled() {
  return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
}

function installSteps() {
  return h('ol', null,
    h('li', null, 'Apri MedStudy in Safari.'),
    h('li', null, 'Tocca il pulsante Condividi (il quadrato con la freccia).'),
    h('li', null, 'Scegli "Aggiungi alla schermata Home".'),
    h('li', null, 'Da quel momento apri MedStudy dall\'icona, non da Safari.'));
}

// Chiede la conservazione persistente. Un rifiuto non è un errore: l'app funziona comunque.
async function askPersistence() {
  const ok = await requestPersistence();
  if (ok) { toast('Conservazione attivata', 'ok'); return true; }
  await db.setSetting('persistBannerDismissed', true);
  await modal({
    title: 'Nessun problema: MedStudy funziona',
    body: h('div', null,
      h('p', null, 'Safari non concede questa protezione ai siti aperti nel browser: è una sua regola, non un errore. Puoi usare MedStudy normalmente e i dati restano sul dispositivo.'),
      isInstalled()
        ? h('p', null, 'L\'app è già sulla schermata Home: Safari decide da solo quando proteggere i dati e di solito li conserva. Evita solo "Cancella cronologia e dati dei siti" nelle impostazioni di Safari.')
        : h('div', null, h('p', null, 'Per proteggere meglio i dati, aggiungi MedStudy alla schermata Home:'), installSteps()),
      h('p', { class: 'muted small' }, 'Il backup su file arriverà in una prossima versione.')),
    buttons: [{ label: 'Ho capito', value: null, kind: 'primary' }],
  });
  return false;
}

function persistBanner() {
  const box = h('div');
  storageInfo().then(async (info) => {
    const dismissed = await db.getSetting('persistBannerDismissed', false);
    if (info.persisted === false && !dismissed) {
      box.appendChild(h('div', { class: 'banner' },
        h('p', null, isInstalled()
          ? 'Consiglio: attiva la conservazione, così Safari non cancella i dati di MedStudy se il dispositivo resta senza spazio.'
          : 'Consiglio: aggiungi MedStudy alla schermata Home dell\'iPad. Così Safari protegge meglio i dati e l\'app si apre come le altre.'),
        h('div', { class: 'row wrap' },
          isInstalled()
            ? h('button', { class: 'btn primary', onclick: async () => { await askPersistence(); box.remove(); } }, 'Attiva conservazione')
            : h('button', { class: 'btn primary', onclick: () => modal({ title: 'Aggiungere MedStudy alla schermata Home', body: installSteps(), buttons: [{ label: 'Ho capito', value: null, kind: 'primary' }] }) }, 'Come fare'),
          h('button', { class: 'btn ghost', onclick: async () => { await db.setSetting('persistBannerDismissed', true); box.remove(); } }, 'Più tardi'))));
    }
  });
  return box;
}

async function editExam(exam) {
  const name = h('input', { type: 'text', required: true, value: exam ? exam.name : '', placeholder: 'Es. Patologia generale', maxlength: '120' });
  const date = h('input', { type: 'date', value: exam && exam.examDate ? exam.examDate : '' });
  const res = await modal({
    title: exam ? 'Modifica esame' : 'Nuovo esame',
    body: h('div', null, field('Nome dell\'esame', name), field('Data dell\'esame (facoltativa)', date)),
    buttons: [
      { label: 'Annulla', value: null },
      { label: 'Salva', kind: 'primary', submit: true, value: () => (name.value.trim() ? { name: name.value.trim(), examDate: date.value || null } : undefined) },
    ],
  });
  if (!res) return;
  if (exam) {
    await db.put(S.exams, { ...exam, ...res });
  } else {
    const all = await db.all(S.exams);
    const ex = { id: uid(), ...res, color: COLORS[all.length % COLORS.length], createdAt: new Date().toISOString() };
    await db.put(S.exams, ex);
    location.hash = `#/esame/${ex.id}`;
    return;
  }
  route();
}

// ---------- Esame ----------
async function viewExam(id) {
  const exam = await db.get(S.exams, id);
  if (!exam) { location.hash = '#/'; return; }
  const [docs, lessons] = await Promise.all([db.byIndex(S.documents, 'examId', id), db.byIndex(S.lessons, 'examId', id)]);
  docs.sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const fileInput = h('input', { type: 'file', accept: 'application/pdf,.pdf', multiple: true, hidden: true,
    onchange: async () => { const files = [...fileInput.files]; fileInput.value = ''; for (const f of files) await uploadFlow(f, exam); route(); } });

  const docList = h('div', { class: 'list' });
  for (const d of docs) docList.appendChild(docRow(d));
  const unsub = onExtractProgress(() => {
    const st = extractionState();
    docList.querySelectorAll('[data-doc]').forEach((row) => {
      const el = row.querySelector('.text-status');
      if (st && st.docId === row.dataset.doc) el.textContent = `Lettura del testo: ${st.done} di ${st.total} pagine`;
    });
  });
  cleanup.push(unsub);

  const lessonList = h('div', { class: 'list' });
  const byDoc = new Map(docs.map((d) => [d.id, d]));
  lessons.sort((a, b) => (byDoc.get(a.docId)?.createdAt || '').localeCompare(byDoc.get(b.docId)?.createdAt || '') || a.from - b.from);
  lessons.forEach((l, i) => {
    const d = byDoc.get(l.docId);
    lessonList.appendChild(h('div', { class: 'row-item' },
      h('span', { class: 'lesson-num' }, String(i + 1)),
      h('a', { class: 'row-main', href: `#/lezione/${l.id}` },
        h('strong', null, l.title),
        h('span', { class: 'muted' }, `pp. ${l.from}–${l.to} · ${l.to - l.from + 1} pagine${d ? ' · ' + d.name : ''}`)),
      h('button', { class: 'icon-btn', 'aria-label': 'Modifica lezione', onclick: () => editLesson(exam, docs, l) }, icon('edit')),
      h('button', { class: 'icon-btn', 'aria-label': 'Elimina lezione', onclick: async () => {
        if (await confirmDialog('Eliminare la lezione?', `"${l.title}" verrà eliminata. La sbobina resta intatta.`, 'Elimina', true)) { await db.del(S.lessons, l.id); route(); }
      } }, icon('trash'))));
  });

  const totPages = docs.reduce((s, d) => s + d.pageCount, 0);
  const examItems = await db.byIndex(S.items, 'examId', id);
  clear(app).appendChild(page(exam.name, '#/',
    h('div', { class: 'exam-hero', style: { '--accent': exam.color } },
      h('span', { class: 'exam-avatar' }, initials(exam.name)),
      h('div', { class: 'exam-hero-main' },
        h('h2', null, exam.name),
        h('div', { class: 'row wrap' }, dateChip(exam.examDate),
          h('span', { class: 'muted small' }, `${fmtNum(totPages)} pagine · ${lessons.length} ${lessons.length === 1 ? 'lezione' : 'lezioni'}`))),
      h('button', { class: 'btn ghost', onclick: () => editExam(exam) }, icon('edit'), 'Modifica'),
      h('button', { class: 'btn ghost danger-text', onclick: async () => {
        if (await confirmDialog('Eliminare l\'esame?', `Verranno eliminati "${exam.name}", le sue sbobine dall'archivio dell'app e tutte le lezioni. I file originali sul dispositivo non vengono toccati.`, 'Elimina tutto', true)) {
          for (const d of docs) await deleteDocument(d);
          await db.del(S.exams, exam.id);
          location.hash = '#/';
        }
      } }, icon('trash'), 'Elimina')),
    materialCard(exam, examItems),
    h('section', null,
      h('div', { class: 'section-head' }, h('h2', null, 'Sbobine', docs.length ? h('span', { class: 'count' }, String(docs.length)) : null),
        h('button', { class: 'btn primary', onclick: () => fileInput.click() }, icon('upload'), 'Carica PDF'), fileInput),
      docs.length ? docList : h('p', { class: 'muted' }, 'Nessuna sbobina. Carica un PDF: anche oltre 1.000 pagine va bene.')),
    h('section', null,
      h('div', { class: 'section-head' }, h('h2', null, 'Lezioni', lessons.length ? h('span', { class: 'count' }, String(lessons.length)) : null),
        docs.length ? h('div', { class: 'row' },
          h('a', { class: 'btn ai', href: `#/centro-ai?esame=${exam.id}` }, icon('sparkle'), 'Centro AI'),
          h('button', { class: 'btn', onclick: () => editLesson(exam, docs) }, icon('plus'), 'Nuova lezione')) : null),
      lessons.length ? lessonList : h('p', { class: 'muted' }, 'Una lezione è un intervallo di pagine di una sbobina, per esempio pp. 412–468. Non crea copie del file.'))));
}

function materialCard(exam, items) {
  const by = {};
  for (const it of items) { const t = it.type === 'simulazione' && it.data && it.data.kind !== 'aperta' ? 'quiz' : it.type; by[t] = (by[t] || 0) + 1; }
  const c = studyCounts(items);
  const parts = Object.entries(by).map(([t, n]) => `${n} ${TYPE_SHORT[t] || t}`);
  return h('section', { class: 'card study-card' },
    h('h2', null, icon('cards'), 'Materiale di studio'),
    h('p', { class: 'muted' }, items.length ? parts.join(' · ') : 'Ancora niente. Usa il Centro AI per far preparare a ChatGPT flashcard, quiz e riassunti delle lezioni.'),
    h('div', { class: 'row wrap' },
      items.length ? h('a', { class: 'btn primary', href: `#/materiale?esame=${exam.id}` }, 'Apri il materiale') : null,
      c.due ? h('a', { class: 'btn', href: `#/ripasso?esame=${exam.id}` }, `Ripassa oggi (${c.due})`) : null,
      c.quiz ? h('a', { class: 'btn', href: `#/quiz?esame=${exam.id}` }, `Quiz (${c.quiz})`) : null,
      h('a', { class: 'btn ai', href: `#/centro-ai?esame=${exam.id}` }, icon('sparkle'), 'Centro AI')));
}
const TYPE_SHORT = { flashcard: 'flashcard', quiz: 'quiz', riassunto: 'riassunti', schema: 'schemi', domande_aperte: 'domande aperte', caso_clinico: 'casi clinici', ragionamento: 'ragionamenti', simulazione: 'simulazioni', approfondimento: 'approfondimenti' };

function textStatusLabel(d) {
  if (d.textStatus === 'done') return d.hasText ? 'Testo letto: ricerca attiva' : 'PDF senza testo (scansione): ricerca non disponibile';
  if (d.textStatus === 'partial') return `Lettura del testo: ${d.textDone} di ${d.pageCount} pagine`;
  return 'Lettura del testo in attesa';
}

function docRow(d) {
  return h('div', { class: 'row-item', 'data-doc': d.id },
    h('span', { class: 'doc-icon' }, icon('file')),
    h('a', { class: 'row-main', href: `#/sbobina/${d.id}` },
      h('strong', null, d.name),
      h('span', { class: 'muted' }, `${d.pageCount} pagine · ${formatBytes(d.size)}`),
      h('span', { class: 'muted small text-status' }, textStatusLabel(d))),
    h('a', { class: 'btn', href: `#/leggi/${d.id}` }, icon('book'), 'Leggi'));
}

async function uploadFlow(file, exam) {
  const bar = h('div', { class: 'progress' }, h('div', { class: 'progress-fill' }));
  const label = h('p', null, 'Copia nell\'archivio dell\'app…');
  const overlay = h('div', { class: 'overlay' }, h('div', { class: 'modal' }, h('h2', null, file.name), label, bar,
    h('p', { class: 'muted small' }, 'Il file resta su questo dispositivo.')));
  document.body.appendChild(overlay);
  try {
    const docs = await db.all(S.documents);
    const dup = docs.find((d) => d.size === file.size && d.name === file.name.replace(/\.pdf$/i, ''));
    if (dup) {
      overlay.remove();
      const go = await confirmDialog('Sbobina già presente?', `Esiste già "${dup.name}" con la stessa dimensione. Caricarla di nuovo crea un doppione.`, 'Carica comunque');
      if (!go) return;
      document.body.appendChild(overlay);
    }
    const doc = await importPdf(file, exam.id, (step, f) => {
      if (step === 'copia') { label.textContent = `Copia nell'archivio dell'app… ${Math.round(f * 100)}%`; bar.firstChild.style.width = `${Math.round(f * 100)}%`; }
      if (step === 'analisi') { label.textContent = 'Lettura dell\'indice e delle pagine…'; }
    });
    overlay.remove();
    toast(`${doc.name}: ${doc.pageCount} pagine caricate`, 'ok');
    if (doc.outline.some((o) => o.level === 0 && o.page)) {
      const props = lessonsFromOutline(doc);
      const ok = await confirmDialog('Creare le lezioni dall\'indice?', `Il PDF ha un indice con ${props.length} voci principali. Posso creare una lezione per ciascuna, con il suo intervallo di pagine. Potrai modificarle dopo.`, 'Crea lezioni');
      if (ok) await createLessons(exam.id, doc, props);
    }
  } catch (err) {
    overlay.remove();
    await modal({ title: 'Caricamento non riuscito', body: h('p', null, String(err.message || err)) });
  }
}

async function createLessons(examId, doc, props) {
  const now = new Date().toISOString();
  await db.putMany(S.lessons, props.map((p) => ({ id: uid(), examId, docId: doc.id, title: p.title, from: p.from, to: p.to, createdAt: now })));
  toast(`${props.length} lezioni create`, 'ok');
}

async function editLesson(exam, docs, lesson, preset) {
  const sel = h('select', null, docs.map((d) => h('option', { value: d.id, selected: lesson ? lesson.docId === d.id : preset ? preset.docId === d.id : false }, `${d.name} (${d.pageCount} pp.)`)));
  const title = h('input', { type: 'text', required: true, value: lesson ? lesson.title : (preset?.title || ''), placeholder: 'Es. Infiammazione acuta', maxlength: '160' });
  const from = h('input', { type: 'number', min: '1', inputmode: 'numeric', value: lesson ? lesson.from : (preset?.from || '') });
  const to = h('input', { type: 'number', min: '1', inputmode: 'numeric', value: lesson ? lesson.to : (preset?.to || '') });
  const err = h('p', { class: 'error-text' });
  const res = await modal({
    title: lesson ? 'Modifica lezione' : 'Nuova lezione',
    body: h('div', null, field('Sbobina', sel), field('Titolo', title),
      h('div', { class: 'row' }, field('Da pagina', from), field('A pagina', to)),
      h('small', { class: 'help' }, 'Usa i numeri di pagina della sbobina originale.'), err),
    buttons: [
      { label: 'Annulla', value: null },
      { label: 'Salva', kind: 'primary', submit: true, value: () => {
        const d = docs.find((x) => x.id === sel.value);
        const a = parseInt(from.value, 10), b = parseInt(to.value, 10);
        if (!title.value.trim()) { err.textContent = 'Scrivi un titolo.'; return undefined; }
        if (!a || !b || a < 1 || b < a || b > d.pageCount) { err.textContent = `Intervallo non valido: le pagine vanno da 1 a ${d.pageCount} e "da" non può superare "a".`; return undefined; }
        return { docId: d.id, title: title.value.trim(), from: a, to: b };
      } },
    ],
  });
  if (!res) return;
  await db.put(S.lessons, lesson ? { ...lesson, ...res } : { id: uid(), examId: exam.id, ...res, createdAt: new Date().toISOString() });
  toast('Lezione salvata', 'ok');
  route();
}

// ---------- Sbobina ----------
async function viewDoc(id) {
  const doc = await db.get(S.documents, id);
  if (!doc) { location.hash = '#/'; return; }
  const exam = await db.get(S.exams, doc.examId);
  const docs = await db.byIndex(S.documents, 'examId', doc.examId);
  const status = h('p', { class: 'muted text-status' }, textStatusLabel(doc));
  cleanup.push(onExtractProgress((st) => {
    if (st && st.docId === id) status.textContent = `Lettura del testo: ${st.done} di ${st.total} pagine`;
    else db.get(S.documents, id).then((d) => { if (d) status.textContent = textStatusLabel(d); });
  }));

  const outlineBox = h('div');
  if (doc.outline.length) {
    const ul = h('ul', { class: 'outline' });
    for (const o of doc.outline) {
      ul.appendChild(h('li', { style: { paddingLeft: `${o.level * 16}px` } },
        o.page ? h('a', { href: `#/leggi/${doc.id}?p=${o.page}` }, h('span', null, o.title), h('span', { class: 'muted' }, `p. ${o.page}`)) : h('span', { class: 'muted' }, o.title)));
    }
    const props = lessonsFromOutline(doc);
    outlineBox.append(
      h('div', { class: 'section-head' }, h('h2', null, 'Indice del PDF'),
        props.length ? h('button', { class: 'btn', onclick: async () => {
          if (await confirmDialog('Creare le lezioni dall\'indice?', `Verranno create ${props.length} lezioni, una per ogni voce principale dell'indice.`, 'Crea lezioni')) { await createLessons(doc.examId, doc, props); location.hash = `#/esame/${doc.examId}`; }
        } }, 'Crea lezioni dall\'indice') : null),
      ul);
  } else {
    outlineBox.append(h('h2', null, 'Indice del PDF'), h('p', { class: 'muted' }, 'Questo PDF non ha un indice interno. Puoi creare le lezioni a mano indicando le pagine.'));
  }

  clear(app).appendChild(page(doc.name, `#/esame/${doc.examId}`,
    h('div', { class: 'card' },
      h('p', null, `${doc.pageCount} pagine · ${formatBytes(doc.size)} · esame: ${exam ? exam.name : '–'}`),
      status,
      h('div', { class: 'row wrap' },
        h('a', { class: 'btn primary', href: `#/leggi/${doc.id}?p=${doc.lastPage || 1}` }, icon('book'), doc.lastPage > 1 ? `Riprendi da p. ${doc.lastPage}` : 'Leggi'),
        h('button', { class: 'btn', onclick: () => editLesson(exam, docs, null, { docId: doc.id }) }, icon('plus'), 'Nuova lezione'),
        h('button', { class: 'btn ghost danger-text', onclick: async () => {
          if (await confirmDialog('Eliminare la sbobina?', `"${doc.name}" verrà tolta dall'archivio dell'app, con le sue lezioni. Il file originale sul dispositivo non viene toccato.`, 'Elimina', true)) {
            await deleteDocument(doc); location.hash = `#/esame/${doc.examId}`;
          }
        } }, icon('trash'), 'Elimina'))),
    outlineBox));
}

// ---------- Lettore ----------
async function viewReader(docId, q) {
  const doc = await db.get(S.documents, docId);
  if (!doc) { location.hash = '#/'; return; }
  let from = 1, to = doc.pageCount, lesson = null;
  if (q.lezione) {
    lesson = await db.get(S.lessons, q.lezione);
    if (lesson) { from = lesson.from; to = lesson.to; }
  }
  const startPage = Math.min(to, Math.max(from, parseInt(q.p, 10) || (lesson ? from : doc.lastPage || 1)));
  const back = lesson ? `#/lezione/${lesson.id}` : `#/sbobina/${doc.id}`;

  const pageInput = h('input', { class: 'page-input', type: 'number', inputmode: 'numeric', min: String(from), max: String(to), value: String(startPage), 'aria-label': 'Vai a pagina' });
  const viewerEl = h('div', { class: 'viewer' }, h('div', { class: 'loading' }, 'Apertura della sbobina…'));
  const side = h('aside', { class: 'side-panel', hidden: true });
  let viewer = null;
  let saveTimer = null;

  pageInput.addEventListener('change', () => viewer && viewer.goTo(parseInt(pageInput.value, 10)));
  pageInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); pageInput.blur(); viewer && viewer.goTo(parseInt(pageInput.value, 10)); } });

  const openPanel = (kind) => {
    if (!side.hidden && side.dataset.kind === kind) { side.hidden = true; return; }
    side.dataset.kind = kind;
    side.hidden = false;
    clear(side);
    side.appendChild(h('div', { class: 'side-head' }, h('strong', null, kind === 'indice' ? 'Indice' : 'Cerca'),
      h('button', { class: 'icon-btn', 'aria-label': 'Chiudi', onclick: () => { side.hidden = true; } }, icon('x'))));
    if (kind === 'indice') side.appendChild(outlinePanel(doc, from, to, (p) => viewer && viewer.goTo(p)));
    else side.appendChild(searchPanel(doc, from, to, (p) => viewer && viewer.goTo(p)));
  };

  const shell = h('div', { class: 'reader' },
    h('header', { class: 'reader-bar' },
      h('a', { class: 'icon-btn', href: back, 'aria-label': 'Indietro' }, icon('back')),
      h('div', { class: 'reader-title' }, h('strong', null, lesson ? lesson.title : doc.name),
        h('span', { class: 'muted small' }, lesson ? `${doc.name} · pp. ${from}–${to}` : `${doc.pageCount} pagine`)),
      h('div', { class: 'reader-tools' },
        h('label', { class: 'page-box' }, 'p.', pageInput, h('span', { class: 'muted' }, `/ ${doc.pageCount}`)),
        h('button', { class: 'icon-btn', 'aria-label': 'Riduci', onclick: () => viewer && viewer.setZoom(viewer.zoom / 1.2) }, icon('zoomout')),
        h('button', { class: 'icon-btn', 'aria-label': 'Ingrandisci', onclick: () => viewer && viewer.setZoom(viewer.zoom * 1.2) }, icon('zoomin')),
        h('button', { class: 'icon-btn', 'aria-label': 'Indice', onclick: () => openPanel('indice') }, icon('list')),
        h('button', { class: 'icon-btn', 'aria-label': 'Cerca nel testo', onclick: () => openPanel('cerca') }, icon('search')))),
    h('div', { class: 'reader-body' }, viewerEl, side));
  clear(app).appendChild(shell);

  const t0 = performance.now();
  const { pdf } = await loadPdf(doc);
  viewer = new Viewer(viewerEl, pdf, {
    from, to, startPage,
    onPageChange: (n) => {
      if (document.activeElement !== pageInput) pageInput.value = String(n);
      clearTimeout(saveTimer);
      saveTimer = setTimeout(async () => {
        await db.update(S.documents, doc.id, { lastPage: n });
      }, 800);
    },
  });
  window.__medstudyViewer = viewer; // usato solo dai test automatici
  console.info(`[MedStudy] sbobina aperta in ${Math.round(performance.now() - t0)} ms`);
  const onKey = (e) => {
    if (e.target.tagName === 'INPUT') return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown') viewer.goTo(viewer.current + 1);
    if (e.key === 'ArrowLeft' || e.key === 'PageUp') viewer.goTo(viewer.current - 1);
  };
  document.addEventListener('keydown', onKey);
  cleanup.push(() => { document.removeEventListener('keydown', onKey); clearTimeout(saveTimer); viewer.destroy(); window.__medstudyViewer = null; });
  if (doc.textStatus !== 'done') queueExtraction(doc.id);
}

function outlinePanel(doc, from, to, go) {
  const items = doc.outline.filter((o) => o.page && o.page >= from && o.page <= to);
  if (!items.length) return h('p', { class: 'muted pad' }, 'Nessuna voce di indice in queste pagine.');
  return h('ul', { class: 'outline' }, items.map((o) => h('li', { style: { paddingLeft: `${o.level * 14}px` } },
    h('button', { class: 'link-btn', onclick: () => go(o.page) }, h('span', null, o.title), h('span', { class: 'muted' }, `p. ${o.page}`)))));
}

function searchPanel(doc, from, to, go) {
  const input = h('input', { type: 'search', placeholder: 'Parola o frase', 'aria-label': 'Testo da cercare', enterkeyhint: 'search' });
  const out = h('div', { class: 'search-results' });
  const note = h('p', { class: 'muted small pad' });
  const run = async () => {
    const qv = input.value.trim();
    clear(out);
    const d = await db.get(S.documents, doc.id);
    if (d.textStatus !== 'done') note.textContent = `Testo letto finora: ${d.textDone} di ${d.pageCount} pagine. I risultati possono essere incompleti.`;
    else if (!d.hasText) note.textContent = 'Questo PDF sembra una scansione senza testo: la ricerca non trova nulla.';
    else note.textContent = '';
    if (qv.length < 2) return;
    const t0 = performance.now();
    const { results, total, truncated } = await searchDoc(doc.id, qv, { from, to });
    out.appendChild(h('p', { class: 'muted small pad' }, `${total} risultati in ${results.length} pagine${truncated ? ' (mostrate le prime)' : ''} · ${Math.round(performance.now() - t0)} ms`));
    for (const r of results) {
      out.appendChild(h('button', { class: 'result', onclick: () => go(r.page) },
        h('span', { class: 'result-page' }, `p. ${r.page}`),
        h('span', { class: 'result-text' }, r.before, h('mark', null, r.match), r.after)));
    }
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); run(); } });
  setTimeout(() => input.focus(), 50);
  return h('div', null, h('form', { class: 'pad', onsubmit: (e) => { e.preventDefault(); run(); } }, input), note, out);
}

// ---------- Impostazioni ----------
async function viewSettings() {
  const info = await storageInfo();
  const theme = await db.getSetting('theme', 'auto');
  const themeSel = h('select', { onchange: async () => { await db.setSetting('theme', themeSel.value); applyTheme(); } },
    [['auto', 'Automatico (come il dispositivo)'], ['light', 'Chiaro'], ['dark', 'Scuro']].map(([v, l]) => h('option', { value: v, selected: v === theme }, l)));
  const docs = await db.all(S.documents);
  const persistedText = info.persisted === null ? 'non verificabile su questo browser' : info.persisted ? 'attiva' : 'non attiva';
  clear(app).appendChild(page('Impostazioni', '#/',
    h('section', { class: 'card' },
      h('h2', null, 'Aspetto'), field('Tema', themeSel)),
    h('section', { class: 'card' },
      h('h2', null, 'Archivio su questo dispositivo'),
      h('p', null, `Spazio usato: ${formatBytes(info.usage)}${info.quota ? ` su ${formatBytes(info.quota)} disponibili per MedStudy` : ''}.`),
      h('p', null, `Sbobine archiviate: ${docs.length}. Conservazione persistente: ${persistedText}.`),
      info.persisted === false ? h('p', { class: 'muted small' }, 'Non attiva non è un errore: Safari la concede solo in certi casi. MedStudy funziona comunque.') : null,
      info.persisted === false ? h('button', { class: 'btn primary', onclick: async () => { await askPersistence(); route(); } }, 'Attiva conservazione') : null),
    h('section', { class: 'card' },
      h('h2', null, 'Installare MedStudy su iPad'),
      installSteps(),
      h('p', { class: 'muted small' }, 'Così Safari tende a conservare i dati e l\'app funziona anche senza connessione. Attenzione: "Cancella cronologia e dati dei siti" in Safari elimina anche MedStudy. Il backup arriverà in una prossima versione.')),
    h('p', { class: 'muted small center' }, 'MedStudy · versione di sviluppo 0.5 · i dati restano su questo dispositivo')));
}

// ---------- Avvio ----------
window.addEventListener('hashchange', route);
applyTheme().then(route);
resumePendingExtractions();
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('./sw.js').catch((e) => console.warn('Service worker non registrato', e));
}
