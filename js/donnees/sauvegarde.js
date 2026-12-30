// Sauvegarde complète du carnet dans un fichier JSON, et lecture d'une sauvegarde avant restauration.
// Module sans dépendance au navigateur (testé dans Node).
//
// Le fichier contient TOUT : enregistrements actifs et supprimés, réglages, compteurs de numéros.
// Il est versionné : `versionFormat` (forme du fichier) et `versionBase` (nombre de migrations de la base).

import { CHAMPS, CHAMPS_TECHNIQUES, NOMS_LISTES, NUMEROS, DATE_DEBUT_DEFAUT } from './modele.js';
import { TABLES, compteursVides, compteursAJour } from './enregistrements.js';
import { estDateIso } from '../calculs/dates.js';
import { horodatage } from '../outils/uuid.js';

export const FORMAT_SAUVEGARDE = 'surgilog-sauvegarde';
// Version 2 (app 1.4) : traitements per et postopératoires, règles d'or des fiches.
// Une sauvegarde de version 1 se relit telle quelle (ces champs sont alors vides).
// Version 3 (app 1.5) : finances et listes de leurs catégories. Une sauvegarde plus ancienne n'en a pas :
// à la restauration, l'app garde les siennes (tablesAbsentes, listesAbsentes).
// Version 4 (app 1.6) : une ligne d'argent peut être reliée à plusieurs interventions
// (autresInterventionIds, autresLiensTexte). Une sauvegarde de version 3 se relit (une seule intervention) ;
// une app 1.5 refuse une sauvegarde de version 4 au lieu de perdre ces liens.
// Version 5 (app 1.7) : commune des établissements (listes) et centres choisis d'une ligne d'argent
// (centres, partsCentres). Une sauvegarde de version 4 se relit ; à la restauration, les établissements
// gardent la commune de l'app (absents.communes). Une app 1.6 refuse une sauvegarde de version 5.
export const VERSION_FORMAT = 5;

/** Ce qu'une sauvegarde d'avant la version 3 ne contient pas. */
export const ABSENTS_AVANT_V3 = Object.freeze({ tables: ['finances'], listes: ['categoriesDepenses', 'categoriesRecus'] });

/** Taille maximale acceptée pour un fichier de sauvegarde (le carnet complet pèse quelques Mo). */
export const TAILLE_MAX_SAUVEGARDE = 50 * 1024 * 1024;

export const AVERTISSEMENT_SAUVEGARDE =
  'Ce fichier contient des données médicales anonymisées. Ne l’envoie pas par Gmail ni par une messagerie, et ne le publie pas.';

/** Nom du fichier : surgilog-sauvegarde-AAAA-MM-JJ.json */
export function nomFichierSauvegarde(jourIso) {
  return `surgilog-sauvegarde-${jourIso}.json`;
}

/** Objet sauvegarde, prêt à être transformé en texte JSON. */
export function creerSauvegarde(jeu, { versionApp, versionBase, maintenant = horodatage() } = {}) {
  const donnees = {};
  for (const t of TABLES) donnees[t] = (jeu[t] || []).map((r) => ({ ...r }));
  donnees.reglages = { ...jeu.reglages };
  donnees.compteurs = compteursAJour(jeu, jeu.compteurs);
  return {
    format: FORMAT_SAUVEGARDE,
    versionFormat: VERSION_FORMAT,
    application: 'SURGILOG',
    versionApp: versionApp ?? null,
    versionBase: versionBase ?? null,
    creeLe: maintenant,
    avertissement: AVERTISSEMENT_SAUVEGARDE,
    donnees,
  };
}

export function texteSauvegarde(sauvegarde) {
  return JSON.stringify(sauvegarde);
}

// ------------------------------------------------------------ lecture et vérification

/** Type attendu de chaque champ. Les champs sont tous facultatifs (null) sauf indication. */
const TYPES = {
  operations: { date: 'date', duree: 'nombre' },
  interventions: { numero: 'INT', operationId: 'id', ordre: 'entier' },
  gestes: { numero: 'GES', interventionId: 'id', ordre: 'entier', repetitions: 'nombre' },
  listes: { liste: 'liste', valeur: 'texteObligatoire', ordre: 'entier', objectif: 'nombre' },
  fiches: { numero: 'FIC', rubriques: 'rubriques' },
  notes: { numero: 'NOT', date: 'date', interventionId: 'id' },
  evaluations: { numero: 'EVA', date: 'date' },
  stages: { numero: 'STG', debut: 'date', fin: 'date' },
  finances: {
    numero: 'FIN', date: 'date', fin: 'date', montant: 'nombre', approximatif: 'booleen', interventionId: 'id',
    autresInterventionIds: 'ids', autresLiensTexte: 'textes', centres: 'textes', partsCentres: 'montants',
  },
};

const NOM_TABLE = {
  operations: 'opérations',
  interventions: 'interventions',
  gestes: 'gestes',
  listes: 'éléments de listes',
  fiches: 'fiches',
  notes: 'notes',
  evaluations: 'évaluations',
  stages: 'stages',
  finances: 'finances',
};

