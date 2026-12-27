// Regole condivise da server e interfaccia.
export const CATEGORY_IDS = ['giardino', 'spesa', 'animali', 'trasporto', 'riparazioni', 'compagnia'];
// Punti fissi per impegno: chi crea la quest non può gonfiarli a piacere.
export const EFFORT = {
  veloce: { label: 'Veloce', hint: 'meno di 30 min', points: 50 },
  media: { label: 'Media', hint: 'circa un’ora', points: 100 },
  lunga: { label: 'Lunga', hint: 'mezza giornata', points: 200 },
};
export const LEVEL_POINTS = 300;
export const levelOf = (points) => Math.floor(points / LEVEL_POINTS) + 1;
export const ZONE_M = 300; // raggio della zona mostrata a chi non è stato scelto
export const MAX_OPEN = 5;

export const offset = ([lng, lat], m, deg) => {
  const a = deg * Math.PI / 180;
  return [lng + m * Math.sin(a) / (111320 * Math.cos(lat * Math.PI / 180)), lat + m * Math.cos(a) / 111320];
};
export function distance(a, b) {
  const r = Math.PI / 180, s = Math.sin((b[1] - a[1]) * r / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin((b[0] - a[0]) * r / 2) ** 2;
  return 12742017 * Math.asin(Math.sqrt(s));
}
