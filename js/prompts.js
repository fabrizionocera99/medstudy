// Kit di prompt: testi da copiare in ChatGPT o Claude insieme alla sbobina.

export const SOURCE_RULES = `REGOLE SULLA FONTE (valgono per tutta la risposta)
1. La sbobina allegata è la tua unica fonte. Usa solo informazioni presenti nel documento e non aggiungere conoscenze esterne, nemmeno se ti sembrano ovvie o utili.
2. Indica sempre dove si trova l'informazione: numero di pagina per i PDF, titolo della sezione per i file Word.
3. Se un argomento è assente o trattato solo in parte, scrivilo: "Non presente nella sbobina" oppure "Trattato solo parzialmente".
4. Se un passaggio della sbobina sembra un errore, un refuso o una contraddizione, non correggerlo: riportalo com'è e segnalalo come punto da verificare, spiegando il dubbio.
5. Se una parte del file è illeggibile, dichiaralo.
6. Non inventare numeri di pagina: se non sei sicuro, scrivi "pagina non determinabile".`;

const scope = (v) => (v.argomento && v.argomento.trim() ? v.argomento.trim() : 'tutta la sbobina');

export const PROMPTS = [
  {
    id: 'controllo',
    title: 'Controllo lettura',
    when: 'Sempre per primo, subito dopo aver allegato la sbobina.',
    output: 'testo',
    fields: [],
    build: () => `Ti ho allegato una sbobina di Medicina. Prima di qualsiasi altra attività, verifica di averla letta per intero.

Rispondi solo con:
1. Numero totale di pagine (oppure "file senza pagine" se è un file Word).
2. Elenco dei titoli delle sezioni o degli argomenti principali, ciascuno con la pagina di inizio.
3. Eventuali parti illeggibili o dubbie: pagine scansionate, tabelle, immagini o formule che non riesci a leggere.
4. Se il documento è troppo lungo per essere letto tutto, dimmi fino a quale pagina o sezione hai letto.

Non riassumere ancora nulla.`,
  },
  {
    id: 'riassunto',
    title: 'Riassunto',
    when: 'Per studiare o ripassare. Il risultato lo leggi in chat o lo incolli negli appunti della lezione.',
    output: 'testo',
    fields: [
      { key: 'modalita', label: 'Modalità', type: 'select', options: ['SINTETICA', 'COMPLETA', 'APPROFONDITA'], default: 'COMPLETA',
        help: 'Sintetica: ripasso veloce. Completa: tutti gli argomenti. Approfondita: con i passaggi difficili spiegati passo per passo.' },
      { key: 'argomento', label: 'Argomento o pagine (vuoto = tutta la sbobina)', type: 'text', default: '' },
    ],
    build: (v) => `Riassumi la sbobina allegata in modalità ${v.modalita}.
Argomento da riassumere: ${scope(v)}.

${SOURCE_RULES}
7. Se la risposta è troppo lunga, fermati alla fine di una sezione e scrivi: "Scrivi CONTINUA per proseguire".

MODALITÀ
- SINTETICA: solo i concetti indispensabili, in elenchi brevi. Le sezioni 2 e 3 possono essere di poche righe.
- COMPLETA: copri tutti gli argomenti, senza ometterne nessuno, con frasi complete.
- APPROFONDITA: come COMPLETA, e in più spiega i passaggi difficili passo per passo (cause, meccanismi, conseguenze) e mostra i collegamenti tra argomenti diversi della sbobina.
In tutte le modalità puoi riformulare con parole più semplici, ma senza aggiungere contenuti. Se per capire un passaggio serve un concetto che la sbobina non spiega, scrivi "Prerequisito non spiegato nella sbobina: ..." senza spiegarlo tu.

STRUTTURA DELLA RISPOSTA
1. Concetti fondamentali: definizioni, classificazioni, valori e dati numerici riportati esattamente come nella sbobina, con la pagina.
2. Passaggi complessi: i punti più difficili, spiegati in ordine logico.
3. Collegamenti clinici: solo quelli presenti nella sbobina (segni, sintomi, diagnosi, terapia, casi). Se non ce ne sono, scrivi "La sbobina non riporta collegamenti clinici per questo argomento".
4. Schema di ripasso: tabelle di confronto, elenchi gerarchici o catene causa → effetto.
5. Possibili domande d'esame: 5-10 domande aperte basate sul contenuto, ciascuna con una traccia di risposta in 2-3 righe e la pagina. Sono domande plausibili, non una previsione di cosa chiederà il docente.
6. Punti da verificare: possibili errori, contraddizioni o parti illeggibili. Se non ce ne sono, scrivi "Nessuno".`,
  },
  {
    id: 'quiz',
    title: 'Domande di quiz',
    when: 'Genera domande a risposta multipla da importare nell\'app. Servono sia per l\'allenamento sia per la simulazione d\'esame.',
    output: 'json',
    fields: [
      { key: 'numero', label: 'Numero di domande', type: 'number', default: 15, min: 3, max: 60,
        help: 'Oltre 15 l\'AI le divide in più blocchi: importali uno alla volta nello stesso quiz.' },
      { key: 'difficolta', label: 'Difficoltà', type: 'select', options: ['facile', 'media', 'difficile', 'mista'], default: 'media' },
      { key: 'alternative', label: 'Alternative per domanda', type: 'select', options: ['4', '5'], default: '5' },
      { key: 'argomento', label: 'Argomento o pagine (vuoto = tutta la sbobina)', type: 'text', default: '' },
    ],
    build: (v) => {
      const n = Number(v.numero) || 15;
      const k = Number(v.alternative) || 5;
      const letters = ['A', 'B', 'C', 'D', 'E'].slice(0, k);
      const blocks = n > 15 ? `\nBLOCCHI: le domande sono più di 15. Scrivile in blocchi da massimo 15, ciascuno in un JSON completo e separato. Dopo ogni blocco fermati e scrivi "Scrivi CONTINUA per il blocco successivo". Non ripetere domande tra un blocco e l'altro.\n` : '';
      return `Crea ${n} domande a risposta multipla sulla sbobina allegata.
Argomento: ${scope(v)}.
Difficoltà: ${v.difficolta}${v.difficolta === 'mista' ? ' (circa un terzo facili, un terzo medie, un terzo difficili)' : ''}.

${SOURCE_RULES}

REGOLE PER LE DOMANDE
- Ogni domanda ha esattamente ${k} alternative (${letters.join(', ')}) e una sola risposta corretta.
- Ogni domanda deve poter essere risolta usando solo la sbobina.
- Distrattori plausibili: stessa categoria della risposta corretta, confusioni frequenti tra concetti simili della sbobina, affermazioni vere che però non rispondono alla domanda. Niente alternative assurde.
- Non usare "tutte le precedenti", "nessuna delle precedenti" o combinazioni di lettere.
- Evita le domande in forma negativa; se servono, scrivi NON in maiuscolo.
- La risposta corretta non deve essere riconoscibile dalla lunghezza o dal tono. Distribuisci la lettera corretta in modo vario tra le domande.
- Copri gli argomenti in proporzione al loro spazio nella sbobina.
- Difficoltà: facile = definizioni e dati; media = collegare due concetti; difficile = applicare il concetto a un caso o distinguere condizioni simili.
- "citazione": la frase della sbobina che giustifica la risposta, copiata parola per parola, massimo due frasi. Se non trovi una frase che la giustifichi, scarta la domanda e creane un'altra.
- "spiegazione": perché la risposta è corretta e, in breve, perché ciascun distrattore è sbagliato.
- Se trovi un probabile errore nella sbobina, non costruirci sopra una domanda: segnalalo in fondo, fuori dal JSON.
${blocks}
FORMATO DI RISPOSTA
Rispondi solo con un blocco di codice JSON valido, senza testo prima. Usa esattamente questa struttura e queste chiavi:

\`\`\`json
{
  "tipo": "quiz",
  "titolo": "Titolo breve dell'argomento",
  "domande": [
    {
      "domanda": "Testo della domanda",
      "opzioni": [${letters.map((l) => `"testo alternativa ${l}"`).join(', ')}],
      "corretta": "B",
      "spiegazione": "Perché B è corretta e perché le altre sono sbagliate",
      "citazione": "Frase copiata parola per parola dalla sbobina",
      "pagina": "12",
      "argomento": "Sotto-argomento",
      "difficolta": "media"
    }
  ]
}
\`\`\`

Nelle "opzioni" non scrivere le lettere davanti al testo. "corretta" contiene solo la lettera.`;
    },
  },
  {
    id: 'flashcard',
    title: 'Flashcard',
    when: 'Genera flashcard da importare nell\'app, dove le ripassi con il ripasso dilazionato.',
    output: 'json',
    fields: [
      { key: 'numero', label: 'Numero di flashcard', type: 'number', default: 25, min: 5, max: 100,
        help: 'Oltre 30 l\'AI le divide in più blocchi: importali uno alla volta.' },
      { key: 'argomento', label: 'Argomento o pagine (vuoto = tutta la sbobina)', type: 'text', default: '' },
    ],
    build: (v) => {
      const n = Number(v.numero) || 25;
      const blocks = n > 30 ? `\nBLOCCHI: le flashcard sono più di 30. Scrivile in blocchi da massimo 30, ciascuno in un JSON completo e separato. Dopo ogni blocco fermati e scrivi "Scrivi CONTINUA per il blocco successivo". Non ripetere carte.\n` : '';
      return `Crea ${n} flashcard sulla sbobina allegata.
Argomento: ${scope(v)}.

${SOURCE_RULES}

REGOLE PER LE FLASHCARD
- Una sola informazione per carta. Se un elenco ha più di 4 elementi, dividilo in più carte.
- Il fronte è una domanda precisa che ammette una sola risposta, non "Parlami di...".
- Il retro è breve: una o due frasi, oppure un elenco corto. Riporta numeri, valori e nomi esattamente come nella sbobina.
- Privilegia ciò che si dimentica facilmente: definizioni, classificazioni, valori, differenze tra condizioni simili, meccanismi in sequenza.
- "citazione": la frase della sbobina da cui viene la carta, copiata parola per parola, massimo due frasi.
- Se trovi un probabile errore nella sbobina, non farne una carta: segnalalo in fondo, fuori dal JSON.
${blocks}
FORMATO DI RISPOSTA
Rispondi solo con un blocco di codice JSON valido, senza testo prima. Usa esattamente questa struttura e queste chiavi:

\`\`\`json
{
  "tipo": "flashcard",
  "titolo": "Titolo breve dell'argomento",
  "carte": [
    {
      "fronte": "Domanda",
      "retro": "Risposta",
      "citazione": "Frase copiata parola per parola dalla sbobina",
      "pagina": "12",
      "argomento": "Sotto-argomento"
    }
  ]
}
\`\`\``;
    },
  },
  {
    id: 'approfondimento',
    title: 'Approfondimento esterno',
    when: 'Quando vuoi capire meglio un argomento andando oltre la sbobina, con fonti che puoi controllare.',
    output: 'testo',
    fields: [
      { key: 'argomento', label: 'Argomento da approfondire', type: 'text', default: '' },
    ],
    build: (v) => `Voglio approfondire questo argomento della sbobina allegata: ${v.argomento && v.argomento.trim() ? v.argomento.trim() : '[SCRIVI QUI L\'ARGOMENTO]'}.

Dividi la risposta in due parti separate, con questi titoli esatti.

PARTE 1 - COSA DICE LA SBOBINA
Riassumi cosa dice la sbobina su questo argomento, con le pagine. Usa solo la sbobina. Se l'argomento non c'è o è trattato in parte, dillo.

PARTE 2 - APPROFONDIMENTO ESTERNO
- Usa solo fonti verificabili: linee guida di società scientifiche, revisioni sistematiche, articoli su riviste indicizzate in PubMed, manuali universitari di riferimento.
- Se puoi fare ricerche sul web, cerca le fonti e per ciascuna dai titolo, autori o ente, anno e link. Riporta solo fonti che hai effettivamente aperto.
- Se non puoi fare ricerche sul web, dichiaralo all'inizio. In quel caso non citare articoli specifici a memoria: indica solo che tipo di fonte consultare e dove cercarla.
- Non inventare mai titoli, autori, anni, DOI o link. Se non sei sicuro che una fonte esista, non citarla.
- Per ogni affermazione indica la fonte. Distingui ciò che è consolidato da ciò che è ancora dibattuto.

PARTE 3 - DIFFERENZE TRA SBOBINA E FONTI
Se le fonti dicono qualcosa di diverso dalla sbobina, elenca le differenze. Non dire che la sbobina è sbagliata: riporta le due versioni e spiega quale fonte sostiene cosa. All'esame conta anche cosa ha spiegato il docente, quindi le differenze vanno verificate, non corrette d'ufficio.`,
  },
  {
    id: 'correggi',
    title: 'JSON non valido',
    when: 'Se l\'app ti dice che il testo incollato non è valido.',
    output: 'testo',
    fields: [],
    build: () => `Il JSON che mi hai dato non è valido o è incompleto. Riscrivilo per intero in un unico blocco di codice JSON valido, con la stessa struttura e le stesse chiavi, senza testo prima o dopo e senza commenti. Non cambiare il contenuto delle domande o delle carte.`,
  },
];

export function errorsPrompt(items, numero) {
  const topics = [...new Set(items.map((x) => x.topic).filter(Boolean))];
  const list = items
    .slice(0, 20)
    .map((x, i) => `${i + 1}. ${x.text}${x.topic ? ` (argomento: ${x.topic})` : ''}${x.page ? ` [p. ${x.page}]` : ''}`)
    .join('\n');
  const base = PROMPTS.find((p) => p.id === 'quiz').build({ numero, difficolta: 'mista', alternative: '5', argomento: topics.length ? topics.join('; ') : 'gli argomenti delle domande elencate sotto' });
  return `Sto ripassando gli errori. Ho sbagliato queste domande:
${list}

Crea domande NUOVE sugli stessi concetti: non ripetere queste domande e non riformularle soltanto, ma verifica lo stesso concetto da un'altra angolazione.

${base}`;
}
