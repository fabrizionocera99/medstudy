// Prompt del Centro AI. Ogni prompt contiene il contesto (esame, lezione, pagine, codice richiesta)
// e chiede a ChatGPT un JSON nel formato medstudy versione 1.
import { TYPES } from './protocol.js';

export const OPTIONS = {
  quiz: [
    { key: 'numero', label: 'Numero di domande', type: 'number', def: 15, min: 3, max: 40 },
    { key: 'difficolta', label: 'Difficoltà', type: 'select', options: ['facile', 'media', 'difficile', 'mista'], def: 'media' },
    { key: 'alternative', label: 'Alternative per domanda', type: 'select', options: ['4', '5'], def: '5' },
  ],
  flashcard: [{ key: 'numero', label: 'Numero di flashcard', type: 'number', def: 25, min: 5, max: 60 }],
  riassunto: [{ key: 'modalita', label: 'Modalità', type: 'select', options: ['sintetica', 'completa', 'approfondita'], def: 'completa' }],
  schema: [{ key: 'numero', label: 'Numero di schemi', type: 'number', def: 4, min: 1, max: 10 }],
  domande_aperte: [
    { key: 'numero', label: 'Numero di domande', type: 'number', def: 8, min: 2, max: 20 },
    { key: 'difficolta', label: 'Difficoltà', type: 'select', options: ['facile', 'media', 'difficile', 'mista'], def: 'mista' },
  ],
  caso_clinico: [{ key: 'numero', label: 'Numero di casi', type: 'number', def: 2, min: 1, max: 5 }],
  ragionamento: [{ key: 'numero', label: 'Numero di percorsi', type: 'number', def: 2, min: 1, max: 5 }],
  simulazione: [
    { key: 'numero', label: 'Numero di domande', type: 'number', def: 30, min: 10, max: 40 },
    { key: 'aperte', label: 'Di cui domande aperte', type: 'number', def: 0, min: 0, max: 10 },
    { key: 'durata', label: 'Durata (minuti)', type: 'number', def: 45, min: 5, max: 180 },
  ],
  approfondimento: [{ key: 'argomento', label: 'Argomento da approfondire', type: 'text', def: '' }],
};

export function defaults(type) {
  return Object.fromEntries((OPTIONS[type] || []).map((o) => [o.key, o.def]));
}

const RULES = `REGOLE SULLA FONTE
1. L'estratto allegato è la tua unica fonte, salvo dove indicato "fonti_esterne". Non aggiungere conoscenze esterne, nemmeno se ti sembrano ovvie.
2. In alto a destra di ogni pagina c'è il numero di pagina originale ("Sbobina p. N"). Nei riferimenti usa sempre quel numero, mai la posizione della pagina nel file.
3. Ogni "citazione" è una frase copiata parola per parola dall'estratto, massimo due frasi. Se non trovi una frase che sostenga un contenuto, non creare quel contenuto.
4. Se un argomento è assente o trattato solo in parte, dillo nel testo invece di completarlo tu.
5. Se un passaggio sembra un errore o una contraddizione della sbobina, non correggerlo e non usarlo: segnalalo fuori dal JSON, dopo il blocco di codice.
6. Non inventare numeri di pagina, dati, valori o riferimenti.`;

const TOPIC_RULES = `REGOLE SUGLI ARGOMENTI
- Ogni elemento ha un campo "argomento": il nome dell'argomento della sbobina a cui appartiene (per esempio "Emostasi primaria", "Coagulazione", "Fibrinolisi").
- Prima di scrivere individua gli argomenti principali dell'estratto (di solito da 3 a 8) e usa sempre gli stessi nomi, scritti in modo identico, breve (2-5 parole), con l'iniziale maiuscola.
- Ordina gli elementi per argomento, nell'ordine in cui gli argomenti compaiono nell'estratto.
- Non creare un argomento per un solo elemento se può stare in uno più ampio.`;

const FORMAT_RULES = `FORMATO DELLA RISPOSTA
- Rispondi con un unico blocco di codice JSON valido. Eventuali segnalazioni vanno dopo il blocco, mai dentro.
- Copia i campi "formato", "versione", "tipo", "richiesta", "esame", "lezione", "documento" e "pagine" esattamente come sono nel modello.
- Ogni elemento ha un "id" progressivo (e1, e2, e3...).
- Se la risposta è troppo lunga, fermati dopo un elemento completo, chiudi correttamente il JSON e scrivi "Scrivi CONTINUA per il resto". Al blocco successivo riparti con un nuovo JSON completo con la stessa busta e id che proseguono.`;

