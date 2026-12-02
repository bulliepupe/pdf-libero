# PDF Libero

Strumenti PDF gratuiti e senza pubblicità, che funzionano interamente nel browser:
i documenti non vengono mai inviati a un server.

## Strumenti

**Modifica e firma**: Modifica PDF (testo nuovo, modifica del testo esistente, bianchetto, immagini,
evidenziatore, disegno a mano libera, rettangoli, ellissi, linee, frecce, link, note, timbri, annulla/ripeti),
Firma PDF (disegnata, scritta o da immagine), Trova e sostituisci, Compila moduli, Filigrana,
Numeri di pagina, Intestazione e piè di pagina.

**Pagine**: Organizza, Unisci, Dividi, Estrai, Elimina, Ruota, Dividi a metà, Ritaglia.

**Converti**: Da PDF a JPG/PNG, Da JPG a PDF, Comprimi (per PDF scansionati), Scala di grigi.

**Sicurezza e informazioni**: Proteggi con password (AES-256), Togli la password, Metadati.

## Come funziona

È un sito statico (HTML, CSS, JavaScript): non serve compilare nulla e non c'è un server
che elabora i file. Si pubblica gratis con GitHub Pages.

Per provarlo sul PC: dalla cartella del progetto avvia `python -m http.server 8000`
e apri http://localhost:8000 (aprendo `index.html` con doppio clic non funziona, perché
i browser bloccano i moduli JavaScript caricati da file locali).

## Firme e immagini salvate

Le firme create e le immagini caricate nell'editor vengono ricordate nel browser del dispositivo
(IndexedDB), così si possono riusare senza ricaricarle. Restano solo su quel dispositivo, non vanno
su nessun server e si eliminano con la ✕ nella finestra di scelta. Se ne tengono al massimo 40 per tipo.

## Limiti noti

- "Modifica il testo esistente" e "Trova e sostituisci" coprono il testo originale con un
  rettangolo bianco e riscrivono sopra con un carattere simile: a vista il testo cambia,
  ma l'originale resta nel file (sotto il bianchetto) e si può ancora copiare o cercare.
  Non usarli per nascondere dati riservati.
- Il testo si scrive con i caratteri standard PDF (Helvetica, Times, Courier): lettere
  accentate italiane ed euro sì, alfabeti non latini no.
- Comprimi e Scala di grigi trasformano le pagine in immagini: il testo non resta selezionabile.
- Non ci sono ancora OCR e conversioni da/verso Word, Excel e PowerPoint.

## Librerie usate

- [pdf.js](https://github.com/mozilla/pdf.js) 4.10.38, Mozilla, licenza Apache 2.0
- [@cantoo/pdf-lib](https://github.com/cantoo-scribe/pdf-lib) 2.11.1 (fork di pdf-lib con cifratura), licenza MIT
- [JSZip](https://github.com/Stuk/jszip) 3.10.2, licenza MIT
- Caratteri Manrope e Dancing Script, licenza SIL Open Font License

Le licenze sono nelle cartelle `vendor/` e `fonts/`.
