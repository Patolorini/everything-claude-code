# Planimetria 3D navigabile – Espocentro, Padiglione A (Japan Matsuri)

## Intento
Uso personale: posizionare dei quadretti elettrici di esempio in ogni stand del Padiglione A, con una disposizione diversa per ogni stand. Serve precisione di posizionamento, non fotorealismo.

## Obiettivi
- Pagina web unica (Three.js), apribile dal browser senza installazioni.
- Sala 70 × 19,5 m, altezza 6,5 m (dati da portali eventi, NON verificati; modificabili in un blocco di configurazione).
- Stand disposti come nella pianta fornita (foto 3), adattati alle misure reali. Volumi semplici: pannelli bianchi, banco, lanterne rosse/bianche; muri in mattoni a campate come foto 1.
- Navigazione: camminata in prima persona (WASD + mouse) e vista dall'alto.
- Stand alti circa 2,5 m, collegati tra loro da aste/traversi per il passaggio dei cavi elettrici. Le aste sono modellate come elementi visibili che uniscono gli stand adiacenti, in alto a 2,5 m (mia ipotesi: confermare posizione e spessore).
- Pareti degli stand liberamente posizionabili dall'utente: ogni parete si trascina, ruota, allunga e si elimina, e se ne possono aggiungere di nuove (altezza 2,5 m, snap a 0,1 m attivabile). La disposizione di partenza viene dalla pianta, poi si modifica. Salvataggio insieme ai quadretti.
- Tre uscite (dati dell'utente, leggibili dalle frecce nella pianta): due sul lato lungo sinistro, vicino agli angoli (una in alto e una in basso); una sul lato destro vicino alla zona bar, nello spiazzo che sporge dal padiglione. Posizione esatta stimata e modificabile; le pareti non devono bloccarle (avviso visivo se un passaggio si restringe sotto una soglia, mia proposta: 1,2 m).
- Due quadri elettrici principali fissi, vicino ai WC negli angoli del padiglione (nella pianta i due WC sono sul lato destro, uno in alto e uno in basso). Posizione esatta stimata e modificabile.
- Aste anche tra file diverse: richiesto, ma rimandato a una fase successiva (per ora solo collegamenti nella stessa fila).
- Quadretti elettrici: oggetti trascinabili sul pavimento, con quote in metri (distanza da muro e stand vicini), un set di disposizione per ogni stand, salva/ricarica (file JSON / localStorage).

## Non-obiettivi
- Padiglioni B, C, F (B è un capannone temporaneo, rimandato a una fase futura).
- Piano superiore/galleria (fascia con scale a destra della pianta).
- Realismo fotografico, texture complesse, uso pubblico.

## Anti-obiettivi
- Quote presentate come certe quando sono stime.

## Vincoli
- Nessuna planimetria ufficiale né posizione di pilastri/uscite trovata online. Questi elementi sono stimati dalle foto e marcati "provvisori".
- La pianta non ha proporzioni coerenti con 70 × 19,5 m: si usano le misure reali e gli stand si adattano.

## Approcci considerati
1. **Three.js in una pagina singola (scelto).** Semplice, portabile, drag con quote facile.
2. Modello Blender/glTF realistico: più bello ma molto più lavoro, drag con quote complicato.
3. Editor 2D con anteprima 3D: preciso ma la navigazione 3D è marginale.

## Decisioni dell'utente
- Approccio 1, solo Padiglione A. Quadretti spostabili per stand.

## Scelte mie (da correggere)
- Un unico file HTML con Three.js da CDN, posizione degli stand letta a occhio dalla pianta (9 file nel padiglione), dati in un blocco di configurazione in cima al file.
- Unità in metri, griglia di snap 0,1 m attivabile.
- Le aste dei cavi collegano gli stand vicini, in linea con i bordi superiori; i cavi non sono simulati, solo le aste.
- Dimensione e tipo dei quadretti: scatola generica ~0,6 × 0,3 × 1,2 m (mia ipotesi), con altezza e dimensioni modificabili.

- Modalità modifica con tre strumenti: pareti, quadretti, vista; le pareti e i quadretti si modificano nella stessa scena.

## Lasciato al costruttore
Dettagli visivi, controlli, UI del pannello quote.

## Stato
Approvato dall'utente il 2026-11-30.
