// Centro AI, importazione e pagina della lezione.
import { db, S, uid } from './db.js';
import { h, clear, toast, modal, confirmDialog, field, icon } from './ui.js';
import { TYPES, parsePackage, newRequestId, ImportError, LETTERS } from './protocol.js';
import { OPTIONS, defaults, buildPrompt, fixPrompt, wrongTypePrompt } from './prompts.js';
import { verifyRefs, markDuplicates, saveItems, REF_LABEL } from './content.js';
import { extractPages, safeFileName } from './extract.js';
import { getFile } from './storage.js';
import { studyCard } from './study.js';

const TYPE_LOOK = {
  quiz: ['check', 'Risposta multipla con spiegazione'],
  flashcard: ['cards', 'Fronte e retro per il ripasso'],
  riassunto: ['text', 'Sintesi fedele della lezione'],
  schema: ['tree', 'Tabelle, elenchi e mappe'],
  domande_aperte: ['help', 'Domande da orale con risposta attesa'],
  caso_clinico: ['stetho', 'Casi con domande guidate'],
  ragionamento: ['route', 'Dal sintomo alla diagnosi, passo per passo'],
  simulazione: ['timer', 'Prova d\'esame a tempo'],
  approfondimento: ['bulb', 'Collegamenti oltre la sbobina, segnalati'],
};

const MAX_SUGGESTED = 40;

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = h('textarea', { style: { position: 'fixed', opacity: '0' } });
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  }
}

