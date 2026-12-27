import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createApi } from './api.js';
import { distance, ZONE_M } from '../shared/rules.js';

const POS = [12.4795, 41.9125], BOX = 'quests?box=12,41,13,42', PW = 'password-di-prova';
let api, server, base;
before(async () => { api = createApi({ file: ':memory:' }); server = createServer(api.handle); await new Promise((r) => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${server.address().port}/api/`; });
after(() => { api.close(); server.closeAllConnections(); server.close(); });

let n = 0;
function client() {
  let cookie = '';
  const call = async (path, body, headers = {}) => {
    const r = await fetch(base + path, { method: body ? 'POST' : 'GET', headers: { cookie, ...(body && { 'content-type': 'application/json' }), ...headers }, body: body && JSON.stringify(body) });
    if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0];
    return { status: r.status, data: await r.json() };
  };
  return call;
}
async function player() {
  if (n >= 4) return direct(); // il limite di registrazioni per indirizzo vale anche qui
  const c = client(), r = await c('register', { name: `gioca${++n}`, password: PW, adult: true }); assert.equal(r.status, 200); c.id = r.data.user.id; c.nick = r.data.user.name; return c; }
const quest = async (c, extra = {}) => (await c('quests', { title: 'Taglio erba', text: '', cat: 'giardino', effort: 'media', pos: POS, ...extra })).data;
async function assigned() { const o = await player(), h = await player(), q = await quest(o); await h(`quests/${q.id}/offer`, { text: 'ci sono' }); assert.equal((await o(`quests/${q.id}/choose`, { user: h.id })).status, 200); return { o, h, q }; }

test('giro completo: candidatura, scelta, messaggi, conferma, punti, recensione', async () => {
  const { o, h, q } = await assigned();
  await h(`quests/${q.id}/message`, { text: 'Arrivo alle 5' });
  assert.equal((await o(`quests/${q.id}`)).data.messages[0].text, 'Arrivo alle 5');
  assert.equal((await o(`quests/${q.id}/confirm`, {})).status, 409);
  assert.equal((await h(`quests/${q.id}/confirm`, {})).status, 409);
  await h(`quests/${q.id}/finish`, {});
  assert.equal((await h(`quests/${q.id}/confirm`, {})).status, 409);
  assert.equal((await o(`quests/${q.id}/confirm`, {})).status, 200);
  assert.equal((await o(`quests/${q.id}/confirm`, {})).status, 409);
  assert.equal((await h('me')).data.user.points, 100);
  assert.equal((await o(`quests/${q.id}/review`, { stars: 5, text: 'Ottimo' })).status, 200);
  assert.equal((await o(`quests/${q.id}/review`, { stars: 1 })).status, 409);
  assert.equal((await o(`users/${h.id}`)).data.stars, 5);
  assert.equal((await h(`quests/${q.id}`)).data.approx, true, 'a quest finita il punto esatto torna nascosto');
});

test('il punto esatto non esce per ospiti, candidati ed estranei', async () => {
  const o = await player(), h = await player(), x = await player(), guest = client(), q = await quest(o);
  await h(`quests/${q.id}/offer`, {});
  for (const c of [h, x, guest]) for (const v of [(await c(`quests/${q.id}`)).data, (await c(BOX)).data.quests.find((e) => e.id === q.id)]) {
    assert.equal(v.approx, true); assert.notDeepEqual(v.pos, POS); assert.ok(distance(v.pos, POS) < ZONE_M);
    assert.ok(!JSON.stringify(v).includes(String(POS[0]))); assert.equal(v.offerList, undefined);
  }
  assert.equal((await guest(`quests/${q.id}`)).data.owner, null);
  assert.deepEqual((await x(`quests/${q.id}`)).data.pos, (await x(`quests/${q.id}`)).data.pos);
  await o(`quests/${q.id}/choose`, { user: h.id });
  assert.deepEqual((await h(`quests/${q.id}`)).data.pos, POS);
  assert.equal((await x(`quests/${q.id}`)).status, 404);
  assert.equal((await x(`quests/${q.id}/message`, { text: 'ciao' })).status, 404);
  await o(`quests/${q.id}/dismiss`, {});
  assert.equal((await h(`quests/${q.id}`)).data.approx, true);
});

test('permessi e stati non validi', async () => {
  const o = await player(), h = await player(), x = await player(), q = await quest(o);
  assert.equal((await o(`quests/${q.id}/offer`, {})).status, 400);
  await h(`quests/${q.id}/offer`, {});
  assert.equal((await x(`quests/${q.id}/choose`, { user: h.id })).status, 403);
  assert.equal((await o(`quests/${q.id}/choose`, { user: x.id })).status, 404);
  assert.equal((await x(`quests/${q.id}/remove`, {})).status, 409);
  assert.equal((await x(`quests/${q.id}/constructor`, {})).status, 404);
  assert.equal((await client()('quests', { title: 'x' })).status, 401);
  for (const bad of [{ pos: ['a', 1] }, { cat: 'boh' }, { effort: 'toString' }, { title: ' ' }, { title: 'x'.repeat(61) }])
    assert.equal((await o('quests', { title: 'a', text: '', cat: 'spesa', effort: 'media', pos: POS, ...bad })).status, 400);
});

test('una sola quest attiva per aiutante e massimo cinque aperte', async () => {
  const { h } = await assigned(), o = await player(), q = await quest(o);
  await h(`quests/${q.id}/offer`, {});
  assert.equal((await o(`quests/${q.id}/choose`, { user: h.id })).status, 409);
  for (let i = 0; i < 4; i++) await quest(o);
  assert.equal((await o('quests', { title: 'sei', text: '', cat: 'spesa', effort: 'media', pos: POS })).status, 409);
});

test('blocco: nasconde le quest e scioglie quella in corso', async () => {
  const { o, h, q } = await assigned();
  await o(`users/${h.id}/block`, {});
  assert.equal((await o(`quests/${q.id}`)).data.status, 'open');
  assert.equal((await h(`quests/${q.id}`)).status, 404);
  assert.ok(!(await h(BOX)).data.quests.some((e) => e.id === q.id));
  assert.equal((await h(`quests/${q.id}/offer`, {})).status, 404);
});

test('tre segnalazioni nascondono la quest', async () => {
  const o = await player(), q = await quest(o);
  for (let i = 0; i < 3; i++) { const p = await direct(); await p(`quests/${q.id}/report`, { reason: 'spam' }); }
  assert.equal((await client()(`quests/${q.id}`)).status, 404);
  assert.equal((await o(`quests/${q.id}`)).status, 200);
});
async function direct() {
  const { randomUUID, createHash } = await import('node:crypto'), id = randomUUID(), tok = randomUUID();
  api.db.prepare('INSERT INTO users (id, name, salt, hash, created) VALUES (?, ?, ?, ?, 0)').run(id, id.slice(0, 18), 'x', '00');
  api.db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(createHash('sha256').update(tok).digest('hex'), id, Date.now() + 1e6);
  const c = client(); return Object.assign((p, b) => c(p, b, { cookie: `sid=${tok}` }), { id });
}

test('accesso: password, uscita, origine esterna, eliminazione account', async () => {
  const u = await direct(), c = client();
  assert.equal((await c('login', { name: 'nessuno', password: PW })).status, 401);
  assert.equal((await c('login', { name: 'gioca1', password: 'sbagliata-davvero' })).status, 401);
  assert.equal((await c('login', { name: 'GIOCA1', password: PW })).status, 200);
  assert.equal((await c('logout', {}, { origin: 'https://altro.example' })).status, 403);
  assert.equal((await c('delete-account', { password: 'no' })).status, 403);
  assert.equal((await c('delete-account', { password: PW })).status, 200);
  assert.equal((await c('me')).data.user, null);
  assert.equal((await client()('login', { name: 'gioca1', password: PW })).status, 401);
  assert.equal((await u('logout', {})).status, 200);
  assert.equal((await u('me')).data.user, null);
});
