# Espocentro - Padiglione A in 3D

Modello 3D percorribile del Padiglione A (70 x 19,5 m, altezza 6,5 m) con gli
stand, le pareti modificabili e i quadretti elettrici. Le misure sono
provvisorie (vedi sotto) e il titolo nella pagina lo ricorda.

La struttura (muri in mattoni, pavimento, soffitto, travi, luci, stand,
lanterne, aste, uscite, bar, porte dei WC) è tutta in scala di grigi: gli unici
colori nella scena sono i quadretti elettrici (quadri principali blu, quadretti
degli stand arancioni, evidenziazione del quadretto selezionato azzurra o
rossa se bloccato), le loro spie e i cavi della rete elettrica (vedi sotto) e i
segnali rossi degli avvisi. I pulsanti e i pannelli
della pagina non cambiano.

## Come aprirlo

Doppio clic su `index.html`. Non serve un server né una connessione:
Three.js è incluso nella cartella `vendor/`. Va bene un browser recente
(Chrome, Edge, Firefox, Safari).

## Comandi

**Cammina** (solo computer con mouse e tastiera)
- clic sulla vista per iniziare a camminare; Esc per uscire
- W A S D o frecce per muoversi, mouse per guardarsi intorno, Maiusc per correre
- si parte dall'uscita in basso a sinistra della pianta, ad altezza occhi (1,7 m)

**Dall'alto**
- in alto sullo schermo c'è il lato lungo sinistro della pianta (z = 0)
- trascina per spostare la vista, rotella (o due dita) per lo zoom
- un secondo clic su "Dall'alto" riporta la vista intera

**Pareti** (nella vista dall'alto)
- clic su una parete per selezionarla, trascinala per spostarla
- le maniglie quadrate bianche alle estremità la allungano, quella rotonda
  scura (con il bordo bianco) la ruota
- R ruota di 15 gradi, Canc la elimina, "Aggiungi parete" ne crea una da 3 m
- senza una parete selezionata "Aggiungi parete" inizia un nuovo stand: per
  allungare uno stand esistente selezionare prima una sua parete
- "Snap" aggancia le misure a 0,1 m (e le rotazioni a 15 gradi)

**Punti d'incontro** (pareti collegate, nella vista "Pareti")
- due pareti che si toccano possono essere collegate in un *punto d'incontro*:
  le loro estremità restano sempre unite
- nella pianta iniziale gli angoli di ogni stand sono già collegati; i punti
  d'incontro si vedono come quadrati pieni scuri con il bordo bianco (più
  grandi delle maniglie), visibili finché lo strumento "Pareti" è attivo
- un quadrato vuoto indica estremità che si toccano (meno di 0,3 m) ma non
  sono ancora collegate
- il modo più semplice per collegare: trascinare la maniglia di un'estremità e
  rilasciarla vicino (entro 0,3 m) all'estremità di un'altra parete; si aggancia
  da sola e il messaggio accanto ai pulsanti lo conferma
- "Collega" collega le estremità della parete selezionata a tutte quelle vicine
  (entro 0,3 m) e dice quanti punti ha collegato; "Scollega" la stacca da tutti
  i suoi punti d'incontro (non si sposta nulla)
