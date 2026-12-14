// Protocollo di scambio con ChatGPT: formato "medstudy", versione 1.
// Ogni pacchetto ha una busta comune e un elenco di elementi del tipo indicato.

export const FORMAT = 'medstudy';
export const VERSION = 1;
const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

export const TYPES = {
  quiz: { label: 'Quiz a scelta multipla', short: 'Quiz', unit: ['domanda', 'domande'] },
  flashcard: { label: 'Flashcard', short: 'Flashcard', unit: ['flashcard', 'flashcard'] },
  riassunto: { label: 'Riassunto', short: 'Riassunto', unit: ['sezione', 'sezioni'] },
  schema: { label: 'Schemi', short: 'Schemi', unit: ['schema', 'schemi'] },
  domande_aperte: { label: 'Domande aperte', short: 'Domande aperte', unit: ['domanda', 'domande'] },
  caso_clinico: { label: 'Casi clinici', short: 'Casi clinici', unit: ['caso', 'casi'] },
  ragionamento: { label: 'Ragionamento diagnostico', short: 'Ragionamenti', unit: ['percorso', 'percorsi'] },
  simulazione: { label: 'Simulazione d\'esame', short: 'Simulazioni', unit: ['domanda', 'domande'] },
  approfondimento: { label: 'Approfondimento scientifico', short: 'Approfondimenti', unit: ['approfondimento', 'approfondimenti'] },
};

const ALIASES = {
  quiz: 'quiz', 'quiz_multipla': 'quiz', flashcard: 'flashcard', flashcards: 'flashcard', carte: 'flashcard',
  riassunto: 'riassunto', riassunti: 'riassunto', schema: 'schema', schemi: 'schema',
  domande_aperte: 'domande_aperte', 'domande aperte': 'domande_aperte', domanda_aperta: 'domande_aperte',
  caso_clinico: 'caso_clinico', casi_clinici: 'caso_clinico', 'caso clinico': 'caso_clinico',
  ragionamento: 'ragionamento', ragionamento_diagnostico: 'ragionamento', 'ragionamento diagnostico': 'ragionamento',
  simulazione: 'simulazione', simulazione_esame: 'simulazione', approfondimento: 'approfondimento', approfondimenti: 'approfondimento',
};

const str = (v) => (v === undefined || v === null ? '' : String(v).trim());
const arr = (v) => (Array.isArray(v) ? v : v === undefined || v === null || v === '' ? [] : [v]);

// ---------- Estrazione del JSON dal testo incollato ----------
export function extractJson(raw) {
  let text = String(raw || '').trim();
  if (!text) throw new ImportError('Il riquadro è vuoto: incolla la risposta di ChatGPT.');
  const fence = text.match(/```(?:json|JSON)?\s*([\s\S]*?)```/);
  if (fence) text = fence[1].trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start !== -1 && end <= start) {
    throw new ImportError('Il JSON sembra tagliato a metà (manca la chiusura). Usa il prompt di correzione per farlo riscrivere a ChatGPT.', { fixPrompt: true });
  }
  if (start === -1) {
    throw new ImportError('Non trovo un blocco JSON (inizia con { e finisce con }). Controlla di aver copiato tutta la risposta.');
  }
  text = text.slice(start, end + 1);
  try {
    return JSON.parse(text);
  } catch (e1) {
    const fixed = text.replace(/,\s*([}\]])/g, '$1');
    try { return JSON.parse(fixed); } catch { /* sotto */ }
    const m = String(e1.message).match(/position (\d+)/);
    const line = m ? text.slice(0, Number(m[1])).split('\n').length : null;
    throw new ImportError(`Il JSON non è valido${line ? ` (problema intorno alla riga ${line})` : ''}. Spesso la risposta è stata tagliata: usa il prompt di correzione per farlo riscrivere a ChatGPT.`, { fixPrompt: true });
  }
}

export class ImportError extends Error {
  constructor(msg, extra = {}) { super(msg); Object.assign(this, extra); }
}

// ---------- Riferimenti alla sbobina ----------
function parseRefs(el) {
  const refs = [];
  for (const r of arr(el.riferimenti)) {
    if (typeof r !== 'object' || r === null) continue;
    const page = parseInt(String(r.pagina ?? r.page ?? '').replace(/[^\d]/g, ''), 10);
    const quote = str(r.citazione ?? r.testo);
    if (!page && !quote) continue;
    refs.push({ page: Number.isFinite(page) ? page : null, quote, status: 'da_verificare' });
  }
  // compatibilità con il formato del primo kit: "pagina" e "citazione" sull'elemento
  if (!refs.length && (el.pagina || el.citazione)) {
    const page = parseInt(String(el.pagina ?? '').replace(/[^\d]/g, ''), 10);
    refs.push({ page: Number.isFinite(page) ? page : null, quote: str(el.citazione), status: 'da_verificare' });
  }
  return refs;
}

