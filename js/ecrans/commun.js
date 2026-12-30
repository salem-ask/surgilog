// Outils partagés par les écrans : accès aux listes, éléments récents, ajouts dans les listes.

import { etat, ecrire, versionEtat } from '../donnees/depot.js';
import { LISTES, NIVEAUX_PARTICIPATION, NIVEAUX_COMPETENCE, NIVEAU_COMPETENCE_VALIDE, formaterNumero } from '../donnees/modele.js';
import { elementsDe, verifierValeur, preparerAjout } from '../donnees/listes.js';
import { construireVue, avecCommune } from '../calculs/calculs.js';
import { versFr } from '../calculs/dates.js';
import { formulaire, toast } from '../ui/composants.js';
import { h } from '../ui/dom.js';

/** Valeurs d'une liste des réglages. */
export function valeursListe(liste) {
  return elementsDe(etat, liste).map((e) => e.valeur);
}

/** Communes déjà écrites pour les établissements (suggestions), par ordre alphabétique. */
export function communesConnues() {
  const vues = new Map();
  for (const e of elementsDe(etat, 'etablissements')) {
    const c = typeof e.commune === 'string' ? e.commune.trim() : '';
    if (c && !vues.has(c.toLowerCase())) vues.set(c.toLowerCase(), c);
  }
  return [...vues.values()].sort((a, b) => a.localeCompare(b, 'fr'));
}

/** « Hôpital A (Commune) » d'après la liste des établissements, ou le nom seul. */
export function nomEtablissement(etablissement) {
  return etablissement ? avecCommune(etablissement, vueActuelle().communes) : etablissement;
}

/** Champ « Commune » des petits formulaires d'un établissement (version 1.7). */
export function champCommune(valeur = '') {
  return {
    nom: 'commune', etiquette: 'Commune', valeur: valeur || '', obligatoire: false, suggestions: communesConnues(),
    aide: 'La commune de l’hôpital (pas celle d’un patient). Elle s’affiche à côté de son nom et dans les bilans.',
  };
}

let cacheVue = null;
let cacheVersion = -1;
/** Vue de travail recalculée seulement quand les données ont changé. */
export function vueActuelle() {
  if (cacheVue && cacheVersion === versionEtat) return cacheVue;
  cacheVue = construireVue(etat);
  cacheVersion = versionEtat;
  return cacheVue;
}

/** Interventions les plus récemment saisies (sans doublon), la plus récente d'abord. */
export function interventionsRecentes(vue) {
  const vus = new Set();
  const res = [];
  for (const l of vue.lignes) {
    if (l.nom && !vus.has(l.nom)) { vus.add(l.nom); res.push(l.nom); }
    if (res.length >= 30) break;
  }
  return res;
}

/** Gestes les plus récemment saisis. */
export function gestesRecents(vue) {
  const tries = vue.gestes
    .filter((g) => g.geste.geste && g.ligne)
    .sort((a, b) => (b.ligne.date || '').localeCompare(a.ligne.date || '') || b.geste.numero - a.geste.numero);
  const vus = new Set();
  const res = [];
  for (const g of tries) {
    if (!vus.has(g.geste.geste)) { vus.add(g.geste.geste); res.push(g.geste.geste); }
    if (res.length >= 30) break;
  }
  return res;
}

/**
 * Ajoute une valeur dans une liste après l'avoir demandée (ou confirmée) dans un petit formulaire.
 * Pour les interventions, demande aussi la spécialité. Renvoie la valeur ajoutée ou null.
 */
export async function ajouterDansListe(liste, valeurProposee = '') {
  const def = LISTES[liste];
  const champs = [{ nom: 'valeur', etiquette: 'Nom', valeur: valeurProposee, obligatoire: true, verifier: (v) => verifierValeur(etat, liste, v) }];
  if (def.avecSpecialite) {
    champs.push({ nom: 'specialite', etiquette: 'Spécialité', type: 'select', options: valeursListe('specialites'), obligatoire: true });
  }
  if (def.avecCategorie) champs.push({ nom: 'categorie', etiquette: 'Catégorie', obligatoire: false });
  if (def.avecCommune) champs.push(champCommune());
  const r = await formulaire(`Ajouter à « ${def.titre} »`, champs, { ok: 'Ajouter' });
  if (!r) return null;
  const el = preparerAjout(etat, liste, {
    valeur: r.valeur, specialite: r.specialite || null, categorie: r.categorie || null, ...(def.avecCommune ? { commune: r.commune || null } : {}),
  });
  await ecrire({ listes: [el] });
  toast(`« ${el.valeur} » a été ajouté à la liste.`);
  return el.valeur;
}

