// Studio: raccolta di flashcard e quiz, ripasso dilazionato (FSRS) e quiz interattivi.
import { db, S } from './db.js';
import { h, clear, toast, icon } from './ui.js';
import { fsrs, createEmptyCard, Rating } from '../vendor/ts-fsrs.mjs';

const scheduler = fsrs({ enable_fuzz: true });
const NEW_PER_SESSION = 30;

export const isFlash = (it) => it.type === 'flashcard';
export const isQuiz = (it) => it.type === 'quiz' || (it.type === 'simulazione' && it.data && it.data.kind !== 'aperta');

function endOfToday() { const d = new Date(); d.setHours(23, 59, 59, 999); return d; }
export function isDue(it, until = endOfToday()) { return !it.srs || new Date(it.srs.due) <= until; }
const isNew = (it) => !it.srs;
const wrongLast = (it) => it.quiz && it.quiz.lastWrong;

export function studyCounts(items) {
  const flash = items.filter(isFlash), quiz = items.filter(isQuiz);
  return {
    flash: flash.length,
    due: flash.filter((x) => isDue(x)).length,
    fresh: flash.filter(isNew).length,
    quiz: quiz.length,
    wrong: quiz.filter(wrongLast).length,
    done: quiz.filter((x) => x.quiz && x.quiz.attempts).length,
  };
}

function scope(q) {
  const p = new URLSearchParams();
  for (const k of ['esame', 'lezione', 'argomento', 'gruppo']) if (q[k]) p.set(k, q[k]);
  return p;
}
export const NO_TOPIC = 'Senza argomento';
export const topicOf = (it) => (it.topic && String(it.topic).trim()) || NO_TOPIC;
export const batchOf = (it) => it.batchId || `${it.requestId || 'x'}|${it.createdAt}`;
function link(base, q, extra = {}) {
  const p = scope(q);
  for (const [k, v] of Object.entries(extra)) p.set(k, v);
  const s = p.toString();
  return s ? `${base}?${s}` : base;
}

async function loadScope(q) {
  let items;
  if (q.lezione) items = await db.byIndex(S.items, 'lessonId', q.lezione);
  else if (q.esame) items = await db.byIndex(S.items, 'examId', q.esame);
  else items = await db.all(S.items);
  if (q.argomento) items = items.filter((x) => topicOf(x) === q.argomento);
  if (q.gruppo) items = items.filter((x) => batchOf(x) === q.gruppo);
  const [exam, lesson] = await Promise.all([q.esame ? db.get(S.exams, q.esame) : null, q.lezione ? db.get(S.lessons, q.lezione) : null]);
  const ex = exam || (lesson ? await db.get(S.exams, lesson.examId) : null);
  let where = lesson ? `${ex ? ex.name + ' › ' : ''}${lesson.title}` : ex ? ex.name : 'Tutti gli esami';
  if (q.argomento) where += ` › ${q.argomento}`;
  return { items, exam: ex, lesson, where };
}

function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

// Pulsanti di studio riusati in lezione, esame e home.
export function studyButtons(c, q) {
  const out = [];
  if (c.flash) out.push(h('a', { class: c.due ? 'btn primary' : 'btn', href: link('#/ripasso', q) }, icon('cards'),
    c.due ? `Ripassa flashcard (${c.due} oggi)` : `Flashcard: niente da ripassare oggi`));
  if (c.quiz) out.push(h('a', { class: 'btn primary', href: link('#/quiz', q) }, icon('check'), `Fai il quiz (${c.quiz})`));
  if (c.wrong) out.push(h('a', { class: 'btn', href: link('#/quiz', q, { modo: 'errori' }) }, `Ripeti gli errori (${c.wrong})`));
  return out;
}

