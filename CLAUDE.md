# Mappa delle side quest

App con mappa reale in stile videogioco (ispirazione: mappa di GTA 6). La mappa è coperta da nebbia che si dirada muovendosi, con il GPS o in simulazione. I giocatori pubblicano "side quest", cioè piccoli aiuti reali (es. "Aiuto taglio erba"), visibili come icone; altri si propongono, le svolgono e guadagnano punti giocatore.

Il nome è provvisorio. L'interfaccia, i messaggi d'errore, i commenti e le risposte all'utente sono **in italiano**.

## Richieste dell'utente

- Mappa navigabile, **fatta bene e realistica**, in stile GTA 6.
- La nebbia si schiarisce esplorando o spostandosi con la posizione.
- Side quest create da altre persone, con icona sulla mappa, accettabili, che danno punti.
- Dopo il prototipo ha scelto di fare per primi account e quest online.

## Stato (27 dicembre 2026)

- Fatto: mappa, nebbia, movimento simulato, GPS, account, quest condivise in tempo reale, chat, recensioni, blocchi, segnalazioni, moderazione da terminale.
- Pronto per Railway: configurazione, copie di sicurezza e ripristino, provati in locale come in produzione.
- Verificato: 10 test del server; giro completo con due giocatori nel browser; vista a larghezza telefono.
- **Non** verificato: GPS su un telefono vero (provato solo con posizioni finte), nessuna pubblicazione su internet.
- Repository: `github.com/Aless1997/maps`, ramo `main`, formato SHA-1.

## Comandi

```
npm install
npm run dev               # http://localhost:5173, pagina e API nello stesso processo
npm test                  # test del server (database in memoria)
npm run build             # compila in dist/
npm start                 # server di produzione, porta 8080, serve dist/ + API
npm run admin -- reports  # anche: hide <quest>, show <quest>, ban <nome>, unban <nome>, backup, backups, restore <copia>
```

- Secondo giocatore sullo stesso PC: `http://maps.localhost:5173` (qualsiasi `*.localhost` ha cookie e localStorage separati).
- Variabili: `PORT`, `DB_FILE`, `TRUST_PROXY=1` dietro un proxy, `SECURE=0` solo per provare `npm start` senza HTTPS.
- Su Railway (`RAILWAY_PROJECT_ID`) il database va nel volume (`RAILWAY_VOLUME_MOUNT_PATH`) e il proxy è considerato fidato. Senza volume il server si rifiuta di partire: è voluto.
- L'anteprima del pannello browser usa `.claude/launch.json`, configurazione `maps`.

## Stack

- **Node ≥ 22.13**, moduli ES, JavaScript senza TypeScript e senza framework.
- **Vite 8** per sviluppo e build; **MapLibre GL 6** per la mappa; **lucide** per le icone; font Barlow e Barlow Condensed (`@fontsource`).
- **Server**: `node:http` + `node:sqlite`, nessuna dipendenza esterna. Tempo reale con Server-Sent Events.
- **Dati mappa**: OpenFreeMap (vettoriali OSM, schema OpenMapTiles), rilievi Tilezen/AWS terrarium, satellite Esri World Imagery.

### Decisioni prese

- **MapLibre + OpenStreetMap invece di Google Maps**: controllo completo dello stile, meno costi e vincoli.
- **Server proprio con SQLite invece di Supabase o simili**: si prova subito senza iscriversi a nulla.
- **App per telefono dopo** (consigliato: Capacitor, che riusa il codice attuale; React Native richiederebbe di riscrivere mappa, nebbia e pannelli): serve per GPS in background e notifiche ad app chiusa, che il web non garantisce.
- **Hosting: Railway**, consigliato perché offre disco permanente e HTTPS. Vercel e Netlify non sono adatti. Niente `railway.json`: superato, smette di funzionare il 1° gennaio 2027.
- Niente indicazioni stradali nella prima versione.

## Struttura

| File | Contenuto |
|---|---|
| `src/main.js` | Mappa, movimento, GPS, pulsanti, segnaposti, HUD |
| `src/style.js` | Stile mappa scritto a mano, texture di bosco/prato/acqua, passaggio al satellite |
| `src/fog.js` | Nebbia su canvas, zone approssimative, salvataggio esplorazione |
| `src/panels.js` | Pannelli: elenco, quest, crea, giocatore, account |
| `src/quests.js` | Categorie, chiamate API, copia locale delle quest, canale SSE |
| `src/ui.js` | `h()`, `icon()`, `toast()`, `guard()`, `metres()` |
| `shared/rules.js` | Punti, livelli, limiti, distanza: usato da client **e** server |
| `server/api.js` | Rotte, permessi, sessioni, limiti, SSE |
| `server/db.js` | Tabelle SQLite |
| `server/index.js` | Server di produzione, file compressi, copia giornaliera |
| `server/config.js` | Variabili d'ambiente e rilevamento di Railway |
| `server/backup.js` | Copie di sicurezza (7 giorni) e ripristino al riavvio |
| `server/admin.js` | Moderazione |
| `server/api.test.js`, `server/deploy.test.js` | Test |
| `vite.config.js` | Monta l'API dentro il server di sviluppo |

## Regole del gioco

