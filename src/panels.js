import { Marker } from 'maplibre-gl';
import { X, MapPin, Star, UserRound, Send } from 'lucide';
import { $, h, icon, metres, toast, guard } from './ui.js';
import { CATEGORIES, EFFORT, ZONE_M, api, distance, needsMe } from './quests.js';

export const badge = (cat) => h('span', { class: 'badge', style: `--c:${CATEGORIES[cat].color}` }, icon(CATEGORIES[cat].icon));
const STATUS = { open: 'Sulla mappa', accepted: 'In corso', review: 'Da confermare', done: 'Completata' };

// Pannello laterale. `game` offre: map, quests, pos(), focus(lngLat), goPlayer(), resetFog()
export function createPanels(game) {
  const { map, quests } = game, panel = $('panel');
  let view = null, draft = null, afterLogin = null;

  function open(name, title, ...kids) {
    const same = view?.name === name.name && view?.id === name.id, keep = {}, focus = same && panel.contains(document.activeElement) ? document.activeElement.name : null, top = panel.scrollTop;
    if (same) for (const f of panel.querySelectorAll('[name]:not([type=radio],[type=checkbox])')) keep[f.name] = f.value;
    const details = same && panel.querySelector('details')?.open, wasHidden = panel.hidden;
    view = name;
    panel.replaceChildren(h('header', {}, h('h2', { tabindex: -1 }, title), h('button', { class: 'close', 'aria-label': 'Chiudi', onclick: close }, icon(X))), ...kids.flat().filter(Boolean));
    panel.hidden = false; document.body.classList.add('panel-open');
    for (const f of panel.querySelectorAll('[name]')) if (keep[f.name]) f.value = keep[f.name];
    if (focus) panel.querySelector(`[name="${focus}"]`)?.focus();
    if (details) panel.querySelector('details')?.setAttribute('open', '');
    panel.scrollTop = same ? top : 0;
    const log = panel.querySelector('.chat'); if (log) log.scrollTop = log.scrollHeight;
    if (wasHidden) map.easeTo({ padding: padding() });
  }
  function padding() {
    const on = !panel.hidden, phone = innerWidth <= 700;
    return { top: 0, left: 0, right: on && !phone ? panel.offsetWidth : 0, bottom: on && phone ? panel.offsetHeight : 0 };
  }
  function close() {
    endDraft(); afterLogin = null; view = null;
    if (panel.hidden) return;
    panel.hidden = true; document.body.classList.remove('panel-open');
    map.easeTo({ padding: padding() });
  }
  const endDraft = () => { draft?.remove(); draft = null; };

  /* ---- elenco ---- */
  function list() {
    endDraft();
    const pos = game.pos(), row = (q) => h('li', {}, h('button', { onclick: () => quest(q.id, true) }, badge(q.cat),
      h('span', { class: 'grow' }, h('b', {}, q.title), h('small', {}, q.role ? hint(q) : `${q.approx ? 'circa ' : ''}${metres(distance(pos, q.pos))}${q.owner ? ` · ${q.owner.name}` : ''}`)),
      needsMe(q) ? h('i', { class: 'dot', title: 'Richiede la tua attenzione' }) : h('strong', {}, `+${EFFORT[q.effort].points}`)));
    const mine = quests.mine.sort((a, b) => needsMe(b) - needsMe(a) || (a.status === 'done') - (b.status === 'done'));
    const near = quests.list.filter((q) => !q.role).sort((a, b) => distance(pos, a.pos) - distance(pos, b.pos));
    open({ name: 'list' }, 'Side quest',
      mine.length > 0 && [h('h3', {}, 'Le tue'), h('ul', { class: 'list' }, mine.map(row))],
      h('h3', {}, 'In questa zona'),
      near.length ? h('ul', { class: 'list' }, near.map(row)) : h('p', { class: 'note' }, 'Nessuna quest di altri giocatori qui. Sposta la mappa o creane una tu.'));
  }
  function hint(q) {
    if (q.role === 'offered') return 'Ti sei proposto';
    if (q.role === 'owner' && q.status === 'open') return q.offers ? `${q.offers} ${q.offers === 1 ? 'candidatura' : 'candidature'}` : 'In attesa di candidature';
    if (q.status === 'done' && !q.reviewed && q.helper) return 'Lascia una recensione';
    if (q.status === 'review') return q.role === 'owner' ? 'Conferma il completamento' : 'In attesa di conferma';
    return STATUS[q.status];
  }

  /* ---- quest ---- */
  const person = (u, label) => h('button', { class: 'person', onclick: () => player(u.id) }, h('span', { class: 'face' }, icon(UserRound)), h('span', { class: 'grow' }, h('b', {}, u.name), h('small', {}, label ? `${label} · ` : '', `livello ${u.level} · ${rating(u)}`)));
  const rating = (u) => (u.reviews ? `${u.stars.toLocaleString('it')} stelle (${u.reviews})` : 'nessuna recensione');

  async function quest(id, fly) {
    endDraft();
    const wanted = { name: 'quest', id };
    if (view?.id !== id) view = wanted;
    let q;
    try { q = await api(`quests/${id}`); } catch (e) { if (view?.id === id) { close(); toast(e.message); } return; }
    if (view?.id !== id || view.name !== 'quest') return; // l'utente ha già aperto altro
    const e = EFFORT[q.effort], peer = q.role === 'owner' ? q.helper : q.owner;
    const run = (action, msg, body) => guard(async () => { await quests.act(id, action, body?.()); if (msg) toast(msg); });
    const btn = (label, kind, fn) => h('button', { class: `btn ${kind}`, onclick: fn }, label);
    const parts = [];

    if (q.status === 'open') {
      if (q.role === 'owner') {
        parts.push(h('h3', {}, q.offerList.length ? 'Chi si propone' : 'In attesa di candidature'));
        parts.push(q.offerList.map((o) => h('div', { class: 'offer' }, person(o.user), o.text && h('p', {}, o.text), btn('Scegli', 'main', run('choose', `Hai scelto ${o.user.name}. Ora può vedere il punto esatto.`, () => ({ user: o.user.id }))))));
        parts.push(btn('Elimina quest', 'dark', guard(async () => { if (!confirm('Eliminare questa quest?')) return; await quests.act(id, 'remove'); close(); })));
      } else if (q.role === 'offered') parts.push(h('p', { class: 'note' }, `Ti sei proposto. Se ${q.owner.name} ti sceglie vedrai il punto esatto.`), btn('Ritira candidatura', 'dark', run('withdraw', 'Candidatura ritirata.')));
      else if (!quests.user) parts.push(btn('Accedi per proporti', 'main', () => { account(); afterLogin = () => quest(id); }));
      else parts.push(h('form', { onsubmit: guard(async (ev) => { await quests.act(id, 'offer', { text: new FormData(ev.target).get('offer') }); toast('Candidatura inviata.'); }) },
        h('label', { class: 'field' }, 'Presentati (facoltativo)', h('textarea', { name: 'offer', rows: 2, maxlength: 300, placeholder: 'Quando sei libero, se l’hai già fatto' })), h('button', { class: 'btn main' }, 'Mi propongo')));
    }
    if (q.status === 'accepted' && q.role === 'helper') parts.push(h('p', { class: 'note' }, 'Raggiungi il punto sulla mappa: lì comparirà «Ho finito».'));
    if (q.status === 'review') parts.push(q.role === 'owner'
      ? h('div', { class: 'offer' }, h('p', {}, `${peer.name} dice di aver finito. È tutto a posto?`), btn(`Conferma e assegna ${e.points} punti`, 'main', run('confirm', 'Quest completata!')), btn('Non ancora', 'dark', run('reject')))
      : h('p', { class: 'note' }, `In attesa della conferma di ${peer.name}.`));
    if (q.messages && (q.status !== 'done' || q.messages.length)) parts.push(h('h3', {}, 'Messaggi'),
      h('div', { class: 'chat', tabindex: 0, 'aria-label': 'Conversazione' }, q.messages.length ? q.messages.map((m) => h('p', { class: m.mine ? 'me-msg' : '' }, m.text, h('small', {}, new Date(m.at).toLocaleTimeString('it', { hour: '2-digit', minute: '2-digit' })))) : h('small', {}, 'Mettetevi d’accordo su orario e dettagli.')),
      q.status !== 'done' && h('form', { class: 'send', onsubmit: guard(async (ev) => {
        const f = ev.target.elements.message, text = f.value.trim(); if (!text) return;
        f.value = ''; try { await quests.act(id, 'message', { text }); } catch (err) { f.value = text; throw err; }
      }) }, h('input', { name: 'message', maxlength: 500, 'aria-label': 'Messaggio', placeholder: 'Scrivi un messaggio', autocomplete: 'off' }), h('button', { class: 'btn main', 'aria-label': 'Invia' }, icon(Send))));
    if (q.status === 'accepted') parts.push(q.role === 'owner'
      ? btn('Cambia aiutante', 'dark', guard(async () => { if (confirm(`Togliere la quest a ${peer.name}?`)) await quests.act(id, 'dismiss'); }))
      : btn('Abbandona', 'dark', guard(async () => { if (!confirm('Abbandonare questa quest?')) return; await quests.act(id, 'drop'); close(); })));
    if (q.status === 'done' && peer) parts.push(q.reviewed ? h('p', { class: 'note' }, 'Hai lasciato la tua recensione.') : reviewForm(id, peer));

    open(wanted, q.title,
      h('div', { class: 'meta' }, badge(q.cat), h('span', { class: 'grow' }, h('b', {}, CATEGORIES[q.cat].label), h('small', {}, STATUS[q.status])), h('strong', { class: 'reward' }, `+${e.points}`, h('small', {}, ' punti'))),
      q.text && h('p', { class: 'text' }, q.text),
      h('p', { class: 'facts' }, icon(MapPin, 16), `${q.approx ? 'zona a circa' : 'a'} ${metres(distance(game.pos(), q.pos))} · ${e.label}, ${e.hint}`),
      q.role !== 'owner' && q.approx && q.status === 'open' && h('p', { class: 'note' }, 'Il punto esatto lo vede solo chi viene scelto.'),
      peer && person(peer, q.role === 'owner' ? 'Aiutante' : 'Chiede aiuto'), ...parts,
      quests.user && q.role !== 'owner' && q.status !== 'done' && report('Segnala quest', `quests/${id}/report`));
    if (fly) game.focus(q.pos, padding(), q.approx ? 15 : 16);
  }

  const report = (label, path) => h('details', {}, h('summary', {}, label), h('form', { onsubmit: guard(async (e) => { await api(path, { reason: new FormData(e.target).get('reason') }); toast('Segnalazione inviata. Grazie.'); e.target.parentElement.remove(); }) },
    h('label', { class: 'field' }, 'Cosa non va?', h('textarea', { name: 'reason', required: true, rows: 2, maxlength: 300 })), h('button', { class: 'btn dark' }, 'Invia segnalazione')));

  const reviewForm = (id, peer) => h('form', { onsubmit: guard(async (e) => { const f = new FormData(e.target); await quests.act(id, 'review', { stars: Number(f.get('stars')), text: f.get('review') }); toast('Recensione salvata.'); }) },
    h('fieldset', {}, h('legend', {}, `Com’è andata con ${peer.name}?`), h('div', { class: 'chips stars' }, [1, 2, 3, 4, 5].map((n) => h('label', {}, h('input', { type: 'radio', name: 'stars', value: n, required: true }), h('span', { 'aria-label': `${n} stelle` }, n, icon(Star, 16)))))),
    h('label', { class: 'field' }, 'Commento (facoltativo)', h('textarea', { name: 'review', rows: 2, maxlength: 300 })), h('button', { class: 'btn main' }, 'Invia recensione'));

  /* ---- crea ---- */
  function create() {
    if (!quests.user) { account(); afterLogin = create; return; }
    endDraft();
    const pin = h('div', { class: 'pin draft' }, h('span', { class: 'badge', style: '--c:#e5484d' }, icon(MapPin)));
    draft = new Marker({ element: pin, anchor: 'bottom', draggable: true }).setLngLat(map.getCenter()).addTo(map);
    const pick = (name, items, first) => h('div', { class: `chips ${name}` }, Object.entries(items).map(([k, v]) =>
      h('label', {}, h('input', { type: 'radio', name, value: k, checked: k === first }), h('span', {}, v.icon && icon(v.icon, 18), v.label, v.points && h('small', {}, `+${v.points}`)))));
    open({ name: 'create' }, 'Nuova side quest',
      h('form', { onsubmit: guard(async (e) => {
        const f = new FormData(e.target), p = draft.getLngLat().wrap();
        const q = await api('quests', { title: f.get('title'), text: f.get('text'), cat: f.get('cat'), effort: f.get('effort'), pos: [p.lng, p.lat] });
        await quests.refresh(); toast('Quest pubblicata sulla mappa.'); quest(q.id);
      }) },
      h('p', { class: 'note' }, `Tocca la mappa o trascina il segnaposto. Gli altri vedono solo una zona di ${ZONE_M} m: il punto esatto lo vede chi scegli tu.`),
      h('label', { class: 'field' }, 'Di cosa hai bisogno?', h('input', { name: 'title', required: true, maxlength: 60, placeholder: 'Aiuto taglio erba', autocomplete: 'off' })),
      h('label', { class: 'field' }, 'Dettagli', h('textarea', { name: 'text', rows: 3, maxlength: 300, placeholder: 'Cosa serve e quando' })),
      h('p', { class: 'note' }, 'Titolo e dettagli sono pubblici: non scrivere indirizzo o telefono.'),
      h('fieldset', {}, h('legend', {}, 'Tipo'), pick('cat', CATEGORIES, 'giardino')),
      h('fieldset', {}, h('legend', {}, 'Impegno'), pick('effort', EFFORT, 'media')),
      h('button', { class: 'btn main', type: 'submit' }, 'Pubblica quest')));
  }

  /* ---- giocatori e account ---- */
  async function player(id) {
    endDraft(); view = { name: 'player', id };
    let u; try { u = await api(`users/${id}`); } catch (e) { return toast(e.message); }
    if (view?.name !== 'player' || view.id !== id) return;
    const me = id === quests.user?.id;
    open(view, u.name, h('p', {}, `Livello ${u.level} · ${u.done} ${u.done === 1 ? 'quest svolta' : 'quest svolte'} · ${rating(u)}`), reviews(u.list),
      !me && h('button', { class: 'btn dark', onclick: guard(async () => {
        if (!u.blocked && !confirm(`Bloccare ${u.name}? Non vedrete più le rispettive quest e un’eventuale quest in corso tra voi si interrompe.`)) return;
        await api(`users/${id}/${u.blocked ? 'unblock' : 'block'}`, {}); await quests.refresh(); player(id);
      }) }, u.blocked ? 'Sblocca giocatore' : 'Blocca giocatore'),
      !me && report('Segnala giocatore', `users/${id}/report`));
  }
  const reviews = (l) => l.length > 0 && [h('h3', {}, 'Recensioni'), h('ul', { class: 'reviews' }, l.map((r) => h('li', {}, h('b', {}, `${r.stars}/5`), ` ${r.text || 'Senza commento'} `, h('small', {}, r.name))))];

  async function account(mode = 'login') {
    endDraft();
    if (!quests.user) {
      const reg = mode === 'register';
      return open({ name: 'account', id: mode }, reg ? 'Crea account' : 'Accedi',
        h('form', { onsubmit: guard(async (e) => {
          const f = new FormData(e.target), next = afterLogin;
          await quests.session(mode, { name: f.get('name'), password: f.get('password'), adult: f.get('adult') === 'on' });
          afterLogin = null; toast(`Ciao ${quests.user?.name ?? ''}!`); next ? next() : close();
        }) },
        h('label', { class: 'field' }, 'Nome giocatore', h('input', { name: 'name', required: true, minlength: reg && 3, maxlength: 20, autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false' })),
        h('label', { class: 'field' }, reg ? 'Password (almeno 10 caratteri)' : 'Password', h('input', { name: 'password', type: 'password', required: true, minlength: reg && 10, maxlength: 200, autocomplete: reg ? 'new-password' : 'current-password' })),
        reg && h('p', { class: 'note' }, 'Usa un nome di fantasia: gli altri lo vedono. Conserva la password, per ora non si può recuperare.'),
        reg && h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'adult', required: true }), 'Ho almeno 18 anni'),
        h('button', { class: 'btn main' }, reg ? 'Crea account' : 'Accedi')),
        h('button', { class: 'btn dark', onclick: () => { const n = afterLogin; account(reg ? 'login' : 'register'); afterLogin = n; } }, reg ? 'Ho già un account' : 'Crea un account'),
        h('footer', {}, fogReset()));
    }
    const wanted = view = { name: 'account', id: 'me' };
    let u, blocks; try { [u, blocks] = await Promise.all([api(`users/${quests.user.id}`), api('blocks')]); } catch (e) { return toast(e.message); }
    if (view !== wanted) return;
    open(wanted, u.name, h('p', {}, `${quests.user.points} punti · livello ${u.level} · ${u.done} ${u.done === 1 ? 'quest svolta' : 'quest svolte'}`), h('p', { class: 'note' }, rating(u)), reviews(u.list),
      blocks.length > 0 && [h('h3', {}, 'Giocatori bloccati'), h('ul', { class: 'reviews' }, blocks.map((b) => h('li', {}, h('button', { class: 'link', onclick: () => player(b.id) }, b.name))))],
      h('button', { class: 'btn dark', onclick: guard(async () => { await quests.session('logout', {}); close(); toast('Sei uscito.'); }) }, 'Esci'),
      h('details', {}, h('summary', {}, 'Elimina account'), h('form', { onsubmit: guard(async (e) => { await quests.session('delete-account', { password: new FormData(e.target).get('password') }); close(); toast('Account eliminato.'); }) },
        h('p', { class: 'note' }, 'Cancella per sempre punti, quest, messaggi e recensioni.'),
        h('label', { class: 'field' }, 'Password', h('input', { name: 'password', type: 'password', required: true, autocomplete: 'current-password' })), h('button', { class: 'btn dark' }, 'Elimina per sempre'))),
      h('footer', {}, fogReset()));
  }
  const fogReset = () => h('button', { class: 'link', onclick: () => { if (confirm('Coprire di nuovo tutta la mappa? Le zone esplorate su questo dispositivo andranno perse.')) game.resetFog(); } }, 'Azzera zone esplorate');

  return {
    open: { list, create, account, quest }, close, padding,
    place: (p) => { if (!draft) return false; draft.setLngLat(p); return true; },
    refresh() {
      if (view?.name === 'list') list();
      else if (view?.name === 'quest') quest(view.id);
    },
  };
}
