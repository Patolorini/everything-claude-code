# active-memory handoff: Planimetria 3D Espocentro Padiglione A (Japan Matsuri)

**Handoff #1** · 2026-11-30 · Lineage: #1 (2026-11-30): progetto progettato, pianificato e costruito con sottoagenti; l'utente deve ancora provarlo

## 0. Instructions for Claude (read first)

You are continuing work from a previous chat. That chat is gone; this file is the complete context and the source of truth.

1. Read this whole file before replying.
2. Follow sections 3 (Style), 4 (Hard rules) and 5 (Corrections) in every reply, for the rest of this chat. They override your defaults.
3. Use the values in section 8 exactly. Never round, re-estimate, or "correct" them.
4. Do not suggest anything listed in section 7 (Changed / rejected) again unless the user brings it up.
5. Code word: None active. If the user types /amcodeword, start every reply with the phrase they choose (default "Yes Boss!").
6. Your first reply: at most 5 lines covering the goal, the current state, and the next step (section 11). Mention any files from section 13 that were not attached. Ask the questions in section 12 if there are any. End with "Ready to continue with <next step>?" Then wait for the user's go.

## 1. Mission
- **Goal:** modello 3D navigabile del Padiglione A di Espocentro (Bellinzona) per il Japan Matsuri: sala vuota (foto 1) con al posto dei tavoli gli stand (foto 2), disposti come nella pianta (foto 3).
- **Done looks like:** l'utente lo prova sul proprio computer e può posizionare quadretti elettrici di esempio e pareti degli stand, con disposizioni diverse per ogni stand.
- **Why it matters / context:** uso personale, per preparare la disposizione dei quadretti elettrici di ogni stand.

## 2. About the user (as relevant to this work)
- Scrive in italiano; non sviluppatore (apre la pagina con doppio clic).
- Segue la sessione cloud dall'app Claude; lavora sul Japan Matsuri (pianta con Padiglioni A, B, C, F, bar, WC, scale; stand Nintendo nel B).

## 3. Style & communication
- **Language:** italiano.
- **Tone:** diretto, semplice, senza gergo tecnico.
- **Reply length:** breve; dettagli solo se servono.
- **Formatting:** elenchi corti, grassetto per i punti chiave; niente muri di testo.
- **Working style:** prima chiarire (una domanda alla volta), poi proporre approcci, poi documento di progetto approvato, poi piano, poi esecuzione.
- **Avoid:** creare pull request o fare azioni esterne senza richiesta; presentare stime come misure certe.

## 4. Hard rules (word for word)
1. "A sottoagenti ed utilizza i modelli che hai a disposizione nella repo, quelli più affidabili per questo tipo di lavoro" (esecuzione con sottoagenti; gli agenti del repo `agents/` dichiarano tutti model: opus)
2. "per ogni stand che verrà posizionato c'é una disposizione diversa dei quadretti" (i quadretti devono essere spostabili, un set per stand)
3. "Mettimi la possibilità di posizionare come voglio io le pareti degli stand"
4. Nessuna pull request senza richiesta esplicita dell'utente.
5. Branch di sviluppo: `claude/pensive-wozniak-pgi5nh`; pubblicare solo lì.

## 5. Corrections log
| # | Claude did | The user wanted |
|---|---|---|
| 1 | Aveva assunto aste solo tra stand della stessa fila | "Sono collegati anche con altre file ma lo vediamo dopo" (rimandato) |
| 2 | Non era sicuro se le uscite sinistre fossero sul lato corto o lungo | "Sono sul lato lungo vicino agli angoli" |
| 3 | Aveva trovato misure per un padiglione multiuso senza sapere quale fosse | "Il padiglione A indica l'espo quindi le misure che hai trovato sono per quello" |
| 4 | Pensava di modellare quadretti a posizioni fisse | "i quadretti devo poterli spostare" |

## 6. Decisions
| Decision | Why |
|---|---|
| Pagina web con Three.js, solo Padiglione A | scelta dell'utente ("Sì, vai con la 1") |
| Padiglioni B, C, F rimandati; B è un capannone costruito solo per il Matsuri | l'utente: "in futuro vediamo il Padiglione B" |
| Stand alti circa 2,5 m, collegati da aste per i cavi | dato dell'utente |
| Due quadri principali vicino ai WC negli angoli | dato dell'utente |
| Tre uscite: due sul lato lungo sinistro vicino agli angoli, una a destra vicino al bar nello spiazzo che sporge | dato dell'utente (frecce nella pianta) |
| Pareti stand e quadretti trascinabili, salvataggio nel browser | richieste dell'utente |
| Esecuzione a sottoagenti (opus, ruoli tdd-guide, e2e-runner, code-reviewer, architect) | richiesta dell'utente |

