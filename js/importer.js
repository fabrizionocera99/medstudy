// Lettura e controllo del testo JSON prodotto da ChatGPT o Claude.
import { uid } from './db.js';

const LETTERS = ['A', 'B', 'C', 'D', 'E', 'F'];

function extractJson(raw) {
  let text = String(raw || '').trim();
  if (!text) throw new Error('Il riquadro è vuoto. Incolla la risposta dell\'AI.');
  const fence = text.match(/```(?:json|JSON)?\s*([\s\S]*?)```/);
  if (fence) text = fence[1].trim();
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start === -1 || end === -1 || end < start) {
    throw new Error('Non trovo un blocco JSON (deve iniziare con { e finire con }). Controlla di aver copiato tutta la risposta dell\'AI.');
  }
  return text.slice(start, end + 1);
}

function tryParse(text) {
  try {
    return JSON.parse(text);
  } catch (e1) {
    // Correzioni prudenti: virgole finali e virgolette tipografiche usate come delimitatori.
    const fixed = text
      .replace(/,\s*([}\]])/g, '$1')
      .replace(/([{,]\s*)“([^”]*)”(\s*:)/g, '$1"$2"$3');
    try {
      return JSON.parse(fixed);
    } catch (e2) {
      const m = String(e1.message).match(/position (\d+)/);
      let where = '';
      if (m) {
        const pos = Number(m[1]);
        const line = text.slice(0, pos).split('\n').length;
        where = ` Il problema è intorno alla riga ${line}.`;
      }
      throw new Error('Il testo non è un JSON valido, forse la risposta è stata tagliata a metà.' + where + ' Chiedi all\'AI: "Il JSON non è valido, riscrivilo completo in un unico blocco".');
    }
  }
}

const str = (v) => (v === undefined || v === null ? '' : String(v).trim());

function cleanOption(o) {
  return str(typeof o === 'object' && o !== null ? (o.testo ?? o.text ?? '') : o)
    .replace(/^\(?[A-Fa-f][\)\.:]\s+/, '');
}

function resolveCorrect(corr, options) {
  if (typeof corr === 'number' && Number.isInteger(corr)) {
    // Accetta sia 0-based che 1-based se non ambiguo
    if (corr >= 0 && corr < options.length) return corr;
  }
  const s = str(corr);
  if (/^[A-Fa-f]$/.test(s)) {
    const i = LETTERS.indexOf(s.toUpperCase());
    return i < options.length ? i : -1;
  }
  const lm = s.match(/^\(?([A-Fa-f])[\)\.:]/);
  if (lm) return LETTERS.indexOf(lm[1].toUpperCase());
  const byText = options.findIndex((o) => o.toLowerCase() === cleanOption(s).toLowerCase());
  return byText;
}

export function detectKind(obj) {
  const t = str(obj.tipo || obj.type).toLowerCase();
  if (t.startsWith('quiz') || Array.isArray(obj.domande)) return 'quiz';
  if (t.startsWith('flash') || Array.isArray(obj.carte)) return 'flashcard';
  return null;
}

export function parseImport(raw) {
  const obj = tryParse(extractJson(raw));
  if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) {
    throw new Error('Il JSON deve essere un oggetto con "tipo" e l\'elenco di domande o carte.');
  }
  const kind = detectKind(obj);
  if (kind === 'quiz') return parseQuiz(obj);
  if (kind === 'flashcard') return parseCards(obj);
  throw new Error('Non capisco se sono domande di quiz o flashcard: manca "tipo": "quiz" oppure "tipo": "flashcard". Usa i prompt dell\'app per generare il testo.');
}

function parseQuiz(obj) {
  const list = Array.isArray(obj.domande) ? obj.domande : [];
  if (!list.length) throw new Error('Il quiz non contiene domande (elenco "domande" vuoto).');
  const items = [];
  const problems = [];
  list.forEach((d, i) => {
    const n = i + 1;
    const text = str(d.domanda ?? d.testo);
    const options = (Array.isArray(d.opzioni) ? d.opzioni : []).map(cleanOption).filter(Boolean);
    if (!text) return problems.push(`Domanda ${n}: testo mancante, scartata.`);
    if (options.length < 2 || options.length > 6) return problems.push(`Domanda ${n}: servono da 2 a 6 alternative (ne ha ${options.length}), scartata.`);
    const correct = resolveCorrect(d.corretta ?? d.risposta_corretta, options);
    if (correct < 0) return problems.push(`Domanda ${n}: non è chiaro quale alternativa sia corretta, scartata.`);
    const lower = options.map((o) => o.toLowerCase());
    if (new Set(lower).size !== lower.length) problems.push(`Domanda ${n}: due alternative sono identiche, controllala.`);
    const quote = str(d.citazione);
    if (!quote) problems.push(`Domanda ${n}: manca la citazione dalla sbobina.`);
    items.push({
      id: uid(),
      text,
      options,
      correct,
      explanation: str(d.spiegazione),
      quote,
      page: str(d.pagina),
      topic: str(d.argomento),
      difficulty: str(d.difficolta ?? d.difficoltà),
    });
  });
  if (!items.length) throw new Error('Nessuna domanda valida.\n' + problems.join('\n'));
  return { kind: 'quiz', title: str(obj.titolo) || 'Quiz importato', items, problems, total: list.length };
}

function parseCards(obj) {
  const list = Array.isArray(obj.carte) ? obj.carte : [];
  if (!list.length) throw new Error('Non ci sono flashcard (elenco "carte" vuoto).');
  const items = [];
  const problems = [];
  list.forEach((c, i) => {
    const n = i + 1;
    const front = str(c.fronte ?? c.domanda);
    const back = str(c.retro ?? c.risposta);
    if (!front || !back) return problems.push(`Carta ${n}: manca il fronte o il retro, scartata.`);
    const quote = str(c.citazione);
    if (!quote) problems.push(`Carta ${n}: manca la citazione dalla sbobina.`);
    items.push({ id: uid(), front, back, quote, page: str(c.pagina), topic: str(c.argomento) });
  });
  if (!items.length) throw new Error('Nessuna flashcard valida.\n' + problems.join('\n'));
  return { kind: 'flashcard', title: str(obj.titolo) || 'Flashcard importate', items, problems, total: list.length };
}

export { LETTERS };