function parseExternal(el) {
  return arr(el.fonti_esterne).map((f) => {
    if (typeof f === 'string') return { title: f, url: '', authors: '', year: '', kind: '' };
    return { title: str(f.titolo), url: str(f.url || f.link), authors: str(f.autori || f.ente), year: str(f.anno), kind: str(f.tipo) };
  }).filter((f) => f.title || f.url);
}

function resolveCorrect(corr, n) {
  if (typeof corr === 'number' && Number.isInteger(corr) && corr >= 0 && corr < n) return corr;
  const s = str(corr).toUpperCase();
  const m = s.match(/^\(?([A-F])\)?[\).:]?/);
  if (m) { const i = LETTERS.indexOf(m[1]); return i < n ? i : -1; }
  return -1;
}

const cleanOption = (o) => str(typeof o === 'object' && o !== null ? (o.testo ?? '') : o).replace(/^\(?[A-Fa-f][\)\.:]\s+/, '');

// ---------- Validazione per tipo ----------
// Ogni funzione restituisce { data, errors[], warnings[] }; errors = elemento non importabile.
const VALIDATORS = {
  quiz(el) {
    const errors = [], warnings = [];
    const question = str(el.domanda);
    const options = arr(el.opzioni).map(cleanOption).filter(Boolean);
    if (!question) errors.push('manca il testo della domanda');
    if (options.length < 3 || options.length > 6) errors.push(`servono da 3 a 6 alternative (ne ha ${options.length})`);
    const correct = resolveCorrect(el.corretta, options.length);
    if (correct < 0) errors.push('non è indicata una risposta corretta valida');
    const low = options.map((o) => o.toLowerCase());
    if (new Set(low).size !== low.length) warnings.push('due alternative sono identiche');
    if (!str(el.spiegazione)) warnings.push('manca la spiegazione');
    return { data: { question, options, correct, explanation: str(el.spiegazione) }, errors, warnings, key: question };
  },
  flashcard(el) {
    const errors = [];
    const front = str(el.fronte), back = str(el.retro);
    if (!front) errors.push('manca il fronte');
    if (!back) errors.push('manca il retro');
    return { data: { front, back }, errors, warnings: [], key: front };
  },
  riassunto(el) {
    const errors = [];
    const title = str(el.titolo), text = str(el.testo);
    if (!text) errors.push('manca il testo della sezione');
    return { data: { title: title || 'Sezione', text }, errors, warnings: [], key: title + ' ' + text.slice(0, 120) };
  },
  schema(el) {
    const errors = [];
    const title = str(el.titolo);
    const columns = arr(el.colonne).map(str);
    const rows = arr(el.righe).map((r) => arr(r).map(str));
    const points = arr(el.punti).map((p) => String(p ?? '').replace(/\s+$/, '')).filter((p) => p.trim());
    if (!title) errors.push('manca il titolo dello schema');
    if (!rows.length && !points.length) errors.push('lo schema è vuoto: servono "righe" (tabella) o "punti" (elenco)');
    if (rows.length && columns.length && rows.some((r) => r.length !== columns.length)) {
      // righe di lunghezza diversa: si normalizzano invece di scartare
      rows.forEach((r) => { while (r.length < columns.length) r.push(''); r.length = columns.length; });
    }
    return { data: { title, columns, rows, points }, errors, warnings: [], key: title };
  },
  domande_aperte(el) {
    const errors = [];
    const question = str(el.domanda);
    const answer = str(el.risposta_attesa ?? el.risposta);
    if (!question) errors.push('manca la domanda');
    if (!answer) errors.push('manca la risposta attesa');
    return { data: { question, answer, keyPoints: arr(el.punti_chiave).map(str).filter(Boolean) }, errors, warnings: [], key: question };
  },
  caso_clinico(el) {
    const errors = [];
    const title = str(el.titolo), presentation = str(el.presentazione);
    const steps = arr(el.tappe).map((t) => ({ question: str(t.domanda), answer: str(t.risposta), explanation: str(t.spiegazione) })).filter((t) => t.question);
    if (!presentation) errors.push('manca la presentazione del caso');
    if (!steps.length) errors.push('mancano le tappe con domande e risposte');
    if (steps.some((t) => !t.answer)) errors.push('una tappa non ha la risposta');
    return { data: { title: title || 'Caso clinico', presentation, steps }, errors, warnings: [], key: title + ' ' + presentation.slice(0, 120) };
  },
  ragionamento(el) {
    const errors = [];
    const title = str(el.titolo), start = str(el.dati_iniziali);
    const steps = arr(el.passi).map((p) => ({ phase: str(p.fase), content: str(p.contenuto) })).filter((p) => p.content);
    const conclusion = str(el.conclusione);
    if (!start) errors.push('mancano i dati iniziali');
    if (steps.length < 2) errors.push('servono almeno due passi');
    if (!conclusion) errors.push('manca la conclusione');
    return { data: { title: title || 'Ragionamento diagnostico', start, steps, conclusion }, errors, warnings: [], key: title + ' ' + start.slice(0, 120) };
  },
  simulazione(el) {
    const kind = str(el.formato_domanda || el.tipo_domanda || (el.opzioni ? 'multipla' : 'aperta')).toLowerCase();
    if (kind.startsWith('apert')) {
      const r = VALIDATORS.domande_aperte(el);
      r.data.kind = 'aperta';
      return r;
    }
    const r = VALIDATORS.quiz(el);
    r.data.kind = 'multipla';
    return r;
  },
  approfondimento(el) {
    const errors = [], warnings = [];
    const title = str(el.titolo);
    const fromNotes = str(el.sintesi_sbobina);
    const deep = str(el.approfondimento);
    const differences = arr(el.differenze).map(str).filter(Boolean);
    if (!deep) errors.push('manca il testo dell\'approfondimento');
    if (!arr(el.fonti_esterne).length) warnings.push('nessuna fonte esterna indicata');
    return { data: { title: title || 'Approfondimento', fromNotes, deep, differences }, errors, warnings, key: title + ' ' + deep.slice(0, 120) };
  },
};

