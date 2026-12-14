# MedStudy

Scrivania di studio per le sbobine di Medicina. Web app statica, senza server e senza intelligenza artificiale integrata: i dati restano nel browser del dispositivo.

Versione di sviluppo 0.1 (passo 1): esami, sbobine PDF anche oltre 1.000 pagine, lettore a pagine caricate a richiesta, indice del PDF, ricerca nel testo, lezioni come intervalli di pagine.

## Librerie incluse
- [PDF.js](https://github.com/mozilla/pdf.js) (Apache-2.0) in `vendor/pdfjs`
- [@cantoo/pdf-lib](https://github.com/cantoo-scribe/pdf-lib) (MIT) in `vendor/pdf-lib.esm.min.js`
- [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs) (MIT) in `vendor/ts-fsrs.mjs`

## Avvio in locale
Serve un server statico qualsiasi, per esempio `python3 -m http.server`, poi apri `http://127.0.0.1:8000`.
