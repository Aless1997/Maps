# Mappa delle side quest

Mappa da videogioco, nebbia che si dirada esplorando e side quest tra giocatori, con account e aggiornamenti in tempo reale.
Richiede Node 22.13 o successivo.

    npm install
    npm run dev      # http://localhost:5173, pagina e API insieme
    npm test         # test del server
    npm run admin -- reports     # segnalazioni; anche: hide, show, ban, unban

Per provare con due giocatori sullo stesso PC apri anche http://maps.localhost:5173: ha un accesso separato.

## Dove sono le cose
- `src/style.js` aspetto della mappa · `src/fog.js` nebbia · `src/panels.js` pannelli · `src/main.js` movimento e HUD
- `server/api.js` API e permessi · `server/db.js` tabelle · `shared/rules.js` punti e regole comuni
- `data/quests.db` è il database: contiene dati personali, non va condiviso. Fanne copie di sicurezza.
- Le zone esplorate restano solo nel browser.

## Pubblicare su Railway

1. Su railway.com accedi con GitHub, poi New Project → Deploy from GitHub repo → `maps`.
2. La prima pubblicazione può fallire con "Manca il volume": è voluto, protegge i dati.
3. Aggiungi un **Volume** al servizio, mount path `/data`.
4. Nelle impostazioni del servizio scegli la regione **EU West (Amsterdam)** e, come healthcheck HTTP, `/api/health`.
5. In Networking genera un dominio. Poi ripubblica.

Build (`npm run build`), avvio (`npm start`), porta e percorso del database si impostano da soli. Ogni push su `main` aggiorna il sito, con una breve interruzione.
Non usare `railway.json`: Railway lo ha dichiarato superato.

## Copie di sicurezza

Il server crea una copia al giorno in `backups/`, accanto al database, e tiene le ultime 7.

    npm run admin -- backup            # copia subito
    npm run admin -- backups           # elenco
    npm run admin -- restore <copia>   # poi riavvia il server

Su Railway i comandi si danno dentro il servizio, con `railway ssh`. Le copie stanno sullo stesso volume: attiva anche i backup del volume nella scheda Backups.

## Altri server

`npm run build` e `npm start` (porta 8080), con disco permanente e HTTPS davanti.
Variabili: `PORT`, `DB_FILE`, `TRUST_PROXY=1` se c'è un proxy davanti, `SECURE=0` solo per prove locali senza HTTPS.

## Da fare prima di aprire al pubblico
- Recupero password (serve un servizio email), informativa privacy e termini d'uso.
- Limiti contro amici che si scambiano punti con quest finte; il completamento si basa sulla conferma di chi ha chiesto aiuto.
- Licenza e chiave per le immagini satellitari Esri, e un fornitore stabile per i dati mappa.
- App mobile per GPS in background e notifiche ad app chiusa.
# maps
# maps
