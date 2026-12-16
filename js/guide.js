// Pagina Istruzioni: il percorso completo, passo per passo, per chi non è tecnico.
import { h, clear } from './ui.js';

function step(n, title, ...body) {
  return h('li', { class: 'guide-step' },
    h('span', { class: 'guide-num' }, String(n)),
    h('div', { class: 'guide-body' }, h('h3', null, title), ...body));
}
const p = (...t) => h('p', null, ...t);
const tip = (...t) => h('p', { class: 'guide-tip' }, ...t);
const ul = (...items) => h('ul', null, items.map((x) => h('li', null, x)));
const b = (t) => h('strong', null, t);

export async function viewGuide(app, page) {
  const toc = [
    ['prima', 'Prima volta su iPad'],
    ['sbobine', 'Esami, sbobine e lezioni'],
    ['ai', 'Creare flashcard e quiz con ChatGPT'],
    ['studia', 'Studiare: flashcard e quiz'],
    ['altro', 'Riassunti, schemi e altri contenuti'],
    ['dati', 'Dove sono i dati e il backup'],
    ['problemi', 'Se qualcosa non va'],
  ];
  const go = (id) => (e) => { e.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };

  clear(app).appendChild(page('Istruzioni', '#/',
    h('section', { class: 'hero hero-small' },
      h('h2', { class: 'hero-title' }, 'Come si usa MedStudy'),
      h('p', { class: 'hero-sub' }, 'In breve: carichi la sbobina, scegli una lezione, fai preparare a ChatGPT flashcard o quiz, li importi in MedStudy e li studi nella sezione Studia.'),
      h('div', { class: 'guide-flow' },
        ['Sbobina', 'Centro AI', 'ChatGPT', 'Importa', 'Studia'].map((t, i) => h('span', { class: 'flow-chip' }, `${i + 1}. ${t}`)))),

    h('nav', { class: 'card guide-toc' }, h('strong', null, 'Indice'),
      h('ol', null, toc.map(([id, t]) => h('li', null, h('a', { href: `#${id}`, onclick: go(id) }, t))))),

    h('section', { class: 'card guide', id: 'prima' }, h('h2', null, 'Prima volta su iPad'),
      h('ol', { class: 'guide-steps' },
        step(1, 'Aggiungi MedStudy alla schermata Home',
          p('Apri il sito in ', b('Safari'), '. Tocca il pulsante ', b('Condividi'), ' (il quadrato con la freccia verso l\'alto), poi ', b('Aggiungi alla schermata Home'), '.'),
          p('Da quel momento apri MedStudy dall\'icona, come un\'app. Così Safari protegge meglio i tuoi dati.')),
        step(2, 'Se compare un avviso sulla "conservazione"',
          p('Non è un errore. Safari a volte non concede la conservazione garantita: MedStudy funziona lo stesso.')))),

    h('section', { class: 'card guide', id: 'sbobine' }, h('h2', null, 'Esami, sbobine e lezioni'),
      h('ol', { class: 'guide-steps' },
        step(1, 'Crea un esame',
          p('In home tocca ', b('Nuovo esame'), '. Scrivi il nome (per esempio "Patologia generale") e, se vuoi, la data: la home ti mostrerà quanti giorni mancano.')),
        step(2, 'Carica la sbobina',
          p('Apri l\'esame e tocca ', b('Carica PDF'), '. Scegli il file da File, iCloud o dove l\'hai salvato. Vanno bene anche sbobine di 1.000-1.500 pagine.'),
          tip('Il PDF viene copiato dentro MedStudy, su questo iPad. Non viene inviato a nessuno.')),
        step(3, 'Dividi la sbobina in lezioni',
          p('Una lezione è un gruppo di pagine, per esempio pp. 412-468. Se il PDF ha un indice, MedStudy ti propone di creare le lezioni in automatico. Altrimenti tocca ', b('Nuova lezione'), ' e scrivi da che pagina a che pagina.'),
          tip('Lavorare per lezioni è importante: a ChatGPT conviene dare 20-40 pagine alla volta, non tutta la sbobina.')),
        step(4, 'Leggi e cerca',
          p('Tocca ', b('Leggi'), ' per aprire la sbobina o la lezione. In alto puoi scrivere il numero di pagina, ingrandire e usare la lente per ', b('cercare una parola'), ' in tutto il testo.')))),

    h('section', { class: 'card guide', id: 'ai' }, h('h2', null, 'Creare flashcard e quiz con ChatGPT'),
      p('MedStudy non contiene un\'intelligenza artificiale e non si collega da solo a ChatGPT. Prepara tutto, tu fai solo copia e incolla.'),
      h('ol', { class: 'guide-steps' },
        step(1, 'Apri il Centro AI',
          p('Dalla home o dalla pagina di una lezione tocca ', b('Centro AI'), '. Scegli esame e lezione: le pagine si compilano da sole.')),
        step(2, 'Scegli cosa creare',
          p('Tocca per esempio ', b('Flashcard'), ' o ', b('Quiz a scelta multipla'), ', regola quante ne vuoi, poi tocca ', b('Prepara estratto e prompt'), '.')),
        step(3, 'Salva l\'estratto PDF',
          p('Tocca ', b('Condividi'), ' (o ', b('Scarica PDF'), '). È un PDF con solo le pagine della lezione; su ogni pagina c\'è scritto il numero originale della sbobina.')),
        step(4, 'Copia il prompt',
          p('Tocca ', b('Copia prompt'), '. Il prompt sono le istruzioni per ChatGPT: dicono cosa creare e in che formato rispondere.')),
        step(5, 'In ChatGPT',
          ul(h('span', null, 'Tocca ', b('Apri ChatGPT'), ' e avvia una ', b('nuova chat'), '. Ogni richiesta (flashcard, quiz, riassunto...) va in una chat nuova: nella stessa chat ChatGPT tende a ripetere il lavoro precedente, per esempio fa flashcard quando chiedi un quiz.'),
            h('span', null, 'Allega l\'estratto PDF con il ', b('+'), '.'),
            h('span', null, 'Tieni premuto nel campo del messaggio, ', b('Incolla'), ' il prompt e invia.')),
          tip('Se ChatGPT scrive "Scrivi CONTINUA per il resto", importa prima questa parte, poi scrivi CONTINUA e importa anche la parte successiva.')),
        step(6, 'Copia la risposta',
          p('ChatGPT risponde con un blocco di testo che inizia con { . Tocca ', b('Copia'), ' in alto a destra del blocco (oppure copia tutta la risposta: MedStudy trova il blocco da solo).')),
        step(7, 'Importa in MedStudy',
          p('Torna in MedStudy e tocca ', b('Importa la risposta'), ', poi ', b('Incolla dagli appunti'), ' e ', b('Controlla'), '.'),
          p('Vedi l\'anteprima di ogni flashcard o domanda. Puoi togliere la spunta a quelle che non vuoi o correggerle. Poi tocca il pulsante ', b('Importa'), '.'),
          tip('Dopo l\'importazione MedStudy ti dice quante ne ha salvate e in quale lezione, con il pulsante per iniziare subito.'),
          p('Se hai chiesto un quiz e ChatGPT ha risposto con flashcard (o il contrario), MedStudy non importa e ti dà un messaggio già pronto da incollare in ChatGPT per farglielo rifare.')),
        step(8, 'Cosa vogliono dire i bollini',
          ul(h('span', null, b('Citazione trovata'), ': la frase indicata da ChatGPT c\'è davvero in quella pagina della sbobina.'),
            h('span', null, b('Trovata in un\'altra pagina'), ': la frase c\'è, ma ChatGPT ha sbagliato pagina.'),
            h('span', null, b('Citazione non trovata'), ': controlla sulla sbobina prima di fidarti.')),
          tip('"Trovata" vuol dire che la frase esiste, non che la domanda sia giusta. Nel dubbio vale sempre la sbobina o il libro.')))),

    h('section', { class: 'card guide', id: 'studia' }, h('h2', null, 'Studiare: flashcard e quiz'),
      h('ol', { class: 'guide-steps' },
        step(1, 'Dove sono',
          p('Tutte le flashcard e tutti i quiz importati sono nella sezione ', b('Studia'), ' della home, divisi per esame e lezione. Li trovi anche nella pagina di ogni lezione.')),
        step(2, 'Materiale di ogni esame',
          p('Nella pagina dell\'esame tocca ', b('Apri il materiale'), '. Trovi tutto diviso per tipo (Flashcard, Quiz, Riassunti...), poi ', b('per argomento'), ' e ', b('per importazione'), '.'),
          ul(h('span', null, b('Per argomento'), ': ripassi o fai il quiz solo su un argomento, per esempio "Coagulazione".'),
            h('span', null, b('Da zero'), ': azzera i progressi di un gruppo e lo rifai come nuovo.'),
            h('span', null, b('Rigenera'), ': riapre il Centro AI sulla stessa lezione e tipo, per farne una versione nuova con ChatGPT.'),
            h('span', null, b('Elimina'), ': toglie un\'importazione che non ti serve più.'))),
        step(3, 'Ripasso delle flashcard',
          ul(h('span', null, 'Tocca ', b('Ripassa'), '. Leggi la domanda e rispondi a mente.'),
            h('span', null, 'Tocca ', b('Mostra risposta'), ' e confronta.'),
            h('span', null, 'Scegli ', b('Di nuovo'), ' (non la sapevi), ', b('Difficile'), ', ', b('Bene'), ' o ', b('Facile'), '.'),
            h('span', null, 'Con ', b('Ripassa tutte'), ' le rivedi tutte subito, anche quelle non previste per oggi.')),
          p('L\'app decide quando riproportela: quelle che sbagli tornano presto, quelle che sai si allontanano di giorni o settimane. Ogni giorno ti basta ripassare quelle "da ripassare oggi".')),
        step(4, 'Quiz',
          p('Tocca ', b('Fai il quiz'), ' e scegli la risposta. Vedi subito se è giusta, la spiegazione e la pagina della sbobina da cui viene.'),
          p('Le domande sbagliate vengono salvate: con ', b('Ripeti gli errori'), ' rifai solo quelle.')),
        step(5, 'Un buon ritmo',
          p('Poco ma ogni giorno: prima le flashcard da ripassare oggi, poi un quiz sulla lezione appena studiata.')))),

    h('section', { class: 'card guide', id: 'altro' }, h('h2', null, 'Riassunti, schemi e altri contenuti'),
      p('Riassunti, schemi, domande aperte, casi clinici, ragionamenti diagnostici, simulazioni e approfondimenti si creano allo stesso modo dal Centro AI. Dopo l\'importazione li trovi nella pagina della lezione, sotto ', b('Materiale importato'), '. Tocca il numero di pagina per aprire la sbobina in quel punto.')),

    h('section', { class: 'card guide', id: 'dati' }, h('h2', null, 'Dove sono i dati e il backup'),
      p('Tutto (sbobine, lezioni, flashcard, progressi) resta ', b('solo su questo iPad'), ', dentro Safari. Non c\'è un account e niente va online.'),
      tip('Attenzione: in Impostazioni > Safari, "Cancella cronologia e dati dei siti web" cancella anche MedStudy.'),
      p('Il ', b('backup su file'), ' (per salvare una copia in iCloud o spostarsi su un altro dispositivo) non c\'è ancora: arriverà in una prossima versione.')),

    h('section', { class: 'card guide', id: 'problemi' }, h('h2', null, 'Se qualcosa non va'),
      ul(h('span', null, b('Il PDF non si apre'), ': MedStudy mostra un messaggio con un dettaglio tecnico. Fai uno screenshot e mandalo a chi ti ha dato l\'app.'),
        h('span', null, b('"Il JSON sembra tagliato"'), ': ChatGPT si è interrotto. Tocca ', b('Copia il prompt di correzione'), ', incollalo nella stessa chat di ChatGPT e importa la nuova risposta.'),
        h('span', null, b('Vedo la versione vecchia'), ': chiudi MedStudy del tutto e riaprilo.'),
        h('span', null, b('Non trovo le flashcard'), ': home > ', b('Studia'), '. Se non ci sono, l\'importazione non è stata completata: rifai l\'ultimo passo e tocca il pulsante ', b('Importa'), ' in fondo all\'anteprima.'))),
    h('p', { class: 'center' }, h('a', { class: 'btn primary', href: '#/' }, 'Torna alla home'))));
}

