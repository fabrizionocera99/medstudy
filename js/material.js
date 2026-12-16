// Materiale di studio di un esame: tutto ciò che è stato importato, diviso per tipo,
// per argomento e per importazione, con le azioni per studiarlo, rifarlo o rigenerarlo.
import { db, S } from './db.js';
import { h, clear, toast, icon, confirmDialog, formatDate } from './ui.js';
import { TYPES } from './protocol.js';
import { isQuiz, studyCounts, topicOf, batchOf, NO_TOPIC } from './study.js';

const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v)).toString();
const typeOf = (it) => (isQuiz(it) ? 'quiz' : it.type);
const TAB_ORDER = ['flashcard', 'quiz', 'riassunto', 'schema', 'domande_aperte', 'caso_clinico', 'ragionamento', 'simulazione', 'approfondimento'];
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

async function resetProgress(items) {
  for (const it of items) await db.update(S.items, it.id, { srs: null, quiz: null, reviews: 0 });
}

export async function viewMaterial(app, page, q) {
  const exam = await db.get(S.exams, q.esame);
  if (!exam) { location.hash = '#/'; return; }
  const [allItems, lessons] = await Promise.all([db.byIndex(S.items, 'examId', exam.id), db.byIndex(S.lessons, 'examId', exam.id)]);
  const lesson = q.lezione ? lessons.find((l) => l.id === q.lezione) : null;
  const items = lesson ? allItems.filter((x) => x.lessonId === lesson.id) : allItems;
  const lessonById = new Map(lessons.map((l) => [l.id, l]));
  const tabs = TAB_ORDER.filter((t) => items.some((x) => typeOf(x) === t));
  const tab = tabs.includes(q.tab) ? q.tab : tabs[0];
  const base = { esame: exam.id, lezione: lesson ? lesson.id : '' };
  const self = (extra = {}) => `#/materiale?${qs({ ...base, tab, ...extra })}`;
  const regen = (t, lessonId) => `#/centro-ai?${qs({ lezione: lessonId || '', esame: lessonId ? '' : exam.id, tipo: t === 'quiz' ? 'quiz' : t })}`;

  const lessonFilter = h('select', { onchange: () => { location.hash = `#/materiale?${qs({ esame: exam.id, lezione: lessonFilter.value, tab })}`; } },
    h('option', { value: '' }, 'Tutte le lezioni'),
    lessons.filter((l) => allItems.some((x) => x.lessonId === l.id)).sort((a, b) => a.from - b.from)
      .map((l) => h('option', { value: l.id, selected: lesson && l.id === lesson.id }, l.title)));

  const tabBar = h('div', { class: 'tabs', role: 'tablist' }, tabs.map((t) => {
    const n = items.filter((x) => typeOf(x) === t).length;
    return h('a', { class: t === tab ? 'tab on' : 'tab', role: 'tab', 'aria-selected': String(t === tab), href: self({ tab: t }) },
      TYPES[t].short, h('span', { class: 'count' }, String(n)));
  }));

  const body = h('div', { class: 'material-body' });
  if (!tabs.length) {
    body.appendChild(h('div', { class: 'card empty' },
      h('h3', null, 'Ancora nessun materiale'),
      h('p', { class: 'muted' }, 'Dal Centro AI fai preparare a ChatGPT flashcard, quiz o riassunti di una lezione, poi importa la risposta: comparirà qui.'),
      h('a', { class: 'btn primary', href: `#/centro-ai?${qs({ esame: exam.id, lezione: lesson ? lesson.id : '' })}` }, icon('sparkle'), 'Vai al Centro AI')));
  } else {
    const list = items.filter((x) => typeOf(x) === tab);
    body.append(...renderTab(tab, list, { exam, lesson, lessonById, regen, base }));
  }

  clear(app).appendChild(page(`Materiale · ${exam.name}`, lesson ? `#/lezione/${lesson.id}` : `#/esame/${exam.id}`,
    h('div', { class: 'card material-head', style: { '--accent': exam.color } },
      h('p', { class: 'muted small' }, 'Qui trovi tutto il materiale importato per questo esame, diviso per tipo. Per ogni argomento e per ogni importazione puoi studiare, ricominciare da zero, farlo rigenerare a ChatGPT o eliminarlo.'),
      h('label', { class: 'field' }, h('span', { class: 'field-label' }, 'Lezione'), lessonFilter)),
    tabs.length ? tabBar : null,
    body));
}