// Legge e valida un pacchetto. Non accede al database.
export function parsePackage(raw) {
  const obj = typeof raw === 'string' ? extractJson(raw) : raw;
  if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) throw new ImportError('Il JSON deve essere un oggetto con "tipo" ed "elementi".');
  const warnings = [];
  if (obj.formato && str(obj.formato).toLowerCase() !== FORMAT) warnings.push(`Formato "${obj.formato}" sconosciuto: provo comunque a leggerlo.`);
  const version = Number(obj.versione || VERSION);
  if (version > VERSION) warnings.push(`Il pacchetto dichiara la versione ${version}, questa app conosce fino alla ${VERSION}.`);
  let type = ALIASES[str(obj.tipo).toLowerCase()] || null;
  // compatibilità con il primo kit di prompt
  let list = obj.elementi;
  if (!list && Array.isArray(obj.domande)) { list = obj.domande; type = type || 'quiz'; }
  if (!list && Array.isArray(obj.carte)) { list = obj.carte; type = type || 'flashcard'; }
  if (!type) throw new ImportError('Manca il tipo di contenuto ("tipo"). Usa i prompt del Centro AI per generarlo.');
  if (!Array.isArray(list) || !list.length) throw new ImportError('Il pacchetto non contiene elementi ("elementi" è vuoto).');
  const pages = str(obj.pagine).match(/(\d+)\s*[-–]\s*(\d+)/);
  const pkg = {
    type,
    version,
    requestId: str(obj.richiesta),
    exam: str(obj.esame), lesson: str(obj.lezione), document: str(obj.documento),
    from: pages ? Number(pages[1]) : null, to: pages ? Number(pages[2]) : null,
    durationMin: Number(obj.durata_minuti) || null,
    warnings,
    items: [],
  };
  list.forEach((el, i) => {
    if (typeof el !== 'object' || el === null) {
      pkg.items.push({ n: i + 1, errors: ['elemento non valido'], warnings: [], data: null, refs: [], external: [] });
      return;
    }
    const v = VALIDATORS[type](el);
    const refs = parseRefs(el);
    const external = parseExternal(el);
    if (!refs.length && type !== 'approfondimento') v.warnings.push('nessun riferimento alla sbobina');
    if (pkg.from && pkg.to) {
      const out = refs.filter((r) => r.page && (r.page < pkg.from || r.page > pkg.to));
      if (out.length) v.warnings.push(`pagina fuori dall'intervallo richiesto (${out.map((r) => r.page).join(', ')})`);
    }
    pkg.items.push({
      n: i + 1,
      aiId: str(el.id),
      topic: str(el.argomento),
      difficulty: str(el.difficolta ?? el['difficoltà']).toLowerCase(),
      data: v.data, errors: v.errors, warnings: v.warnings, key: v.key, refs, external,
    });
  });
  return pkg;
}

// Testo normalizzato per confronti (duplicati, citazioni)
export function norm(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[’'`´]/g, "'").replace(/[“”«»"]/g, '').replace(/[^\p{L}\p{N}' ]+/gu, ' ').replace(/\s+/g, ' ').trim();
}

export function similarity(a, b) {
  const A = new Set(norm(a).split(' ').filter((w) => w.length > 2));
  const B = new Set(norm(b).split(' ').filter((w) => w.length > 2));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  A.forEach((w) => { if (B.has(w)) inter++; });
  return inter / (A.size + B.size - inter);
}

export function newRequestId() {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const rnd = Array.from(crypto.getRandomValues(new Uint8Array(3)), (b) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');
  return `R-${ymd}-${rnd}`;
}

export { LETTERS };
