// Saisie d'une ligne de finances (version 1.5) : lecture du montant, vérification, préparation
// de l'enregistrement à écrire (numéro FIN, jamais réutilisé). Fonctions pures, testées avec node --test.

import { SORTES_FINANCES, SORTE_RECU, MONNAIES, DECIMALES_MONNAIE, PRECISIONS } from './modele.js';
import { preparerNumerote, capaciteAtteinte, texteTropLong } from './carnets.js';
import { normaliserDates, libelleQuand, interventionsDeLaLigne, liensTexteDe, champsLiens, formaterMontant, enCentimes } from '../calculs/finances.js';
import { CENTRES_MAX } from '../calculs/centres.js';
import { estDateIso, finDeMois } from '../calculs/dates.js';
import { nettoyer } from '../calculs/texte.js';
import { horodatage } from '../outils/uuid.js';

const valeurs = (c) => (c instanceof Map ? [...c.values()] : [...(c || [])]);
const actif = (r) => r && !r.supprimeLe;

/** Plus d'interventions pour une même ligne n'aurait pas de sens (et la case du classeur a une taille limitée). */
export const LIENS_MAX = 50;

/** Plus grand montant accepté (bien au-delà de tout montant réel, pour écarter une faute de frappe énorme). */
export const MONTANT_MAX = 1e12;

/** Liste des catégories qui convient à une sorte : les reçus ont la leur. */
export function listeCategories(sorte) {
  return sorte === SORTE_RECU ? 'categoriesRecus' : 'categoriesDepenses';
}

/**
 * Lit un montant tapé : « 45000 », « 45 000 », « 12,50 », « 12.5 ».
 * En CDF, « 45.000 » ou « 45,000 » se lisent 45 000 (pas de centimes). Renvoie { valeur, erreur }.
 */