- Punti fissi per impegno: Veloce 50, Media 100, Lunga 200. Li decide il server, mai chi crea la quest.
- Un livello ogni 300 punti.
- Categorie: giardino, spesa, animali, trasporto, riparazioni, compagnia. Una nuova va aggiunta in `shared/rules.js` **e** in `src/quests.js`.
- Massimo 5 quest non completate per persona; un aiutante svolge una sola quest alla volta.
- Stati: `open` → `accepted` → `review` → `done`.
  1. Un giocatore si propone (`offer`), può ritirarsi (`withdraw`).
  2. Chi ha creato la quest sceglie (`choose`): da qui si apre la chat.
  3. L'aiutante, entro 50 m dal punto, preme "Ho finito" (`finish`).
  4. Chi l'ha creata conferma (`confirm`, assegna i punti) o risponde "Non ancora" (`reject`).
  5. Entrambi possono lasciare una recensione da 1 a 5 stelle.
- `drop` (aiutante) e `dismiss` (creatore) rimettono la quest su `open`.
- Il controllo dei 50 m è solo nel client: la garanzia vera è la conferma di chi ha chiesto aiuto.

## Privacy e sicurezza: non violare

- **Il punto esatto** esce dal server solo per il creatore e per l'aiutante scelto, durante `accepted` e `review`. Tutti gli altri ricevono una zona di 300 m. Ogni nuova risposta con quest deve passare da `view()` o `detail()` in `server/api.js`.
- Lo scostamento della zona è casuale ma **salvato alla creazione** (`zlng`, `zlat`): se cambiasse a ogni lettura, la media svelerebbe il punto.
- Gli ospiti vedono le quest ma non chi le ha create.
- Le zone esplorate restano nel browser e non vanno al server.
- Testi degli utenti sempre come testo (`h()`), **mai `innerHTML`**.
- Query SQL sempre con parametri `?`.
- Password con scrypt e sale; nel database c'è solo l'hash SHA-256 del token di sessione; cookie HttpOnly, SameSite=Lax, Secure in produzione; sessioni di 30 giorni.
- Le POST richiedono JSON e, se presente, un'origine uguale all'host. Corpo massimo 10 KB. Limiti di frequenza in memoria (si azzerano al riavvio).
- Iscrizione solo dichiarando almeno 18 anni; password di almeno 10 caratteri.
- Bloccare un giocatore nasconde le rispettive quest e scioglie quella in corso. Tre segnalazioni di persone diverse nascondono una quest.
- `data/quests.db` contiene dati personali: mai in git, mai condiviso o cancellato senza chiedere.
- Le copie in `backups/` conservano fino a 7 giorni anche i dati degli account eliminati: va scritto nell'informativa privacy.
- Stile originale: non usare nomi, loghi, icone o grafica presi da GTA.

## Note tecniche

- `node:sqlite` qui non accetta `?1`, `?2` con argomenti posizionali: usare `?` e ripetere i valori.
- MapLibre 6 è solo ESM: il worker va impostato con `setWorkerUrl` e l'import `?worker&url`.
- `symbol-placement` non accetta espressioni sui dati: servono due layer distinti.
- La nebbia è un canvas a metà risoluzione, ridisegnato a ogni `render` della mappa. Ogni punto è proiettato con una base locale, così segue zoom, rotazione e inclinazione. Le celle visitate (35 m Mercatore) hanno 14 livelli di dettaglio per restare veloci da lontano.
- Ciò che deve restare visibile sulla nebbia va disegnato in `fog.js` o come segnaposto HTML, non come layer della mappa.
- Simulazione e GPS hanno esplorazioni separate: chiavi localStorage `fog:sim` e `fog:gps`.
- La velocità simulata è 45 m/s, volutamente alta.
- Aprire un pannello cambia il `padding` della mappa, per tenere il punto utile nella parte visibile. Il giocatore viene seguito solo quando la mappa non è già in movimento.
- Con pannello aperto gli aggiornamenti SSE lo ridisegnano: `open()` in `panels.js` conserva il testo già scritto.
- In sviluppo `map`, `fog` e `quests` sono disponibili nella console.
- Il GPS nel browser funziona solo su HTTPS o localhost.

## Come lavorare qui

- Dopo modifiche al server: `npm test`, aggiungendo un test per ogni nuovo permesso o stato.
- Dopo modifiche all'interfaccia: `npm run build` e controllo nel browser, anche a 375 px di larghezza.
- Per le prove non usare il database dell'utente: avviare `npm run build`, poi `npm start` con `DB_FILE` temporaneo, `SECURE=0` e un'altra `PORT`.
- Le tabelle si creano con `CREATE TABLE IF NOT EXISTS`: per cambiare una tabella esistente serve una migrazione.
- Aspetto: pannelli blu notte `#141f2b`, accento giallo `#ffc83d`, variabili in testa a `src/app.css`.
- Aggiornare questo file quando cambiano regole, stack o stato.

## Da fare

**Prima di invitare amici**
- Pubblicare su Railway seguendo il README (account e pagamento li fa l'utente) e provare il GPS da un telefono.
- Recupero password, che richiede un servizio email.

**Prima di aprire a tutti**
- Informativa privacy e termini d'uso.
- Limiti contro chi si scambia punti con quest finte.
- Licenza e chiave per il satellite Esri; fornitore stabile per i dati mappa.
- Copie del database anche fuori dal volume.
- Se si aggiungono pagamenti in denaro: valutare prima gli aspetti legali.

**Più avanti**
- App per telefono con GPS in background e notifiche.
- Percentuale esplorata per quartiere o città, luoghi da scoprire, amici, difese contro il GPS falsificato.
