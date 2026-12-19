// Dates : toujours stockées en texte « aaaa-mm-jj » (sans heure ni fuseau horaire).

const RE_ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
const RE_FR = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/;

/** Vrai si le texte est une date « aaaa-mm-jj » qui existe au calendrier. */
export function estDateIso(texte) {
  if (typeof texte !== 'string') return false;
  const m = texte.match(RE_ISO);
  if (!m) return false;
  return dateExiste(Number(m[1]), Number(m[2]), Number(m[3]));
}

function dateExiste(a, m, j) {
  if (a < 1900 || a > 2999 || m < 1 || m > 12 || j < 1) return false;
  return j <= joursDansMois(a, m);
}

export function joursDansMois(a, m) {
  return new Date(Date.UTC(a, m, 0)).getUTCDate();
}

function deux(n) {
  return String(n).padStart(2, '0');
}

export function iso(a, m, j) {
  return `${a}-${deux(m)}-${deux(j)}`;
}

export function decomposer(dateIso) {
  const m = dateIso.match(RE_ISO);
  return { a: Number(m[1]), m: Number(m[2]), j: Number(m[3]) };
}

/** Date du jour de l'appareil, en « aaaa-mm-jj ». */
export function aujourdhui(maintenant = new Date()) {
  return iso(maintenant.getFullYear(), maintenant.getMonth() + 1, maintenant.getDate());
}

/** « 2026-11-03 » → « 03/11/2026 ». */
export function versFr(dateIso) {
  if (!estDateIso(dateIso)) return '';
  const { a, m, j } = decomposer(dateIso);
  return `${deux(j)}/${deux(m)}/${a}`;
}

/** « 3/11/2026 » ou « 03/11/2026 » → « 2026-11-03 » ; null si illisible. */
export function depuisFr(texte) {
  if (typeof texte !== 'string') return null;
  const m = texte.trim().match(RE_FR);
  if (!m) return null;
  const j = Number(m[1]);
  const mo = Number(m[2]);
  const a = Number(m[3]);
  return dateExiste(a, mo, j) ? iso(a, mo, j) : null;
}

// Numéros de série des tableurs : nombre de jours depuis le 30/12/1899.
const ORIGINE = Date.UTC(1899, 11, 30);
const JOUR = 86400000;

/** 46329 → « 2026-11-03 ». La partie heure est ignorée. */
export function depuisSerie(nombre, systeme1904 = false) {
  if (typeof nombre !== 'number' || !Number.isFinite(nombre)) return null;
  const jours = Math.floor(nombre) + (systeme1904 ? 1462 : 0);
  if (jours < 1) return null;
  const d = new Date(ORIGINE + jours * JOUR);
  const resultat = iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
  return estDateIso(resultat) ? resultat : null;
}

/** « 2026-11-03 » → 46329. */
export function versSerie(dateIso) {
  const { a, m, j } = decomposer(dateIso);
  return Math.round((Date.UTC(a, m - 1, j) - ORIGINE) / JOUR);
}

/** Ajoute des mois comme MOIS.DECALER / EDATE (le jour est ramené au dernier jour du mois si besoin). */
export function ajouterMois(dateIso, n) {
  const { a, m, j } = decomposer(dateIso);
  const total = a * 12 + (m - 1) + n;
  const na = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return iso(na, nm, Math.min(j, joursDansMois(na, nm)));
}

export function ajouterJours(dateIso, n) {
  const { a, m, j } = decomposer(dateIso);
  const d = new Date(Date.UTC(a, m - 1, j) + n * JOUR);
  return iso(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/** Dernier jour du mois de la date (FIN.MOIS / EOMONTH avec 0). */
export function finDeMois(dateIso) {
  const { a, m } = decomposer(dateIso);
  return iso(a, m, joursDansMois(a, m));
}

/** Nombre d'années pleines entre deux dates (DATEDIF « Y »). */
export function anneesPleines(debutIso, finIso) {
  const d = decomposer(debutIso);
  const f = decomposer(finIso);
  let n = f.a - d.a;
  if (f.m < d.m || (f.m === d.m && f.j < d.j)) n -= 1;
  return n;
}

/** Nombre de jours entre deux dates (fin − début). */
export function ecartJours(debutIso, finIso) {
  const d = decomposer(debutIso);
  const f = decomposer(finIso);
  return Math.round((Date.UTC(f.a, f.m - 1, f.j) - Date.UTC(d.a, d.m - 1, d.j)) / JOUR);
}

/** « 2026-12 » → « Décembre 2026 ». */
export function libelleMois(cleMois, noms) {
  const [a, m] = cleMois.split('-').map(Number);
  return `${noms[m - 1]} ${a}`;
}