- spostando un angolo (la sua maniglia o il quadrato del punto d'incontro) si
  spostano insieme tutte le pareti collegate; spostando o ruotando una parete
  intera, quelle collegate si allungano per seguirla. Se così una parete
  collegata diventerebbe troppo corta, la modifica non viene fatta
- eliminando una parete, i suoi punti d'incontro restano alle altre pareti
  (un punto rimasto con una sola parete sparisce)
- per ruotare una sola parete senza deformare lo stand, prima "Scollega":
  altrimenti le pareti collegate si allungano per seguirla (e lo stand si
  storce invece di girare)
- due pareti collegate non danno mai l'avviso "Passaggio < 1,2 m" tra loro,
  anche se appartengono a stand diversi
- su schermi piccoli (o con lo zoom lontano) i quadrati dei punti d'incontro
  e le maniglie delle estremità della parete selezionata si rimpiccioliscono,
  così il centro di una parete resta libero (trascinandolo la parete si
  sposta, non si allunga); un clic (senza trascinare) su un punto d'incontro
  o su una maniglia di un'estremità seleziona la parete sotto il puntatore
- i collegamenti si salvano con la pianta (Salva, Scarica file, salvataggio
  automatico). Una pianta senza nessun punto d'incontro (per esempio una
  salvata prima di questa versione) viene ricollegata a ogni caricamento
  (Carica, Carica da file e il salvataggio automatico alla riapertura): gli
  angoli di ogni stand le cui estremità coincidono (entro 0,05 m) vengono
  collegati, mai pareti di stand diversi, e il messaggio "Angoli degli stand
  ricollegati (N punti d'incontro)" lo conferma. Succede anche a una pianta
  in cui sono stati tolti tutti i collegamenti con "Scollega": al
  caricamento successivo gli angoli che si toccano vengono ricollegati. Basta
  che resti almeno un punto d'incontro perché non venga ricollegato nulla

**Quadretti** (nella vista dall'alto)
- "Aggiungi quadretto" lo aggiunge allo stand selezionato (senza stand
  selezionato lo aggiunge a s1 e lo dice)
- trascina per spostarlo, R lo ruota di 90 gradi, Canc lo elimina
- un quadretto lasciato dentro un altro stand passa a quello stand (elenco e
  file salvato compresi); i quadri principali non appartengono a nessuno stand
- "Snap" (anche qui, uguale a quello di Pareti) aggancia la posizione a 0,1 m
- L / P / H cambiano larghezza, profondità e altezza (in metri)
- l'etichetta indica la distanza dal bordo del quadretto (il suo ingombro, non
  il centro) alla parete più vicina e al bordo del padiglione: 0,00 m quando
  lo tocca, per esempio "Parete: 4,70 m · Bordo: 2,00 m"
- i due quadri principali (blu) sono bloccati: "Sblocca quadri principali" per spostarli;
  i quadretti degli stand sono arancioni

## Rete elettrica

**Cavi** (nella vista dall'alto; esclude "Pareti" e "Quadretti")
- i **quadri principali** (blu) sono le fonti di energia: sono sempre accesi;
- i **quadretti** degli stand (arancioni) sono sottofonti: funzionano solo se
  sono collegati con un cavo a un quadro principale, direttamente o a catena
  attraverso altri quadretti;
- basta un cavo per collegamento (niente fili separati fase / neutro / terra).
  Ogni quadro principale ha 4 uscite e nessun ingresso; ogni quadretto ha 1
  ingresso e 3 uscite. Le prese sono assegnate da sole: il cavo usa la prima
  uscita libera e l'ingresso del quadretto di arrivo;
- **come collegare**: con lo strumento "Cavi" premere su un quadro,
  trascinare (una linea grigia segue il puntatore) e rilasciare su un altro
  quadretto. Se il collegamento non è possibile un messaggio dice perché
  ("Quadro già alimentato da un altro cavo", "Il quadro principale non ha
  ingressi", "Nessuna uscita libera", ...); rilasciando sul vuoto o sullo
  stesso quadro un messaggio dice dove rilasciare;
- **tocco su telefono e tablet** (funziona anche con il clic del mouse):
  toccare un quadro (un riquadro grigio lo evidenzia e compare "Tocca il
  quadretto da alimentare"), poi toccare il quadretto da alimentare: il cavo
  è creato. Toccare di nuovo lo stesso quadro, toccare il pavimento vuoto (o
  un cavo) senza trascinare o premere Esc annulla la scelta. Spostare la
  vista o fare lo zoom con due dita non la annulla: si può scegliere il
  quadro, ingrandire per distinguere due quadretti vicini e poi toccare
  quello giusto. Col dito basta toccare vicino al quadretto (circa 18 pixel)
  e un tocco che si sposta di poco resta un tocco;
- all'accensione dello strumento la riga di stato del riquadro spiega come
  collegare (anche su telefono, dove il riquadro sta sopra la pianta e le
  liste scorrono);
- **spie**: ogni quadro ha una piccola spia in cima, verde se è alimentato,
  grigio scuro se no. Un cavo che porta corrente è giallo acceso, uno senza
  corrente è marrone scuro;
- clic su un cavo per selezionarlo (alone grigio), poi Canc (o Backspace)
  oppure "Elimina cavo" per toglierlo: si spengono subito il quadretto
  collegato e tutti quelli che prendevano corrente attraverso di lui;
- Esc annulla un trascinamento in corso o la scelta del quadro di partenza
  (anche caricare o ripristinare la pianta la annulla);
- il riquadro elenca i cavi con la lunghezza ("main-1 → s1-b1: 12,40 m",
  distanza in pianta tra i centri dei due quadri) e lo stato di ogni quadro
  ("Alimentato da main-1", "Non alimentato"; i quadri principali "Fonte
  (quadro principale)"); lo stesso stato compare nel
  riquadro "Quadretti" per il quadretto selezionato;
- spostando un quadretto (anche in un altro stand) i suoi cavi lo seguono;
  eliminandolo si eliminano anche i suoi cavi;
- un quadretto non alimentato compare negli "Avvisi" come "Quadretto non
  alimentato: s1-b1" (solo informativo, in grigio: non è contato e non ha
  segnale rosso);
- i cavi si salvano con la pianta; le piante salvate prima si caricano senza
  cavi.

Limiti: il cavo è una linea retta sul pavimento tra i centri dei due quadri
(attraversa pareti e stand, senza punti intermedi né percorsi lungo le aste);
niente fili separati; la lunghezza è la distanza in pianta, senza le salite ai
quadri.

## Avvisi

Il riquadro "Avvisi" e i segnali rossi nella scena (disco sul pavimento e
cono sopra le pareti, visibili sia dall'alto sia camminando) indicano:
- **Uscita bloccata** (con il nome dell'uscita, per esempio "uscita sinistra
  in alto"): una parete attraversa un'uscita o le sta davanti a meno di 1,2 m;
- **Passaggio < 1,2 m**: due stand diversi sono più vicini della soglia
  (una riga per coppia di stand, con la distanza minima misurata); due pareti
  collegate in un punto d'incontro non lo danno mai tra loro.

In grigio, senza segnale e senza contarli, compaiono anche i quadretti non
alimentati ("Quadretto non alimentato: ...", vedi "Rete elettrica").

Gli avvisi non impediscono le modifiche.

## Salvare e caricare

- **Salva**: salva la pianta nel browser. Se il browser non lo permette
  (memoria disattivata o piena) scarica invece il file `espocentro-layout.json`.
- **Scarica file**: scarica sempre `espocentro-layout.json`, da conservare o
  passare ad altri.
- **Carica**: riprende l'ultima pianta salvata con "Salva"; se non ce n'è,
  chiede un file. **Carica da file** chiede sempre un file `.json`.
  Prima di sostituire la pianta attuale chiede conferma; annullando non
  cambia nulla.
  Un file danneggiato o di un'altra versione viene rifiutato con un messaggio
  e la pianta attuale resta com'era.
- **Ripristina pianta**: torna alla disposizione iniziale (chiede conferma).
- Ogni modifica viene anche salvata in automatico nel browser (in uno spazio
  separato da "Salva") e ritrovata alla riapertura della pagina.

Il salvataggio nel browser vale solo per quel browser su quel computer: per
spostare la pianta altrove usare "Scarica file" e "Carica da file".

## Valori provvisori e come correggerli

Le misure sono stime dalla pianta e vanno verificate sul posto. Sono tutte in
`js/config.js`, nell'oggetto `CONFIG` (metri; X lungo il lato lungo da 0 a 70,
Z lungo il lato corto da 0 a 19,5; il lato lungo sinistro è z = 0):

| Voce | Dove | Valore attuale |
|---|---|---|
| Padiglione | `hall` | 70 x 19,5 x 6,5 m |
| Altezza pareti stand | `wallHeight` | 2,5 m |
| Uscite | `exits` (`x`, `z` = centro, `width`) | x 4 e 66 su z = 0, x 57 su z = 19,5; larghe 3 m |
| WC | `wcs` (`x`) e `wcDoor` (`w`, `h`) | porte chiuse nel muro z = 19,5 a x 2 e 68; 0,9 x 2,1 m |
| Bar | `bar` | x 60, z 18,5; 3 x 1 m |
| Quadri principali | `mainBoards` | x 4 e 66, z 19,2 |
| Dimensione quadretti | `boardSize` | 0,6 x 0,3 x 1,2 m |
| Prese della rete elettrica | `ports` | principale 4 uscite, quadretto 1 ingresso e 3 uscite |
| Soglia passaggio | `minGap` | 1,2 m |
| Passo snap | `snap` | 0,1 m |

Per correggere: aprire `js/config.js` con un editor di testo, cambiare il
numero, salvare e ricaricare la pagina. La disposizione iniziale degli stand
è in `initialLayout()` nello stesso file.

Attenzione: una pianta salvata (nel browser o in un file) conserva pareti e
quadretti come erano; se si cambiano le misure del padiglione conviene usare
"Ripristina pianta" e rifare le modifiche.

## Limiti noti

- La camminata funziona solo su computer (serve il blocco del puntatore);
  su telefono e tablet la pagina si apre nella vista dall'alto.
- Camminando si urta contro pareti e bar, ma non contro i quadretti.
- I WC sono porte chiuse con la scritta "WC" nel muro lungo z = 19,5 (non
  stanze): non sono uscite, non aprono il muro e non generano avvisi; la stanza
  dietro non è modellata.
- Gli stand B/C/F, la galleria e le aste tra file diverse non sono modellati.

## Test

```
node --test espocentro-3d/tests/*.test.js
node espocentro-3d/tests/smoke.mjs
```

Il secondo richiede Playwright con Chromium.