function renderTab(tab, list, ctx) {
  const out = [];
  const studyable = tab === 'flashcard' || tab === 'quiz';
  if (studyable) {
    const c = studyCounts(list);
    const sc = ctx.base;
    out.push(h('section', { class: 'card' },
      h('h2', null, tab === 'flashcard' ? 'Ripasso' : 'Quiz'),
      h('p', { class: 'muted' }, tab === 'flashcard'
        ? `${plural(c.flash, 'flashcard', 'flashcard')}, ${c.due} da ripassare oggi.`
        : `${plural(c.quiz, 'domanda', 'domande')}${c.wrong ? `, ${c.wrong} sbagliate l'ultima volta` : ''}.`),
      h('div', { class: 'row wrap' }, tab === 'flashcard'
        ? [c.due ? h('a', { class: 'btn primary', href: `#/ripasso?${qs(sc)}` }, icon('cards'), `Ripassa quelle di oggi (${c.due})`) : null,
          h('a', { class: c.due ? 'btn' : 'btn primary', href: `#/ripasso?${qs({ ...sc, modo: 'tutte' })}` }, `Ripassa tutte (${c.flash})`)]
        : [h('a', { class: 'btn primary', href: `#/quiz?${qs(sc)}` }, icon('check'), `Fai il quiz (${c.quiz})`),
          c.wrong ? h('a', { class: 'btn', href: `#/quiz?${qs({ ...sc, modo: 'errori' })}` }, `Ripeti gli errori (${c.wrong})`) : null])));

    // per argomento
    const topics = new Map();
    for (const it of list) { const t = topicOf(it); if (!topics.has(t)) topics.set(t, []); topics.get(t).push(it); }
    const ordered = [...topics.entries()].sort((a, b) => (a[0] === NO_TOPIC) - (b[0] === NO_TOPIC) || a[1][0].createdAt.localeCompare(b[1][0].createdAt) || a[0].localeCompare(b[0], 'it'));
    const rows = h('div', { class: 'list' });
    for (const [t, its] of ordered) {
      const tc = studyCounts(its);
      const sc2 = { ...sc, argomento: t };
      rows.appendChild(h('div', { class: 'row-item topic-row' },
        h('div', { class: 'row-main' }, h('strong', null, t),
          h('span', { class: 'muted small' }, tab === 'flashcard' ? `${plural(tc.flash, 'carta', 'carte')} · ${tc.due} oggi` : `${plural(tc.quiz, 'domanda', 'domande')}${tc.wrong ? ` · ${tc.wrong} errori` : ''}`)),
        h('div', { class: 'row wrap end' }, tab === 'flashcard'
          ? [tc.due ? h('a', { class: 'btn small primary', href: `#/ripasso?${qs(sc2)}` }, `Oggi (${tc.due})`) : null,
            h('a', { class: 'btn small', href: `#/ripasso?${qs({ ...sc2, modo: 'tutte' })}` }, 'Tutte')]
          : [h('a', { class: 'btn small primary', href: `#/quiz?${qs(sc2)}` }, 'Quiz'),
            tc.wrong ? h('a', { class: 'btn small', href: `#/quiz?${qs({ ...sc2, modo: 'errori' })}` }, 'Errori') : null])));
    }
    out.push(h('section', null,
      h('div', { class: 'section-head' }, h('h2', null, 'Per argomento', h('span', { class: 'count' }, String(ordered.length)))),
      ordered.length === 1 && ordered[0][0] === NO_TOPIC
        ? h('p', { class: 'muted small' }, 'Questo materiale non ha argomenti: è stato creato con un prompt vecchio. Rigeneralo dal Centro AI per averlo diviso per argomento.') : null,
      rows));
  }

  // per importazione
  const batches = new Map();
  for (const it of list) { const k = batchOf(it); if (!batches.has(k)) batches.set(k, []); batches.get(k).push(it); }
  const bl = h('div', { class: 'list' });
  for (const [k, its] of [...batches.entries()].sort((a, b) => b[1][0].createdAt.localeCompare(a[1][0].createdAt))) {
    const first = its[0];
    const l = ctx.lessonById.get(first.lessonId);
    const c = studyCounts(its);
    const unit = TYPES[tab].unit;
    const progress = tab === 'flashcard' ? ` · ${its.filter((x) => x.srs).length} già ripassate` : tab === 'quiz' ? ` · ${c.done} già fatte` : '';
    const topics = new Set(its.map(topicOf)); topics.delete(NO_TOPIC);
    bl.appendChild(h('div', { class: 'row-item batch-row' },
      h('div', { class: 'row-main' },
        h('strong', null, l ? l.title : 'Senza lezione'),
        h('span', { class: 'muted small' }, `${its.length} ${its.length === 1 ? unit[0] : unit[1]} · importate il ${formatDate(first.createdAt.slice(0, 10))}${progress}`),
        topics.size ? h('span', { class: 'muted small' }, `Argomenti: ${[...topics].sort((a, b) => a.localeCompare(b, 'it')).slice(0, 6).join(', ')}${topics.size > 6 ? '…' : ''}`) : null),
      h('div', { class: 'row wrap end' },
        tab === 'flashcard' ? h('a', { class: 'btn small', href: `#/ripasso?${qs({ esame: ctx.exam.id, gruppo: k, modo: 'tutte' })}` }, 'Ripassa') : null,
        tab === 'quiz' ? h('a', { class: 'btn small', href: `#/quiz?${qs({ esame: ctx.exam.id, gruppo: k })}` }, 'Quiz') : null,
        !studyableType(tab) && l ? h('a', { class: 'btn small', href: `#/lezione/${l.id}` }, 'Apri') : null,
        studyableType(tab) ? h('button', { class: 'btn small', onclick: async () => {
          if (await confirmDialog('Ricominciare da zero?', `I progressi di queste ${its.length} ${unit[1]} vengono azzerati: tornano come nuove. Il contenuto resta.`, 'Ricomincia')) {
            await resetProgress(its); toast('Progressi azzerati', 'ok'); dispatchEvent(new HashChangeEvent('hashchange'));
          }
        } }, 'Da zero') : null,
        h('a', { class: 'btn small ai', href: ctx.regen(tab, first.lessonId) }, 'Rigenera'),
        h('button', { class: 'icon-btn', 'aria-label': 'Elimina questa importazione', onclick: async () => {
          if (await confirmDialog('Eliminare questa importazione?', `Vengono eliminate ${its.length} ${unit[1]} e i loro progressi.`, 'Elimina', true)) {
            for (const it of its) await db.del(S.items, it.id);
            toast('Eliminate', 'ok'); dispatchEvent(new HashChangeEvent('hashchange'));
          }
        } }, icon('trash')))));
  }
  out.push(h('section', null,
    h('div', { class: 'section-head' }, h('h2', null, 'Importazioni', h('span', { class: 'count' }, String(batches.size)))),
    h('p', { class: 'muted small' }, '"Rigenera" apre il Centro AI sulla stessa lezione e lo stesso tipo, per farne una versione nuova con ChatGPT. Quella vecchia resta finché non la elimini.'),
    bl));
  return out;
}

const studyableType = (t) => t === 'flashcard' || t === 'quiz';