const estObjet = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const estTexteOuNull = (x) => x === null || typeof x === 'string';
const estHorodatage = (x) => typeof x === 'string' && !Number.isNaN(Date.parse(x));

/** Vérifie une valeur selon son type ; renvoie un message d'erreur ou null. */
function verifierValeur(type, v) {
  if (type === 'texteObligatoire') return typeof v === 'string' && v.trim() ? null : 'valeur manquante';
  if (type === 'liste') return NOMS_LISTES.includes(v) ? null : 'liste inconnue';
  if (v === null) return null;
  switch (type) {
    case 'date': return estDateIso(v) ? null : 'date invalide';
    case 'nombre': return typeof v === 'number' && Number.isFinite(v) ? null : 'nombre invalide';
    case 'entier': return Number.isInteger(v) ? null : 'nombre entier attendu';
    case 'booleen': return typeof v === 'boolean' ? null : 'oui ou non attendu';
    case 'id': return typeof v === 'string' && v ? null : 'lien invalide';
    case 'ids': return Array.isArray(v) && v.every((x) => typeof x === 'string' && x) ? null : 'liens invalides';
    case 'textes': return Array.isArray(v) && v.every((x) => typeof x === 'string') ? null : 'textes invalides';
    case 'montants': return Array.isArray(v) && v.every((x) => typeof x === 'number' && Number.isFinite(x) && x > 0) ? null : 'montants invalides';
    case 'rubriques':
      return Array.isArray(v) && v.every(estTexteOuNull) ? null : 'rubriques invalides';
    default:
      if (NUMEROS[type]) return Number.isInteger(v) && v >= 1 ? null : 'numéro invalide';
      return typeof v === 'string' ? null : 'texte attendu';
  }
}

/**
 * Lit le texte d'un fichier de sauvegarde et le vérifie entièrement.
 * Renvoie { erreurs, avertissements, jeu, infos } ; jeu est null s'il y a la moindre erreur :
 * on ne restaure jamais une sauvegarde à moitié.
 */
export function lireSauvegarde(texte, { versionBase = null } = {}) {
  const erreurs = [];
  const avertissements = [];
  const echec = (msg) => ({ erreurs: [msg], avertissements: [], jeu: null, infos: null });

  if (typeof texte !== 'string' || !texte.trim()) return echec('Le fichier est vide.');
  if (texte.length > TAILLE_MAX_SAUVEGARDE) return echec('Le fichier est trop gros pour être une sauvegarde SURGILOG.');
  let s;
  try {
    s = JSON.parse(texte.charCodeAt(0) === 0xfeff ? texte.slice(1) : texte);
  } catch {
    return echec('Ce fichier n’est pas une sauvegarde SURGILOG : son contenu est illisible.');
  }
  if (!estObjet(s) || s.format !== FORMAT_SAUVEGARDE) {
    return echec('Ce fichier n’est pas une sauvegarde SURGILOG.');
  }
  if (!Number.isInteger(s.versionFormat) || s.versionFormat < 1) {
    return echec('La version de cette sauvegarde est illisible.');
  }
  if (s.versionFormat > VERSION_FORMAT || (Number.isInteger(s.versionBase) && versionBase !== null && s.versionBase > versionBase)) {
    return echec('Cette sauvegarde a été faite avec une version plus récente de SURGILOG. Mets l’application à jour, puis réessaie.');
  }
  const d = s.donnees;
  if (!estObjet(d)) return echec('Cette sauvegarde est incomplète : les données sont absentes.');

  const ancienne = s.versionFormat < 3;
  const jeu = {};
  for (const t of TABLES) {
    if (ancienne && ABSENTS_AVANT_V3.tables.includes(t) && d[t] === undefined) {
      jeu[t] = [];
      continue;
    }
    if (!Array.isArray(d[t])) {
      erreurs.push(`Partie manquante ou abîmée : ${NOM_TABLE[t]}.`);
      jeu[t] = [];
      continue;
    }
    jeu[t] = lireTable(t, d[t], erreurs);
  }
  if (erreurs.length) return { erreurs: limiter(erreurs), avertissements: [], jeu: null, infos: null };

  verifierLiens(jeu, avertissements);

  // Réglages
  const r = estObjet(d.reglages) ? d.reglages : {};
  let dateDebut = r.dateDebut;
  if (!estDateIso(dateDebut)) {
    dateDebut = DATE_DEBUT_DEFAUT;
    avertissements.push('La date de début de formation était absente : elle est remise au 01/01/2026, modifiable dans les Réglages.');
  }
  jeu.reglages = {
    dateDebut,
    nomInterne: typeof r.nomInterne === 'string' && r.nomInterne.trim() ? r.nomInterne : null,
    modifieLe: estHorodatage(r.modifieLe) ? r.modifieLe : (s.creeLe || horodatage()),
  };

  // Compteurs : jamais en dessous des numéros présents.
  const c = compteursVides();
  if (estObjet(d.compteurs)) {
    for (const k of Object.keys(c)) if (Number.isInteger(d.compteurs[k]) && d.compteurs[k] > 0) c[k] = d.compteurs[k];
  }
  jeu.compteurs = compteursAJour(jeu, c);

  return {
    erreurs: [],
    avertissements,
    jeu,
    // Sauvegarde d'avant les finances : à la restauration, l'app garde ses finances et leurs catégories.
    // Sauvegarde d'avant la version 5 : les établissements gardent la commune notée dans l'app.
    absents: {
      ...(ancienne ? { tables: [...ABSENTS_AVANT_V3.tables], listes: [...ABSENTS_AVANT_V3.listes] } : { tables: [], listes: [] }),
      communes: s.versionFormat < 5,
    },
    infos: {
      creeLe: estHorodatage(s.creeLe) ? s.creeLe : null,
      versionApp: typeof s.versionApp === 'string' ? s.versionApp : null,
    },
  };
}

