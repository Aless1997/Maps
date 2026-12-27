import { randomBytes, randomUUID, scrypt, timingSafeEqual, createHash, randomInt } from 'node:crypto';
import { promisify } from 'node:util';
import { openDb } from './db.js';
import { CATEGORY_IDS, EFFORT, MAX_OPEN, levelOf, offset } from '../shared/rules.js';

const kdf = promisify(scrypt), DAY = 864e5, SESSION = 30 * DAY;
const sha = (s) => createHash('sha256').update(s).digest('hex');
class Fail extends Error { constructor(code, msg) { super(msg); this.code = code; } }
const need = (ok, code, msg) => { if (!ok) throw new Fail(code, msg); };

function str(v, max, label, min = 0) {
  need(typeof v === 'string' || v == null, 400, `${label}: testo non valido.`);
  const s = (v ?? '').trim();
  need(s.length >= min, 400, `${label}: testo mancante.`);
  need(s.length <= max, 400, `${label}: massimo ${max} caratteri.`);
  return s;
}

export function createApi({ file, secure = false, trustProxy = false }) {
  const db = openDb(file), cache = new Map();
  const q = (sql) => { if (!cache.has(sql)) cache.set(sql, db.prepare(sql)); return cache.get(sql); };
  const one = (sql, ...a) => q(sql).get(...a), all = (sql, ...a) => q(sql).all(...a), run = (sql, ...a) => q(sql).run(...a);
  const tx = (fn) => { db.exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };

  /* ---- aggiornamenti in tempo reale ---- */
  const clients = new Set();
  const send = (c, data) => c.res.write(`data: ${JSON.stringify(data)}\n\n`);
  const changed = (...users) => { for (const c of clients) if (!users.length || users.includes(c.user)) send(c, { type: 'change' }); };
  const notify = (user, text) => { for (const c of clients) if (c.user === user) send(c, { type: 'notice', text }); };
  const ping = setInterval(() => { for (const c of clients) c.res.write(':\n\n'); }, 25000); ping.unref();

  /* ---- limiti contro abusi ---- */
  const hits = new Map();
  function limit(key, max, ms) {
    const now = Date.now(), list = (hits.get(key) || []).filter((t) => t > now - ms);
    need(list.length < max, 429, 'Troppi tentativi. Riprova tra qualche minuto.');
    list.push(now); hits.set(key, list);
  }
  const sweep = setInterval(() => { const old = Date.now() - 36e5; for (const [k, l] of hits) if (l.at(-1) < old) hits.delete(k); run('DELETE FROM sessions WHERE expires < ?', Date.now()); }, 6e5); sweep.unref();

  /* ---- viste: cosa può vedere chi ---- */
  const rating = (id) => one('SELECT count(*) n, avg(stars) avg FROM reviews WHERE target = ?', id);
  const card = (id) => {
    const u = one('SELECT id, name, points FROM users WHERE id = ?', id); if (!u) return null;
    const r = rating(id);
    return { id: u.id, name: u.name, level: levelOf(u.points), stars: r.n ? Math.round(r.avg * 10) / 10 : null, reviews: r.n,
      done: one("SELECT count(*) n FROM quests WHERE helper = ? AND status = 'done'", id).n };
  };
  const blocked = (a, b) => !!one('SELECT 1 FROM blocks WHERE (user = ? AND target = ?) OR (user = ? AND target = ?)', a, b, b, a);
  const roleOf = (r, me) => !me ? null : r.owner === me ? 'owner' : r.helper === me ? 'helper' : one('SELECT 1 FROM offers WHERE quest = ? AND user = ?', r.id, me) ? 'offered' : null;

  // Il punto esatto esce dal server solo per chi ha creato la quest e per l'aiutante scelto, finché è in corso.
  function view(r, me) {
    const role = roleOf(r, me), exact = role === 'owner' || (role === 'helper' && ['accepted', 'review'].includes(r.status));
    return {
      id: r.id, title: r.title, text: r.text, cat: r.cat, effort: r.effort, status: r.status, role,
      pos: exact ? [r.lng, r.lat] : [r.zlng, r.zlat], approx: !exact,
      owner: me ? card(r.owner) : null,
      helper: role === 'owner' || role === 'helper' ? r.helper && card(r.helper) : null,
      offers: role === 'owner' && r.status === 'open' ? one('SELECT count(*) n FROM offers WHERE quest = ?', r.id).n : 0,
      reviewed: r.status === 'done' && !!me && !!one('SELECT 1 FROM reviews WHERE quest = ? AND author = ?', r.id, me),
    };
  }
  function detail(r, me) {
    const v = view(r, me);
    if (v.role === 'owner' && r.status === 'open')
      v.offerList = all('SELECT user, text FROM offers WHERE quest = ? ORDER BY created', r.id).filter((o) => !blocked(me, o.user)).map((o) => ({ user: card(o.user), text: o.text }));
    if ((v.role === 'owner' || v.role === 'helper') && r.helper && r.status !== 'open') {
      const peer = v.role === 'owner' ? r.helper : r.owner;
      v.messages = all('SELECT author, text, created FROM messages WHERE quest = ? AND ((author = ? AND peer = ?) OR (author = ? AND peer = ?)) ORDER BY id DESC LIMIT 200', r.id, me, peer, peer, me)
        .reverse().map((m) => ({ mine: m.author === me, text: m.text, at: m.created }));
    }
    return v;
  }
  function find(id, me) {
    const r = one('SELECT * FROM quests WHERE id = ?', id);
    need(r, 404, 'Questa quest non esiste più.');
    const part = me && (r.owner === me || r.helper === me);
    need(part || (r.status === 'open' && !r.hidden && !(me && blocked(me, r.owner))), 404, 'Questa quest non è più disponibile.');
    return r;
  }
  const self = (u) => ({ ...card(u.id), points: u.points });

  /* ---- account ---- */
  const hash = async (pw, salt) => (await kdf(pw, salt, 64)).toString('hex');
  const samePw = async (u, pw) => timingSafeEqual(Buffer.from(await hash(pw, u?.salt ?? 'nessuno'), 'hex'), Buffer.from(u?.hash ?? '0'.repeat(128), 'hex')) && !!u;
  const cookie = (token, age) => `sid=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure ? '; Secure' : ''}`;
  function login(ctx, id) {
    const token = randomBytes(32).toString('base64url');
    run('INSERT INTO sessions VALUES (?, ?, ?)', sha(token), id, Date.now() + SESSION);
    ctx.res.setHeader('Set-Cookie', cookie(token, SESSION / 1000));
    return { user: self(one('SELECT * FROM users WHERE id = ?', id)) };
  }
  const password = (v) => { need(typeof v === 'string' && v.length <= 200, 400, 'Password non valida.'); return v; };

  // Scioglie la collaborazione e rimette la quest sulla mappa.
  const release = (id, user) => { run("UPDATE quests SET status = 'open', helper = NULL WHERE id = ?", id); run('DELETE FROM offers WHERE quest = ? AND user = ?', id, user); };

  const actions = {
    offer(r, me, b) {
      need(r.owner !== me, 400, 'Questa quest è tua.'); need(r.status === 'open', 409, 'Questa quest è già stata assegnata.');
      limit(`offer:${me}`, 30, 36e5);
      run('INSERT INTO offers VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET text = excluded.text', r.id, me, str(b.text, 300, 'Messaggio'), Date.now());
      changed(me, r.owner); notify(r.owner, `Qualcuno si propone per «${r.title}».`);
    },
    withdraw(r, me) { need(r.status === 'open', 409, 'Sei già stato scelto: puoi abbandonare la quest.'); run('DELETE FROM offers WHERE quest = ? AND user = ?', r.id, me); changed(me, r.owner); },
    choose(r, me, b) {
      need(r.owner === me, 403, 'Solo chi ha creato la quest può scegliere.'); need(r.status === 'open', 409, 'Hai già scelto un aiutante.');
      const user = str(b.user, 60, 'Giocatore', 1);
      need(one('SELECT 1 FROM offers WHERE quest = ? AND user = ?', r.id, user) && !blocked(me, user), 404, 'Questa persona non è più disponibile.');
      need(!one("SELECT 1 FROM quests WHERE helper = ? AND status IN ('accepted','review')", user), 409, 'Questa persona sta già svolgendo un’altra quest.');
      run("UPDATE quests SET status = 'accepted', helper = ? WHERE id = ?", user, r.id);
      changed(); notify(user, `Sei stato scelto per «${r.title}». Ora vedi il punto esatto.`);
    },
    drop(r, me) { need(r.helper === me && r.status === 'accepted', 409, 'Non puoi abbandonare questa quest.'); release(r.id, me); changed(); notify(r.owner, `L’aiutante ha lasciato «${r.title}». La quest è di nuovo sulla mappa.`); },
    dismiss(r, me) { need(r.owner === me && r.status === 'accepted', 409, 'Non puoi cambiare aiutante adesso.'); const h = r.helper; release(r.id, h); changed(); notify(h, `«${r.title}» non è più assegnata a te.`); },
    finish(r, me) { need(r.helper === me && r.status === 'accepted', 409, 'Questa quest non è in corso.'); run("UPDATE quests SET status = 'review' WHERE id = ?", r.id); changed(me, r.owner); notify(r.owner, `«${r.title}» è stata completata? Conferma per assegnare i punti.`); },
    reject(r, me) { need(r.owner === me && r.status === 'review', 409, 'Non c’è nulla da confermare.'); run("UPDATE quests SET status = 'accepted' WHERE id = ?", r.id); changed(me, r.helper); notify(r.helper, `«${r.title}» non risulta ancora finita. Scrivi a chi l’ha creata.`); },
    confirm(r, me) {
      need(r.owner === me && r.status === 'review', 409, 'Non c’è nulla da confermare.');
      const p = EFFORT[r.effort].points;
      tx(() => { run("UPDATE quests SET status = 'done' WHERE id = ?", r.id); run('UPDATE users SET points = points + ? WHERE id = ?', p, r.helper); });
      changed(me, r.helper); notify(r.helper, `«${r.title}» confermata: +${p} punti!`);
    },
    remove(r, me) {
      need(r.owner === me && r.status === 'open', 409, 'Puoi eliminare solo le tue quest non ancora assegnate.');
      run('DELETE FROM quests WHERE id = ?', r.id); changed(); return { ok: true };
    },
    message(r, me, b) {
      need(['accepted', 'review'].includes(r.status) && (r.owner === me || r.helper === me), 403, 'La conversazione è chiusa.');
      limit(`msg:${me}`, 60, 6e5);
      const peer = r.owner === me ? r.helper : r.owner;
      run('INSERT INTO messages (quest, author, peer, text, created) VALUES (?, ?, ?, ?, ?)', r.id, me, peer, str(b.text, 500, 'Messaggio', 1), Date.now());
      changed(me, peer); notify(peer, `Nuovo messaggio per «${r.title}».`);
    },
    review(r, me, b) {
      need(r.status === 'done' && r.helper && (r.owner === me || r.helper === me), 403, 'Non puoi recensire questa quest.');
      need(Number.isInteger(b.stars) && b.stars >= 1 && b.stars <= 5, 400, 'Scegli da 1 a 5 stelle.');
      need(!one('SELECT 1 FROM reviews WHERE quest = ? AND author = ?', r.id, me), 409, 'Hai già lasciato una recensione.');
      run('INSERT INTO reviews VALUES (?, ?, ?, ?, ?, ?)', r.id, me, r.owner === me ? r.helper : r.owner, b.stars, str(b.text, 300, 'Recensione'), Date.now());
      changed(r.owner, r.helper);
    },
    report(r, me, b) {
      need(r.owner !== me, 400, 'Questa quest è tua.'); limit(`report:${me}`, 10, DAY);
      if (!one('SELECT 1 FROM reports WHERE author = ? AND quest = ?', me, r.id))
        run('INSERT INTO reports (author, quest, reason, created) VALUES (?, ?, ?, ?)', me, r.id, str(b.reason, 300, 'Motivo', 1), Date.now());
      if (one('SELECT count(*) n FROM reports WHERE quest = ?', r.id).n >= 3) { run('UPDATE quests SET hidden = 1 WHERE id = ?', r.id); changed(); }
      return { ok: true };
    },
  };

  async function route(ctx) {
    const { method, path, params, body: b, user, ip } = ctx, me = user?.id, [a, id, action] = path;
    const logged = () => need(me, 401, 'Accedi per continuare.');

    if (method === 'GET') {
      if (a === 'health' && !id) { one('SELECT 1'); return { ok: true }; }
      if (a === 'me' && !id) return { user: user && self(user) };
      if (a === 'quests' && !id) {
        const box = (params.get('box') || '').split(',').map(Number);
        need(box.length === 4 && box.every(Number.isFinite), 400, 'Zona non valida.');
        const near = all(`SELECT * FROM quests WHERE status = 'open' AND hidden = 0 AND zlng BETWEEN ? AND ? AND zlat BETWEEN ? AND ? ORDER BY created DESC LIMIT 500`, box[0], box[2], box[1], box[3]).filter((r) => !me || (r.owner !== me && !blocked(me, r.owner)));
        const mine = me ? all("SELECT * FROM quests WHERE owner = ? OR helper = ? ORDER BY created DESC LIMIT 200", me, me) : [];
        const offered = me ? all("SELECT q.* FROM quests q JOIN offers o ON o.quest = q.id WHERE o.user = ? AND q.status = 'open' AND q.hidden = 0", me).filter((r) => !blocked(me, r.owner)) : [];
        return { user: user && self(user), quests: [...new Map([...mine, ...offered, ...near].map((r) => [r.id, r])).values()].map((r) => view(r, me)) };
      }
      if (a === 'quests' && !action) return detail(find(id, me), me);
      if (a === 'users' && id && !action) {
        logged(); const c = card(id); need(c, 404, 'Giocatore non trovato.');
        return { ...c, blocked: !!one('SELECT 1 FROM blocks WHERE user = ? AND target = ?', me, id),
          list: all('SELECT u.name, r.stars, r.text FROM reviews r JOIN users u ON u.id = r.author WHERE r.target = ? ORDER BY r.created DESC LIMIT 20', id) };
      }
      if (a === 'blocks' && !id) { logged(); return all('SELECT u.id, u.name FROM blocks b JOIN users u ON u.id = b.target WHERE b.user = ?', me); }
    }

    if (method === 'POST') {
      if (a === 'register') {
        limit(`reg:${ip}`, 10, 36e5);
        const name = str(b.name, 20, 'Nome', 3);
        need(/^[\p{L}\p{N}_.-]+$/u.test(name), 400, 'Nel nome usa solo lettere, numeri, punto, trattino o _.');
        need(password(b.password).length >= 10, 400, 'La password deve avere almeno 10 caratteri.');
        need(b.adult === true, 400, 'Per partecipare devi avere almeno 18 anni.');
        const salt = randomBytes(16).toString('hex'), h = await hash(b.password, salt), uid = randomUUID();
        need(run('INSERT INTO users (id, name, salt, hash, created) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING', uid, name, salt, h, Date.now()).changes, 409, 'Questo nome è già usato.');
        return login(ctx, uid);
      }
      if (a === 'login') {
        const name = str(b.name, 20, 'Nome', 1);
        limit(`login:${ip}`, 40, 9e5); limit(`login:${name.toLowerCase()}`, 10, 9e5);
        const u = one('SELECT * FROM users WHERE name = ?', name);
        need(await samePw(u, password(b.password)), 401, 'Nome o password non corretti.');
        need(!u.banned, 403, 'Questo account è sospeso.');
        return login(ctx, u.id);
      }
      logged();
      if (a === 'logout') { run('DELETE FROM sessions WHERE token = ?', ctx.token); drop(ctx.token); ctx.res.setHeader('Set-Cookie', cookie('', 0)); return { ok: true }; }
      if (a === 'delete-account') {
        limit(`del:${me}`, 5, 9e5);
        need(await samePw(user, password(b.password)), 403, 'Password non corretta.');
        tx(() => {
          for (const r of all("SELECT id FROM quests WHERE helper = ? AND status IN ('accepted','review')", me)) release(r.id, me);
          run('DELETE FROM reports WHERE target = ?', me); run('DELETE FROM users WHERE id = ?', me);
        });
        for (const c of [...clients]) if (c.user === me) c.res.end();
        ctx.res.setHeader('Set-Cookie', cookie('', 0)); changed(); return { ok: true };
      }
      if (a === 'quests' && !id) {
        limit(`new:${me}`, 20, DAY);
        const title = str(b.title, 60, 'Titolo', 1), text = str(b.text, 300, 'Dettagli');
        need(CATEGORY_IDS.includes(b.cat) && Object.hasOwn(EFFORT, b.effort), 400, 'Tipo o impegno non valido.');
        const p = b.pos; need(Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 84, 400, 'Punto non valido.');
        need(one("SELECT count(*) n FROM quests WHERE owner = ? AND status != 'done'", me).n < MAX_OPEN, 409, `Puoi avere al massimo ${MAX_OPEN} quest aperte.`);
        // Scostamento casuale deciso una volta sola: se cambiasse a ogni lettura, la media svelerebbe il punto.
        const z = offset(p, Math.sqrt(randomInt(1e6) / 1e6) * 250, randomInt(360)), nid = randomUUID();
        run('INSERT INTO quests (id, owner, title, text, cat, effort, lng, lat, zlng, zlat, created) VALUES (?,?,?,?,?,?,?,?,?,?,?)', nid, me, title, text, b.cat, b.effort, p[0], p[1], z[0], z[1], Date.now());
        changed(); return detail(find(nid, me), me);
      }
      if (a === 'quests' && Object.hasOwn(actions, action ?? '')) {
        const done = actions[action](find(id, me), me, b);
        if (done) return done;
        const r = one('SELECT * FROM quests WHERE id = ?', id);
        return detail(r, me);
      }
      if (a === 'users' && id && id !== me && one('SELECT 1 FROM users WHERE id = ?', id)) {
        if (action === 'block') {
          tx(() => {
            run('INSERT OR IGNORE INTO blocks VALUES (?, ?)', me, id);
            for (const r of all("SELECT id, helper FROM quests WHERE status IN ('accepted','review') AND ((owner = ? AND helper = ?) OR (owner = ? AND helper = ?))", me, id, id, me)) release(r.id, r.helper);
            run('DELETE FROM offers WHERE (user = ? AND quest IN (SELECT id FROM quests WHERE owner = ?)) OR (user = ? AND quest IN (SELECT id FROM quests WHERE owner = ?))', me, id, id, me);
          });
          changed(); return { ok: true };
        }
        if (action === 'unblock') { run('DELETE FROM blocks WHERE user = ? AND target = ?', me, id); changed(me, id); return { ok: true }; }
        if (action === 'report') {
          limit(`report:${me}`, 10, DAY);
          if (!one('SELECT 1 FROM reports WHERE author = ? AND target = ?', me, id)) run('INSERT INTO reports (author, target, reason, created) VALUES (?, ?, ?, ?)', me, id, str(b.reason, 300, 'Motivo', 1), Date.now());
          return { ok: true };
        }
      }
    }
    throw new Fail(404, 'Non trovato.');
  }
  const drop = (token) => { for (const c of [...clients]) if (c.token === token) c.res.end(); };

  async function readBody(req) {
    need((req.headers['content-type'] || '').startsWith('application/json'), 415, 'Formato non valido.');
    const parts = []; let n = 0;
    for await (const c of req) { n += c.length; need(n <= 10000, 413, 'Richiesta troppo grande.'); parts.push(c); }
    try { const v = JSON.parse(Buffer.concat(parts).toString() || '{}'); need(v && typeof v === 'object' && !Array.isArray(v), 400, 'Dati non validi.'); return v; }
    catch { throw new Fail(400, 'Dati non validi.'); }
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'http://x');
    const reply = (code, data) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(data)); };
    try {
      if (req.method === 'POST' && req.headers.origin) {
        let host = null; try { host = new URL(req.headers.origin).host; } catch { /* origine non valida */ }
        need(host && (host === req.headers.host || (trustProxy && host === req.headers['x-forwarded-host'])), 403, 'Origine non consentita.');
      }
      const raw = /(?:^|;\s*)sid=([\w-]+)/.exec(req.headers.cookie || '')?.[1], token = raw && sha(raw);
      const user = token ? one('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user WHERE s.token = ? AND s.expires > ? AND u.banned = 0', token, Date.now()) ?? null : null;
      const path = url.pathname.replace(/^\/api\//, '').split('/').filter(Boolean);
      if (req.method === 'GET' && path[0] === 'events') {
        need(clients.size < 2000, 503, 'Server pieno.');
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
        res.write(':\n\n');
        const c = { res, user: user?.id, token }; clients.add(c); res.on('close', () => clients.delete(c));
        return;
      }
      const ip = (trustProxy && (req.headers['x-real-ip'] || req.headers['x-forwarded-for']?.split(',').at(-1).trim())) || req.socket.remoteAddress;
      const body = req.method === 'POST' ? await readBody(req) : {};
      reply(200, await route({ method: req.method, path, params: url.searchParams, body, user, token, ip, res }));
    } catch (e) {
      if (!(e instanceof Fail)) console.error(e);
      if (!res.headersSent) reply(e instanceof Fail ? e.code : 500, { error: e instanceof Fail ? e.message : 'Qualcosa è andato storto. Riprova.' });
    }
  }
  const close = () => { clearInterval(ping); clearInterval(sweep); for (const c of clients) c.res.end(); db.close(); };
  return { handle, close, db };
}