// ---------- Centro AI ----------
export async function viewCentroAI(app, page, q) {
  const [exams, docs, lessons] = await Promise.all([db.all(S.exams), db.all(S.documents), db.all(S.lessons)]);
  if (!exams.length || !docs.length) {
    clear(app).appendChild(page('Centro AI', '#/', h('div', { class: 'card empty' },
      h('h3', null, 'Prima carica una sbobina'),
      h('p', null, 'Il Centro AI lavora sulle pagine di una sbobina: crea un esame e carica un PDF.'),
      h('a', { class: 'btn primary', href: '#/' }, 'Vai agli esami'))));
    return;
  }
  const presetLesson = q.lezione ? lessons.find((l) => l.id === q.lezione) : null;
  const state = {
    examId: presetLesson ? presetLesson.examId : (q.esame || exams[0].id),
    lessonId: presetLesson ? presetLesson.id : '',
    docId: presetLesson ? presetLesson.docId : '',
    from: presetLesson ? presetLesson.from : 1,
    to: presetLesson ? presetLesson.to : 1,
    type: TYPES[q.tipo] ? q.tipo : 'quiz',
    opts: {},
  };
  state.opts = defaults(state.type);

  const examSel = h('select');
  const lessonSel = h('select');
  const docSel = h('select');
  const fromIn = h('input', { type: 'number', min: '1', inputmode: 'numeric' });
  const toIn = h('input', { type: 'number', min: '1', inputmode: 'numeric' });
  const rangeBox = h('div', { class: 'row' }, field('Da pagina', fromIn), field('A pagina', toIn));
  const rangeNote = h('p', { class: 'muted small' });
  const typeGrid = h('div', { class: 'type-grid', role: 'radiogroup', 'aria-label': 'Tipo di contenuto' });
  const optsBox = h('div', { class: 'opts' });
  const result = h('div');

  const examDocs = () => docs.filter((d) => d.examId === state.examId);
  const examLessons = () => lessons.filter((l) => l.examId === state.examId).sort((a, b) => a.from - b.from);

  const fillExam = () => {
    clear(examSel);
    exams.forEach((e) => examSel.appendChild(h('option', { value: e.id, selected: e.id === state.examId }, e.name)));
  };
  const fillLessons = () => {
    clear(lessonSel);
    lessonSel.appendChild(h('option', { value: '' }, 'Intervallo di pagine personalizzato'));
    examLessons().forEach((l) => lessonSel.appendChild(h('option', { value: l.id, selected: l.id === state.lessonId }, `${l.title} (pp. ${l.from}–${l.to})`)));
    clear(docSel);
    examDocs().forEach((d) => docSel.appendChild(h('option', { value: d.id, selected: d.id === state.docId }, `${d.name} (${d.pageCount} pp.)`)));
    if (!state.docId || !examDocs().some((d) => d.id === state.docId)) state.docId = examDocs()[0] ? examDocs()[0].id : '';
    docSel.value = state.docId;
  };
  const syncRange = () => {
    const l = lessons.find((x) => x.id === state.lessonId);
    if (l) { state.docId = l.docId; state.from = l.from; state.to = l.to; }
    const custom = !l;
    docSel.disabled = !custom; fromIn.disabled = !custom; toIn.disabled = !custom;
    docSel.value = state.docId;
    fromIn.value = state.from; toIn.value = state.to;
    const n = state.to - state.from + 1;
    rangeNote.textContent = n > MAX_SUGGESTED
      ? `${n} pagine: sono tante per una sola richiesta. ChatGPT lavora meglio con 20-40 pagine; valuta di dividere.`
      : n > 0 ? `${n} pagine.` : '';
    rangeNote.className = n > MAX_SUGGESTED ? 'warn-text small' : 'muted small';
    clear(result);
  };
  const fillTypes = () => {
    clear(typeGrid);
    Object.entries(TYPES).forEach(([k, t]) => typeGrid.appendChild(h('button', {
      type: 'button', role: 'radio', 'aria-checked': String(k === state.type), class: `type-card ${k === state.type ? 'on' : ''}`,
      onclick: () => { state.type = k; state.opts = defaults(k); fillTypes(); fillOpts(); clear(result); },
    }, h('span', { class: 'tile-icon ai' }, icon(TYPE_LOOK[k]?.[0] || 'sparkle')),
      h('span', { class: 'type-text' }, t.label, h('span', { class: 'type-desc' }, TYPE_LOOK[k]?.[1] || '')))));
  };
  const fillOpts = () => {
    clear(optsBox);
    for (const o of OPTIONS[state.type] || []) {
      let input;
      if (o.type === 'select') input = h('select', null, o.options.map((v) => h('option', { value: v, selected: String(state.opts[o.key]) === v }, v)));
      else input = h('input', { type: o.type, value: state.opts[o.key], min: o.min, max: o.max, inputmode: o.type === 'number' ? 'numeric' : null, placeholder: o.type === 'text' ? 'Facoltativo' : null });
      input.addEventListener('change', () => { state.opts[o.key] = o.type === 'number' ? Math.min(o.max, Math.max(o.min, parseInt(input.value, 10) || o.def)) : input.value; if (o.type === 'number') input.value = state.opts[o.key]; clear(result); });
      optsBox.appendChild(field(o.label, input));
    }
  };

  examSel.addEventListener('change', () => { state.examId = examSel.value; state.lessonId = ''; state.docId = ''; fillLessons(); const d = examDocs()[0]; state.from = 1; state.to = d ? Math.min(d.pageCount, 30) : 1; syncRange(); });
  lessonSel.addEventListener('change', () => { state.lessonId = lessonSel.value; syncRange(); });
  docSel.addEventListener('change', () => { state.docId = docSel.value; const d = docs.find((x) => x.id === state.docId); state.from = 1; state.to = Math.min(d.pageCount, 30); syncRange(); });
  fromIn.addEventListener('change', () => { state.from = parseInt(fromIn.value, 10) || 1; syncRange(); });
  toIn.addEventListener('change', () => { state.to = parseInt(toIn.value, 10) || state.from; syncRange(); });

  fillExam(); fillLessons();
  if (!presetLesson) {
    const d = examDocs()[0];
    if (d && !q.lezione) { state.from = 1; state.to = Math.min(d.pageCount, 30); }
  }
  lessonSel.value = state.lessonId;
  syncRange(); fillTypes(); fillOpts();

  const prepare = async () => {
    const doc = docs.find((d) => d.id === state.docId);
    const exam = exams.find((e) => e.id === state.examId);
    const lesson = lessons.find((l) => l.id === state.lessonId);
    if (!doc) return toast('Scegli una sbobina', 'warn');
    if (state.from < 1 || state.to > doc.pageCount || state.to < state.from) {
      return toast(`Intervallo non valido: le pagine vanno da 1 a ${doc.pageCount}`, 'warn');
    }
    const requestId = newRequestId();
    const ctx = { requestId, examName: exam.name, lessonTitle: lesson ? lesson.title : '', docName: doc.name, from: state.from, to: state.to };
    const prompt = buildPrompt(state.type, ctx, state.opts);
    await db.put(S.requests, {
      id: requestId, examId: exam.id, lessonId: lesson ? lesson.id : null, docId: doc.id, type: state.type,
      from: state.from, to: state.to, options: { ...state.opts }, createdAt: new Date().toISOString(), importedAt: null,
    });
    const fname = `${safeFileName(lesson ? lesson.title : doc.name)}_pp${state.from}-${state.to}.pdf`;
    let pdfBlob = null;
    const pdfStatus = h('p', { class: 'muted small' }, 'L\'estratto si prepara quando lo scarichi.');
    const makePdf = async () => {
      if (pdfBlob) return pdfBlob;
      pdfStatus.textContent = 'Preparazione dell\'estratto…';
      const t0 = performance.now();
      const file = await getFile(doc.id, doc.storage);
      pdfBlob = await extractPages(file, state.from, state.to, doc.name, (s) => {
        pdfStatus.textContent = { apertura: 'Lettura della sbobina…', copia: 'Copia delle pagine…', salvataggio: 'Salvataggio…' }[s] || pdfStatus.textContent;
      });
      pdfStatus.textContent = `Estratto pronto: ${state.to - state.from + 1} pagine, ${(pdfBlob.size / 1048576).toFixed(1)} MB (${((performance.now() - t0) / 1000).toFixed(1)} s).`;
      return pdfBlob;
    };
    const pdfFile = () => new File([pdfBlob], fname, { type: 'application/pdf' });
    const canShare = !!(navigator.canShare && navigator.share);
    clear(result).appendChild(h('div', { class: 'card steps' },
      h('div', { class: 'row wrap space' }, h('h2', null, 'Pronto per ChatGPT'), h('span', { class: 'pill mono' }, requestId)),
      h('ol', { class: 'step-list' },
        h('li', null, h('strong', null, 'Estratto PDF'), h('p', { class: 'muted small' }, `Pagine ${state.from}–${state.to} con il numero originale stampato su ogni pagina.`),
          h('div', { class: 'row wrap' },
            h('button', { class: 'btn primary', onclick: async () => {
              try {
                await makePdf();
                const a = h('a', { href: URL.createObjectURL(pdfBlob), download: fname });
                document.body.appendChild(a); a.click(); a.remove();
                setTimeout(() => URL.revokeObjectURL(a.href), 60000);
              } catch (e) { pdfStatus.textContent = 'Estratto non riuscito: ' + (e.message || e); }
            } }, 'Scarica PDF'),
            canShare ? h('button', { class: 'btn', onclick: async () => {
              try {
                await makePdf();
                const f = pdfFile();
                if (navigator.canShare({ files: [f] })) await navigator.share({ files: [f], title: fname });
                else toast('Questo browser non permette di condividere file: usa Scarica PDF', 'warn');
              } catch (e) { if (e.name !== 'AbortError') pdfStatus.textContent = 'Condivisione non riuscita: ' + (e.message || e); }
            } }, 'Condividi') : null),
          pdfStatus),
        h('li', null, h('strong', null, 'Prompt'), h('p', { class: 'muted small' }, 'Contiene esame, lezione, pagine e il codice della richiesta.'),
          h('div', { class: 'row wrap' },
            h('button', { class: 'btn primary', onclick: async () => toast(await copyText(prompt) ? 'Prompt copiato' : 'Copia non riuscita: selezionalo a mano', 'ok') }, 'Copia prompt'),
            h('details', null, h('summary', null, 'Mostra il prompt'), h('pre', { class: 'prompt-box' }, prompt)))),
        h('li', null, h('strong', null, 'ChatGPT'), h('p', { class: 'muted small' }, 'Apri una NUOVA chat per ogni richiesta (se usi la stessa chat, ChatGPT tende a ripetere il lavoro di prima). Allega l\'estratto, incolla il prompt e invia. MedStudy non si collega a ChatGPT: questo passaggio è manuale.'),
          h('a', { class: 'btn', href: 'https://chatgpt.com/', target: '_blank', rel: 'noopener' }, 'Apri ChatGPT')),
        h('li', null, h('strong', null, 'Risposta'), h('p', { class: 'muted small' }, 'Copia il blocco JSON della risposta e incollalo in MedStudy.'),
          h('a', { class: 'btn primary', href: `#/importa?richiesta=${requestId}` }, 'Importa la risposta')))));
    result.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  clear(app).appendChild(page('Centro AI', presetLesson ? `#/lezione/${presetLesson.id}` : '#/',
    h('details', { class: 'card how' },
      h('summary', null, h('strong', null, 'Come funziona, in 4 passi')),
      h('ol', { class: 'small' },
        h('li', null, 'Qui sotto scegli la lezione e cosa creare (per esempio Flashcard), poi tocca "Prepara estratto e prompt".'),
        h('li', null, 'Salva l\'estratto PDF e copia il prompt.'),
        h('li', null, 'In ChatGPT apri una NUOVA chat (ogni volta), allega il PDF, incolla il prompt e invia.'),
        h('li', null, 'Copia la risposta, torna qui e tocca "Importa la risposta". Flashcard e quiz finiranno nella sezione Studia e nel Materiale dell\'esame, divisi per argomento.')),
      h('a', { href: '#/istruzioni' }, 'Istruzioni complete')),
    h('section', { class: 'card' }, h('h2', null, '1. Pagine'),
      field('Esame', examSel), field('Lezione', lessonSel), field('Sbobina', docSel), rangeBox, rangeNote),
    h('section', { class: 'card' }, h('h2', null, '2. Cosa generare'), typeGrid, optsBox),
    h('button', { class: 'btn primary big', onclick: prepare }, 'Prepara estratto e prompt'),
    result,
    h('p', { class: 'center' }, h('a', { href: '#/importa' }, 'Hai già una risposta da importare?'))));
}

// ---------- Importazione ----------
export async function viewImport(app, page, q) {
  const ta = h('textarea', { class: 'paste', rows: '10', placeholder: 'Incolla qui la risposta di ChatGPT (il blocco JSON)', spellcheck: 'false', autocapitalize: 'off', autocorrect: 'off' });
  const fileIn = h('input', { type: 'file', accept: '.json,application/json,text/plain', hidden: true, onchange: async () => {
    const f = fileIn.files[0]; fileIn.value = '';
    if (f) { ta.value = await f.text(); check(); }
  } });
  const out = h('div');
  const check = async () => {
    clear(out);
    let pkg;
    try {
      pkg = parsePackage(ta.value);
    } catch (e) {
      out.appendChild(h('div', { class: 'card error-card' }, h('p', null, e.message || String(e)),
        e instanceof ImportError && e.fixPrompt ? h('button', { class: 'btn', onclick: async () => toast(await copyText(fixPrompt()) ? 'Prompt di correzione copiato' : 'Copia non riuscita', 'ok') }, 'Copia il prompt di correzione') : null));
      return;
    }
    await showPreview(out, pkg, q.richiesta);
  };
  clear(app).appendChild(page('Importa da ChatGPT', '#/centro-ai',
    h('p', { class: 'muted' }, 'In ChatGPT copia la risposta (il pulsante Copia sul blocco di testo), poi tocca "Incolla dagli appunti" e "Controlla". Vedrai un\'anteprima: in fondo tocca "Importa" per salvare.'),
    h('section', { class: 'card' },
      field('Risposta di ChatGPT', ta, 'Va bene anche incollare tutta la risposta: MedStudy cerca da solo il blocco JSON.'),
      h('div', { class: 'row wrap' },
        h('button', { class: 'btn primary', onclick: check }, 'Controlla'),
        h('button', { class: 'btn', onclick: async () => {
          try { ta.value = await navigator.clipboard.readText(); check(); } catch { toast('Incolla a mano: tieni premuto nel riquadro e scegli Incolla', 'warn'); }
        } }, 'Incolla dagli appunti'),
        h('button', { class: 'btn ghost', onclick: () => fileIn.click() }, 'Carica file .json'), fileIn)),
    out));
}

async function showPreview(out, pkg, hintRequest, force = false) {
  const req = pkg.requestId ? await db.get(S.requests, pkg.requestId) : (hintRequest ? await db.get(S.requests, hintRequest) : null);
  if (req && req.type !== pkg.type && !force) {
    const want = TYPES[req.type], got = TYPES[pkg.type];
    clear(out).appendChild(h('section', { class: 'card error-card mismatch' },
      h('h2', null, `Hai chiesto ${want.label}, ma ChatGPT ha risposto con ${got.label}`),
      h('p', null, 'Succede soprattutto quando si usa la stessa chat di una richiesta precedente: ChatGPT ripete il lavoro di prima. Per questo non lo importo automaticamente.'),
      h('ol', { class: 'small' },
        h('li', null, 'Tocca "Copia il messaggio per ChatGPT".'),
        h('li', null, 'Incollalo nella stessa chat di ChatGPT e invia.'),
        h('li', null, 'Copia la nuova risposta e importala qui.')),
      h('p', { class: 'muted small' }, 'La prossima volta apri una nuova chat di ChatGPT per ogni richiesta.'),
      h('div', { class: 'row wrap' },
        h('button', { class: 'btn primary', onclick: async () => toast(await copyText(wrongTypePrompt(req.type, pkg.type)) ? 'Messaggio copiato: incollalo in ChatGPT' : 'Copia non riuscita', 'ok') }, 'Copia il messaggio per ChatGPT'),
        h('button', { class: 'btn ghost', onclick: () => showPreview(out, pkg, hintRequest, true) }, `Importa comunque come ${got.label}`))));
    return;
  }
  const [exams, lessons, docs] = await Promise.all([db.all(S.exams), db.all(S.lessons), db.all(S.documents)]);
  const target = req ? { examId: req.examId, lessonId: req.lessonId, docId: req.docId } : { examId: '', lessonId: '', docId: '' };
  const notices = [...pkg.warnings];
  if (pkg.requestId && !req) notices.push(`Il codice ${pkg.requestId} non corrisponde a una richiesta di questo dispositivo: scegli tu esame e lezione.`);
  if (req && req.type !== pkg.type) notices.push(`La richiesta era per "${TYPES[req.type].label}", il pacchetto contiene "${TYPES[pkg.type].label}".`);
  if (req && req.importedAt) notices.push(`Questa richiesta è già stata importata il ${new Date(req.importedAt).toLocaleString('it-IT')}. Se è un blocco successivo ("CONTINUA") va bene; altrimenti rischi doppioni.`);
  if (!req && hintRequest && !pkg.requestId) notices.push('Il pacchetto non contiene il codice della richiesta: lo associo alla richiesta da cui sei arrivata.');
  if (pkg.from && req && (pkg.from !== req.from || pkg.to !== req.to)) notices.push(`Il pacchetto dichiara le pagine ${pkg.from}-${pkg.to}, la richiesta era ${req.from}-${req.to}.`);

  const targetBox = h('div');
  const renderTarget = () => {
    clear(targetBox);
    if (req) {
      const ex = exams.find((e) => e.id === target.examId), le = lessons.find((l) => l.id === target.lessonId), d = docs.find((x) => x.id === target.docId);
      targetBox.appendChild(h('p', null, 'Destinazione: ', h('strong', null, ex ? ex.name : '?'), le ? ` › ${le.title}` : '', d ? ` · ${d.name}, pp. ${req.from}–${req.to}` : ''));
      return;
    }
    const exSel = h('select', null, h('option', { value: '' }, 'Scegli l\'esame'), exams.map((e) => h('option', { value: e.id, selected: e.id === target.examId }, e.name)));
    const leSel = h('select', null, h('option', { value: '' }, 'Nessuna lezione (solo esame)'),
      lessons.filter((l) => l.examId === target.examId).map((l) => h('option', { value: l.id, selected: l.id === target.lessonId }, `${l.title} (pp. ${l.from}–${l.to})`)));
    const dSel = h('select', null, docs.filter((d) => d.examId === target.examId).map((d) => h('option', { value: d.id, selected: d.id === target.docId }, d.name)));
    exSel.onchange = () => { target.examId = exSel.value; target.lessonId = ''; const d = docs.find((x) => x.examId === target.examId); target.docId = d ? d.id : ''; renderTarget(); refresh(); };
    leSel.onchange = () => { target.lessonId = leSel.value; const l = lessons.find((x) => x.id === target.lessonId); if (l) target.docId = l.docId; renderTarget(); refresh(); };
    dSel.onchange = () => { target.docId = dSel.value; refresh(); };
    targetBox.append(field('Esame', exSel), target.examId ? field('Lezione', leSel) : null, target.examId && !target.lessonId ? field('Sbobina delle citazioni', dSel) : null);
  };
  if (!req) {
    // prova ad associare per nome
    const ex = exams.find((e) => e.name.toLowerCase() === pkg.exam.toLowerCase());
    if (ex) { target.examId = ex.id; const le = lessons.find((l) => l.examId === ex.id && l.title.toLowerCase() === pkg.lesson.toLowerCase()); if (le) { target.lessonId = le.id; target.docId = le.docId; } else { const d = docs.find((x) => x.examId === ex.id); target.docId = d ? d.id : ''; } }
  }
  if (!pkg.requestId && hintRequest && req) pkg.requestId = req.id;

  const selected = new Set();
  const list = h('div', { class: 'import-list' });
  const summary = h('p', { class: 'summary' });
  const saveBtn = h('button', { class: 'btn primary big' });

  const refresh = async () => {
    const doc = docs.find((d) => d.id === target.docId);
    pkg.items.forEach((it) => { it.refs.forEach((r) => { r.status = 'da_verificare'; delete r.foundPage; }); delete it.duplicate; });
    await verifyRefs(pkg, doc);
    if (target.examId) await markDuplicates(pkg, target);
    selected.clear();
    pkg.items.forEach((it) => { if (!it.errors.length && it.data && !it.duplicate) selected.add(it.n); });
    renderList();
  };
  const renderList = () => {
    clear(list);
    const valid = pkg.items.filter((it) => !it.errors.length).length;
    const refs = pkg.items.flatMap((it) => it.refs);
    const found = refs.filter((r) => r.status === 'trovata').length;
    const dups = pkg.items.filter((it) => it.duplicate).length;
    summary.textContent = `${pkg.items.length} ${TYPES[pkg.type].unit[1]} · ${valid} valide · ${pkg.items.length - valid} con errori · ${dups} possibili doppioni · citazioni trovate ${found} di ${refs.length}`;
    for (const it of pkg.items) list.appendChild(previewRow(pkg, it, selected, () => { updateSave(); }, () => renderList()));
    updateSave();
  };
  const updateSave = () => {
    saveBtn.textContent = `Importa ${selected.size} ${selected.size === 1 ? TYPES[pkg.type].unit[0] : TYPES[pkg.type].unit[1]}`;
    saveBtn.disabled = !selected.size || !target.examId;
  };
  saveBtn.onclick = async () => {
    if (!target.examId) return toast('Scegli l\'esame', 'warn');
    saveBtn.disabled = true;
    const n = await saveItems(pkg, target, selected);
    const [ex, le] = await Promise.all([db.get(S.exams, target.examId), target.lessonId ? db.get(S.lessons, target.lessonId) : null]);
    const unit = n === 1 ? TYPES[pkg.type].unit[0] : TYPES[pkg.type].unit[1];
    const where = `${ex ? ex.name : ''}${le ? ' › ' + le.title : ''}`;
    const qs = new URLSearchParams(le ? { lezione: le.id } : { esame: target.examId }).toString();
    const isF = pkg.type === 'flashcard';
    const isQ = pkg.type === 'quiz' || pkg.type === 'simulazione';
    const lessonHref = le ? `#/lezione/${le.id}` : `#/esame/${target.examId}`;
    const buttons = [];
    if (isF) buttons.push({ label: 'Inizia il ripasso', value: `#/ripasso?${qs}`, kind: 'primary' });
    if (isQ) buttons.push({ label: 'Fai il quiz', value: `#/quiz?${qs}`, kind: 'primary' });
    buttons.push({ label: le ? 'Vai alla lezione' : 'Vai all\'esame', value: lessonHref, kind: isF || isQ ? '' : 'primary' });
    const go = await modal({
      title: `${n} ${unit} salvate`,
      body: h('div', null,
        h('p', null, 'Salvate in: ', h('strong', null, where), '.'),
        isF || isQ ? h('p', null, 'Le ritrovi sempre in home, nella sezione ', h('strong', null, 'Studia'), ', e nella pagina della lezione.')
          : h('p', null, 'Le ritrovi nella pagina della lezione, sotto "Materiale importato".'),
        isF ? h('p', { class: 'muted small' }, 'Nel ripasso leggi la domanda, tocchi "Mostra risposta" e dici quanto la sapevi: l\'app te la ripropone al momento giusto.') : null,
        isQ ? h('p', { class: 'muted small' }, 'Nel quiz tocchi la risposta e vedi subito se è giusta, con spiegazione e pagina della sbobina.') : null),
      buttons,
    });
    location.hash = go || lessonHref;
  };

  renderTarget();
  clear(out).append(
    h('section', { class: 'card' },
      h('div', { class: 'row wrap space' }, h('h2', null, TYPES[pkg.type].label), pkg.requestId ? h('span', { class: 'pill mono' }, pkg.requestId) : null),
      notices.length ? h('ul', { class: 'notices' }, notices.map((n) => h('li', null, n))) : null,
      targetBox, summary,
      h('p', { class: 'muted small' }, 'Le citazioni sono cercate nel testo della sbobina. "Trovata" vuol dire solo che la frase c\'è, non che il contenuto sia corretto: i riferimenti dell\'AI non sono mai considerati verificati.')),
    list, saveBtn);
  await refresh();
}

function statusBadge(r) {
  const cls = { trovata: 'ok', altra_pagina: 'warn', simile: 'warn', non_trovata: 'bad', non_verificabile: 'neutral', da_verificare: 'neutral' }[r.status];
  return h('span', { class: `badge ${cls}` }, REF_LABEL[r.status], r.status === 'altra_pagina' && r.foundPage ? ` (p. ${r.foundPage})` : '');
}

function previewRow(pkg, it, selected, onToggle, onEdited) {
  const ok = !it.errors.length && it.data;
  const cb = h('input', { type: 'checkbox', checked: selected.has(it.n), disabled: !ok, 'aria-label': `Importa elemento ${it.n}`,
    onchange: () => { if (cb.checked) selected.add(it.n); else selected.delete(it.n); onToggle(); } });
  return h('div', { class: `card import-item ${ok ? '' : 'invalid'}` },
    h('div', { class: 'row space' },
      h('label', { class: 'row' }, cb, h('strong', null, `#${it.n}`), it.topic ? h('span', { class: 'muted small' }, it.topic) : null, it.difficulty ? h('span', { class: 'pill small' }, it.difficulty) : null),
      ok ? h('button', { class: 'btn ghost', onclick: async () => { if (await editItem(pkg.type, it)) onEdited(); } }, icon('edit'), 'Modifica') : null),
    it.errors.length ? h('p', { class: 'error-text' }, 'Non importabile: ', it.errors.join('; ')) : null,
    it.duplicate ? h('p', { class: 'warn-text small' }, `Possibile doppione: ${it.duplicate}. Non selezionato.`) : null,
    it.warnings.length ? h('p', { class: 'warn-text small' }, it.warnings.join('; ')) : null,
    it.data ? renderItemBody(pkg.type, it.data, { compact: true }) : null,
    it.refs.length ? h('div', { class: 'refs' }, it.refs.map((r) => h('div', { class: 'ref' },
      h('span', { class: 'ref-page' }, r.page ? `p. ${r.page}` : 'p. ?'), statusBadge(r), r.quote ? h('q', null, r.quote) : null))) : null,
    it.external.length ? externalList(it.external) : null);
}

function externalList(ext) {
  return h('div', { class: 'external' }, h('strong', { class: 'small' }, 'Fonti esterne, da verificare:'),
    h('ul', null, ext.map((f) => h('li', null,
      f.url && /^https?:\/\//i.test(f.url) ? h('a', { href: f.url, target: '_blank', rel: 'noopener noreferrer' }, f.title || f.url) : (f.title || ''),
      [f.authors, f.year, f.kind].filter(Boolean).length ? h('span', { class: 'muted small' }, ` · ${[f.authors, f.year, f.kind].filter(Boolean).join(', ')}`) : null))));
}

// Modifica manuale dei campi principali di un elemento.
async function editItem(type, it) {
  const d = it.data;
  const fields = [];
  const t = (label, val, rows = 3) => { const el = h('textarea', { rows: String(rows) }); el.value = val || ''; fields.push(field(label, el)); return el; };
  const setters = [];
  if (type === 'quiz' || (type === 'simulazione' && d.kind === 'multipla')) {
    const q = t('Domanda', d.question);
    const opts = d.options.map((o, i) => t(`Alternativa ${LETTERS[i]}`, o, 2));
    const corr = h('select', null, d.options.map((_, i) => h('option', { value: String(i), selected: i === d.correct }, LETTERS[i])));
    fields.push(field('Risposta corretta', corr));
    const ex = t('Spiegazione', d.explanation, 4);
    setters.push(() => { d.question = q.value.trim(); d.options = opts.map((o) => o.value.trim()); d.correct = Number(corr.value); d.explanation = ex.value.trim(); });
  } else if (type === 'flashcard') {
    const f = t('Fronte', d.front); const b = t('Retro', d.back, 4);
    setters.push(() => { d.front = f.value.trim(); d.back = b.value.trim(); });
  } else if (type === 'domande_aperte' || type === 'simulazione') {
    const q = t('Domanda', d.question); const a = t('Risposta attesa', d.answer, 6); const k = t('Punti chiave (uno per riga)', (d.keyPoints || []).join('\n'), 4);
    setters.push(() => { d.question = q.value.trim(); d.answer = a.value.trim(); d.keyPoints = k.value.split('\n').map((x) => x.trim()).filter(Boolean); });
  } else if (type === 'riassunto') {
    const ti = t('Titolo', d.title, 1); const tx = t('Testo', d.text, 12);
    setters.push(() => { d.title = ti.value.trim(); d.text = tx.value.trim(); });
  } else if (type === 'approfondimento') {
    const ti = t('Titolo', d.title, 1); const s1 = t('Cosa dice la sbobina', d.fromNotes, 5); const s2 = t('Approfondimento', d.deep, 8);
    setters.push(() => { d.title = ti.value.trim(); d.fromNotes = s1.value.trim(); d.deep = s2.value.trim(); });
  } else {
    // schemi, casi clinici e ragionamenti: modifica del solo titolo per ora
    const ti = t('Titolo', d.title, 1);
    setters.push(() => { d.title = ti.value.trim(); });
    fields.push(h('p', { class: 'muted small' }, 'Per questo tipo, in questa versione si modifica solo il titolo.'));
  }
  const res = await modal({ title: `Modifica #${it.n}`, body: h('div', null, fields), buttons: [{ label: 'Annulla', value: false }, { label: 'Salva', kind: 'primary', value: true }] });
  if (!res) return false;
  setters.forEach((s) => s());
  it.edited = true;
  return true;
}

// ---------- Visualizzazione dei contenuti ----------
function richText(text) {
  // paragrafi e righe "- " come elenco; nessun HTML interpretato
  const out = h('div', { class: 'rich' });
  let ul = null;
  for (const line of String(text || '').split('\n')) {
    const m = line.match(/^\s*[-•*]\s+(.*)$/);
    if (m) { if (!ul) { ul = h('ul'); out.appendChild(ul); } ul.appendChild(h('li', null, m[1])); continue; }
    ul = null;
    if (line.trim()) out.appendChild(h('p', null, line.trim()));
  }
  return out;
}

export function renderItemBody(type, d, { compact = false } = {}) {
  switch (type) {
    case 'quiz':
    case 'simulazione':
      if (d.kind === 'aperta') return renderItemBody('domande_aperte', d, { compact });
      return h('div', null, h('p', { class: 'q' }, d.question),
        h('ol', { class: 'options', type: 'A' }, d.options.map((o, i) => h('li', { class: i === d.correct ? 'correct' : '' }, o))),
        d.explanation && !compact ? h('p', { class: 'muted' }, d.explanation) : d.explanation ? h('details', null, h('summary', null, 'Spiegazione'), h('p', null, d.explanation)) : null);
    case 'flashcard':
      return h('div', { class: 'flash' }, h('p', { class: 'q' }, d.front), h('p', { class: 'muted' }, d.back));
    case 'riassunto':
      return h('div', null, h('h3', null, d.title), compact ? h('p', { class: 'muted clamp' }, d.text) : richText(d.text));
    case 'schema':
      return h('div', null, h('h3', null, d.title),
        d.rows.length ? h('div', { class: 'table-wrap' }, h('table', null,
          d.columns.length ? h('thead', null, h('tr', null, d.columns.map((c) => h('th', null, c)))) : null,
          h('tbody', null, d.rows.map((r) => h('tr', null, r.map((c) => h('td', null, c))))))) : null,
        d.points.length ? h('ul', { class: 'tree' }, d.points.map((p) => {
          const lvl = Math.floor((p.match(/^\s*/)[0].length) / 2);
          return h('li', { style: { paddingLeft: `${lvl * 18}px` } }, p.trim().replace(/^[-•*]\s*/, ''));
        })) : null);
    case 'domande_aperte':
      return h('div', null, h('p', { class: 'q' }, d.question),
        compact ? h('details', null, h('summary', null, 'Risposta attesa'), h('p', null, d.answer)) : h('div', null, h('p', null, d.answer)),
        d.keyPoints && d.keyPoints.length ? h('ul', { class: 'small' }, d.keyPoints.map((k) => h('li', null, k))) : null);
    case 'caso_clinico':
      return h('div', null, h('h3', null, d.title), h('p', null, d.presentation),
        h('ol', null, d.steps.map((s) => h('li', null, h('strong', null, s.question), compact ? null : h('p', null, s.answer), compact ? null : (s.explanation ? h('p', { class: 'muted small' }, s.explanation) : null)))));
    case 'ragionamento':
      return h('div', null, h('h3', null, d.title), h('p', null, h('strong', null, 'Dati iniziali: '), d.start),
        h('ol', null, d.steps.map((s) => h('li', null, s.phase ? h('strong', null, `${s.phase}: `) : null, s.content))),
        h('p', null, h('strong', null, 'Conclusione: '), d.conclusion));
    case 'approfondimento':
      return h('div', null, h('h3', null, d.title),
        d.fromNotes ? h('div', { class: 'from-notes' }, h('strong', { class: 'small' }, 'Dalla sbobina'), compact ? h('p', { class: 'clamp' }, d.fromNotes) : richText(d.fromNotes)) : null,
        h('div', { class: 'from-outside' }, h('strong', { class: 'small' }, 'Fonti esterne (da verificare)'), compact ? h('p', { class: 'clamp' }, d.deep) : richText(d.deep)),
        d.differences.length ? h('div', null, h('strong', { class: 'small' }, 'Differenze rispetto alla sbobina'), h('ul', null, d.differences.map((x) => h('li', null, x)))) : null);
    default:
      return h('p', null, '');
  }
}

// ---------- Lezione ----------
export async function viewLesson(app, page, id) {
  const lesson = await db.get(S.lessons, id);
  if (!lesson) { location.hash = '#/'; return; }
  const [doc, exam, items] = await Promise.all([db.get(S.documents, lesson.docId), db.get(S.exams, lesson.examId), db.byIndex(S.items, 'lessonId', id)]);
  const groups = Object.keys(TYPES).map((t) => [t, items.filter((x) => x.type === t)]).filter(([, l]) => l.length);
  const content = h('div');
  for (const [t, list] of groups) {
    content.appendChild(h('details', { class: 'card group' },
      h('summary', null, h('strong', null, TYPES[t].label), h('span', { class: 'pill' }, String(list.length))),
      h('div', { class: 'group-items' }, list.sort((a, b) => a.createdAt.localeCompare(b.createdAt)).map((it) => h('div', { class: 'stored-item' },
        renderItemBody(t, it.data, { compact: true }),
        it.refs.length ? h('div', { class: 'refs' }, it.refs.map((r) => h('div', { class: 'ref' },
          r.page ? h('a', { class: 'ref-page', href: `#/leggi/${lesson.docId}?p=${r.status === 'altra_pagina' && r.foundPage ? r.foundPage : r.page}` }, `p. ${r.page}`) : h('span', { class: 'ref-page' }, 'p. ?'),
          statusBadge(r), r.quote ? h('q', null, r.quote) : null))) : null,
        it.external && it.external.length ? externalList(it.external) : null,
        h('div', { class: 'row end' }, h('button', { class: 'btn ghost small danger-text', onclick: async () => {
          if (await confirmDialog('Eliminare questo contenuto?', 'L\'elemento verrà eliminato da MedStudy.', 'Elimina', true)) { await db.del(S.items, it.id); location.reload(); }
        } }, icon('trash'), 'Elimina')))))));
  }
  clear(app).appendChild(page(lesson.title, `#/esame/${lesson.examId}`,
    h('div', { class: 'card' },
      h('p', null, `${exam ? exam.name : ''} · ${doc ? doc.name : ''} · pp. ${lesson.from}–${lesson.to} (${lesson.to - lesson.from + 1} pagine)`),
      h('div', { class: 'row wrap' },
        h('a', { class: 'btn primary', href: `#/leggi/${lesson.docId}?lezione=${lesson.id}` }, icon('book'), 'Leggi'),
        h('a', { class: 'btn ai', href: `#/centro-ai?lezione=${lesson.id}` }, icon('sparkle'), 'Centro AI'),
        h('a', { class: 'btn ghost', href: '#/importa' }, 'Importa risposta'))),
    studyCard(items, { lezione: lesson.id }, 'Studia questa lezione'),
    h('h2', null, 'Materiale importato'),
    groups.length ? content : h('p', { class: 'muted' }, 'Ancora niente. Tocca Centro AI per far preparare a ChatGPT flashcard, quiz o riassunti di questa lezione, poi importa qui la risposta.')));
}