/** Lit les enregistrements d'une table : garde les champs connus, vérifie leurs types. */
function lireTable(table, liste, erreurs) {
  const res = [];
  const ids = new Set();
  const numeros = new Map();
  const types = TYPES[table];
  liste.forEach((brut, i) => {
    const ou = `${NOM_TABLE[table]}, élément ${i + 1}`;
    if (!estObjet(brut)) { erreurs.push(`${ou} : illisible.`); return; }
    if (typeof brut.id !== 'string' || !brut.id) { erreurs.push(`${ou} : identifiant manquant.`); return; }
    if (ids.has(brut.id)) { erreurs.push(`${ou} : identifiant en double.`); return; }
    ids.add(brut.id);
    const r = { id: brut.id };
    for (const champ of CHAMPS[table]) {
      const v = brut[champ] === undefined ? null : brut[champ];
      const type = types[champ] || 'texte';
      const msg = verifierValeur(type, v);
      if (msg) erreurs.push(`${ou} (${champ}) : ${msg}.`);
      r[champ] = v;
    }
    for (const champ of CHAMPS_TECHNIQUES.slice(1)) {
      const v = brut[champ] === undefined ? null : brut[champ];
      if (champ === 'supprimeLe' ? !(v === null || estHorodatage(v)) : !estHorodatage(v)) {
        erreurs.push(`${ou} (${champ}) : date invalide.`);
      }
      r[champ] = v;
    }
    // Un numéro ne peut appartenir qu'à un seul enregistrement actif.
    if (r.numero !== undefined && r.numero !== null && !r.supprimeLe) {
      if (numeros.has(r.numero)) erreurs.push(`${ou} : numéro ${r.numero} en double.`);
      numeros.set(r.numero, r.id);
    }
    res.push(r);
  });
  return res;
}

/** Liens entre tables : on garde tout, mais on signale ce qui ne mène nulle part. */
function verifierLiens(jeu, avertissements) {
  const ops = new Set(jeu.operations.map((o) => o.id));
  const itv = new Set(jeu.interventions.map((i) => i.id));
  const sansOp = jeu.interventions.filter((i) => !ops.has(i.operationId)).length;
  if (sansOp) avertissements.push(`${sansOp} intervention(s) rattachée(s) à une opération absente : elles sont gardées mais n’apparaîtront pas dans le journal.`);
  const gestes = jeu.gestes.filter((g) => g.interventionId && !itv.has(g.interventionId)).length;
  const notes = jeu.notes.filter((n) => n.interventionId && !itv.has(n.interventionId)).length;
  if (gestes) avertissements.push(`${gestes} geste(s) rattaché(s) à une intervention absente : ils apparaîtront dans « Points à corriger ».`);
  if (notes) avertissements.push(`${notes} note(s) rattachée(s) à une intervention absente.`);
}

function limiter(erreurs, max = 10) {
  if (erreurs.length <= max) return erreurs;
  return [...erreurs.slice(0, max), `… et ${erreurs.length - max} autre(s) problème(s).`];
}

// ------------------------------------------------------------ résumé

/** Nombre d'enregistrements actifs et supprimés de chaque table, et période couverte. */
export function resumeJeu(jeu) {
  const res = { tables: {}, supprimes: 0, debut: null, fin: null };
  for (const t of TABLES) {
    const liste = jeu[t] || [];
    const actifs = liste.filter((r) => !r.supprimeLe).length;
    res.tables[t] = actifs;
    res.supprimes += liste.length - actifs;
  }
  const opsActives = new Map((jeu.operations || []).filter((o) => !o.supprimeLe).map((o) => [o.id, o]));
  for (const i of jeu.interventions || []) {
    if (i.supprimeLe) continue;
    const op = opsActives.get(i.operationId);
    if (!op || !op.date) continue;
    if (!res.debut || op.date < res.debut) res.debut = op.date;
    if (!res.fin || op.date > res.fin) res.fin = op.date;
  }
  return res;
}

/** Vrai si le carnet ne contient encore aucune saisie (seulement les listes par défaut). */
export function carnetVide(jeu) {
  return TABLES.filter((t) => t !== 'listes').every((t) => !(jeu[t] || []).some((r) => !r.supprimeLe));
}

export { NOM_TABLE };