/** Numéro de niveau (1 à 6) pour les couleurs. */
export function numeroNiveau(niveau) {
  const i = NIVEAUX_PARTICIPATION.indexOf(niveau);
  return i >= 0 ? String(i + 1) : null;
}

/** Badge coloré d'un niveau de participation. */
export function badgeNiveau(niveau) {
  if (!niveau) return h('span', { class: 'badge badge-alerte' }, 'Niveau à compléter');
  return h('span', { class: 'badge', dataset: numeroNiveau(niveau) ? { n: numeroNiveau(niveau) } : {} }, niveau);
}

/** Badge coloré d'un niveau de compétence (« ✓ » pour une compétence validée). */
export function badgeCompetence(niveau, valide = false) {
  const i = NIVEAUX_COMPETENCE.indexOf(niveau);
  if (!niveau) return h('span', { class: 'badge badge-alerte' }, 'Niveau à compléter');
  return h('span', { class: 'badge', dataset: i >= 0 ? { n: String(i + 1) } : {} },
    niveau === NIVEAU_COMPETENCE_VALIDE && valide ? `✓ ${niveau}` : niveau);
}

/** Étiquette d'une intervention comme dans le classeur : « INT-000006 · 08/12/2026 · Laparotomie ». */
export function etiquetteIntervention(ligne) {
  return [formaterNumero('INT', ligne.numero), versFr(ligne.date), ligne.nom].filter(Boolean).join(' · ');
}

/** Lieu d'une opération sur une ligne : « Hôpital (Commune) · Service ». */
export function lieu(op) {
  return [nomEtablissement(op.etablissement), op.service].filter(Boolean).join(' · ');
}

/** Change le titre affiché dans l'en-tête et dans l'onglet. */
export function titre(texte) {
  const el = document.getElementById('titre-ecran');
  if (el) el.textContent = texte;
  document.title = texte ? `${texte} – SURGILOG` : 'SURGILOG';
}

/**
 * Opérations dans l'ordre du journal (plus récente d'abord), chacune avec ses lignes
 * (interventions) dans l'ordre de saisie.
 */
export function operationsDepuisLignes(lignes) {
  const parOp = new Map();
  for (const l of lignes) {
    const op = l.operation;
    if (!parOp.has(op.id)) parOp.set(op.id, { operation: op, lignes: [] });
    parOp.get(op.id).lignes.push(l);
  }
  const res = [...parOp.values()];
  for (const o of res) o.lignes.sort((a, b) => a.intervention.ordre - b.intervention.ordre || a.numero - b.numero);
  res.sort((a, b) => {
    const da = a.operation.date || '';
    const db = b.operation.date || '';
    if (da !== db) return da < db ? 1 : -1;
    return Math.max(...b.lignes.map((l) => l.numero)) - Math.max(...a.lignes.map((l) => l.numero));
  });
  return res;
}

/** « Traitement peropératoire », « Traitement postopératoire » ou « Traitement per et postopératoire ». */
export function texteTraitement(itv) {
  const per = Boolean(itv && itv.traitementPer);
  const post = Boolean(itv && itv.traitementPost);
  if (per && post) return 'Traitement per et postopératoire';
  if (per) return 'Traitement peropératoire';
  if (post) return 'Traitement postopératoire';
  return null;
}

function mentionTraitement(itv) {
  const t = texteTraitement(itv);
  return t ? h('span', { class: 'operation-traitement' }, t) : null;
}

/** Carte d'une opération (accueil, journal) : un lien vers sa modification. */
export function carteOperation({ operation, lignes }, statuts = null) {
  const problemes = statuts ? lignes.map((l) => statuts.get(l.id)).filter((s) => s && s !== 'OK') : [];
  // Le stage dépend de la date : il est le même pour toutes les interventions de l'opération.
  const stage = lignes[0] && lignes[0].stage;
  const lieuTexte = [lieu(operation), stage ? `Stage ${formaterNumero('STG', stage.numero)}` : null].filter(Boolean).join(' · ');
  return h('a', { class: 'operation', href: `#/operation/${operation.id}` },
    h('div', { class: 'operation-entete' },
      h('span', {}, operation.date ? versFr(operation.date) : 'Date à compléter'),
      h('span', {}, operation.urgence || '')),
    h('ul', { class: 'operation-interventions' }, lignes.map((l) => h('li', {},
      h('span', { class: 'operation-titre' }, l.nom || 'Intervention à compléter'),
      badgeNiveau(l.niveau),
      mentionTraitement(l.intervention)))),
    lieuTexte ? h('div', { class: 'discret' }, lieuTexte) : null,
    problemes.length ? h('div', { class: 'puces' }, [...new Set(problemes)].map((p) => h('span', { class: 'badge badge-alerte' }, p))) : null);
}
