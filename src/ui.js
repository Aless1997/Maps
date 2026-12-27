import { createElement } from 'lucide';
export const $ = (id) => document.getElementById(id);

// Crea elementi senza innerHTML: i testi delle quest arrivano da altre persone.
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') el.style.cssText = v;
    else if (v === true) el.setAttribute(k, '');
    else if (v !== false && v != null) el.setAttribute(k, v);
  }
  el.append(...kids.flat(2).filter((x) => x != null && x !== false && x !== ''));
  return el;
}
export const icon = (i, size = 20) => createElement(i, { width: size, height: size, 'aria-hidden': 'true' });
export const metres = (m) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toLocaleString('it', { maximumFractionDigits: 1 })} km`);

let timer;
export function toast(text) {
  $('toast').textContent = text; $('toast').classList.add('show');
  clearTimeout(timer); timer = setTimeout(() => $('toast').classList.remove('show'), 4500);
}
// Esegue un'azione mostrando l'errore e impedendo i doppi clic.
export const guard = (fn) => async (e) => {
  e.preventDefault?.();
  const b = e.submitter || e.currentTarget;
  if (b.disabled) return;
  b.disabled = true;
  try { await fn(e); } catch (err) { toast(err.message); } finally { b.disabled = false; }
};