export function studyCard(items, q, title = 'Studia') {
  const c = studyCounts(items);
  if (!c.flash && !c.quiz) return null;
  const parts = [];
  if (c.flash) parts.push(`${c.flash} flashcard, ${c.due} da ripassare oggi`);
  if (c.quiz) parts.push(`${c.quiz} domande di quiz${c.wrong ? `, ${c.wrong} sbagliate l'ultima volta` : ''}`);
  return h('section', { class: 'card study-card' },
    h('h2', null, icon('cards'), title),
    h('p', { class: 'muted' }, parts.join(' · ')),
    h('div', { class: 'row wrap' }, studyButtons(c, q),
      q.lezione && items[0] ? h('a', { class: 'btn ghost', href: `#/materiale?esame=${items[0].examId}&lezione=${q.lezione}` }, 'Per argomento e importazioni') : null));
}

// ---------- Sezione Studia ----------
export async function viewStudy(app, page) {
  const [exams, lessons, items] = await Promise.all([db.all(S.exams), db.all(S.lessons), db.all(S.items)]);
  const study = items.filter((x) => isFlash(x) || isQuiz(x));
  const all = studyCounts(study);
  const how = h('details', { class: 'card how', open: !study.length },
    h('summary', null, h('strong', null, 'Come funziona')),
    h('ol', { class: 'step-list' },
      h('li', null, h('strong', null, 'Crea il materiale'), h('p', { class: 'muted small' }, 'Dal Centro AI prepari estratto e prompt per una lezione e li dai a ChatGPT.')),
      h('li', null, h('strong', null, 'Importa la risposta'), h('p', { class: 'muted small' }, 'Incolli la risposta di ChatGPT in "Importa": flashcard e quiz vengono salvati nella lezione scelta.')),
      h('li', null, h('strong', null, 'Studia qui'), h('p', { class: 'muted small' }, 'Questa pagina raccoglie tutte le flashcard e tutti i quiz, divisi per esame e lezione. "Da ripassare oggi" conta le flashcard nuove e quelle che l\'app ti ripropone oggi.'))));
  const blocks = [];
  for (const ex of exams.sort((a, b) => a.name.localeCompare(b.name))) {
    const exItems = study.filter((x) => x.examId === ex.id);
    if (!exItems.length) continue;
    const rows = h('div', { class: 'list' });
    const exLessons = lessons.filter((l) => l.examId === ex.id).sort((a, b) => a.from - b.from);
    const groups = exLessons.map((l) => [l, exItems.filter((x) => x.lessonId === l.id)]).filter(([, l]) => l.length);
    const orphans = exItems.filter((x) => !x.lessonId || !exLessons.some((l) => l.id === x.lessonId));
    if (orphans.length) groups.push([null, orphans]);
    for (const [l, list] of groups) {
      const c = studyCounts(list);
      const q = l ? { lezione: l.id } : { esame: ex.id };
      rows.appendChild(h('div', { class: 'row-item study-row' },
        h('div', { class: 'row-main' },
          h('strong', null, l ? l.title : 'Senza lezione'),
          h('span', { class: 'muted small' }, [c.flash ? `${c.flash} flashcard (${c.due} oggi)` : null, c.quiz ? `${c.quiz} quiz${c.wrong ? `, ${c.wrong} ${c.wrong === 1 ? 'errore' : 'errori'}` : ''}` : null].filter(Boolean).join(' · '))),
        h('div', { class: 'row wrap end' },
          c.flash ? h('a', { class: c.due ? 'btn small primary' : 'btn small', href: link('#/ripasso', q) }, 'Flashcard') : null,
          c.quiz ? h('a', { class: 'btn small', href: link('#/quiz', q) }, 'Quiz') : null,
          l ? h('a', { class: 'btn small ghost', href: `#/materiale?esame=${ex.id}&lezione=${l.id}` }, 'Argomenti') : null)));
    }
    const c = studyCounts(exItems);
    blocks.push(h('section', { class: 'study-exam', style: { '--accent': ex.color } },
      h('div', { class: 'section-head' }, h('h2', null, h('span', { class: 'dot' }), ex.name),
        h('div', { class: 'row wrap' }, h('a', { class: 'btn', href: `#/materiale?esame=${ex.id}` }, 'Materiale e argomenti'), studyButtons(c, { esame: ex.id }).slice(0, 1))),
      rows));
  }
  clear(app).appendChild(page('Studia', '#/',
    h('section', { class: 'hero hero-small' },
      h('h2', { class: 'hero-title' }, all.due ? `${all.due} flashcard da ripassare oggi` : study.length ? 'Ripasso di oggi completato' : 'Qui troverai flashcard e quiz'),
      h('p', { class: 'hero-sub' }, study.length ? `In tutto: ${all.flash} flashcard e ${all.quiz} domande di quiz.` : 'Non hai ancora importato flashcard o quiz.'),
      h('div', { class: 'row wrap' },
        all.due ? h('a', { class: 'btn primary', href: '#/ripasso' }, icon('cards'), 'Ripassa tutto') : null,
        all.wrong ? h('a', { class: 'btn', href: '#/quiz?modo=errori' }, `Ripeti gli errori (${all.wrong})`) : null,
        !study.length ? h('a', { class: 'btn primary', href: '#/centro-ai' }, icon('sparkle'), 'Vai al Centro AI') : null)),
    how, ...blocks));
}

// ---------- Ripasso flashcard ----------
function toCard(srs) {
  if (!srs) return createEmptyCard(new Date());
  return { ...srs, due: new Date(srs.due), last_review: srs.last_review ? new Date(srs.last_review) : undefined };
}
function fromCard(c) {
  return { ...c, due: c.due.toISOString(), last_review: c.last_review ? new Date(c.last_review).toISOString() : null };
}
function interval(from, to) {
  const min = Math.max(1, Math.round((to - from) / 60000));
  if (min < 60) return `${min} min`;
  const hr = Math.round(min / 60);
  if (hr < 24) return `${hr} h`;
  const d = Math.round(hr / 24);
  if (d < 31) return d === 1 ? '1 giorno' : `${d} giorni`;
  const m = Math.round(d / 30);
  if (m < 12) return m === 1 ? '1 mese' : `${m} mesi`;
  return `${(d / 365).toFixed(1).replace('.', ',')} anni`;
}

export async function viewReview(app, page, q) {
  const { items, where, lesson, exam } = await loadScope(q);
  const back = lesson ? `#/lezione/${lesson.id}` : exam ? `#/esame/${exam.id}` : '#/studia';
  const flash = items.filter(isFlash);
  const now = new Date();
  const all = q.modo === 'tutte';
  const due = shuffle(flash.filter((x) => x.srs && (all || new Date(x.srs.due) <= now))).sort((a, b) => all ? 0 : new Date(a.srs.due) - new Date(b.srs.due));
  const fresh = flash.filter(isNew).sort((a, b) => a.createdAt.localeCompare(b.createdAt)).slice(0, all ? Infinity : NEW_PER_SESSION);
  const queue = all ? shuffle([...due, ...fresh]) : [...due, ...fresh];
  const total = queue.length;
  let done = 0, again = 0;

  const stage = h('div', { class: 'study-stage' });
  const bar = h('div', { class: 'progress' }, h('div', { class: 'progress-fill' }));
  const counter = h('span', { class: 'muted small' });
  const help = h('details', { class: 'card how', open: flash.every(isNew) },
    h('summary', null, h('strong', null, 'Come si ripassa')),
    h('ol', { class: 'small' },
      h('li', null, 'Leggi la domanda e prova a rispondere a mente.'),
      h('li', null, 'Tocca "Mostra risposta" (o la carta) e confronta.'),
      h('li', null, 'Scegli quanto ti è venuta: "Di nuovo" se non la sapevi, "Difficile", "Bene" o "Facile". Sotto ogni pulsante vedi tra quanto la rivedrai.'),
      h('li', null, 'L\'app ti ripropone le carte poco prima che tu le dimentichi: più le sai, più si allontanano. I progressi si salvano a ogni carta, puoi fermarti quando vuoi.')));

  const finish = () => {
    clear(stage).appendChild(h('div', { class: 'card empty' },
      h('h2', null, total ? 'Ripasso finito' : 'Niente da ripassare adesso'),
      h('p', { class: 'muted' }, total ? `Hai ripassato ${done} ${done === 1 ? 'carta' : 'carte'}${again ? `, ${again} da rivedere` : ''}. Le prossime te le ripropone l'app quando servono.`
        : flash.length ? 'Hai già ripassato tutte le flashcard previste per oggi. Se vuoi, puoi ripassarle tutte lo stesso.' : 'Qui non ci sono flashcard. Creale dal Centro AI e importale.'),
      h('div', { class: 'row wrap', style: { justifyContent: 'center' } },
        !total && flash.length ? h('a', { class: 'btn primary', href: link('#/ripasso', q, { modo: 'tutte' }) }, `Ripassa tutte (${flash.length})`) : null,
        h('a', { class: 'btn primary', href: back }, 'Fatto'),
        h('a', { class: 'btn', href: '#/studia' }, 'Vai a Studia'))));
    bar.firstChild.style.width = '100%';
    counter.textContent = '';
  };

  const show = () => {
    if (!queue.length) return finish();
    const it = queue[0];
    const card = toCard(it.srs);
    counter.textContent = `${Math.min(done + 1, total)} di ${total}${isNew(it) ? ' · nuova' : ''}`;
    bar.firstChild.style.width = `${Math.round((done / Math.max(total, 1)) * 100)}%`;
    const back = h('div', { class: 'flash-back', hidden: true },
      h('p', null, it.data.back),
      it.refs && it.refs.length ? h('p', { class: 'muted small' }, it.refs.map((r) => `Sbobina p. ${r.page || '?'}`).join(' · ')) : null);
    const rateRow = h('div', { class: 'rate-row', hidden: true });
    const reveal = h('button', { class: 'btn primary big wide', onclick: () => flip() }, 'Mostra risposta');
    const flip = () => {
      if (!back.hidden) return;
      back.hidden = false; rateRow.hidden = false; reveal.hidden = true;
      const t = new Date();
      const prev = scheduler.repeat(card, t);
      const opts = [[Rating.Again, 'Di nuovo', 'bad'], [Rating.Hard, 'Difficile', 'warn'], [Rating.Good, 'Bene', 'ok'], [Rating.Easy, 'Facile', 'easy']];
      clear(rateRow);
      opts.forEach(([r, label, cls], i) => rateRow.appendChild(h('button', { class: `rate ${cls}`, 'data-key': String(i + 1), onclick: () => rate(r, prev[r].card) },
        h('strong', null, label), h('span', null, interval(t, prev[r].card.due)))));
    };
    const rate = async (r, next) => {
      queue.shift();
      const srs = fromCard(next);
      await db.update(S.items, it.id, { srs, reviews: (it.reviews || 0) + 1, lastRating: r });
      it.srs = srs;
      if (r === Rating.Again) again++;
      if (next.due - new Date() < 20 * 60000) queue.push(it); else done++;
      show();
    };
    clear(stage).append(
      h('div', { class: 'flash-card', onclick: () => flip() },
        h('span', { class: 'flash-label' }, 'Domanda'),
        h('p', { class: 'flash-front' }, it.data.front),
        back),
      reveal, rateRow);
  };

  const onKey = (e) => {
    if (!document.body.contains(stage)) return document.removeEventListener('keydown', onKey);
    if (e.target.closest && e.target.closest('input,textarea,select')) return;
    if (e.key === ' ' || e.key === 'Enter') { const b = stage.querySelector('.wide:not([hidden])'); if (b) { e.preventDefault(); b.click(); } }
    const r = stage.querySelector(`.rate-row:not([hidden]) [data-key="${e.key}"]`);
    if (r) r.click();
  };
  document.addEventListener('keydown', onKey);

  clear(app).appendChild(page(all ? 'Ripasso: tutte le flashcard' : 'Ripasso flashcard', back,
    h('div', { class: 'study-top' }, h('span', { class: 'muted' }, where), counter), bar,
    stage, help));
  show();
}

// ---------- Quiz ----------
export async function viewQuiz(app, page, q) {
  const { items, where, lesson, exam } = await loadScope(q);
  const back = lesson ? `#/lezione/${lesson.id}` : exam ? `#/esame/${exam.id}` : '#/studia';
  const onlyWrong = q.modo === 'errori';
  const pool = items.filter(isQuiz).filter((x) => !onlyWrong || wrongLast(x));
  let queue = shuffle([...pool]);
  const stage = h('div', { class: 'study-stage' });
  const bar = h('div', { class: 'progress' }, h('div', { class: 'progress-fill' }));
  const counter = h('span', { class: 'muted small' });
  let idx = 0, right = 0;
  const wrongIds = [];

  const finish = () => {
    bar.firstChild.style.width = '100%'; counter.textContent = '';
    const tot = queue.length;
    clear(stage).appendChild(h('div', { class: 'card empty' },
      h('h2', null, tot ? `${right} su ${tot}` : 'Nessuna domanda'),
      h('p', { class: 'muted' }, tot ? (wrongIds.length ? `${wrongIds.length} ${wrongIds.length === 1 ? 'risposta sbagliata è salvata' : 'risposte sbagliate sono salvate'} negli errori: puoi ripeterle quando vuoi.` : 'Tutte giuste.')
        : onlyWrong ? 'Non ci sono errori da ripetere.' : 'Qui non ci sono quiz. Creali dal Centro AI e importali.'),
      h('div', { class: 'row wrap', style: { justifyContent: 'center' } },
        wrongIds.length ? h('button', { class: 'btn primary', onclick: () => { queue = shuffle(pool.filter((x) => wrongIds.includes(x.id))); idx = 0; right = 0; wrongIds.length = 0; show(); } }, 'Ripeti gli errori ora') : null,
        tot ? h('button', { class: 'btn', onclick: () => { queue = shuffle([...pool]); idx = 0; right = 0; wrongIds.length = 0; show(); } }, 'Ricomincia') : null,
        h('a', { class: 'btn', href: back }, 'Fatto'))));
  };

  const show = () => {
    if (idx >= queue.length) return finish();
    const it = queue[idx];
    const d = it.data;
    counter.textContent = `Domanda ${idx + 1} di ${queue.length} · ${right} giuste`;
    bar.firstChild.style.width = `${Math.round((idx / queue.length) * 100)}%`;
    const feedback = h('div');
    const next = h('button', { class: 'btn primary big wide', hidden: true, onclick: () => { idx++; show(); } }, idx + 1 < queue.length ? 'Prossima domanda' : 'Vedi il risultato');
    const opts = h('div', { class: 'quiz-options' });
    let answered = false;
    d.options.forEach((o, i) => opts.appendChild(h('button', { class: 'quiz-opt', 'data-key': String(i + 1), onclick: async () => {
      if (answered) return;
      answered = true;
      const ok = i === d.correct;
      if (ok) right++; else wrongIds.push(it.id);
      [...opts.children].forEach((b, j) => { b.disabled = true; if (j === d.correct) b.classList.add('correct'); else if (j === i) b.classList.add('wrong'); });
      const prev = it.quiz || { attempts: 0, right: 0 };
      const quiz = { attempts: prev.attempts + 1, right: prev.right + (ok ? 1 : 0), lastWrong: !ok, lastAt: new Date().toISOString() };
      await db.update(S.items, it.id, { quiz });
      it.quiz = quiz;
      feedback.appendChild(h('div', { class: `card feedback ${ok ? 'ok' : 'bad'}` },
        h('strong', null, ok ? 'Giusto' : `Sbagliato: la risposta corretta è ${String.fromCharCode(65 + d.correct)}`),
        d.explanation ? h('p', null, d.explanation) : null,
        it.refs && it.refs.length ? h('div', { class: 'refs' }, it.refs.map((r) => h('div', { class: 'ref' },
          h('span', { class: 'ref-page' }, `Sbobina p. ${r.page || '?'}`), r.quote ? h('q', null, r.quote) : null))) : null));
      next.hidden = false;
    } }, h('span', { class: 'opt-letter' }, String.fromCharCode(65 + i)), h('span', null, o))));
    clear(stage).append(h('div', { class: 'card' }, h('p', { class: 'q big-q' }, d.question), opts), feedback, next);
  };

  const onKey = (e) => {
    if (!document.body.contains(stage)) return document.removeEventListener('keydown', onKey);
    const map = { a: '1', b: '2', c: '3', d: '4', e: '5', f: '6' };
    const k = map[e.key.toLowerCase()] || e.key;
    const b = stage.querySelector(`.quiz-opt[data-key="${k}"]:not([disabled])`);
    if (b) return b.click();
    if (e.key === 'Enter' || e.key === ' ') { const n = stage.querySelector('.wide:not([hidden])'); if (n) { e.preventDefault(); n.click(); } }
  };
  document.addEventListener('keydown', onKey);

  clear(app).appendChild(page(onlyWrong ? 'Quiz: ripeti gli errori' : 'Quiz', back,
    h('div', { class: 'study-top' }, h('span', { class: 'muted' }, where), counter), bar,
    h('p', { class: 'muted small' }, 'Tocca la risposta che ritieni giusta: vedi subito se è corretta, la spiegazione e la pagina della sbobina. Le risposte sbagliate finiscono negli errori da ripetere.'),
    stage));
  show();
}