function envelope(type, ctx, extra = {}) {
  return {
    formato: 'medstudy', versione: 1, tipo: type, richiesta: ctx.requestId,
    esame: ctx.examName, lezione: ctx.lessonTitle || '', documento: ctx.docName, pagine: `${ctx.from}-${ctx.to}`,
    ...extra,
  };
}

function template(env, element) {
  const head = JSON.stringify(env, null, 2).replace(/\n}$/, '');
  const el = JSON.stringify(element, null, 2).split('\n').map((l) => '    ' + l).join('\n');
  return `${head},\n  "elementi": [\n${el}\n  ]\n}`;
}

const REF = [{ pagina: 437, citazione: 'frase copiata parola per parola dall\'estratto' }];

const BUILDERS = {
  quiz(ctx, o) {
    const k = Number(o.alternative) || 5;
    const L = ['A', 'B', 'C', 'D', 'E'].slice(0, k);
    return {
      task: `Crea ${o.numero} domande a risposta multipla. Difficoltà: ${o.difficolta}${o.difficolta === 'mista' ? ' (un terzo facili, un terzo medie, un terzo difficili)' : ''}.`,
      rules: `REGOLE PER LE DOMANDE
- Esattamente ${k} alternative (${L.join(', ')}) e una sola corretta. Nelle "opzioni" non scrivere la lettera davanti al testo.
- Distrattori plausibili: stessa categoria della risposta, confusioni frequenti tra concetti simili dell'estratto, affermazioni vere che non rispondono alla domanda.
- Niente "tutte le precedenti", "nessuna delle precedenti" o combinazioni di lettere. Evita le negazioni; se servono, scrivi NON in maiuscolo.
- La corretta non deve riconoscersi da lunghezza o tono. Varia la lettera corretta tra le domande.
- Difficoltà: facile = definizioni e dati; media = collegare due concetti; difficile = applicare a un caso o distinguere condizioni simili.
- Copri gli argomenti in proporzione allo spazio che hanno nell'estratto.
- "spiegazione": perché la corretta è giusta e perché ogni distrattore è sbagliato.`,
      element: { id: 'e1', argomento: 'Nome dell\'argomento', difficolta: 'media', domanda: 'testo della domanda', opzioni: L.map((l) => `testo ${l}`), corretta: 'B', spiegazione: '...', riferimenti: REF },
    };
  },
  flashcard(ctx, o) {
    return {
      task: `Crea ${o.numero} flashcard.`,
      rules: `REGOLE PER LE FLASHCARD
- Una sola informazione per carta. Elenchi oltre 4 voci: dividili in più carte.
- Il fronte è una domanda precisa con una sola risposta, mai "Parlami di...".
- Il retro è breve: una o due frasi, o un elenco corto. Numeri, valori e nomi esattamente come nell'estratto.
- Privilegia ciò che si dimentica: definizioni, classificazioni, valori, differenze tra condizioni simili, sequenze di meccanismi.`,
      element: { id: 'e1', argomento: 'Nome dell\'argomento', difficolta: 'media', fronte: 'domanda', retro: 'risposta', riferimenti: REF },
    };
  },
  riassunto(ctx, o) {
    const mode = {
      sintetica: 'solo i concetti indispensabili, frasi brevi, per un ripasso veloce',
      completa: 'tutti gli argomenti dell\'estratto, nessuno omesso, con frasi complete',
      approfondita: 'tutti gli argomenti, con i passaggi difficili spiegati passo per passo (cause, meccanismi, conseguenze) e i collegamenti tra argomenti',
    }[o.modalita] || 'completa';
    return {
      task: `Scrivi un riassunto in modalità ${o.modalita}: ${mode}. Ogni elemento è una sezione del riassunto, nell'ordine dell'estratto.`,
      rules: `REGOLE PER IL RIASSUNTO
- Puoi riformulare con parole più semplici, ma senza aggiungere contenuti.
- Se per capire un passaggio serve un concetto che l'estratto non spiega, scrivi "Prerequisito non spiegato nella sbobina: ..." senza spiegarlo.
- Includi i collegamenti clinici solo se sono nell'estratto.
- Nel campo "testo" usa a capo (\\n) per separare i paragrafi e "- " all'inizio delle righe di elenco.
- L'ultima sezione si intitola "Possibili domande d'esame": 5-10 domande aperte basate sull'estratto. Sono domande plausibili, non una previsione.`,
      element: { id: 'e1', argomento: 'Nome dell\'argomento', titolo: 'titolo della sezione', testo: 'testo della sezione', riferimenti: REF },
    };
  },
  schema(ctx, o) {
    return {
      task: `Crea ${o.numero} schemi di ripasso: tabelle di confronto o elenchi gerarchici dei concetti chiave.`,
      rules: `REGOLE PER GLI SCHEMI
- Per una tabella usa "colonne" e "righe" (ogni riga ha tante celle quante sono le colonne) e lascia "punti" vuoto.
- Per un elenco gerarchico usa "punti": ogni voce è una riga; due spazi all'inizio per ogni livello di rientro. Lascia "colonne" e "righe" vuoti.
- Celle e voci brevi: parole chiave, non frasi lunghe.`,
      element: { id: 'e1', argomento: 'Nome dell\'argomento', titolo: 'titolo dello schema', colonne: ['Caratteristica', 'Condizione A', 'Condizione B'], righe: [['...', '...', '...']], punti: [], riferimenti: REF },
    };
  },
  domande_aperte(ctx, o) {
    return {
      task: `Crea ${o.numero} domande aperte, come quelle di un esame orale. Difficoltà: ${o.difficolta}.`,
      rules: `REGOLE PER LE DOMANDE APERTE
- "risposta_attesa": la risposta che un docente si aspetta, in 4-8 frasi, basata solo sull'estratto.
- "punti_chiave": 3-6 concetti che la risposta deve contenere, utili per l'autovalutazione.`,
      element: { id: 'e1', argomento: 'Nome dell\'argomento', difficolta: 'media', domanda: '...', risposta_attesa: '...', punti_chiave: ['...', '...'], riferimenti: REF },
    };
  },
  caso_clinico(ctx, o) {
    return {
      task: `Crea ${o.numero} casi clinici didattici costruiti sui contenuti dell'estratto.`,
      rules: `REGOLE PER I CASI CLINICI
- Il caso è inventato a scopo didattico, ma ogni dato clinico e ogni risposta devono essere coerenti con l'estratto e citarlo.
- "tappe": 3-5 domande in ordine (per esempio ipotesi, esami, interpretazione, conclusione), ciascuna con risposta e spiegazione.
- Se l'estratto non ha abbastanza contenuti clinici per un caso, crea meno casi e dillo dopo il blocco JSON.`,
      element: { id: 'e1', argomento: 'Nome dell\'argomento', difficolta: 'media', titolo: '...', presentazione: 'paziente, sintomi, dati iniziali', tappe: [{ domanda: '...', risposta: '...', spiegazione: '...' }], riferimenti: REF },
    };
  },
  ragionamento(ctx, o) {
    return {
      task: `Crea ${o.numero} percorsi di ragionamento diagnostico basati sull'estratto.`,
      rules: `REGOLE PER IL RAGIONAMENTO
- Parti da "dati_iniziali" (sintomo, segno o reperto) e procedi in "passi" con una "fase" (dati, ipotesi, diagnosi differenziale, esami, interpretazione) e un "contenuto".
- Ogni passo deve poggiare su contenuti dell'estratto. Se un passo richiede conoscenze non presenti, scrivilo nel contenuto invece di inventarlo.
- "conclusione": a cosa porta il ragionamento e perché.`,
      element: { id: 'e1', argomento: 'Nome dell\'argomento', difficolta: 'media', titolo: '...', dati_iniziali: '...', passi: [{ fase: 'ipotesi', contenuto: '...' }, { fase: 'esami', contenuto: '...' }], conclusione: '...', riferimenti: REF },
    };
  },
  simulazione(ctx, o) {
    const n = Number(o.numero) || 30;
    const open = Math.min(Number(o.aperte) || 0, n);
    return {
      task: `Prepara una simulazione d'esame di ${n} domande: ${n - open} a scelta multipla con 5 alternative${open ? ` e ${open} aperte` : ''}. Durata prevista: ${o.durata} minuti.`,
      rules: `REGOLE PER LA SIMULAZIONE
- Domande distribuite su tutti gli argomenti dell'estratto, in proporzione al loro spazio, difficoltà mista.
- A scelta multipla: "formato_domanda": "multipla", 5 alternative, una sola corretta, distrattori plausibili, niente "tutte/nessuna delle precedenti", lettera corretta variata.
- Aperte: "formato_domanda": "aperta", con "risposta_attesa" e "punti_chiave".
- Ogni domanda ha la sua spiegazione e i riferimenti.`,
      element: { id: 'e1', formato_domanda: 'multipla', argomento: '...', difficolta: 'media', domanda: '...', opzioni: ['...', '...', '...', '...', '...'], corretta: 'C', spiegazione: '...', riferimenti: REF },
      extra: { durata_minuti: Number(o.durata) || 45 },
    };
  },
  approfondimento(ctx, o) {
    const topic = String(o.argomento || '').trim() || 'gli argomenti principali dell\'estratto';
    return {
      task: `Approfondisci questo argomento dell'estratto: ${topic}.`,
      rules: `REGOLE PER L'APPROFONDIMENTO
- "sintesi_sbobina": cosa dice l'estratto sull'argomento, solo dall'estratto, con riferimenti.
- "approfondimento": cosa aggiungono fonti esterne affidabili. Qui, e solo qui, puoi andare oltre la sbobina.
- "fonti_esterne": solo fonti verificabili (linee guida di società scientifiche, revisioni sistematiche, articoli indicizzati in PubMed, manuali universitari). Per ognuna titolo, autori o ente, anno, link e tipo.
- Se puoi cercare sul web, cita solo fonti che hai effettivamente aperto. Se non puoi, scrivilo nell'approfondimento e lascia "fonti_esterne" vuoto: non citare a memoria.
- Non inventare mai titoli, autori, anni, DOI o link.
- "differenze": se le fonti dicono qualcosa di diverso dalla sbobina, descrivi la differenza senza dire che la sbobina è sbagliata. All'esame conta anche ciò che ha spiegato il docente.`,
      element: { id: 'e1', argomento: topic, titolo: '...', sintesi_sbobina: '...', approfondimento: '...', differenze: [], fonti_esterne: [{ titolo: '...', autori: '...', anno: '2024', url: 'https://...', tipo: 'linea guida' }], riferimenti: REF },
    };
  },
};

