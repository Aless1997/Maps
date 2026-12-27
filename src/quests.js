import { Sprout, ShoppingBasket, PawPrint, Package, Wrench, HeartHandshake } from 'lucide';
export { EFFORT, LEVEL_POINTS, ZONE_M, levelOf, distance, offset } from '../shared/rules.js';

export const CATEGORIES = {
  giardino: { label: 'Giardino', icon: Sprout, color: '#2f8f4e' },
  spesa: { label: 'Spesa', icon: ShoppingBasket, color: '#d9622b' },
  animali: { label: 'Animali', icon: PawPrint, color: '#a0522d' },
  trasporto: { label: 'Trasporto', icon: Package, color: '#3f6fb5' },
  riparazioni: { label: 'Riparazioni', icon: Wrench, color: '#5b6470' },
  compagnia: { label: 'Compagnia', icon: HeartHandshake, color: '#c23b63' },
};
export const ARRIVE_M = 50;

export async function api(path, body) {
  let r;
  try {
    r = await fetch(`/api/${path}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  } catch { throw new Error('Server non raggiungibile. Controlla la connessione.'); }
  const data = await r.json().catch(() => ({ error: 'Il server non ha risposto correttamente.' }));
  if (!r.ok) throw Object.assign(new Error(data.error), { status: r.status });
  return data;
}

// Copia locale di ciò che il server mostra a questo giocatore, tenuta aggiornata in tempo reale.
export class Quests extends EventTarget {
  user = null; list = []; #box = null; #turn = 0; #events = null; #timer;
  get active() { return this.list.find((q) => q.role === 'helper' && ['accepted', 'review'].includes(q.status)); }
  get mine() { return this.list.filter((q) => q.role); }
  get todo() { return this.list.filter(needsMe).length; }
  get(id) { return this.list.find((q) => q.id === id); }

  // Area visibile arrotondata: si ricarica solo quando si cambia zona.
  look(bounds) {
    const s = 0.05, box = [Math.floor(bounds.getWest() / s) * s, Math.floor(bounds.getSouth() / s) * s, Math.ceil(bounds.getEast() / s) * s, Math.ceil(bounds.getNorth() / s) * s].map((v) => v.toFixed(2)).join();
    if (box !== this.#box) { this.#box = box; this.refresh(); }
  }
  async refresh() {
    if (!this.#box) return;
    const turn = ++this.#turn;
    try {
      const d = await api(`quests?box=${this.#box}`);
      if (turn !== this.#turn) return; // nel frattempo è partita una richiesta più recente
      this.user = d.user; this.list = d.quests;
      this.dispatchEvent(new Event('change'));
    } catch (e) { this.dispatchEvent(new CustomEvent('notice', { detail: e.message })); }
  }
  // Da richiamare anche dopo accesso e uscita: il server lega il canale alla sessione.
  connect() {
    this.#events?.close();
    const ev = this.#events = new EventSource('/api/events');
    let opened = false;
    ev.onopen = () => { if (opened) this.refresh(); opened = true; };
    ev.onmessage = (m) => {
      const d = JSON.parse(m.data);
      if (d.type === 'notice') this.dispatchEvent(new CustomEvent('notice', { detail: d.text }));
      else { clearTimeout(this.#timer); this.#timer = setTimeout(() => this.refresh(), 120); }
    };
  }
  async session(path, body) { await api(path, body); this.connect(); await this.refresh(); }
  async act(id, action, body = {}) { const d = await api(`quests/${id}/${action}`, body); await this.refresh(); return d; }
}
export const needsMe = (q) => (q.role === 'owner' && (q.offers > 0 || q.status === 'review')) || (q.status === 'done' && !!q.role && !q.reviewed && !!q.helper);
