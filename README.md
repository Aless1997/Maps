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

## Pubblicare
    npm run build
    npm start        # porta 8080

Serve un server sempre acceso con disco permanente e HTTPS davanti (il cookie di accesso viaggia solo su HTTPS).
Variabili: `PORT`, `DB_FILE`, `TRUST_PROXY=1` se c'è un proxy davanti, `SECURE=0` solo per prove locali senza HTTPS.

## Da fare prima di aprire al pubblico
- Recupero password (serve un servizio email), informativa privacy e termini d'uso.
- Limiti contro amici che si scambiano punti con quest finte; il completamento si basa sulla conferma di chi ha chiesto aiuto.
- Licenza e chiave per le immagini satellitari Esri, e un fornitore stabile per i dati mappa.
- App mobile per GPS in background e notifiche ad app chiusa.
# maps
# maps