export function buildPrompt(type, ctx, opts) {
  const o = { ...defaults(type), ...opts };
  const b = BUILDERS[type](ctx, o);
  const env = envelope(type, ctx, b.extra || {});
  const where = ctx.lessonTitle ? `lezione "${ctx.lessonTitle}" dell'esame "${ctx.examName}"` : `esame "${ctx.examName}"`;
  const label = TYPES[type].label.toUpperCase();
  const others = Object.entries(TYPES).filter(([k]) => k !== type).map(([, t]) => t.short.toLowerCase()).slice(0, 4).join(', ');
  return `NUOVA RICHIESTA MEDSTUDY. TIPO: ${label}.
Ignora qualsiasi richiesta precedente in questa chat: adesso devi produrre SOLO ${label}, non ${others} o altro. Nel JSON il campo "tipo" deve essere esattamente "${type}".

Ti allego un estratto PDF della sbobina "${ctx.docName}": le pagine ${ctx.from}-${ctx.to} della ${where}.

COMPITO (${TYPES[type].label})
${b.task}

${RULES}

${b.rules}

${TOPIC_RULES}

${FORMAT_RULES}

MODELLO DA SEGUIRE
\`\`\`json
${template(env, b.element)}
\`\`\`

PROMEMORIA: rispondi solo con ${label} ("tipo": "${type}"), nel formato del modello.`;
}

// Prompt da incollare in ChatGPT quando ha risposto con un tipo diverso da quello richiesto.
export function wrongTypePrompt(wanted, got) {
  const w = TYPES[wanted], g = TYPES[got];
  return `Attenzione: ti avevo chiesto ${w.label.toUpperCase()}, ma hai risposto con ${g.label.toLowerCase()}. Rifai il lavoro sullo stesso estratto PDF seguendo il primo messaggio di questa richiesta: produci SOLO ${w.label.toUpperCase()}, con "tipo": "${wanted}" e la stessa busta (formato, versione, richiesta, esame, lezione, documento, pagine), in un unico blocco di codice JSON valido.`;
}

export function fixPrompt() {
  return 'Il JSON che mi hai dato non è valido o è incompleto. Riscrivilo per intero in un unico blocco di codice JSON valido, con la stessa busta (formato, versione, tipo, richiesta, esame, lezione, documento, pagine) e gli stessi elementi, senza commenti e senza testo dentro il blocco. Non cambiare il contenuto.';
}