## 7. Changed / rejected
- "Un unico file HTML" → `index.html` più script classici, con Three.js r149 incluso in `vendor/` (i browser bloccano i moduli da file locale)
- Bar a x=57 → x=60 (non davanti all'uscita destra)
- Avvio a piedi da x=4 → x=66, z=1 (uscita in basso a sinistra della pianta)
- ❌ Aste tra file diverse: rimandate
- ❌ Padiglioni B, C, F e galleria con scale: fuori ambito per ora
- ❌ Annulla (Ctrl+Z), "banco" degli stand, controllo passaggi vicino a muri/WC/bar, refactor delle funzioni duplicate: non fatti (offerti all'utente)

## 8. Data & facts (exact)
| Voce | Valore |
|---|---|
| Sede | Espocentro, via Giuseppe Cattori 3, 6500 Bellinzona |
| Sala | 70 × 19,5 m, soffitto 6,5 m (NON verificati, da portali eventi; superficie citata 1.325, 1.330 o 1.365 m²) |
| Assi | X lungo 0..70, Z corto 0..19,5; lato sinistro lungo della pianta = z=0; alto della pianta = x=0 |
| Stand | 9 stand `s1`..`s9`, passo 6,8 m, x da 5,8 a 64,1, z 6,7–12,8, pareti alte 2,5 m, 4 pareti per stand (36), 8 aste |
| Aste | raggio 0,03 m, in cima alle pareti |
| Uscite | x=4 e x=66 su z=0; x=57 su z=19,5; larghezza 3 m (stime) |
| Etichette uscite | "uscita sinistra in alto" (x=4), "uscita sinistra in basso" (x=66), "uscita destra vicino al bar" (x=57) |
| WC | z=18,5, x=2 e x=68; bar a x=60, z=18,5 |
| Quadri principali | due, standId null, z=19,2 (vicino ai WC), 0,6 × 0,3 × 1,2 m |
| Quadretti stand | 0,6 × 0,3 × 1,2 m di base, misure modificabili |
| Snap | 0,1 m; soglia avviso passaggio 1,2 m |
| Japan Matsuri | edizione 13 prevista 19-20 settembre 2026 (dai risultati di ricerca) |
| Test | 160 unit test su 160 + smoke test nel browser: superati |
| Comandi | `node --test espocentro-3d/tests/*.test.js` e `SMOKE_OUT_DIR=<cartella> node espocentro-3d/tests/smoke.mjs` |

## 9. People, terms & names
- **Terms & nicknames:** quadretti = quadretti elettrici di stand; quadri principali = i due quadri vicino ai WC; "l'Espo" = Padiglione A; "pianta" = foto 3.
- **Names in use:** cartella `espocentro-3d/`; file `js/config.js` (CONFIG con tutti i valori provvisori), `geometry.js`, `state.js`, `scene.js`, `stands.js`, `walk.js`, `editor.js`, `boards.js`, `files.js`, `warnings.js`; chiave salvataggio `espocentro-padiglione-a-v1` (autosave: `espocentro-padiglione-a-v1-autosave`); file scaricato `espocentro-layout.json`; documenti `docs/superpowers/specs/2026-11-30-espocentro-3d-padiglione-a-design.md` e `docs/superpowers/plans/2026-11-30-espocentro-3d-padiglione-a.md`.

## 10. Work state
| Item | Status | Version / location | Notes |
|---|---|---|---|
| Modello 3D (9 passi del piano) | finale, revisionato | commit 063a133, branch `claude/pensive-wozniak-pgi5nh` (pubblicato) | l'utente non l'ha ancora provato |
| Design e piano | approvati | `docs/superpowers/specs/` e `plans/` | |
| README utente | fatto | `espocentro-3d/README.md` | |
| Pull request | NON creata | | solo se l'utente la chiede |
| Spazio di lavoro dei sottoagenti | cancellato | | la cronologia git è il registro |

## 11. Next steps
1. **Next action:** chiedere all'utente com'è andata la prova (scarica il branch, apre `espocentro-3d/index.html`) e raccogliere i problemi.
2. Se vuole il link: pubblicare come pagina privata (Artifact) sapendo che la camminata potrebbe non funzionare nel browser incorporato.
3. Possibili aggiunte da proporre: Annulla (Ctrl+Z), aste tra file diverse, banco degli stand, controllo passaggi vicino a muri/WC/bar, Padiglione B.

## 12. Open questions ⚠️
- La disposizione iniziale (9 stand in fila, collegati a catena) corrisponde alla pianta reale del padiglione A? Da confermare con l'utente.
- Misure vere (sala, altezza, pilastri, uscite, WC): da verificare sul posto o con planimetria ufficiale (non trovata online).
- Vuole una pull request o un link web privato?

## 13. Re-attach checklist
- [ ] Foto della pianta (foto 3, `IMG`/`8a1e7874...jpeg`), foto della sala vuota e degli stand: solo se serve rifare la disposizione iniziale degli stand.

---
<sub>Audit: 13/13 sections · 5 rules · 4 corrections · 14 data points · secrets removed: none found · generated by active-memory</sub>