export function lireMontant(texte, monnaie) {
  const t = String(texte ?? '').replace(/[\s\u00a0\u202f']/g, '');
  if (!t) return { valeur: null, erreur: null };
  let chiffres = t;
  if (monnaie === 'CDF' && /^\d{1,3}([.,]\d{3})+$/.test(t)) chiffres = t.replace(/[.,]/g, '');
  const m = /^(\d+)(?:[.,](\d+))?$/.exec(chiffres);
  if (!m) return { valeur: null, erreur: 'Le montant n’est pas un nombre (exemple : 45000 ou 12,50).' };
  const decimales = m[2] ? m[2].replace(/0+$/, '').length : 0;
  if (monnaie === 'CDF' && decimales > 0) return { valeur: null, erreur: 'En CDF, pas de centimes : écris un nombre entier.' };
  if (decimales > (DECIMALES_MONNAIE[monnaie] ?? 2)) return { valeur: null, erreur: 'En USD, deux chiffres au plus après la virgule (les cents).' };
  const valeur = Number(`${m[1]}.${m[2] || '0'}`);
  if (!(valeur > 0)) return { valeur: null, erreur: 'Le montant doit être plus grand que 0.' };
  if (valeur > MONTANT_MAX) return { valeur: null, erreur: 'Le montant est trop grand.' };
  return { valeur, erreur: null };
}

/** Montant affiché dans le champ de saisie (virgule décimale, sans espaces). */
export function texteMontantSaisie(montant) {
  return typeof montant === 'number' ? String(montant).replace('.', ',') : '';
}

/**
 * Brouillon de l'écran → ligne propre.
 * Brouillon : { id, sorte, montantTexte, monnaie, approximatif, precision, date (jour),
 *   mois ('aaaa-mm', précision Mois), moisDebut, moisFin ('aaaa-mm', précision Période),
 *   categorie, personne, interventionIds (tableau, version 1.6), liensTexte (liens du classeur introuvables), note,
 *   centres (version 1.7 : établissements choisis, null = d'après le journal), partsTexte (montant tapé pour chacun) }.
 * Un ancien brouillon (interventionId, lienTexte) est encore accepté.
 */
export function normaliserFinance(b) {
  const precision = PRECISIONS.includes(b.precision) ? b.precision : 'Jour';
  const montant = lireMontant(b.montantTexte, b.monnaie);
  const mois = (cle) => (typeof cle === 'string' && /^\d{4}-\d{2}$/.test(cle) && estDateIso(`${cle}-01`) ? `${cle}-01` : null);
  let date = null;
  let fin = null;
  let manque = null;
  if (precision === 'Jour') {
    date = nettoyer(b.date);
  } else if (precision === 'Mois') {
    date = mois(b.mois);
  } else {
    date = mois(b.moisDebut);
    const dernier = mois(b.moisFin);
    fin = dernier ? finDeMois(dernier) : null;
    if (!date || !fin) manque = 'periode';
  }
  const propres = date && (precision !== 'Période' || fin) && (precision !== 'Période' || fin >= date)
    ? normaliserDates(precision, date, fin)
    : { precision, date, fin };
  return {
    id: b.id || null,
    sorte: SORTES_FINANCES.includes(b.sorte) ? b.sorte : null,
    montant: montant.valeur,
    erreurMontant: montant.erreur,
    monnaie: MONNAIES.includes(b.monnaie) ? b.monnaie : null,
    approximatif: Boolean(b.approximatif),
    precision: propres.precision,
    date: propres.date,
    fin: propres.fin,
    manque,
    categorie: nettoyer(b.categorie),
    personne: nettoyer(b.personne),
    // Interventions liées (version 1.6, plusieurs possibles) et liens du classeur introuvables, gardés
    // tant qu'on ne les retire pas.
    ...champsLiens(
      Array.isArray(b.interventionIds) ? b.interventionIds : [b.interventionId],
      Array.isArray(b.liensTexte) ? b.liensTexte : [nettoyer(b.lienTexte)],
    ),
    note: nettoyer(b.note),
    ...lireCentres(b, montant.valeur),
  };
}

/**
 * Centres choisis (version 1.7) : sans doublon ni vide ; un seul centre, ou aucun montant tapé = pas de montants.
 * Plusieurs montants : un par centre, et leur somme doit faire le montant de la ligne (sinon erreurCentres).
 */
function lireCentres(b, montant) {
  if (!Array.isArray(b.centres)) return { centres: null, partsCentres: null, erreurCentres: null };
  const vus = new Set();
  const centres = [];
  const textes = [];
  b.centres.forEach((c, i) => {
    const nom = nettoyer(c);
    if (!nom || vus.has(nom)) return;
    vus.add(nom);
    centres.push(nom);
    textes.push(Array.isArray(b.partsTexte) ? b.partsTexte[i] : null);
  });
  if (!centres.length) return { centres: null, partsCentres: null, erreurCentres: null };
  const remplis = textes.filter((t) => String(t ?? '').trim());
  if (centres.length < 2 || !remplis.length) return { centres, partsCentres: null, erreurCentres: null };
  if (remplis.length < centres.length) {
    return { centres, partsCentres: null, erreurCentres: 'Écris le montant de chaque centre, ou d’aucun (le montant est alors partagé à parts égales).' };
  }
  const parts = [];
  for (const [i, t] of textes.entries()) {
    const lu = lireMontant(t, b.monnaie);
    if (lu.erreur || lu.valeur === null) return { centres, partsCentres: null, erreurCentres: `${centres[i]} : ${lu.erreur || 'montant manquant.'}` };
    parts.push(lu.valeur);
  }
  if (typeof montant === 'number' && MONNAIES.includes(b.monnaie)) {
    const somme = parts.reduce((t, x) => t + enCentimes(x), 0);
    if (somme !== enCentimes(montant)) {
      return {
        centres, partsCentres: null,
        erreurCentres: `Les montants par centre font ${formaterMontant(somme, b.monnaie)} : il faut ${formaterMontant(enCentimes(montant), b.monnaie)}, le montant de la ligne.`,
      };
    }
  }
  return { centres, partsCentres: parts, erreurCentres: null };
}

/** Vérifie une ligne normalisée. Renvoie { erreurs, avertissements }. */
export function verifierFinance(b, etat, jour) {
  const erreurs = [];
  const avertissements = [];
  if (!b.sorte) erreurs.push('Choisis : « J’ai dépensé », « J’ai reçu » ou « Payé pour moi ».');
  if (!b.monnaie) erreurs.push('Choisis la monnaie : CDF ou USD.');
  if (b.erreurMontant) erreurs.push(b.erreurMontant);
  else if (b.montant === null) erreurs.push('Écris le montant.');
  if (b.precision === 'Jour') {
    if (!b.date) erreurs.push('La date est obligatoire.');
    else if (!estDateIso(b.date)) erreurs.push('La date n’est pas valide.');
  } else if (b.precision === 'Mois') {
    if (!b.date) erreurs.push('Choisis le mois.');
  } else if (b.manque) {
    erreurs.push('Choisis le premier et le dernier mois de la période.');
  } else if (b.fin < b.date) {
    erreurs.push('Le dernier mois de la période est avant le premier.');
  }
  texteTropLong('Note', b.note, erreurs);
  if (interventionsDeLaLigne(b).length + liensTexteDe(b).length > LIENS_MAX) {
    erreurs.push(`Une ligne peut être reliée à ${LIENS_MAX} interventions au plus.`);
  }
  if (b.erreurCentres) erreurs.push(b.erreurCentres);
  if (Array.isArray(b.centres) && b.centres.length > CENTRES_MAX) erreurs.push(`Une ligne peut être partagée entre ${CENTRES_MAX} centres au plus.`);
  if (Array.isArray(b.centres)) for (const c of b.centres) texteTropLong('Centre', c, erreurs);
  if (!b.id) {
    const plein = capaciteAtteinte('FIN', etat.compteurs);
    if (plein) erreurs.push(plein);
  }
  if (erreurs.length) return { erreurs, avertissements };
  if (b.date > jour) avertissements.push(`La date (${libelleQuand(b).replace(/^De /, 'de ')}) est dans le futur.`);
  return { erreurs, avertissements };
}

/** Prépare l'enregistrement (nouveau numéro FIN ou mise à jour). Renvoie { finances, compteurs, finance }. */
export function preparerFinance(b, etat, maintenant = horodatage()) {
  const champs = {
    date: b.date, precision: b.precision, fin: b.precision === 'Période' ? b.fin : null,
    sorte: b.sorte, montant: b.montant, monnaie: b.monnaie, approximatif: b.approximatif,
    categorie: b.categorie, personne: b.personne, interventionId: b.interventionId, lienTexte: b.lienTexte, note: b.note,
    autresInterventionIds: b.autresInterventionIds ?? null, autresLiensTexte: b.autresLiensTexte ?? null,
    centres: Array.isArray(b.centres) && b.centres.length ? b.centres : null,
    partsCentres: Array.isArray(b.partsCentres) && b.partsCentres.length ? b.partsCentres : null,
  };
  const { enregistrement, compteurs, change } = preparerNumerote('finances', 'FIN', champs, b.id, etat, maintenant);
  return { finances: change ? [enregistrement] : [], compteurs, finance: enregistrement };
}

/** Brouillon de l'écran pour modifier une ligne existante. */
export function brouillonDepuisFinance(id, etat) {
  const f = valeurs(etat.finances).find((x) => x.id === id && actif(x));
  if (!f) return null;
  const precision = PRECISIONS.includes(f.precision) ? f.precision : 'Jour';
  const cle = (d) => (estDateIso(d) ? d.slice(0, 7) : null);
  return {
    id: f.id,
    numero: f.numero,
    sorte: f.sorte ?? null,
    montantTexte: texteMontantSaisie(f.montant),
    monnaie: f.monnaie ?? null,
    approximatif: Boolean(f.approximatif),
    precision,
    date: precision === 'Jour' ? f.date ?? null : null,
    mois: precision === 'Mois' ? cle(f.date) : null,
    moisDebut: precision === 'Période' ? cle(f.date) : null,
    moisFin: precision === 'Période' ? cle(f.fin) : null,
    categorie: f.categorie ?? null,
    personne: f.personne ?? null,
    interventionIds: interventionsDeLaLigne(f),
    liensTexte: liensTexteDe(f),
    note: f.note ?? null,
    centres: Array.isArray(f.centres) && f.centres.length ? [...f.centres] : null,
    partsTexte: Array.isArray(f.centres) && Array.isArray(f.partsCentres) && f.partsCentres.length === f.centres.length
      ? f.partsCentres.map(texteMontantSaisie)
      : [],
  };
}
